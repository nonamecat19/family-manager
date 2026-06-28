package handler

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/crypto"
	"github.com/nnc/family-manager/services/tasks/internal/gcal"
)

func (h *Handler) GetGoogleConnection(
	ctx context.Context, req *connect.Request[tasksv1.GetGoogleConnectionRequest],
) (*connect.Response[tasksv1.GetGoogleConnectionResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	conn, err := h.q.GetGoogleConnection(ctx, db.GetGoogleConnectionParams{
		FamilyID: c.familyID, UserID: c.userID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return connect.NewResponse(&tasksv1.GetGoogleConnectionResponse{
			Connection: &tasksv1.GoogleConnection{Configured: false, Connected: false},
		}), nil
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get google connection")
	}

	return connect.NewResponse(&tasksv1.GetGoogleConnectionResponse{
		Connection: toProtoGoogleConnection(conn),
	}), nil
}

func (h *Handler) ConnectGoogle(
	ctx context.Context, req *connect.Request[tasksv1.ConnectGoogleRequest],
) (*connect.Response[tasksv1.ConnectGoogleResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	code := req.Msg.GetCode()
	if code == "" {
		return nil, invalid("code is required")
	}

	if h.calendar == nil {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConfigured,
			errors.New("the Google Calendar integration is not configured on server"), nil)
	}

	gcalClient := h.calendar.GoogleClient()
	if gcalClient == nil {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConfigured,
			errors.New("the Google Calendar integration is not configured on server"), nil)
	}

	token, err := gcalClient.Exchange(ctx, code, "", "")
	if err != nil {
		if errors.Is(err, gcal.ErrInsufficientScope) {
			return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleScopeMissing,
				errors.New("the Google authorization did not grant the required Calendar and email access"), nil)
		}
		if errors.Is(err, gcal.ErrMissingRefresh) {
			return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleOfflineAccessMissing,
				errors.New("the Google authorization did not provide a refresh token; reconnect and grant offline access"), nil)
		}
		return nil, h.internal(ctx, errors.New("the Google OAuth exchange failed"), "exchange Google authorization code")
	}

	box := h.calendar.Box()
	if box == nil {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConfigured,
			errors.New("crypto box not configured"), nil)
	}
	sealed, err := box.Seal(token.RefreshToken, crypto.Owner(pgconv.UUIDString(c.familyID), pgconv.UUIDString(c.userID)))
	if err != nil {
		return nil, h.internal(ctx, err, "seal refresh token")
	}

	var conn db.GoogleConnection
	err = h.membershipTx(ctx, c, func(q db.Querier) error {
		var writeErr error
		conn, writeErr = q.UpsertGoogleConnection(ctx, db.UpsertGoogleConnectionParams{
			FamilyID: c.familyID, UserID: c.userID, Email: token.Email, RefreshToken: sealed,
			MembershipGeneration: c.generation,
		})
		return writeErr
	})
	if err != nil {
		return nil, h.internal(ctx, err, "save google connection")
	}

	return connect.NewResponse(&tasksv1.ConnectGoogleResponse{
		Connection: toProtoGoogleConnection(conn),
	}), nil
}

