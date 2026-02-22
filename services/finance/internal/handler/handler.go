package handler

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	svccaller "github.com/nnc/family-manager/libs/go/service/caller"
	"github.com/nnc/family-manager/libs/go/service/membership"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

type Tx interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type Handler struct {
	q   db.Querier
	tx  Tx
	log *slog.Logger
	now func() time.Time

	defaultCurrency string
	defaultTimezone string
}

type Options struct {
	Queries         db.Querier
	Tx              Tx
	Log             *slog.Logger
	Now             func() time.Time
	DefaultCurrency string
	DefaultTimezone string
}

func New(opts Options) *Handler {
	h := &Handler{
		q:               opts.Queries,
		tx:              opts.Tx,
		log:             opts.Log,
		now:             opts.Now,
		defaultCurrency: opts.DefaultCurrency,
		defaultTimezone: opts.DefaultTimezone,
	}
	if h.log == nil {
		h.log = slog.Default()
	}
	if h.now == nil {
		h.now = time.Now
	}
	if h.tx == nil {
		panic("finance handler: Options.Tx is required; the member lock needs a transaction")
	}
	if h.defaultCurrency == "" {
		h.defaultCurrency = "UAH"
	}
	if h.defaultTimezone == "" {
		h.defaultTimezone = "UTC"
	}
	return h
}

type withoutTx struct{ q db.Querier }

func (w withoutTx) InTx(_ context.Context, fn func(db.Querier) error) error { return fn(w.q) }

func (h *Handler) internal(ctx context.Context, err error, what string) error {
	return rpc.Internal(ctx, h.log, err, what)
}

type caller struct {
	family   string
	user     string
	email    string
	locale   string
	familyID pgtype.UUID
	userID   pgtype.UUID

	generation int64
}

func (c caller) memberID() pgtype.UUID { return c.userID }

var staleMembership = svccaller.Refusal{
	Code:    connect.CodeFailedPrecondition,
	Reason:  rpc.ReasonMembershipStale,
	Message: "this membership has ended; sign in again",
}

func (h *Handler) callerRefusals() svccaller.Refusals {
	return svccaller.Refusals{
		NoSubject:  &svccaller.Refusal{Code: connect.CodeUnauthenticated, Message: "token has no subject"},
		NoFamily:   &svccaller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonNoFamily, Message: "caller belongs to no family"},
		BadFamily:  &svccaller.Refusal{Code: connect.CodeUnauthenticated, Message: "token family_id is not a uuid"},
		BadSubject: &svccaller.Refusal{Code: connect.CodeUnauthenticated, Message: "token subject is not a uuid"},
		Membership: &svccaller.Membership{
			Checker: membership.Lookup(h.memberRevision),
			Stale:   staleMembership,
			LookupFailed: func(ctx context.Context, err error) error {
				return h.internal(ctx, err, "get member revision")
			},
		},
	}
}

func (h *Handler) memberRevision(ctx context.Context, family, user pgtype.UUID) (membership.Revision, error) {
	r, err := h.q.GetMemberRevision(ctx, db.GetMemberRevisionParams{FamilyID: family, UserID: user})
	return membership.Revision{Revision: r.Revision, Removed: r.Removed}, err
}

func (h *Handler) caller(ctx context.Context) (caller, error) {
	c, err := svccaller.FromClaims(ctx, h.callerRefusals())
	if err != nil {
		return caller{}, err
	}
	return caller{
		family: c.FamilyID, user: c.UserID, email: c.Claims.Email,
		locale:   knownLocale(c.Claims.Locale),
		familyID: c.Family, userID: c.User,
		generation: c.Generation,
	}, nil
}

