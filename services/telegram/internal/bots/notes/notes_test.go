package notes

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
	"github.com/nnc/family-manager/services/telegram/internal/tgemu"
)

const (
	ann   = int64(42)
	bob   = int64(43)
	guest = int64(99)
	token = "1001:notes"
)

var jpeg = append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, bytes.Repeat([]byte{1}, 600)...)

type fakeNotes struct {
	notesv1connect.UnimplementedNotesServiceHandler

	mu        sync.Mutex
	notes     []*notesv1.Note
	clientIDs map[string]string
	created   []*notesv1.CreateNoteRequest
	uploads   int
	uploadErr error
	failOnce  bool
	onUpload  func()
	opsErr    error
	ops       []*notesv1.NoteOp
}

func (f *fakeNotes) find(id, auth string) (*notesv1.Note, error) {
	for _, n := range f.notes {
		if n.GetId() == id && auth == "Bearer "+n.GetOwnerUserId() && n.GetDeletedAt() == nil {
			return n, nil
		}
	}
	return nil, connect.NewError(connect.CodeNotFound, errors.New("that note does not exist"))
}

func (f *fakeNotes) CreateNote(
	_ context.Context, req *connect.Request[notesv1.CreateNoteRequest],
) (*connect.Response[notesv1.CreateNoteResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.created = append(f.created, req.Msg)
	if id, ok := f.clientIDs[req.Msg.GetClientId()]; ok && req.Msg.GetClientId() != "" {
		for _, n := range f.notes {
			if n.GetId() == id {
				return connect.NewResponse(&notesv1.CreateNoteResponse{Note: n}), nil
			}
		}
	}
	note := &notesv1.Note{
		Id:          fmt.Sprint(len(f.notes) + 1),
		OwnerUserId: strings.TrimPrefix(req.Header().Get("Authorization"), "Bearer "),
		NotebookId:  req.Msg.GetNotebookId(),
		Title:       req.Msg.GetTitle(),
		Blocks:      req.Msg.GetBlocks(),
		CanEdit:     true,
	}
	for i, b := range note.Blocks {
		b.Id = fmt.Sprintf("b%d", i)
	}
	f.notes = append(f.notes, note)
	f.clientIDs[req.Msg.GetClientId()] = note.GetId()
	return connect.NewResponse(&notesv1.CreateNoteResponse{Note: note}), nil
}

func (f *fakeNotes) GetNote(
	_ context.Context, req *connect.Request[notesv1.GetNoteRequest],
) (*connect.Response[notesv1.GetNoteResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	n, err := f.find(req.Msg.GetNoteId(), req.Header().Get("Authorization"))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&notesv1.GetNoteResponse{Note: n}), nil
}

func (f *fakeNotes) UploadNoteImage(
	_ context.Context, req *connect.Request[notesv1.UploadNoteImageRequest],
) (*connect.Response[notesv1.UploadNoteImageResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.onUpload != nil {
		f.onUpload()
		return nil, connect.NewError(connect.CodeCanceled, errors.New("stopped"))
	}
	if f.failOnce {
		f.failOnce = false
		return nil, connect.NewError(connect.CodeUnavailable, errors.New("restarting"))
	}
	if f.uploadErr != nil {
		return nil, f.uploadErr
	}
	if _, err := f.find(req.Msg.GetNoteId(), req.Header().Get("Authorization")); err != nil {
		return nil, err
	}
	f.uploads++
	return connect.NewResponse(&notesv1.UploadNoteImageResponse{ImageUrl: fmt.Sprintf("attachment:%d", f.uploads)}), nil
}

func (f *fakeNotes) ApplyNoteOps(
	_ context.Context, req *connect.Request[notesv1.ApplyNoteOpsRequest],
) (*connect.Response[notesv1.ApplyNoteOpsResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	n, err := f.find(req.Msg.GetNoteId(), req.Header().Get("Authorization"))
	if err != nil {
		return nil, err
	}
	if !n.GetCanEdit() {
		return nil, connect.NewError(connect.CodePermissionDenied, errors.New("read only"))
	}
	if f.opsErr != nil {
		return nil, f.opsErr
	}
	for _, op := range req.Msg.GetOps() {
		f.ops = append(f.ops, op)
		if insert := op.GetInsertBlock(); insert != nil {
			insert.Block.Id = op.GetOpId()
			at := slices.IndexFunc(n.Blocks, func(b *notesv1.Block) bool { return b.GetId() == insert.GetAfterBlockId() })
			n.Blocks = slices.Insert(n.Blocks, at+1, insert.GetBlock())
		}
		if set := op.GetSetChecked(); set != nil {
			for _, b := range n.Blocks {
				if b.GetId() == set.GetBlockId() {
					b.Checked = set.GetChecked()
				}
			}
		}
	}
	return connect.NewResponse(&notesv1.ApplyNoteOpsResponse{Note: n}), nil
}

func (f *fakeNotes) DeleteNote(
	_ context.Context, req *connect.Request[notesv1.DeleteNoteRequest],
) (*connect.Response[notesv1.DeleteNoteResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	n, err := f.find(req.Msg.GetNoteId(), req.Header().Get("Authorization"))
	if err != nil {
		return nil, err
	}
	n.DeletedAt = timestamppb.Now()
	return connect.NewResponse(&notesv1.DeleteNoteResponse{}), nil
}

type fakeTasks struct {
	tasksv1connect.UnimplementedTasksServiceHandler

	mu    sync.Mutex
	tasks map[string]*tasksv1.Task
	err   error
	calls []string
}

func (f *fakeTasks) GetTasks(
	_ context.Context, req *connect.Request[tasksv1.GetTasksRequest],
) (*connect.Response[tasksv1.GetTasksResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.err != nil {
		return nil, f.err
	}
	res := &tasksv1.GetTasksResponse{}
	for _, id := range req.Msg.GetTaskIds() {
		if task, ok := f.tasks[id]; ok {
			res.Tasks = append(res.Tasks, task)
		}
	}
	return connect.NewResponse(res), nil
}

func (f *fakeTasks) CompleteTask(
	_ context.Context, req *connect.Request[tasksv1.CompleteTaskRequest],
) (*connect.Response[tasksv1.CompleteTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, "complete "+req.Msg.GetTaskId()+" "+req.Header().Get("Authorization"))
	f.tasks[req.Msg.GetTaskId()].Status = tasksv1.TaskStatus_TASK_STATUS_DONE
	return connect.NewResponse(&tasksv1.CompleteTaskResponse{}), nil
}

func (f *fakeTasks) ReopenTask(
	_ context.Context, req *connect.Request[tasksv1.ReopenTaskRequest],
) (*connect.Response[tasksv1.ReopenTaskResponse], error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, "reopen "+req.Msg.GetTaskId()+" "+req.Header().Get("Authorization"))
	f.tasks[req.Msg.GetTaskId()].Status = tasksv1.TaskStatus_TASK_STATUS_OPEN
	return connect.NewResponse(&tasksv1.ReopenTaskResponse{}), nil
}

type fakeSessions struct{ bot.Sessions }

func (fakeSessions) Session(_ context.Context, id int64) (*session.Session, error) {
	switch id {
	case ann:
		return &session.Session{UserID: "ann", AccessToken: "ann", Locale: "en"}, nil
	case bob:
		return &session.Session{UserID: "bob", AccessToken: "bob", Locale: "en"}, nil
	}
	return nil, session.ErrNotLinked
}

type harness struct {
	t      *testing.T
	emu    *httptest.Server
	api    *telegram.Client
	bot    *bot.Bot
	notes  *fakeNotes
	tasks  *fakeTasks
	logs   *bytes.Buffer
	offset int64
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{
		t:     t,
		emu:   httptest.NewServer(tgemu.New(nil).Handler()),
		notes: &fakeNotes{clientIDs: map[string]string{}},
		tasks: &fakeTasks{tasks: map[string]*tasksv1.Task{}},
		logs:  &bytes.Buffer{},
	}
	t.Cleanup(h.emu.Close)
	mux := http.NewServeMux()
	mux.Handle(notesv1connect.NewNotesServiceHandler(h.notes))
	mux.Handle(tasksv1connect.NewTasksServiceHandler(h.tasks))
	services := httptest.NewServer(mux)
	t.Cleanup(services.Close)

	api, err := telegram.New(telegram.Options{Token: token, APIBase: h.emu.URL})
	if err != nil {
		t.Fatal(err)
	}
	h.api = api
	opts := Bot(services.Client(), services.URL, services.URL)
	opts.Name = "notes"
	opts.API = api
	opts.Sessions = fakeSessions{}
	opts.Log = slog.New(slog.NewTextHandler(h.logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	h.bot = bot.New(opts)
	return h
}

func (h *harness) control(path string, body any) {
	h.t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		h.t.Fatal(err)
	}
	res, err := http.Post(h.emu.URL+"/_emu/bots/notes"+path, "application/json", bytes.NewReader(raw))
	if err != nil {
		h.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		h.t.Fatalf("%s: status %d", path, res.StatusCode)
	}
	h.deliver()
}

func (h *harness) deliver() {
	h.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	updates, err := h.api.GetUpdates(ctx, h.offset, 0)
	if err != nil {
		h.t.Fatal(err)
	}
	for _, u := range updates {
		h.offset = u.UpdateID + 1
		h.bot.Handle(ctx, u)
	}
}

func (h *harness) send(user int64, fields map[string]any) {
	h.t.Helper()
	body := map[string]any{"from": map[string]any{"id": user, "language_code": "en"}}
	for k, v := range fields {
		body[k] = v
	}
	h.control("/messages", body)
}

func (h *harness) press(user, chat int64, data string) {
	h.t.Helper()
	h.control("/callbacks", map[string]any{
		"from": map[string]any{"id": user, "language_code": "en"}, "chat_id": chat, "data": data,
	})
}

type shown struct {
	text    string
	buttons map[string]string
	labels  []string
}

func (h *harness) replies(chat int64) []shown {
	h.t.Helper()
	res, err := http.Get(fmt.Sprintf("%s/_emu/bots/notes/chats/%d/messages", h.emu.URL, chat))
	if err != nil {
		h.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	var records []tgemu.Record
	if err := json.NewDecoder(res.Body).Decode(&records); err != nil {
		h.t.Fatal(err)
	}
	var out []shown
	for _, r := range records {
		if !r.Outgoing {
			continue
		}
		s := shown{text: r.Message.Text, buttons: map[string]string{}}
		if r.Message.ReplyMarkup != nil {
			for _, row := range r.Message.ReplyMarkup.InlineKeyboard {
				for _, b := range row {
					s.buttons[b.Text] = b.CallbackData
					s.labels = append(s.labels, b.Text)
				}
			}
		}
		out = append(out, s)
	}
	return out
}

func (h *harness) last(chat int64) shown {
	h.t.Helper()
	replies := h.replies(chat)
	if len(replies) == 0 {
		h.t.Fatal("the bot sent nothing")
	}
	return replies[len(replies)-1]
}

func (h *harness) list(blocks ...*notesv1.Block) *notesv1.Note {
	note := &notesv1.Note{Id: "7", OwnerUserId: "ann", Title: "Trip & food", CanEdit: true, Blocks: blocks}
	h.notes.notes = append(h.notes.notes, note)
	return note
}

func (h *harness) open(note *notesv1.Note) shown {
	h.t.Helper()
	h.send(ann, map[string]any{"text": "hello"})
	h.tap(ann, telegram.Chat{ID: ann, Type: "private"}, "open:"+note.GetId())
	return h.last(ann)
}

func (h *harness) tap(user int64, chat telegram.Chat, data string) {
	h.bot.Handle(context.Background(), telegram.Update{CallbackQuery: &telegram.CallbackQuery{
		ID: "x", From: telegram.User{ID: user}, Data: data, Message: &telegram.Message{Chat: chat},
	}})
}

func todo(id, text string, checked bool, taskID string) *notesv1.Block {
	return &notesv1.Block{
		Id: id, Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: text, Checked: checked, TaskId: taskID,
	}
}

func en(key i18n.Key) string { return i18n.T(i18n.EN, key) }

func TestForwardedMessageGoesToTheInboxEvenWhenItLooksLikeACommand(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"text": "/unlink now\nsecond line", "forwarded_from": "Someone"})

	if len(h.notes.notes) != 1 {
		t.Fatalf("saved %d notes, want 1", len(h.notes.notes))
	}
	note := h.notes.notes[0]
	if note.GetNotebookId() != "" || note.GetOwnerUserId() != "ann" {
		t.Fatalf("note went to notebook %q of %q, want ann's Inbox", note.GetNotebookId(), note.GetOwnerUserId())
	}
	if note.GetTitle() != "/unlink now" || note.GetBlocks()[0].GetText() != "/unlink now\nsecond line" {
		t.Fatalf("saved %v", note)
	}
	if !strings.Contains(h.last(ann).text, en(i18n.NotesSaved)) {
		t.Fatalf("reply %q", h.last(ann).text)
	}
}

func TestPhotoIsSavedWithItsCaption(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"text": "Receipt", "photo": jpeg})

	note := h.notes.notes[0]
	if len(note.GetBlocks()) != 2 || note.GetBlocks()[0].GetText() != "Receipt" ||
		note.GetBlocks()[1].GetImageUrl() != "attachment:1" {
		t.Fatalf("blocks %v", note.GetBlocks())
	}
	if note.GetNotebookId() != "" {
		t.Fatalf("photo went to notebook %q", note.GetNotebookId())
	}
}

func TestAlbumBecomesOneNoteWithOneReply(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g"})
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g", "text": "Beach"})

	if len(h.notes.notes) != 1 {
		t.Fatalf("saved %d notes, want 1", len(h.notes.notes))
	}
	images, captions := 0, 0
	for _, b := range h.notes.notes[0].GetBlocks() {
		if b.GetType() == notesv1.BlockType_BLOCK_TYPE_IMAGE {
			images++
		}
		if b.GetText() == "Beach" {
			captions++
		}
	}
	if images != 2 || captions != 1 {
		t.Fatalf("images %d captions %d", images, captions)
	}
	if got := len(h.replies(ann)); got != 1 {
		t.Fatalf("%d replies, want 1", got)
	}
}

func TestPhotoWithoutStorageKeepsTheCaptionAndLeavesNoEmptyNote(t *testing.T) {
	h := newHarness(t)
	h.notes.uploadErr = connect.NewError(connect.CodeUnavailable, errors.New("file storage is not configured"))
	h.send(ann, map[string]any{"photo": jpeg})
	if h.notes.notes[0].GetDeletedAt() == nil {
		t.Fatal("an empty note was left behind")
	}
	if !strings.Contains(h.last(ann).text, en(i18n.NotesPhotoUnavailable)) {
		t.Fatalf("reply %q", h.last(ann).text)
	}

	h.send(ann, map[string]any{"photo": jpeg, "text": "Keep me"})
	note := h.notes.notes[1]
	if note.GetDeletedAt() != nil || note.GetBlocks()[0].GetText() != "Keep me" {
		t.Fatalf("caption lost: %v", note)
	}
	if !strings.Contains(h.last(ann).text, en(i18n.NotesPhotoUnavailable)) {
		t.Fatalf("reply %q", h.last(ann).text)
	}
}

func TestAlbumWithoutStorageKeepsALaterCaption(t *testing.T) {
	h := newHarness(t)
	h.notes.uploadErr = connect.NewError(connect.CodeUnavailable, errors.New("file storage is not configured"))
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g"})
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g", "text": "Beach"})
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g"})

	live := 0
	for _, n := range h.notes.notes {
		if n.GetDeletedAt() == nil {
			live++
			if n.GetBlocks()[0].GetText() != "Beach" {
				t.Fatalf("kept %v", n)
			}
		}
	}
	if live != 1 {
		t.Fatalf("%d live notes, want 1", live)
	}
}

func (h *harness) savedImages() int {
	images := 0
	for _, n := range h.notes.notes {
		for _, b := range n.GetBlocks() {
			if n.GetDeletedAt() == nil && b.GetType() == notesv1.BlockType_BLOCK_TYPE_IMAGE {
				images++
			}
		}
	}
	return images
}

func TestOneFailedAlbumPhotoIsReportedAndTheRestAreSaved(t *testing.T) {
	for failing := range 3 {
		h := newHarness(t)
		for i := range 3 {
			h.notes.failOnce = i == failing
			h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g"})
		}
		if got := h.savedImages(); got != 2 {
			t.Fatalf("photo %d failed: %d saved, want 2", failing, got)
		}
		if !slices.ContainsFunc(h.replies(ann), func(s shown) bool {
			return strings.Contains(s.text, en(i18n.NotesPhotoUnavailable))
		}) {
			t.Fatalf("photo %d failed without a reply", failing)
		}
	}
}

func TestPhotoInterruptedByARestartIsSavedOnRedelivery(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"photo": jpeg})
	update := telegram.Update{Message: &telegram.Message{
		MessageID: 100, Photo: []telegram.PhotoSize{{FileID: "photo-42-1"}},
		From: &telegram.User{ID: ann}, Chat: telegram.Chat{ID: ann, Type: "private"},
	}}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	h.notes.onUpload = stop
	h.bot.Handle(ctx, update)
	if ctx.Err() == nil {
		t.Fatal("the upload never started")
	}
	h.notes.mu.Lock()
	h.notes.onUpload = nil
	h.notes.mu.Unlock()
	h.bot.Handle(context.Background(), update)
	if got := h.savedImages(); got != 2 {
		t.Fatalf("%d saved, want 2", got)
	}
}

