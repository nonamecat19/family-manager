package handler

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/services/finance/db"
)

const (
	CommandRetention       = 30 * 24 * time.Hour
	maxIdempotencyKeyRunes = 200
	commandLockTimeout     = "5s"
)

type keyedRequest[T any] interface {
	*T
	proto.Message
	GetIdempotencyKey() string
}

type message[T any] interface {
	*T
	proto.Message
}

func once[Req, Res any, PReq keyedRequest[Req], PRes message[Res]](
	ctx context.Context,
	h *Handler,
	procedure string,
	req *connect.Request[Req],
	run func(*Handler, context.Context, *connect.Request[Req]) (*connect.Response[Res], error),
) (*connect.Response[Res], error) {
	msg := PReq(req.Msg)
	key := msg.GetIdempotencyKey()
	if key == "" {
		return run(h, ctx, req)
	}
	if err := checkText("idempotency_key", key, maxIdempotencyKeyRunes); err != nil {
		return nil, err
	}
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	encoded, err := proto.MarshalOptions{Deterministic: true}.Marshal(msg)
	if err != nil {
		return nil, h.internal(ctx, err, "hash command")
	}
	sum := sha256.Sum256(encoded)
	requestHash := hex.EncodeToString(sum[:])

	var res *connect.Response[Res]
	err = h.tx.InTx(ctx, func(q db.Querier) error {
		if err := lockCommand(ctx, q, c.family+"\x1f"+c.user+"\x1f"+procedure+"\x1f"+key); err != nil {
			return err
		}
		now := h.now()
		stored, err := q.GetCommandResult(ctx, db.GetCommandResultParams{
			FamilyID: c.familyID, UserID: c.userID, Rpc: procedure, Key: key,
			Now: timestamptz(now),
		})
		switch {
		case err == nil:
			if stored.RequestHash != requestHash {
				return connect.NewError(connect.CodeInvalidArgument,
					errors.New("idempotency key reused with different request"))
			}
			out := PRes(new(Res))
			if err := proto.Unmarshal(stored.Response, out); err != nil {
				return err
			}
			res = connect.NewResponse((*Res)(out))
			return nil
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}

		scoped := *h
		scoped.q = q
		scoped.tx = withoutTx{q}
		res, err = run(&scoped, ctx, req)
		if err != nil {
			return err
		}
		body, err := proto.Marshal(PRes(res.Msg))
		if err != nil {
			return err
		}
		return q.SaveCommandResult(ctx, db.SaveCommandResultParams{
			FamilyID: c.familyID, UserID: c.userID, Rpc: procedure, Key: key,
			RequestHash: requestHash, Response: body,
			CreatedAt: timestamptz(now), ExpiresAt: timestamptz(now.Add(CommandRetention)),
		})
	})
	if err != nil {
		var connectErr *connect.Error
		if errors.As(err, &connectErr) {
			return nil, err
		}
		return nil, h.internal(ctx, err, "run command")
	}
	return res, nil
}

func lockCommand(ctx context.Context, q db.Querier, scope string) error {
	previous, err := q.GetLockTimeout(ctx)
	if err != nil {
		return err
	}
	if err := q.SetLockTimeout(ctx, commandLockTimeout); err != nil {
		return err
	}
	if err := q.LockCommandKey(ctx, scope); err != nil {
		return err
	}
	return q.SetLockTimeout(ctx, previous)
}

func timestamptz(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}

func (h *Handler) PurgeExpiredCommands(ctx context.Context) (int64, error) {
	return h.q.DeleteExpiredCommandResults(ctx, timestamptz(h.now()))
}