func (h *Handler) ensureSelf(ctx context.Context, c caller) error {
	existing, err := h.q.GetMember(ctx, db.GetMemberParams{FamilyID: c.familyID, UserID: c.userID})
	if err == nil {
		return h.fillSelf(ctx, c, existing)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return h.internal(ctx, err, "get member")
	}

	err = h.tx.InTx(ctx, func(q db.Querier) error {
		if err := store.LockMember(ctx, q, db.LockMemberParams{FamilyID: c.familyID, UserID: c.userID}); err != nil {
			return h.memberLockError(ctx, err, "lock member")
		}
		count, err := q.CountMembers(ctx, c.familyID)
		if err != nil {
			return h.memberLockError(ctx, err, "count members")
		}
		role := "member"
		if count == 0 {
			role = "owner"
		}
		name := displayNameFrom(c.email)
		_, err = q.UpsertMember(ctx, db.UpsertMemberParams{
			FamilyID: c.familyID, UserID: c.userID, MembershipGeneration: c.generation,
			DisplayName: name, Initial: initialOf(name),
			AvatarColorStep: int32(count % avatarColorSteps),
			Role:            role, Status: "active", Email: c.email,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return membershipEnded()
		}
		if err != nil {
			return h.memberLockError(ctx, err, "upsert member")
		}
		return nil
	})
	var rpcErr *connect.Error
	if err != nil && !errors.As(err, &rpcErr) {
		return h.memberLockError(ctx, err, "ensure member")
	}
	return err
}

func (h *Handler) memberLockError(ctx context.Context, err error, what string) error {
	if store.IsLockTimeout(err) {
		h.log.WarnContext(ctx, what+": lock wait timed out", slog.String("timeout", store.MemberLockTimeout))
		return connect.NewError(connect.CodeUnavailable, errors.New("membership is being updated; retry"))
	}
	return h.internal(ctx, err, what)
}

func membershipEnded() error {
	return staleMembership.Err()
}

func (h *Handler) fillSelf(ctx context.Context, c caller, m db.FinanceMember) error {
	if (m.DisplayName != "" && m.Email != "") || c.email == "" {
		return nil
	}
	name := displayNameFrom(c.email)
	if err := h.q.FillMemberIdentity(ctx, db.FillMemberIdentityParams{
		DisplayName: name, Initial: initialOf(name), Email: c.email,
		FamilyID: m.FamilyID, UserID: m.UserID,
	}); err != nil {
		return h.internal(ctx, err, "fill in member")
	}
	return nil
}

const avatarColorSteps = 8

func displayNameFrom(email string) string {
	at := strings.IndexByte(email, '@')
	if at <= 0 {
		return trimmed(email)
	}
	return trimmed(email[:at])
}

func initialOf(name string) string {
	for _, r := range name {
		return strings.ToUpper(string(r))
	}
	return ""
}

type household struct {
	settings db.FinanceSetting
	loc      *time.Location
}

func (hh household) currency() string { return hh.settings.BaseCurrencyCode }

func (h *Handler) household(ctx context.Context, c caller) (household, error) {
	row, err := h.q.GetFinanceSettings(ctx, c.familyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return household{}, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonFinanceNotSetUp,
			errors.New("household finance is not set up yet"), nil)
	}
	if err != nil {
		return household{}, h.internal(ctx, err, "load finance settings")
	}
	loc, lerr := time.LoadLocation(row.Timezone)
	if lerr != nil {
		h.log.WarnContext(ctx, "unknown household timezone",
			slog.String("timezone", row.Timezone), slog.String("error", lerr.Error()))
		loc = time.UTC
	}
	return household{settings: row, loc: loc}, nil
}

func (h *Handler) today(hh household) time.Time { return startOfDay(h.now().In(hh.loc)) }

func invalid(format string, args ...any) error {
	return connect.NewError(connect.CodeInvalidArgument, fmt.Errorf(format, args...))
}

func reject(reason string, params map[string]string, format string, args ...any) error {
	return rpc.NewError(connect.CodeInvalidArgument, reason, fmt.Errorf(format, args...), params)
}

func notFound(what string) error {
	return rpc.NotFound(what)
}

func requireUUID(field, s string) (pgtype.UUID, error) {
	if trimmed(s) == "" {
		return pgtype.UUID{}, invalid("%s is required", field)
	}
	u, err := pgconv.UUID(trimmed(s))
	if err != nil {
		return pgtype.UUID{}, invalid("%s is not a uuid: %v", field, err)
	}
	return u, nil
}

func optionalUUID(field, s string) (pgtype.UUID, error) {
	if trimmed(s) == "" {
		return pgtype.UUID{}, nil
	}
	u, err := pgconv.UUID(trimmed(s))
	if err != nil {
		return pgtype.UUID{}, invalid("%s is not a uuid: %v", field, err)
	}
	return u, nil
}

func requireDay(field, s string, def time.Time, loc *time.Location) (time.Time, error) {
	if trimmed(s) == "" {
		return def, nil
	}
	d, ok := parseDay(trimmed(s), loc)
	if !ok {
		return time.Time{}, reject(rpc.ReasonInvalidDate, map[string]string{rpc.ParamField: field},
			"%s must be a date as YYYY-MM-DD", field)
	}
	return d, nil
}

func pgDate(t time.Time) pgtype.Date {
	return pgtype.Date{Time: startOfDay(t), Valid: true}
}