func TestLaterAlbumCaptionSurvivesAFailedInsert(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g"})
	h.notes.opsErr = connect.NewError(connect.CodeInternal, errors.New("boom"))
	h.send(ann, map[string]any{"photo": jpeg, "media_group_id": "g", "text": "Beach"})
	if len(h.notes.notes) != 2 || h.notes.notes[1].GetBlocks()[0].GetText() != "Beach" {
		t.Fatalf("caption lost: %v", h.notes.notes)
	}
	if h.notes.notes[0].GetDeletedAt() != nil || h.savedImages() != 1 {
		t.Fatal("the saved album photo was lost")
	}
}

func TestParallelAlbumKeepsEverySavedPhoto(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"photo": jpeg})
	file := "photo-42-1"
	if _, err := h.api.Download(context.Background(), file, maxPhotoBytes); err != nil {
		t.Fatal(err)
	}
	h.notes.failOnce = true
	var group sync.WaitGroup
	for i := range 6 {
		group.Go(func() {
			h.bot.Handle(context.Background(), telegram.Update{Message: &telegram.Message{
				MessageID: int64(100 + i), MediaGroupID: "g", Photo: []telegram.PhotoSize{{FileID: file}},
				From: &telegram.User{ID: ann}, Chat: telegram.Chat{ID: ann, Type: "private"},
			}})
		})
	}
	group.Wait()
	if got := h.savedImages(); got != 6 {
		t.Fatalf("%d saved, want the first photo and 5 of the album", got)
	}
}