func (h *Handler) DisconnectGoogle(
	ctx context.Context, req *connect.Request[tasksv1.DisconnectGoogleRequest],
) (*connect.Response[tasksv1.DisconnectGoogleResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	conn, err := h.q.GetGoogleConnection(ctx, db.GetGoogleConnectionParams{
		FamilyID: c.familyID, UserID: c.userID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return connect.NewResponse(&tasksv1.DisconnectGoogleResponse{}), nil
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get google connection")
	}

	if h.calendar != nil {
		gcalClient := h.calendar.GoogleClient()
		box := h.calendar.Box()
		if gcalClient != nil && box != nil {
			refresh, err := box.Open(conn.RefreshToken, crypto.Owner(pgconv.UUIDString(c.familyID), pgconv.UUIDString(c.userID)))
			if err == nil {
				access, err := gcalClient.Refresh(ctx, refresh)
				if err == nil {
					_ = gcalClient.Revoke(ctx, access.AccessToken)
				}
			}
		}
	}

	err = h.membershipTx(ctx, c, func(q db.Querier) error {
		if _, err := q.DeleteGoogleConnection(ctx, db.DeleteGoogleConnectionParams{FamilyID: c.familyID, UserID: c.userID, MembershipGeneration: c.generation}); err != nil {
			return err
		}
		return q.DeleteCalendarLinksForUser(ctx, db.DeleteCalendarLinksForUserParams{FamilyID: c.familyID, UserID: c.userID, MembershipGeneration: c.generation})
	})
	if err != nil {
		return nil, h.internal(ctx, err, "delete calendar links")
	}

	return connect.NewResponse(&tasksv1.DisconnectGoogleResponse{}), nil
}

func (h *Handler) ListGoogleCalendars(
	ctx context.Context, req *connect.Request[tasksv1.ListGoogleCalendarsRequest],
) (*connect.Response[tasksv1.ListGoogleCalendarsResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	conn, err := h.q.GetGoogleConnection(ctx, db.GetGoogleConnectionParams{
		FamilyID: c.familyID, UserID: c.userID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConnected,
			errors.New("the Google account is not connected"), nil)
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get google connection")
	}

	calendars, err := h.googleCalendars(ctx, c, conn)
	if err != nil {
		return nil, err
	}

	pbCalendars := make([]*tasksv1.GoogleCalendar, 0, len(calendars))
	for _, cal := range calendars {
		pbCalendars = append(pbCalendars, &tasksv1.GoogleCalendar{
			Id:      cal.ID,
			Name:    cal.Name,
			Primary: cal.Primary,
		})
	}

	return connect.NewResponse(&tasksv1.ListGoogleCalendarsResponse{Calendars: pbCalendars}), nil
}

func (h *Handler) SetGoogleCalendar(
	ctx context.Context, req *connect.Request[tasksv1.SetGoogleCalendarRequest],
) (*connect.Response[tasksv1.SetGoogleCalendarResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	calendarID := req.Msg.GetCalendarId()
	if calendarID == "" {
		return nil, invalid("calendar_id is required")
	}

	conn, err := h.q.GetGoogleConnection(ctx, db.GetGoogleConnectionParams{
		FamilyID: c.familyID, UserID: c.userID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConnected,
			errors.New("the Google account is not connected"), nil)
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get google connection")
	}
	calendars, err := h.googleCalendars(ctx, c, conn)
	if err != nil {
		return nil, err
	}
	calendarName := ""
	foundCalendar := false
	for _, calendar := range calendars {
		if calendar.ID == calendarID {
			calendarName = calendar.Name
			foundCalendar = true
			break
		}
	}
	if !foundCalendar {
		return nil, notFound("Google calendar")
	}

	if h.calendar != nil {
		if err := h.calendar.SwitchCalendar(ctx, c.familyID, c.userID); err != nil {
			return nil, h.internal(ctx, errors.New("calendar switch failed"), "switch Google calendar")
		}
	}

	var updated db.GoogleConnection
	err = h.membershipTx(ctx, c, func(q db.Querier) error {
		var writeErr error
		updated, writeErr = q.SetGoogleCalendar(ctx, db.SetGoogleCalendarParams{FamilyID: c.familyID, UserID: c.userID, CalendarID: calendarID, CalendarName: calendarName, MembershipGeneration: c.generation})
		return writeErr
	})
	if err != nil {
		return nil, h.internal(ctx, err, "set google calendar")
	}

	return connect.NewResponse(&tasksv1.SetGoogleCalendarResponse{
		Connection: toProtoGoogleConnection(updated),
	}), nil
}

func (h *Handler) googleCalendars(ctx context.Context, c caller, conn db.GoogleConnection) ([]gcal.Calendar, error) {
	if h.calendar == nil {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConfigured,
			errors.New("the Google Calendar integration is not configured on server"), nil)
	}
	client := h.calendar.GoogleClient()
	box := h.calendar.Box()
	if client == nil || box == nil {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConfigured,
			errors.New("the Google Calendar integration is not configured on server"), nil)
	}
	refresh, err := box.Open(conn.RefreshToken, crypto.Owner(pgconv.UUIDString(c.familyID), pgconv.UUIDString(c.userID)))
	if err != nil {
		return nil, h.internal(ctx, errors.New("stored refresh token could not be opened"), "open refresh token")
	}
	token, err := client.Refresh(ctx, refresh)
	if err != nil {
		if errors.Is(err, gcal.ErrUnauthorized) || errors.Is(err, gcal.ErrInsufficientScope) || errors.Is(err, gcal.ErrMissingRefresh) {
			return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonGoogleReauthorizationRequired,
				errors.New("the Google authorization is no longer valid; reconnect the account"), nil)
		}
		return nil, h.internal(ctx, errors.New("the Google token refresh failed"), "refresh Google authorization")
	}
	calendars, err := client.ListCalendars(ctx, token.AccessToken)
	if err != nil {
		return nil, h.internal(ctx, errors.New("the Google calendar listing failed"), "list Google calendars")
	}
	return calendars, nil
}

func toProtoGoogleConnection(conn db.GoogleConnection) *tasksv1.GoogleConnection {
	return &tasksv1.GoogleConnection{
		Configured:   true,
		Connected:    conn.CalendarID != "",
		ClientId:     "",
		Email:        conn.Email,
		CalendarId:   conn.CalendarID,
		CalendarName: conn.CalendarName,
		LastSyncedAt: timestamppb.New(conn.LastSyncedAt.Time),
		LastError:    conn.LastError,
	}
}
