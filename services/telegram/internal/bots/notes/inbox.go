package notes

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

const (
	maxPhotoBytes = 8 << 20
	maxBodyRunes  = 4096
	cleanupLimit  = 5 * time.Second
)

var imageTypes = []string{"image/jpeg", "image/png", "image/webp", "image/gif"}

func (c *client) onContent(ctx context.Context, cc *bot.Context) error {
	msg := cc.Message
	body := strings.TrimSpace(msg.Body())
	fileID, size := imageOf(msg)
	messageID := fmt.Sprintf("telegram:%d:%d", msg.Chat.ID, msg.MessageID)

	if fileID == "" {
		if body == "" {
			return bot.Invalid("%s", cc.T(i18n.NotesCannotSave))
		}
		note, err := c.saveText(ctx, cc, body, messageID)
		if err != nil {
			return err
		}
		return saved(ctx, cc, note, "")
	}

	if size > maxPhotoBytes {
		return c.withoutPhoto(ctx, cc, body, messageID, i18n.NotesPhotoTooLarge)
	}
	image, err := cc.Download(ctx, fileID, maxPhotoBytes)
	if errors.Is(err, telegram.ErrFileTooLarge) {
		return c.withoutPhoto(ctx, cc, body, messageID, i18n.NotesPhotoTooLarge)
	}
	if err != nil {
		return err
	}
	contentType := http.DetectContentType(image)
	if !slices.Contains(imageTypes, contentType) {
		return c.withoutPhoto(ctx, cc, body, messageID, i18n.NotesPhotoType)
	}
	release, err := c.lockChat(ctx, msg.Chat.ID)
	if err != nil {
		return err
	}
	defer release()
	return c.savePhoto(ctx, cc, body, messageID, image, contentType)
}

func (c *client) lockChat(ctx context.Context, chat int64) (func(), error) {
	c.mu.Lock()
	slot, ok := c.chats[chat]
	if !ok {
		slot = make(chan struct{}, 1)
		c.chats[chat] = slot
	}
	c.mu.Unlock()
	select {
	case slot <- struct{}{}:
		return func() { <-slot }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (c *client) photoNote(ctx context.Context, cc *bot.Context, body, messageID string) (*notesv1.Note, error) {
	if group := cc.Message.MediaGroupID; group != "" {
		album := fmt.Sprintf("telegram:%d:album:%s", cc.Message.Chat.ID, group)
		note, err := c.saveText(ctx, cc, body, album)
		if err != nil || note.GetDeletedAt() == nil {
			return note, err
		}
	}
	return c.saveText(ctx, cc, body, messageID)
}

func (c *client) savePhoto(
	ctx context.Context, cc *bot.Context, body, messageID string, image []byte, contentType string,
) error {
	note, err := c.photoNote(ctx, cc, body, messageID)
	if err != nil {
		return err
	}
	if note.GetDeletedAt() != nil {
		return bot.Invalid("%s", cc.T(i18n.NotesPhotoUnavailable))
	}
	first := !slices.ContainsFunc(note.GetBlocks(), func(b *notesv1.Block) bool {
		return b.GetType() == notesv1.BlockType_BLOCK_TYPE_IMAGE
	})

	upload := connect.NewRequest(&notesv1.UploadNoteImageRequest{
		NoteId: note.GetId(), Image: image, ContentType: contentType,
	})
	cc.Authorize(upload)
	uploaded, err := c.rpc.UploadNoteImage(ctx, upload)
	if err != nil {
		return c.photoRefused(ctx, cc, note, body, messageID, err)
	}

	ops := []*notesv1.NoteOp{appended(note, messageID+":photo", &notesv1.Block{
		Type: notesv1.BlockType_BLOCK_TYPE_IMAGE, ImageUrl: uploaded.Msg.GetImageUrl(),
	})}
	if body != "" && !holdsText(note, body) {
		ops = append(ops, appended(note, messageID+":text", &notesv1.Block{
			Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: body,
		}))
	}
	apply := connect.NewRequest(&notesv1.ApplyNoteOpsRequest{NoteId: note.GetId(), Ops: ops})
	cc.Authorize(apply)
	if _, err := c.rpc.ApplyNoteOps(ctx, apply); err != nil {
		if body == "" || holdsText(note, body) || errors.Is(ctx.Err(), context.Canceled) {
			return err
		}
		captionCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupLimit)
		defer cancel()
		return c.withoutPhoto(captionCtx, cc, body, messageID, i18n.NotesPhotoUnavailable)
	}
	if !first {
		return nil
	}
	return saved(ctx, cc, note, "")
}

func (c *client) photoRefused(
	parent context.Context, cc *bot.Context, note *notesv1.Note, body, messageID string, cause error,
) error {
	if errors.Is(parent.Err(), context.Canceled) {
		return cause
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), cleanupLimit)
	defer cancel()
	if body != "" {
		if !holdsText(note, body) {
			return c.withoutPhoto(ctx, cc, body, messageID, i18n.NotesPhotoUnavailable)
		}
		return saved(ctx, cc, note, cc.T(i18n.NotesPhotoUnavailable))
	}
	if err := c.trashIfEmpty(ctx, cc, note.GetId()); err != nil {
		return errors.Join(cause, err)
	}
	if connect.CodeOf(cause) == connect.CodeUnavailable {
		return bot.Invalid("%s", cc.T(i18n.NotesPhotoUnavailable))
	}
	return cause
}