func TestNotesAreNotShownInGroups(t *testing.T) {
	h := newHarness(t)
	note := h.list(todo("a", "Private words", false, ""))
	tick := h.open(note).buttons["☐ Private words"]
	h.send(ann, map[string]any{"text": "/notes", "chat": map[string]any{"id": -5, "type": "group"}})
	for _, data := range []string{"list", "open:7", tick} {
		h.tap(ann, telegram.Chat{ID: -5, Type: "group"}, data)
	}
	if len(h.replies(-5)) == 0 {
		t.Fatal("the group got no answer")
	}
	for _, reply := range h.replies(-5) {
		if !strings.Contains(reply.text, en(i18n.NotesPrivateOnly)) {
			t.Fatalf("group saw %q", reply.text)
		}
	}
	if len(h.notes.ops) != 0 {
		t.Fatalf("ops %v", h.notes.ops)
	}
}

func TestOversizedAndUnsupportedPhotosAreRefused(t *testing.T) {
	h := newHarness(t)
	h.send(ann, map[string]any{"photo": append(slices.Clone(jpeg), make([]byte, maxPhotoBytes)...)})
	if !strings.Contains(h.last(ann).text, en(i18n.NotesPhotoTooLarge)) {
		t.Fatalf("reply %q", h.last(ann).text)
	}
	h.send(ann, map[string]any{"photo": []byte("<html>not a photo</html>")})
	if !strings.Contains(h.last(ann).text, en(i18n.NotesPhotoType)) {
		t.Fatalf("reply %q", h.last(ann).text)
	}
	h.send(ann, map[string]any{"forwarded_from": "Someone"})
	if !strings.Contains(h.last(ann).text, en(i18n.NotesCannotSave)) {
		t.Fatalf("reply %q", h.last(ann).text)
	}
	if len(h.notes.created) != 0 {
		t.Fatalf("created %v", h.notes.created)
	}
}

