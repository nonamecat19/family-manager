package handler

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
)

func TestBlankTaskTitleIsRefused(t *testing.T) {
	h, store, _ := newTestHandler(t)
	task := seedTask(store, "Original", sergiy)

	for _, title := range []string{"", " ", " \t\n "} {
		_, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{Title: title}))
		wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonTitleRequired)

		_, err = h.UpdateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.UpdateTaskRequest{
			TaskId: id(task.ID), Title: &title,
		}))
		wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonTitleRequired)
	}
	if got := store.tasks[id(task.ID)].Title; got != "Original" {
		t.Errorf("title = %q, want it unchanged", got)
	}
}