func (c *client) trashIfEmpty(ctx context.Context, cc *bot.Context, noteID string) error {
	note, err := c.getNote(ctx, cc, noteID)
	if err != nil || len(note.GetBlocks()) > 0 {
		return err
	}
	req := connect.NewRequest(&notesv1.DeleteNoteRequest{NoteId: noteID})
	cc.Authorize(req)
	_, err = c.rpc.DeleteNote(ctx, req)
	return err
}

func (c *client) withoutPhoto(
	ctx context.Context, cc *bot.Context, body, messageID string, reason i18n.Key,
) error {
	if body == "" {
		return bot.Invalid("%s", cc.T(reason))
	}
	note, err := c.saveText(ctx, cc, body, messageID)
	if err != nil {
		return err
	}
	return saved(ctx, cc, note, cc.T(reason))
}

func (c *client) saveText(ctx context.Context, cc *bot.Context, body, clientID string) (*notesv1.Note, error) {
	msg := &notesv1.CreateNoteRequest{Title: cc.T(i18n.NotesPhoto), ClientId: clientID}
	if body = clip(body, maxBodyRunes); body != "" {
		head, _, _ := strings.Cut(body, "\n")
		msg.Title = truncate(head, maxTitleRune)
		msg.Blocks = []*notesv1.Block{{Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: body}}
	}
	req := connect.NewRequest(msg)
	cc.Authorize(req)
	res, err := c.rpc.CreateNote(ctx, req)
	if err != nil {
		return nil, err
	}
	return res.Msg.GetNote(), nil
}

func saved(ctx context.Context, cc *bot.Context, note *notesv1.Note, hint string) error {
	lines := []string{bot.Bold(cc.T(i18n.NotesSaved)), "", bot.Bold(title(cc, note))}
	if hint != "" {
		lines = append(lines, bot.Italic(hint))
	}
	return cc.Send(ctx, bot.Lines(lines...), bot.Keyboard{
		bot.Row(bot.Data(cc.T(i18n.NotesAnother), "new"), bot.Data(cc.T(i18n.NotesRecent), "list")),
		bot.Row(bot.Data(cc.T(i18n.Menu), "home")),
	})
}

func imageOf(msg *telegram.Message) (string, int64) {
	best := telegram.PhotoSize{}
	for _, size := range msg.Photo {
		fits := size.FileSize <= maxPhotoBytes
		bestFits := best.FileID != "" && best.FileSize <= maxPhotoBytes
		if best.FileID == "" || (fits && (!bestFits || size.Width*size.Height > best.Width*best.Height)) {
			best = size
		}
	}
	if best.FileID != "" {
		return best.FileID, best.FileSize
	}
	if doc := msg.Document; doc != nil && strings.HasPrefix(doc.MimeType, "image/") {
		return doc.FileID, doc.FileSize
	}
	return "", 0
}

func appended(note *notesv1.Note, opID string, block *notesv1.Block) *notesv1.NoteOp {
	after := ""
	if blocks := note.GetBlocks(); len(blocks) > 0 {
		after = blocks[len(blocks)-1].GetId()
	}
	return &notesv1.NoteOp{OpId: opID, Op: &notesv1.NoteOp_InsertBlock{
		InsertBlock: &notesv1.InsertBlockOp{Block: block, AfterBlockId: after},
	}}
}

func holdsText(note *notesv1.Note, body string) bool {
	body = clip(body, maxBodyRunes)
	return slices.ContainsFunc(note.GetBlocks(), func(b *notesv1.Block) bool { return b.GetText() == body })
}

func clip(s string, limit int) string {
	runes := []rune(strings.TrimSpace(s))
	return strings.TrimSpace(string(runes[:min(len(runes), limit)]))
}