func TestContentIsIgnoredFromStrangersAndGroups(t *testing.T) {
	h := newHarness(t)
	h.send(guest, map[string]any{"photo": jpeg, "text": "secret"})
	h.send(ann, map[string]any{"photo": jpeg, "chat": map[string]any{"id": -5, "type": "group"}})
	if len(h.notes.created) != 0 {
		t.Fatalf("created %v", h.notes.created)
	}
	if got := len(h.replies(-5)); got != 0 {
		t.Fatalf("%d replies in the group", got)
	}
}

func TestTickingGoesThroughSetChecked(t *testing.T) {
	h := newHarness(t)
	note := h.list(todo("a", "Milk <2%>", false, ""), todo("b", "Bread", true, ""))
	view := h.open(note)
	if !slices.Equal(view.labels[:2], []string{"☐ Milk <2%>", "☑ Bread"}) {
		t.Fatalf("buttons %v", view.labels)
	}
	if !strings.Contains(view.text, "Trip &amp; food") || strings.Contains(view.text, "&amp;amp;") {
		t.Fatalf("text %q", view.text)
	}

	h.press(ann, ann, view.buttons["☐ Milk <2%>"])
	if len(h.notes.ops) != 1 || h.notes.ops[0].GetSetChecked().GetBlockId() != "a" || !note.GetBlocks()[0].GetChecked() {
		t.Fatalf("ops %v", h.notes.ops)
	}
	if _, ok := h.last(ann).buttons["☑ Milk <2%>"]; !ok {
		t.Fatalf("buttons %v", h.last(ann).labels)
	}
}

