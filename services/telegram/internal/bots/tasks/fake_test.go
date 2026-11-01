package tasks

import (
	"context"
	"sync"

	"connectrpc.com/connect"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
)

type fakeTasks struct {
	mu               sync.Mutex
	tasks            map[string]*tasksv1.Task
	reminders        []*tasksv1.Reminder
	nextID           int
	listErr          error
	getErr           error
	createErr        error
	completeErr      error
	ackedReminderIDs []string
	snoozeRequests   []*tasksv1.SnoozeReminderRequest
	reminderAuth     []string
}

func newFakeTasks() *fakeTasks {
	return &fakeTasks{
		tasks:  make(map[string]*tasksv1.Task),
		nextID: 1,
	}
}

func (f *fakeTasks) ListTasks(ctx context.Context, req *connect.Request[tasksv1.ListTasksRequest]) (*connect.Response[tasksv1.ListTasksResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.listErr != nil {
		return nil, f.listErr
	}

	var tasks []*tasksv1.Task
	for _, t := range f.tasks {
		switch req.Msg.Filter {
		case tasksv1.TaskFilter_TASK_FILTER_OPEN:
			if t.Status == tasksv1.TaskStatus_TASK_STATUS_OPEN {
				tasks = append(tasks, t)
			}
		case tasksv1.TaskFilter_TASK_FILTER_MINE:
			tasks = append(tasks, t)
		case tasksv1.TaskFilter_TASK_FILTER_DONE:
			if t.Status == tasksv1.TaskStatus_TASK_STATUS_DONE {
				tasks = append(tasks, t)
			}
		case tasksv1.TaskFilter_TASK_FILTER_ALL:
			tasks = append(tasks, t)
		default:
			tasks = append(tasks, t)
		}
	}

	return connect.NewResponse(&tasksv1.ListTasksResponse{Tasks: tasks}), nil
}

func (f *fakeTasks) GetTasks(context.Context, *connect.Request[tasksv1.GetTasksRequest]) (*connect.Response[tasksv1.GetTasksResponse], error) {
	return nil, connect.NewError(connect.CodeUnimplemented, nil)
}

func (f *fakeTasks) GetTask(ctx context.Context, req *connect.Request[tasksv1.GetTaskRequest]) (*connect.Response[tasksv1.GetTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.getErr != nil {
		return nil, f.getErr
	}

	t, ok := f.tasks[req.Msg.TaskId]
	if !ok {
		return nil, connect.NewError(connect.CodeNotFound, nil)
	}
	return connect.NewResponse(&tasksv1.GetTaskResponse{Task: t}), nil
}

func (f *fakeTasks) CreateTask(ctx context.Context, req *connect.Request[tasksv1.CreateTaskRequest]) (*connect.Response[tasksv1.CreateTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.createErr != nil {
		return nil, f.createErr
	}

	id := f.nextID
	f.nextID++
	taskID := string(rune('a'+(id%26))) + string(rune(id))

	task := &tasksv1.Task{
		Id:              taskID,
		Title:           req.Msg.Title,
		Notes:           req.Msg.Notes,
		Priority:        req.Msg.Priority,
		Status:          tasksv1.TaskStatus_TASK_STATUS_OPEN,
		DueOn:           req.Msg.DueOn,
		DueTime:         req.Msg.DueTime,
		AssigneeUserIds: req.Msg.AssigneeUserIds,
		CreatedAt:       nil,
		UpdatedAt:       nil,
	}
	f.tasks[taskID] = task

	return connect.NewResponse(&tasksv1.CreateTaskResponse{Task: task}), nil
}

func (f *fakeTasks) UpdateTask(ctx context.Context, req *connect.Request[tasksv1.UpdateTaskRequest]) (*connect.Response[tasksv1.UpdateTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	t, ok := f.tasks[req.Msg.TaskId]
	if !ok {
		return nil, connect.NewError(connect.CodeNotFound, nil)
	}

	if req.Msg.Title != nil {
		t.Title = *req.Msg.Title
	}
	if req.Msg.Notes != nil {
		t.Notes = *req.Msg.Notes
	}
	if req.Msg.Priority != nil {
		t.Priority = *req.Msg.Priority
	}
	if req.Msg.DueOn != nil {
		t.DueOn = *req.Msg.DueOn
	}
	if req.Msg.DueTime != nil {
		t.DueTime = *req.Msg.DueTime
	}

	return connect.NewResponse(&tasksv1.UpdateTaskResponse{Task: t}), nil
}

func (f *fakeTasks) CompleteTask(ctx context.Context, req *connect.Request[tasksv1.CompleteTaskRequest]) (*connect.Response[tasksv1.CompleteTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.completeErr != nil {
		return nil, f.completeErr
	}

	t, ok := f.tasks[req.Msg.TaskId]
	if !ok {
		return nil, connect.NewError(connect.CodeNotFound, nil)
	}

	if t.Status == tasksv1.TaskStatus_TASK_STATUS_DONE {
		return nil, connect.NewError(connect.CodeFailedPrecondition, nil)
	}

	t.Status = tasksv1.TaskStatus_TASK_STATUS_DONE
	return connect.NewResponse(&tasksv1.CompleteTaskResponse{Task: t}), nil
}

func (f *fakeTasks) ReopenTask(ctx context.Context, req *connect.Request[tasksv1.ReopenTaskRequest]) (*connect.Response[tasksv1.ReopenTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	t, ok := f.tasks[req.Msg.TaskId]
	if !ok {
		return nil, connect.NewError(connect.CodeNotFound, nil)
	}

	t.Status = tasksv1.TaskStatus_TASK_STATUS_OPEN
	return connect.NewResponse(&tasksv1.ReopenTaskResponse{Task: t}), nil
}

func (f *fakeTasks) DeleteTask(ctx context.Context, req *connect.Request[tasksv1.DeleteTaskRequest]) (*connect.Response[tasksv1.DeleteTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	delete(f.tasks, req.Msg.TaskId)
	return connect.NewResponse(&tasksv1.DeleteTaskResponse{}), nil
}

func (f *fakeTasks) ListBirthdays(ctx context.Context, req *connect.Request[tasksv1.ListBirthdaysRequest]) (*connect.Response[tasksv1.ListBirthdaysResponse], error) {
	return connect.NewResponse(&tasksv1.ListBirthdaysResponse{}), nil
}

func (f *fakeTasks) CreateBirthday(ctx context.Context, req *connect.Request[tasksv1.CreateBirthdayRequest]) (*connect.Response[tasksv1.CreateBirthdayResponse], error) {
	return connect.NewResponse(&tasksv1.CreateBirthdayResponse{}), nil
}

func (f *fakeTasks) UpdateBirthday(ctx context.Context, req *connect.Request[tasksv1.UpdateBirthdayRequest]) (*connect.Response[tasksv1.UpdateBirthdayResponse], error) {
	return connect.NewResponse(&tasksv1.UpdateBirthdayResponse{}), nil
}

func (f *fakeTasks) DeleteBirthday(ctx context.Context, req *connect.Request[tasksv1.DeleteBirthdayRequest]) (*connect.Response[tasksv1.DeleteBirthdayResponse], error) {
	return connect.NewResponse(&tasksv1.DeleteBirthdayResponse{}), nil
}

func (f *fakeTasks) GetFamilySettings(ctx context.Context, req *connect.Request[tasksv1.GetFamilySettingsRequest]) (*connect.Response[tasksv1.GetFamilySettingsResponse], error) {
	return connect.NewResponse(&tasksv1.GetFamilySettingsResponse{}), nil
}

func (f *fakeTasks) SetFamilySettings(ctx context.Context, req *connect.Request[tasksv1.SetFamilySettingsRequest]) (*connect.Response[tasksv1.SetFamilySettingsResponse], error) {
	return connect.NewResponse(&tasksv1.SetFamilySettingsResponse{}), nil
}

func (f *fakeTasks) GetGoogleConnection(ctx context.Context, req *connect.Request[tasksv1.GetGoogleConnectionRequest]) (*connect.Response[tasksv1.GetGoogleConnectionResponse], error) {
	return connect.NewResponse(&tasksv1.GetGoogleConnectionResponse{}), nil
}

func (f *fakeTasks) ConnectGoogle(ctx context.Context, req *connect.Request[tasksv1.ConnectGoogleRequest]) (*connect.Response[tasksv1.ConnectGoogleResponse], error) {
	return connect.NewResponse(&tasksv1.ConnectGoogleResponse{}), nil
}

func (f *fakeTasks) DisconnectGoogle(ctx context.Context, req *connect.Request[tasksv1.DisconnectGoogleRequest]) (*connect.Response[tasksv1.DisconnectGoogleResponse], error) {
	return connect.NewResponse(&tasksv1.DisconnectGoogleResponse{}), nil
}

func (f *fakeTasks) ListGoogleCalendars(ctx context.Context, req *connect.Request[tasksv1.ListGoogleCalendarsRequest]) (*connect.Response[tasksv1.ListGoogleCalendarsResponse], error) {
	return connect.NewResponse(&tasksv1.ListGoogleCalendarsResponse{}), nil
}

func (f *fakeTasks) SetGoogleCalendar(ctx context.Context, req *connect.Request[tasksv1.SetGoogleCalendarRequest]) (*connect.Response[tasksv1.SetGoogleCalendarResponse], error) {
	return connect.NewResponse(&tasksv1.SetGoogleCalendarResponse{}), nil
}

func (f *fakeTasks) ListMyDueReminders(ctx context.Context, req *connect.Request[tasksv1.ListMyDueRemindersRequest]) (*connect.Response[tasksv1.ListMyDueRemindersResponse], error) {
	return connect.NewResponse(&tasksv1.ListMyDueRemindersResponse{Reminders: f.reminders}), nil
}

func (f *fakeTasks) AckReminder(ctx context.Context, req *connect.Request[tasksv1.AckReminderRequest]) (*connect.Response[tasksv1.AckReminderResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ackedReminderIDs = append(f.ackedReminderIDs, req.Msg.GetReminderId())
	f.reminderAuth = append(f.reminderAuth, req.Header().Get("Authorization"))
	return connect.NewResponse(&tasksv1.AckReminderResponse{}), nil
}

func (f *fakeTasks) SnoozeReminder(ctx context.Context, req *connect.Request[tasksv1.SnoozeReminderRequest]) (*connect.Response[tasksv1.SnoozeReminderResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.snoozeRequests = append(f.snoozeRequests, req.Msg)
	f.reminderAuth = append(f.reminderAuth, req.Header().Get("Authorization"))
	return connect.NewResponse(&tasksv1.SnoozeReminderResponse{}), nil
}

func (f *fakeTasks) GetDigest(ctx context.Context, req *connect.Request[tasksv1.GetDigestRequest]) (*connect.Response[tasksv1.GetDigestResponse], error) {
	return connect.NewResponse(&tasksv1.GetDigestResponse{}), nil
}

func (f *fakeTasks) MarkDigestSent(ctx context.Context, req *connect.Request[tasksv1.MarkDigestSentRequest]) (*connect.Response[tasksv1.MarkDigestSentResponse], error) {
	return connect.NewResponse(&tasksv1.MarkDigestSentResponse{}), nil
}

var _ tasksv1connect.TasksServiceClient = (*fakeTasks)(nil)
