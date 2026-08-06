package handler

import (
	"context"
	"log/slog"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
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
	return h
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
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return Caller{}, err
	}
	if strings.TrimSpace(claims.UserID) == "" {
		return Caller{}, FailedPrecondition("The access token carries no subject.")
	}
	if strings.TrimSpace(claims.FamilyID) == "" {
		return Caller{}, Refuse(ReasonNoFamily, "The caller belongs to no family yet.")
	}
	family, err := pgconv.UUID(claims.FamilyID)
	if err != nil {
		return Caller{}, FailedPrecondition("The family_id claim is not a UUID.")
	}
	caller := Caller{UserID: claims.UserID, FamilyID: family, Email: claims.Email, Locale: claims.Locale}
	user, err := pgconv.UUID(claims.UserID)
	if err != nil {
		return caller, nil
	}
	caller.User = user
	if h.membership == nil {
		return caller, nil
	}
	ended, err := h.membership.Ended(ctx, family, user, claims.MembershipGeneration)
	if err != nil {
		return Caller{}, h.Fail(ctx, err, "check membership")
	}
	if ended {
		return Caller{}, Refuse(ReasonMembershipStale, "This family membership has ended; sign in again.")
	}
	return caller, nil
}

func (h *Handler) Now() time.Time {
	return h.now()
}

func (h *Handler) Log() *slog.Logger {
	return h.log
}

var _ notesv1connect.NotesServiceHandler = (*Handler)(nil)