func TestLinkedItemFollowsItsTask(t *testing.T) {
	h := newHarness(t)
	h.tasks.tasks["t1"] = &tasksv1.Task{Id: "t1", Status: tasksv1.TaskStatus_TASK_STATUS_DONE}
	note := h.list(todo("a", "Call", false, "t1"), todo("b", "Gone", false, "deleted"))
	view := h.open(note)
	h.press(ann, ann, view.buttons["☑ Call"])
	if !slices.Equal(h.tasks.calls, []string{"reopen t1 Bearer ann"}) {
		t.Fatalf("calls %v", h.tasks.calls)
	}
	h.press(ann, ann, h.last(ann).buttons["☐ Call"])
	if len(h.tasks.calls) != 2 || h.tasks.calls[1] != "complete t1 Bearer ann" {
		t.Fatalf("calls %v", h.tasks.calls)
	}
	h.press(ann, ann, h.last(ann).buttons["☐ Gone"])
	if len(h.tasks.calls) != 2 || !note.GetBlocks()[1].GetChecked() {
		t.Fatalf("an item whose task is gone must tick on its own: %v", h.tasks.calls)
	}
}

func TestLinkedItemIsNotTickedWhileTasksAreUnreachable(t *testing.T) {
	h := newHarness(t)
	h.tasks.tasks["t1"] = &tasksv1.Task{Id: "t1", Status: tasksv1.TaskStatus_TASK_STATUS_OPEN}
	note := h.list(todo("a", "Call", false, "t1"))
	data := h.open(note).buttons["☐ Call"]
	h.tasks.err = connect.NewError(connect.CodeUnavailable, errors.New("down"))
	h.press(ann, ann, data)
	if len(h.notes.ops) != 0 || note.GetBlocks()[0].GetChecked() {
		t.Fatalf("ops %v", h.notes.ops)
	}
	if _, ok := h.open(note).buttons["☐ Call"]; ok {
		t.Fatal("an item with an unknown task state offers a tick")
	}
}

