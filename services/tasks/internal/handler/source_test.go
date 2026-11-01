package handler

import (
	"testing"

	"connectrpc.com/connect"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
)

func fromNote(title string) *connect.Request[tasksv1.CreateTaskRequest] {
	return connect.NewRequest(&tasksv1.CreateTaskRequest{
		Title: title, SourceNoteId: "42", SourceBlockId: "b1",
	})
}

func TestCreateTaskFromNoteIsIdempotentPerCreator(t *testing.T) {
	h, store, _ := newTestHandler(t)

	first, err := h.CreateTask(ctxOf(sergiy), fromNote("milk"))
	if err != nil {
		t.Fatal(err)
	}
	again, err := h.CreateTask(ctxOf(sergiy), fromNote("milk, retried"))
	if err != nil {
		t.Fatal(err)
	}
	if first.Msg.GetAlreadyExisted() || !again.Msg.GetAlreadyExisted() {
		t.Fatalf("already_existed = %v then %v", first.Msg.GetAlreadyExisted(), again.Msg.GetAlreadyExisted())
	}
	if again.Msg.GetTask().GetId() != first.Msg.GetTask().GetId() || again.Msg.GetTask().GetTitle() != "milk" {
		t.Fatalf("retry returned %v", again.Msg.GetTask())
	}
	if got := again.Msg.GetTask().GetAssigneeUserIds(); len(got) != 1 || got[0] != sergiy {
		t.Fatalf("assignees after retry = %v", got)
	}

	other, err := h.CreateTask(ctxOf(olena), fromNote("probe"))
	if err != nil {
		t.Fatal(err)
	}
	if other.Msg.GetAlreadyExisted() || other.Msg.GetTask().GetId() == first.Msg.GetTask().GetId() {
		t.Fatal("another member reached the task through guessed source ids")
	}
	if len(store.tasks) != 2 {
		t.Fatalf("tasks = %d, want 2", len(store.tasks))
	}

	if _, err := h.DeleteTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.DeleteTaskRequest{
		TaskId: first.Msg.GetTask().GetId(),
	})); err != nil {
		t.Fatal(err)
	}
	fresh, err := h.CreateTask(ctxOf(sergiy), fromNote("milk"))
	if err != nil {
		t.Fatal(err)
	}
	if fresh.Msg.GetAlreadyExisted() {
		t.Fatal("a deleted task was returned")
	}
}

func TestSourceIsShownOnlyToTheCreator(t *testing.T) {
	h, _, _ := newTestHandler(t)
	created, err := h.CreateTask(ctxOf(sergiy), fromNote("milk"))
	if err != nil {
		t.Fatal(err)
	}
	taskID := created.Msg.GetTask().GetId()

	for user, want := range map[string]string{sergiy: "42", olena: ""} {
		one, err := h.GetTask(ctxOf(user), connect.NewRequest(&tasksv1.GetTaskRequest{TaskId: taskID}))
		if err != nil {
			t.Fatal(err)
		}
		many, err := h.GetTasks(ctxOf(user), connect.NewRequest(&tasksv1.GetTasksRequest{TaskIds: []string{taskID}}))
		if err != nil {
			t.Fatal(err)
		}
		if len(many.Msg.GetTasks()) != 1 {
			t.Fatalf("tasks = %d", len(many.Msg.GetTasks()))
		}
		for _, task := range []*tasksv1.Task{one.Msg.GetTask(), many.Msg.GetTasks()[0]} {
			if task.GetSourceNoteId() != want || (task.GetSourceBlockId() != "") != (want != "") {
				t.Errorf("%s sees source %q/%q", user, task.GetSourceNoteId(), task.GetSourceBlockId())
			}
		}
	}

	list, err := h.ListTasks(ctxOf(olena), connect.NewRequest(&tasksv1.ListTasksRequest{
		Filter: tasksv1.TaskFilter_TASK_FILTER_ALL,
	}))
	if err != nil {
		t.Fatal(err)
	}
	if got := list.Msg.GetTasks()[0].GetSourceNoteId(); got != "" {
		t.Errorf("list shows source %q", got)
	}
}

func TestGetTasksSkipsWhatTheFamilyDoesNotHave(t *testing.T) {
	h, store, _ := newTestHandler(t)
	ours := seedTask(store, "ours")
	gone := store.newUUID()

	got, err := h.GetTasks(ctxOf(olena), connect.NewRequest(&tasksv1.GetTasksRequest{
		TaskIds: []string{id(ours.ID), id(gone), id(ours.ID)},
	}))
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Msg.GetTasks()) != 1 || got.Msg.GetTasks()[0].GetId() != id(ours.ID) {
		t.Fatalf("tasks = %v", got.Msg.GetTasks())
	}

	foreign, err := h.GetTasks(withClaims(t.Context(), olena, otherFam), connect.NewRequest(&tasksv1.GetTasksRequest{
		TaskIds: []string{id(ours.ID)},
	}))
	if err != nil {
		t.Fatal(err)
	}
	if len(foreign.Msg.GetTasks()) != 0 {
		t.Fatal("another family read the task")
	}

	_, err = h.GetTasks(ctxOf(olena), connect.NewRequest(&tasksv1.GetTasksRequest{
		TaskIds: make([]string, maxTasksByID+1),
	}))
	if codeOf(t, err) != connect.CodeInvalidArgument {
		t.Fatalf("err = %v", err)
	}
}

func TestCreateTaskNeedsBothSourceIDs(t *testing.T) {
	h, _, _ := newTestHandler(t)
	_, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{Title: "x", SourceNoteId: "42"}))
	if codeOf(t, err) != connect.CodeInvalidArgument {
		t.Fatalf("err = %v", err)
	}
}
