package handler

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
)

const (
	maxSourceIDRunes = 200
	maxTasksByID     = 200
)

type taskSource struct {
	noteID  string
	blockID string
}

func (s taskSource) given() bool { return s.noteID != "" }

func sourceOf(msg *tasksv1.CreateTaskRequest) (taskSource, error) {
	source := taskSource{noteID: msg.GetSourceNoteId(), blockID: msg.GetSourceBlockId()}
	if (source.noteID == "") != (source.blockID == "") {
		return taskSource{}, invalid("source_note_id and source_block_id go together")
	}
	if err := checkText("source_note_id", source.noteID, maxSourceIDRunes); err != nil {
		return taskSource{}, err
	}
	if err := checkText("source_block_id", source.blockID, maxSourceIDRunes); err != nil {
		return taskSource{}, err
	}
	return source, nil
}

func insertTask(ctx context.Context, q db.Querier, arg db.CreateTaskParams, source taskSource) (db.Task, bool, error) {
	if !source.given() {
		task, err := q.CreateTask(ctx, arg)
		return task, false, err
	}
	task, err := q.CreateTaskFromNote(ctx, db.CreateTaskFromNoteParams{
		FamilyID:        arg.FamilyID,
		Title:           arg.Title,
		Notes:           arg.Notes,
		Priority:        arg.Priority,
		DueOn:           arg.DueOn,
		DueTime:         arg.DueTime,
		DueAt:           arg.DueAt,
		CreatedByUserID: arg.CreatedByUserID,
		SourceNoteID:    &source.noteID,
		SourceBlockID:   &source.blockID,
		Difficulty:      arg.Difficulty,
	})
	if !errors.Is(err, pgx.ErrNoRows) {
		return task, false, err
	}
	task, err = q.GetTaskBySource(ctx, db.GetTaskBySourceParams{
		FamilyID:        arg.FamilyID,
		CreatedByUserID: arg.CreatedByUserID,
		SourceNoteID:    &source.noteID,
		SourceBlockID:   &source.blockID,
	})
	return task, true, err
}

func withSource(task *tasksv1.Task, row db.Task, c caller) *tasksv1.Task {
	if row.CreatedByUserID == c.userID && row.SourceNoteID != nil && row.SourceBlockID != nil {
		task.SourceNoteId = *row.SourceNoteID
		task.SourceBlockId = *row.SourceBlockID
	}
	return task
}

func (h *Handler) GetTasks(
	ctx context.Context, req *connect.Request[tasksv1.GetTasksRequest],
) (*connect.Response[tasksv1.GetTasksResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}
	if len(req.Msg.GetTaskIds()) > maxTasksByID {
		return nil, invalid("task_ids holds at most %d ids", maxTasksByID)
	}
	ids, err := uuidList("task_ids", req.Msg.GetTaskIds())
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return connect.NewResponse(&tasksv1.GetTasksResponse{}), nil
	}

	rows, err := h.q.GetTasksByIDs(ctx, db.GetTasksByIDsParams{FamilyID: c.familyID, Ids: ids})
	if err != nil {
		return nil, h.internal(ctx, err, "get tasks by id")
	}
	assignees, err := assigneesOf(ctx, h.q, c, taskIDs(rows))
	if err != nil {
		return nil, h.internal(ctx, err, "list assignees")
	}

	now, loc := h.now(), h.familyLoc(ctx, c)
	tasks := make([]*tasksv1.Task, 0, len(rows))
	for _, row := range rows {
		tasks = append(tasks, withSource(toProtoTask(row, assignees[id(row.ID)], now, loc), row, c))
	}
	return connect.NewResponse(&tasksv1.GetTasksResponse{Tasks: tasks}), nil
}