func TestAnotherPersonCannotTickOrReadThroughAButton(t *testing.T) {
	h := newHarness(t)
	note := h.list(todo("a", "Private words", false, ""))
	data := h.open(note).buttons["☐ Private words"]
	h.send(bob, map[string]any{"text": "hello"})
	h.tap(bob, telegram.Chat{ID: bob, Type: "private"}, data)
	if len(h.notes.ops) != 0 {
		t.Fatalf("ops %v", h.notes.ops)
	}
	if got := h.last(bob).text; !strings.Contains(got, en(i18n.NotesGone)) {
		t.Fatalf("reply %q", got)
	}
}

func TestReadOnlyNoteHasNoTickButtons(t *testing.T) {
	h := newHarness(t)
	note := h.list(todo("a", "Milk", false, ""))
	data := h.open(note).buttons["☐ Milk"]
	note.CanEdit = false
	if labels := h.open(note).labels; len(labels) != 2 {
		t.Fatalf("buttons %v", labels)
	}
	note.CanEdit = true
	h.open(note)
	note.CanEdit = false
	h.press(ann, ann, data)
	if len(h.notes.ops) != 0 {
		t.Fatalf("ops %v", h.notes.ops)
	}
}

func TestLongNoteStaysWithinOneMessage(t *testing.T) {
	h := newHarness(t)
	var blocks []*notesv1.Block
	for i := range 120 {
		blocks = append(blocks, todo(strings.Repeat("long-id", 20)+fmt.Sprint(i), strings.Repeat("\"&", 60), false, ""))
	}
	note := h.list(blocks...)
	note.Id = "9223372036854775807"
	view := h.open(note)
	if len(h.replies(ann)) != 2 || !strings.Contains(view.text, en(i18n.NotesLong)) {
		t.Fatalf("%d replies, text %d runes", len(h.replies(ann)), len([]rune(view.text)))
	}
	if len(view.labels) != maxTickButtons+2 {
		t.Fatalf("%d buttons", len(view.labels))
	}
}

func TestLogsHoldNoTextOrToken(t *testing.T) {
	h := newHarness(t)
	h.notes.uploadErr = connect.NewError(connect.CodeInternal, errors.New("boom"))
	h.send(ann, map[string]any{"text": "/hunter2 secret words"})
	h.send(ann, map[string]any{"text": "secret words", "photo": jpeg})
	h.send(ann, map[string]any{"photo": jpeg})
	h.control("/messages", map[string]any{"from": map[string]any{"id": ann}, "text": "secret words", "forwarded_from": "Eve"})
	h.bot.Handle(context.Background(), telegram.Update{Message: &telegram.Message{
		From: &telegram.User{ID: ann}, Chat: telegram.Chat{ID: ann, Type: "private"},
		Photo: []telegram.PhotoSize{{FileID: "missing"}}, Caption: "secret words",
	}})
	if h.logs.Len() == 0 {
		t.Fatal("expected failures to be logged")
	}
	for _, bad := range []string{"secret", "hunter2", "Eve", token} {
		if strings.Contains(h.logs.String(), bad) {
			t.Fatalf("logs contain %q:\n%s", bad, h.logs)
		}
	}
}