func uuidList(field string, ids []string) ([]pgtype.UUID, error) {
	out := make([]pgtype.UUID, 0, len(ids))
	for _, raw := range ids {
		if trimmed(raw) == "" {
			continue
		}
		u, err := pgconv.UUID(trimmed(raw))
		if err != nil {
			return nil, invalid("%s contains a value that is not a uuid: %v", field, err)
		}
		out = append(out, u)
	}
	return out, nil
}

const (
	maxNameRunes     = 120
	maxNoteRunes     = 1000
	maxMerchantRunes = 120
	maxLabelRunes    = 60
	maxIconRunes     = 40
	maxTitleRunes    = 200
	maxCurrencyRunes = 3
	maxColorStep     = 7
	maxBatchIDs      = 500
	maxAmountMinor   = 1_000_000_000_000

	defaultPageSize = 50
	maxPageSize     = 200
)

func checkText(field, value string, max int) error {
	if len([]rune(value)) > max {
		return rpc.TooLong(field, max, fmt.Errorf("%s must be at most %d characters", field, max))
	}
	return nil
}

func checkColorStep(step int32) error {
	if step < 0 || step > maxColorStep {
		return invalid("color_step must be between 0 and %d", maxColorStep)
	}
	return nil
}

func checkCurrency(code string) (string, error) {
	c := trimmed(code)
	if len([]rune(c)) != maxCurrencyRunes {
		return "", reject(rpc.ReasonInvalidCurrency, nil, "currency_code must be a 3-letter ISO 4217 code")
	}
	return strings.ToUpper(c), nil
}

func checkAmount(m *financev1.Money) (int64, error) {
	if m == nil {
		return 0, reject(rpc.ReasonAmountRequired, nil, "amount is required")
	}
	if m.GetAmountMinor() < 0 {
		return 0, reject(rpc.ReasonAmountNegative, nil, "amount must not be negative")
	}
	if m.GetAmountMinor() > maxAmountMinor {
		return 0, amountTooLarge()
	}
	return m.GetAmountMinor(), nil
}

func checkSignedAmount(m *financev1.Money) (int64, error) {
	amount := m.GetAmountMinor()
	if amount > maxAmountMinor || amount < -maxAmountMinor {
		return 0, amountTooLarge()
	}
	return amount, nil
}

func amountTooLarge() error {
	return reject(rpc.ReasonAmountTooLarge, map[string]string{rpc.ParamMax: strconv.FormatInt(maxAmountMinor, 10)},
		"amount must be at most %d minor units", maxAmountMinor)
}

func checkMoneyCurrency(m *financev1.Money, expected string) error {
	code := trimmed(m.GetCurrencyCode())
	if code == "" {
		return nil
	}
	c, err := checkCurrency(code)
	if err != nil {
		return err
	}
	if !strings.EqualFold(c, expected) {
		return reject(rpc.ReasonCurrencyMismatch, map[string]string{"currency": c, "expected": expected},
			"amount is in %s but this account is in %s", c, expected)
	}
	return nil
}

func pageSize(requested int32) int32 {
	switch {
	case requested <= 0:
		return defaultPageSize
	case requested > maxPageSize:
		return maxPageSize
	default:
		return requested
	}
}

func checkBatch(field string, ids []string) error {
	if len(ids) > maxBatchIDs {
		return invalid("%s must contain at most %d ids", field, maxBatchIDs)
	}
	return nil
}

