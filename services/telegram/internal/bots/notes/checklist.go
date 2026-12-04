package notes

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strings"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
)

const (
	tickPrefix      = "tick"
	maxTickButtons  = 40
	maxTasksRead    = 200
	maxNoteRunes    = 3000
	blockKeyBytes   = 8
	maxNoteIDLength = 20
)

type taskState int

const (
	taskNone taskState = iota
	taskUnknown
	taskOpen
	taskDone
)

type taskStates struct {
	known map[string]tasksv1.TaskStatus
	read  bool
}

func (s taskStates) of(block *notesv1.Block) taskState {
	id := block.GetTaskId()
	if id == "" {
		return taskNone
	}
	if !s.read {
		return taskUnknown
	}
	status, ok := s.known[id]
	switch {
	case !ok:
		return taskNone
	case status == tasksv1.TaskStatus_TASK_STATUS_DONE:
		return taskDone
	default:
		return taskOpen
	}
}

func (s taskStates) checked(block *notesv1.Block) bool {
	switch s.of(block) {
	case taskOpen:
		return false
	case taskDone:
		return true
	default:
		return block.GetChecked()
	}
}

func (c *client) readTasks(ctx context.Context, cc *bot.Context, blocks []*notesv1.Block) (taskStates, error) {
	var ids []string
	for _, b := range blocks {
		if id := b.GetTaskId(); isTodo(b) && id != "" {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	ids = slices.Compact(ids)
	if len(ids) == 0 {
		return taskStates{read: true}, nil
	}
	if c.tasks == nil {
		return taskStates{}, nil
	}

	states := taskStates{known: make(map[string]tasksv1.TaskStatus, len(ids))}
	for batch := range slices.Chunk(ids, maxTasksRead) {
		req := connect.NewRequest(&tasksv1.GetTasksRequest{TaskIds: batch})
		cc.Authorize(req)
		res, err := c.tasks.GetTasks(ctx, req)
		if err != nil {
			return taskStates{}, err
		}
		for _, t := range res.Msg.GetTasks() {
			states.known[t.GetId()] = t.GetStatus()
		}
	}
	states.read = true
	return states, nil
}

func (c *client) getNote(ctx context.Context, cc *bot.Context, noteID string) (*notesv1.Note, error) {
	req := connect.NewRequest(&notesv1.GetNoteRequest{NoteId: noteID})
	cc.Authorize(req)
	res, err := c.rpc.GetNote(ctx, req)
	if err != nil {
		if connect.CodeOf(err) == connect.CodeNotFound {
			return nil, bot.Invalid("%s", cc.T(i18n.NotesGone))
		}
		return nil, err
	}
	if res.Msg.GetNote() == nil {
		return nil, bot.Invalid("%s", cc.T(i18n.NotesGone))
	}
	return res.Msg.GetNote(), nil
}

func (c *client) open(ctx context.Context, cc *bot.Context) error {
	return c.showNote(ctx, cc, cc.Payload())
}

func (c *client) showNote(ctx context.Context, cc *bot.Context, noteID string) error {
	note, err := c.getNote(ctx, cc, noteID)
	if err != nil {
		return err
	}
	states, err := c.readTasks(ctx, cc, note.GetBlocks())
	if err != nil {
		states = taskStates{}
	}
	return cc.Show(ctx, noteText(cc, note, states), noteKeyboard(cc, note, states))
}

func noteText(cc *bot.Context, note *notesv1.Note, states taskStates) string {
	lines := []string{bot.Bold(title(cc, note)), ""}
	room := maxNoteRunes - len([]rune(lines[0]))
	for _, b := range note.GetBlocks() {
		line := blockLine(cc, b, states, strings.TrimSpace(b.GetText()))
		if line == "" {
			continue
		}
		if size := len([]rune(line)) + 1; size <= room {
			room -= size
			lines = append(lines, line)
			continue
		}
		if cut := room/6 - 10; cut > 0 {
			lines = append(lines, blockLine(cc, b, states, truncate(b.GetText(), cut)))
		}
		lines = append(lines, "", bot.Italic(cc.T(i18n.NotesLong)))
		break
	}
	return bot.Lines(lines...)
}

func blockLine(cc *bot.Context, b *notesv1.Block, states taskStates, text string) string {
	if b.GetType() == notesv1.BlockType_BLOCK_TYPE_IMAGE {
		return bot.Italic(cc.T(i18n.NotesPhoto))
	}
	if text == "" {
		return ""
	}
	switch b.GetType() {
	case notesv1.BlockType_BLOCK_TYPE_TODO:
		return box(states.checked(b)) + " " + bot.Esc(text)
	case notesv1.BlockType_BLOCK_TYPE_HEADING:
		return bot.Bold(text)
	case notesv1.BlockType_BLOCK_TYPE_BULLET:
		return "• " + bot.Esc(text)
	default:
		return bot.Esc(text)
	}
}

func noteKeyboard(cc *bot.Context, note *notesv1.Note, states taskStates) bot.Keyboard {
	var open, done []bot.Button
	if note.GetCanEdit() && len(note.GetId()) <= maxNoteIDLength {
		for _, b := range note.GetBlocks() {
			text := strings.TrimSpace(b.GetText())
			if !isTodo(b) || b.GetId() == "" || text == "" || states.of(b) == taskUnknown {
				continue
			}
			checked := states.checked(b)
			label := box(checked) + " " + truncate(text, maxButtonRunes)
			data := strings.Join([]string{tickPrefix, note.GetId(), blockKey(b.GetId())}, ":")
			if checked {
				done = append(done, bot.Data(label, data+":0"))
			} else {
				open = append(open, bot.Data(label, data+":1"))
			}
		}
	}
	buttons := slices.Concat(open, done)
	keyboard := bot.Keyboard{}.Grid(buttons[:min(len(buttons), maxTickButtons)], 1)
	return append(keyboard, bot.Row(bot.Data(cc.T(i18n.NotesRecent), "list"), bot.Data(cc.T(i18n.Menu), "home")))
}

func (c *client) tick(ctx context.Context, cc *bot.Context) error {
	noteID, key, done := cc.PayloadAt(0), cc.PayloadAt(1), cc.PayloadAt(2) == "1"
	note, err := c.getNote(ctx, cc, noteID)
	if err != nil {
		return err
	}
	if !note.GetCanEdit() {
		return c.refuseTick(ctx, cc, noteID, i18n.NotesReadOnly)
	}
	at := slices.IndexFunc(note.GetBlocks(), func(b *notesv1.Block) bool {
		return isTodo(b) && blockKey(b.GetId()) == key
	})
	if at < 0 {
		return c.refuseTick(ctx, cc, noteID, i18n.NotesItemGone)
	}
	item := note.GetBlocks()[at]

	states, err := c.readTasks(ctx, cc, []*notesv1.Block{item})
	if err != nil {
		return err
	}
	switch states.of(item) {
	case taskUnknown:
		return c.refuseTick(ctx, cc, noteID, i18n.Failed)
	case taskNone:
		if err := c.setChecked(ctx, cc, noteID, item.GetId(), done); err != nil {
			return err
		}
	default:
		if err := c.setTaskDone(ctx, cc, item.GetTaskId(), done); err != nil {
			return err
		}
		_ = c.setChecked(ctx, cc, noteID, item.GetId(), done)
	}
	return c.showNote(ctx, cc, noteID)
}

func (c *client) refuseTick(ctx context.Context, cc *bot.Context, noteID string, reason i18n.Key) error {
	if err := cc.Toast(ctx, cc.T(reason)); err != nil {
		return err
	}
	return c.showNote(ctx, cc, noteID)
}

func (c *client) setTaskDone(ctx context.Context, cc *bot.Context, taskID string, done bool) error {
	if done {
		req := connect.NewRequest(&tasksv1.CompleteTaskRequest{TaskId: taskID})
		cc.Authorize(req)
		_, err := c.tasks.CompleteTask(ctx, req)
		return err
	}
	req := connect.NewRequest(&tasksv1.ReopenTaskRequest{TaskId: taskID})
	cc.Authorize(req)
	_, err := c.tasks.ReopenTask(ctx, req)
	return err
}

func (c *client) setChecked(ctx context.Context, cc *bot.Context, noteID, blockID string, done bool) error {
	req := connect.NewRequest(&notesv1.ApplyNoteOpsRequest{NoteId: noteID, Ops: []*notesv1.NoteOp{{
		OpId: rand.Text(),
		Op:   &notesv1.NoteOp_SetChecked{SetChecked: &notesv1.SetCheckedOp{BlockId: blockID, Checked: done}},
	}}})
	cc.Authorize(req)
	_, err := c.rpc.ApplyNoteOps(ctx, req)
	return err
}

func isTodo(b *notesv1.Block) bool {
	return b.GetType() == notesv1.BlockType_BLOCK_TYPE_TODO
}

func blockKey(id string) string {
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:blockKeyBytes])
}

func box(checked bool) string {
	if checked {
		return "☑"
	}
	return "☐"
}
