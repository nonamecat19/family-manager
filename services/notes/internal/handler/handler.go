package handler

import (
	"context"
	"log/slog"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/caller"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
)

const MaxRequestBytes = 12 << 20

func HandlerOptions(log *slog.Logger, verifier fmauth.TokenVerifier) []connect.HandlerOption {
	return []connect.HandlerOption{
		connect.WithReadMaxBytes(MaxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), fmauth.Interceptor(verifier), rpc.RejectNUL()),
	}
}

type Membership interface {
	Ended(ctx context.Context, familyID, userID pgtype.UUID, generation int64) (bool, error)
}

type Handler struct {
	notesv1connect.UnimplementedNotesServiceHandler
	attachments AttachmentStore
	log         *slog.Logger
	now         func() time.Time
	membership  Membership
	pool        *pgxpool.Pool
	refusals    caller.Refusals
}

type Options struct {
	Attachments AttachmentStore
	Log         *slog.Logger
	Now         func() time.Time
	Membership  Membership
	Pool        *pgxpool.Pool
}

func New(opts Options) *Handler {
	h := &Handler{
		attachments: opts.Attachments,
		log:         opts.Log,
		now:         opts.Now,
		membership:  opts.Membership,
		pool:        opts.Pool,
	}
	if h.log == nil {
		h.log = slog.Default()
	}
	if h.now == nil {
		h.now = time.Now
	}
	h.refusals = h.callerRefusals()
	return h
}

func (h *Handler) callerRefusals() caller.Refusals {
	r := caller.Refusals{
		NoSubject: &caller.Refusal{Code: connect.CodeFailedPrecondition, Message: "The access token carries no subject."},
		NoFamily: &caller.Refusal{
			Code: connect.CodeFailedPrecondition, Reason: ReasonNoFamily, Message: "The caller belongs to no family yet.",
		},
		BadFamily: &caller.Refusal{Code: connect.CodeFailedPrecondition, Message: "The family_id claim is not a UUID."},
		Blank:     javaBlank,
		ParseUUID: javaPGUUID,
	}
	if h.membership != nil {
		r.Membership = &caller.Membership{
			Checker: h.membership,
			Stale: caller.Refusal{
				Code: connect.CodeFailedPrecondition, Reason: ReasonMembershipStale,
				Message: "This family membership has ended; sign in again.",
			},
			LookupFailed: func(ctx context.Context, err error) error {
				return h.Fail(ctx, err, "check membership")
			},
		}
	}
	return r
}

func javaPGUUID(s string) (pgtype.UUID, error) {
	id, err := javaUUID(s)
	if err != nil {
		return pgtype.UUID{}, err
	}
	return pgtype.UUID{Bytes: id, Valid: true}, nil
}

type Caller struct {
	UserID   string
	User     pgtype.UUID
	FamilyID pgtype.UUID
	Email    string
	Locale   string
}

func (c Caller) Family() string {
	return pgconv.UUIDString(c.FamilyID)
}

func (h *Handler) Caller(ctx context.Context) (Caller, error) {
	c, err := caller.FromClaims(ctx, h.refusals)
	if err != nil {
		return Caller{}, err
	}
	return Caller{UserID: c.UserID, User: c.User, FamilyID: c.Family, Email: c.Claims.Email, Locale: c.Claims.Locale}, nil
}

func (h *Handler) Now() time.Time {
	return h.now()
}

func (h *Handler) Log() *slog.Logger {
	return h.log
}

var _ notesv1connect.NotesServiceHandler = (*Handler)(nil)