func (h *Handler) bootstrapHousehold(
	ctx context.Context, req *connect.Request[financev1.BootstrapHouseholdRequest],
) (*connect.Response[financev1.BootstrapHouseholdResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	msg := req.Msg
	c.locale = resolveLocale(c.locale, msg.GetLocale())

	if err := h.ensureSelf(ctx, c); err != nil {
		return nil, err
	}

	currency := h.defaultCurrency
	if trimmed(msg.GetBaseCurrencyCode()) != "" {
		currency, err = checkCurrency(msg.GetBaseCurrencyCode())
		if err != nil {
			return nil, err
		}
	}
	timezone := trimmed(msg.GetTimezone())
	if timezone == "" {
		timezone = h.defaultTimezone
	}
	if _, lerr := time.LoadLocation(timezone); lerr != nil {
		return nil, reject(rpc.ReasonInvalidTimezone, nil, "timezone %q is not an IANA timezone name", timezone)
	}
	weekStart := weekdayFromProto(msg.GetWeekStartsOn())
	if weekStart == "" {
		weekStart = "monday"
	}

	out := &financev1.BootstrapHouseholdResponse{}

	err = h.tx.InTx(ctx, func(q db.Querier) error {
		settings, err := q.BootstrapFinanceSettings(ctx, db.BootstrapFinanceSettingsParams{
			FamilyID:         c.familyID,
			BaseCurrencyCode: currency,
			Timezone:         timezone,
			WeekStartsOn:     weekStart,
		})
		if err != nil {
			return err
		}
		out.Settings = toProtoSettings(settings)

		if !msg.GetSeedDefaultTaxonomy() {
			return nil
		}
		existing, err := q.ListCategoryGroups(ctx, db.ListCategoryGroupsParams{
			FamilyID: c.familyID, IncludeArchived: true,
		})
		if err != nil {
			return err
		}
		if len(existing) > 0 {
			cats, err := q.ListCategories(ctx, db.ListCategoriesParams{
				FamilyID: c.familyID, IncludeArchived: true,
			})
			if err != nil {
				return err
			}
			for _, g := range existing {
				out.Groups = append(out.Groups, toProtoGroup(g))
			}
			for _, cat := range cats {
				out.Categories = append(out.Categories, toProtoCategory(cat))
			}
			return nil
		}

		seed := func(kind string, groups []defaultGroup) error {
			for _, g := range groups {
				group, err := q.CreateCategoryGroup(ctx, db.CreateCategoryGroupParams{
					FamilyID: c.familyID, Name: g.name.in(c.locale), Kind: kind,
					Icon: g.icon, ColorStep: g.colorStep,
				})
				if err != nil {
					return err
				}
				out.Groups = append(out.Groups, toProtoGroup(group))
				for _, cat := range g.categories {
					created, err := q.CreateCategory(ctx, db.CreateCategoryParams{
						FamilyID: c.familyID, GroupID: group.ID,
						Name: cat.name.in(c.locale), Kind: kind, Icon: cat.icon,
					})
					if err != nil {
						return err
					}
					out.Categories = append(out.Categories, toProtoCategory(created))
				}
			}
			return nil
		}
		if err := seed(kindExpense, defaultTaxonomy); err != nil {
			return err
		}
		return seed(kindIncome, defaultIncomeTaxonomy)
	})
	if err != nil {
		return nil, h.internal(ctx, err, "bootstrap household")
	}

	resp := connect.NewResponse(out)
	return resp, nil
}

func (h *Handler) GetFinanceSettings(
	ctx context.Context, _ *connect.Request[financev1.GetFinanceSettingsRequest],
) (*connect.Response[financev1.GetFinanceSettingsResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&financev1.GetFinanceSettingsResponse{
		Settings: toProtoSettings(hh.settings),
	}), nil
}

func (h *Handler) updateFinanceSettings(
	ctx context.Context, req *connect.Request[financev1.UpdateFinanceSettingsRequest],
) (*connect.Response[financev1.UpdateFinanceSettingsResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	msg := req.Msg

	params := db.UpdateFinanceSettingsParams{
		FamilyID:                      c.familyID,
		OverspendNotificationsEnabled: msg.OverspendNotificationsEnabled,
		PinLockEnabled:                msg.PinLockEnabled,
	}
	if msg.BaseCurrencyCode != nil {
		code, err := checkCurrency(msg.GetBaseCurrencyCode())
		if err != nil {
			return nil, err
		}
		params.BaseCurrencyCode = &code
	}
	if msg.Timezone != nil {
		tz := trimmed(msg.GetTimezone())
		if _, lerr := time.LoadLocation(tz); lerr != nil {
			return nil, reject(rpc.ReasonInvalidTimezone, nil, "timezone %q is not an IANA timezone name", tz)
		}
		params.Timezone = &tz
	}
	if msg.WeekStartsOn != nil {
		day := weekdayFromProto(msg.GetWeekStartsOn())
		if day == "" {
			return nil, invalid("week_starts_on must name a weekday")
		}
		params.WeekStartsOn = &day
	}

	row, err := h.q.UpdateFinanceSettings(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonFinanceNotSetUp,
			errors.New("household finance is not set up yet"), nil)
	}
	if err != nil {
		return nil, h.internal(ctx, err, "update finance settings")
	}
	return connect.NewResponse(&financev1.UpdateFinanceSettingsResponse{
		Settings: toProtoSettings(row),
	}), nil
}

func (h *Handler) setOverspendNotifications(
	ctx context.Context, req *connect.Request[financev1.SetOverspendNotificationsRequest],
) (*connect.Response[financev1.SetOverspendNotificationsResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	row, err := h.q.SetOverspendNotifications(ctx, db.SetOverspendNotificationsParams{
		FamilyID:                      c.familyID,
		OverspendNotificationsEnabled: req.Msg.GetEnabled(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonFinanceNotSetUp,
			errors.New("household finance is not set up yet"), nil)
	}
	if err != nil {
		return nil, h.internal(ctx, err, "set overspend notifications")
	}
	return connect.NewResponse(&financev1.SetOverspendNotificationsResponse{
		Enabled: row.OverspendNotificationsEnabled,
	}), nil
}

func (h *Handler) ListMembers(
	ctx context.Context, req *connect.Request[financev1.ListMembersRequest],
) (*connect.Response[financev1.ListMembersResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.ensureSelf(ctx, c); err != nil {
		return nil, err
	}
	rows, err := h.q.ListMembers(ctx, db.ListMembersParams{
		FamilyID: c.familyID, IncludePending: req.Msg.GetIncludePending(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list members")
	}
	out := make([]*financev1.Member, 0, len(rows))
	for _, m := range rows {
		out = append(out, toProtoMember(m))
	}
	return connect.NewResponse(&financev1.ListMembersResponse{Members: out}), nil
}

func (h *Handler) GetHouseholdOverview(
	ctx context.Context, req *connect.Request[financev1.GetHouseholdOverviewRequest],
) (*connect.Response[financev1.GetHouseholdOverviewResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	window, err := h.window(req.Msg.GetPeriod(), hh)
	if err != nil {
		return nil, err
	}

	balances, err := h.q.SumFamilyBalances(ctx, db.SumFamilyBalancesParams{
		FamilyID: c.familyID, CurrencyCode: hh.currency(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "sum family balances")
	}

	expenseKind := kindExpense
	total, err := h.q.SumVisibleTransactions(ctx, db.SumVisibleTransactionsParams{
		FamilyID: c.familyID, ViewerMemberID: c.memberID(),
		FromDate: pgDate(window.from), ToDate: pgDate(window.to),
		CurrencyCode: hh.currency(), Kind: &expenseKind,
		MemberIds: []pgtype.UUID{}, AccountIds: []pgtype.UUID{}, CategoryIds: []pgtype.UUID{},
	})
	if err != nil {
		return nil, h.internal(ctx, err, "sum household expense")
	}

	members, err := h.memberSpending(ctx, c, hh, window, &expenseKind, nil)
	if err != nil {
		return nil, err
	}

	hidden, err := h.q.CountHiddenPrivateAccounts(ctx, db.CountHiddenPrivateAccountsParams{
		FamilyID: c.familyID, ViewerMemberID: c.memberID(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "count hidden private accounts")
	}
	counts := map[string]int32{}
	for _, row := range hidden {
		counts[pgconv.UUIDString(row.OwnerMemberID)] = row.AccountCount
	}
	own, err := h.q.ListVisibleAccounts(ctx, db.ListVisibleAccountsParams{
		FamilyID: c.familyID, ViewerMemberID: c.memberID(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list accounts")
	}
	for _, a := range own {
		if a.Visibility == visibilityPrivate {
			counts[pgconv.UUIDString(a.OwnerMemberID)]++
		}
	}
	for _, ms := range members {
		ms.PrivateAccountCount = counts[ms.GetMember().GetUserId()]
	}

	budgets, err := h.q.ListBudgets(ctx, db.ListBudgetsParams{
		FamilyID: c.familyID, TargetKind: strPtr(targetGroup),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list group budgets")
	}

	return connect.NewResponse(&financev1.GetHouseholdOverviewResponse{
		SharedBalance:                 money(balances.SharedBalanceMinor, hh.currency()),
		SavingsTotal:                  money(balances.SavingsMinor, hh.currency()),
		PeriodExpense:                 money(total.TotalMinor, hh.currency()),
		Members:                       members,
		SharedAccountCount:            balances.SharedAccountCount,
		GroupBudgetCount:              int32(len(budgets)),
		OverspendNotificationsEnabled: hh.settings.OverspendNotificationsEnabled,
	}), nil
}

func strPtr(s string) *string { return &s }

func (h *Handler) window(p *financev1.Period, hh household) (dayRange, error) {
	r, err := resolvePeriod(p, h.now(), hh.loc, hh.settings.WeekStartsOn)
	if err != nil {
		return dayRange{}, reject(rpc.ReasonInvalidPeriod, nil, "%v", err)
	}
	return r, nil
}
