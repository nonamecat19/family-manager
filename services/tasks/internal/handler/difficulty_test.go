package handler

import (
	"testing"

	"connectrpc.com/connect"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
)

func TestTaskDifficultyCreateChangeClear(t *testing.T) {
	h, store, _ := newTestHandler(t)

	created, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{
		Title: "Paint the fence", Difficulty: tasksv1.Difficulty_DIFFICULTY_HARD,
	}))
	if err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	task := created.Msg.Task
	if task.Difficulty != tasksv1.Difficulty_DIFFICULTY_HARD {
		t.Fatalf("created difficulty = %v, want HARD", task.Difficulty)
	}
	if stored := store.tasks[task.Id].Difficulty; stored == nil || *stored != "hard" {
		t.Fatalf("stored difficulty = %v, want hard", stored)
	}

	changed, err := h.UpdateTask(ctxOf(olena), connect.NewRequest(&tasksv1.UpdateTaskRequest{
		TaskId: task.Id, Difficulty: new(tasksv1.Difficulty_DIFFICULTY_EASY),
	}))
	if err != nil {
		t.Fatalf("UpdateTask change: %v", err)
	}
	if changed.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_EASY {
		t.Fatalf("changed difficulty = %v, want EASY", changed.Msg.Task.Difficulty)
	}

	got, err := h.GetTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.GetTaskRequest{TaskId: task.Id}))
	if err != nil {
		t.Fatalf("GetTask: %v", err)
	}
	if got.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_EASY {
		t.Fatalf("GetTask difficulty = %v, want EASY", got.Msg.Task.Difficulty)
	}

	cleared, err := h.UpdateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.UpdateTaskRequest{
		TaskId: task.Id, Difficulty: new(tasksv1.Difficulty_DIFFICULTY_UNSPECIFIED),
	}))
	if err != nil {
		t.Fatalf("UpdateTask clear: %v", err)
	}
	if cleared.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_UNSPECIFIED {
		t.Fatalf("cleared difficulty = %v, want UNSPECIFIED", cleared.Msg.Task.Difficulty)
	}
	if stored := store.tasks[task.Id].Difficulty; stored != nil {
		t.Fatalf("stored difficulty after clear = %q, want none", *stored)
	}
}

func TestTaskDifficultyDefaultsToNone(t *testing.T) {
	h, store, _ := newTestHandler(t)
	seeded := seedTask(store, "Old task", sergiy)

	created, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{Title: "Plain"}))
	if err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	if created.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_UNSPECIFIED {
		t.Fatalf("difficulty = %v, want UNSPECIFIED", created.Msg.Task.Difficulty)
	}
	if store.tasks[created.Msg.Task.Id].Difficulty != nil {
		t.Fatal("a task created without difficulty stored one")
	}

	list, err := h.ListTasks(ctxOf(sergiy), connect.NewRequest(&tasksv1.ListTasksRequest{
		Filter: tasksv1.TaskFilter_TASK_FILTER_OPEN,
	}))
	if err != nil {
		t.Fatalf("ListTasks: %v", err)
	}
	for _, task := range list.Msg.Tasks {
		if task.Difficulty != tasksv1.Difficulty_DIFFICULTY_UNSPECIFIED {
			t.Errorf("task %s difficulty = %v, want UNSPECIFIED", task.Title, task.Difficulty)
		}
	}
	if len(list.Msg.Tasks) != 2 || store.tasks[id(seeded.ID)].Difficulty != nil {
		t.Fatalf("listed %d tasks", len(list.Msg.Tasks))
	}
}

func TestTaskDifficultyUpdateWithoutFieldKeepsIt(t *testing.T) {
	h, _, _ := newTestHandler(t)

	created, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{
		Title: "Tax return", Difficulty: tasksv1.Difficulty_DIFFICULTY_MEDIUM,
	}))
	if err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	updated, err := h.UpdateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.UpdateTaskRequest{
		TaskId: created.Msg.Task.Id, Title: new("Tax return 2026"),
		Priority: new(tasksv1.Priority_PRIORITY_URGENT),
	}))
	if err != nil {
		t.Fatalf("UpdateTask: %v", err)
	}
	if updated.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_MEDIUM {
		t.Fatalf("difficulty = %v, want MEDIUM kept", updated.Msg.Task.Difficulty)
	}

	done, err := h.CompleteTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CompleteTaskRequest{
		TaskId: created.Msg.Task.Id,
	}))
	if err != nil {
		t.Fatalf("CompleteTask: %v", err)
	}
	if done.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_MEDIUM {
		t.Fatalf("completed difficulty = %v, want MEDIUM", done.Msg.Task.Difficulty)
	}
}

func TestTaskDifficultyRejectsUnknownValue(t *testing.T) {
	h, store, _ := newTestHandler(t)
	unknown := tasksv1.Difficulty(7)

	_, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{
		Title: "Odd", Difficulty: unknown,
	}))
	if got := codeOf(t, err); got != connect.CodeInvalidArgument {
		t.Fatalf("create with unknown difficulty: code = %v, want InvalidArgument", got)
	}
	if len(store.tasks) != 0 {
		t.Fatalf("stored %d tasks after a refused create", len(store.tasks))
	}

	task := seedTask(store, "Seeded", sergiy)
	_, err = h.UpdateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.UpdateTaskRequest{
		TaskId: id(task.ID), Difficulty: &unknown,
	}))
	if got := codeOf(t, err); got != connect.CodeInvalidArgument {
		t.Fatalf("update with unknown difficulty: code = %v, want InvalidArgument", got)
	}
	if store.tasks[id(task.ID)].Difficulty != nil {
		t.Fatal("a refused update changed the difficulty")
	}
}

func TestTaskDifficultyFromNote(t *testing.T) {
	h, _, _ := newTestHandler(t)

	created, err := h.CreateTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CreateTaskRequest{
		Title: "Buy milk", SourceNoteId: "42", SourceBlockId: "b1",
		Difficulty: tasksv1.Difficulty_DIFFICULTY_EASY,
	}))
	if err != nil {
		t.Fatalf("CreateTask from note: %v", err)
	}
	if created.Msg.Task.Difficulty != tasksv1.Difficulty_DIFFICULTY_EASY {
		t.Fatalf("difficulty = %v, want EASY", created.Msg.Task.Difficulty)
	}
}

func TestDifficultyRoundTrip(t *testing.T) {
	for _, d := range []tasksv1.Difficulty{
		tasksv1.Difficulty_DIFFICULTY_UNSPECIFIED,
		tasksv1.Difficulty_DIFFICULTY_EASY,
		tasksv1.Difficulty_DIFFICULTY_MEDIUM,
		tasksv1.Difficulty_DIFFICULTY_HARD,
	} {
		stored, err := protoDifficulty(d)
		if err != nil {
			t.Fatalf("%v: %v", d, err)
		}
		if got := protoDifficultyFromString(stored); got != d {
			t.Errorf("round trip %v = %v", d, got)
		}
	}
	if got := protoDifficultyFromString(new("legendary")); got != tasksv1.Difficulty_DIFFICULTY_UNSPECIFIED {
		t.Errorf("unknown stored value = %v, want UNSPECIFIED", got)
	}
}
