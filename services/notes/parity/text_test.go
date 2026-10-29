//go:build parity

package parity

import (
	"os"
	"strings"
	"testing"

	"google.golang.org/protobuf/proto"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func TestAttachmentsStorageOff(t *testing.T) {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("NOTES_PARITY_NO_STORAGE_URL")), "/")
	if base == "" {
		if os.Getenv("NOTES_PARITY_REQUIRE_NO_STORAGE") != "" {
			t.Fatal("NOTES_PARITY_REQUIRE_NO_STORAGE is set but NOTES_PARITY_NO_STORAGE_URL is not")
		}
		t.Skip("NOTES_PARITY_NO_STORAGE_URL is not set: no instance without file storage to check")
	}
	off := Want{Code: "unavailable", Reason: "image_storage_unavailable", Message: "file storage is not configured on this server"}
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 0)
		note := createNote(t, h.Owner, &notesv1.CreateNoteRequest{Title: "No storage"})
		familyless := NewUser(t, codec)
		for _, u := range []*User{h.Owner, familyless} {
			c := &Client{Base: base, Token: u.Access, Codec: codec}
			check := func(method string, req, resp proto.Message) {
				t.Helper()
				_, rerr, err := c.Invoke(NotesService, method, req, resp)
				if err != nil {
					t.Fatal(err)
				}
				Expect(t, rerr, off)
			}
			check("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId()}, &notesv1.UploadNoteImageResponse{})
			check("CreateAttachmentUpload", &notesv1.CreateAttachmentUploadRequest{}, &notesv1.CreateAttachmentUploadResponse{})
			check("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: "x"}, &notesv1.ConfirmAttachmentUploadResponse{})
			check("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: "x"}, &notesv1.GetAttachmentUrlResponse{})
		}
		c := &Client{Base: base, Token: h.Owner.Access, Codec: codec}
		var list notesv1.ListAttachmentsResponse
		raw, rerr, err := c.Invoke(NotesService, "ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		if err != nil || rerr != nil {
			t.Fatalf("ListAttachments without storage: %v %v", err, rerr)
		}
		Shape(t, raw, M{"attachments": L{}})
	})
}

func TestNotesFormattingCleanup(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	text := "Привіт 😀 світ"
	mark := func(kind notesv1.MarkType, start, end int32, url string) *notesv1.Mark {
		return &notesv1.Mark{Type: kind, Start: start, End: end, Url: url}
	}
	note := createNote(t, h.Owner, &notesv1.CreateNoteRequest{Title: "Marks", Blocks: []*notesv1.Block{{
		Id: "f", Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: text,
		Formatting: &notesv1.Formatting{Marks: []*notesv1.Mark{
			mark(notesv1.MarkType_MARK_TYPE_ITALIC, 0, 999, ""),
			mark(notesv1.MarkType_MARK_TYPE_BOLD, 0, 3, ""),
			mark(notesv1.MarkType_MARK_TYPE_BOLD, 0, 3, ""),
			mark(notesv1.MarkType_MARK_TYPE_CODE, 8, 9, ""),
			mark(notesv1.MarkType_MARK_TYPE_LINK, 0, 6, "javascript:alert(1)"),
			mark(notesv1.MarkType_MARK_TYPE_LINK, 10, 14, "https://example.com/a"),
			mark(notesv1.MarkType_MARK_TYPE_LINK, 0, 2, "mailto:a@b.c"),
			mark(notesv1.MarkType_MARK_TYPE_STRIKETHROUGH, 1, 2, "u"),
			mark(notesv1.MarkType_MARK_TYPE_BOLD, 4, 4, ""),
			mark(notesv1.MarkType_MARK_TYPE_BOLD, 5, 2, ""),
		}},
	}}})
	raw := getNoteRaw(t, h.Owner, note.GetId())
	block := Field(t, raw, "note").(map[string]any)["blocks"].([]any)[0].(map[string]any)
	if err := match("$.formatting", M{"marks": L{
		M{"type": "MARK_TYPE_LINK", "start": 0, "end": 2, "url": "mailto:a@b.c"},
		M{"type": "MARK_TYPE_BOLD", "start": 0, "end": 3, "url": ""},
		M{"type": "MARK_TYPE_ITALIC", "start": 0, "end": 14, "url": ""},
		M{"type": "MARK_TYPE_STRIKETHROUGH", "start": 1, "end": 2, "url": ""},
		M{"type": "MARK_TYPE_CODE", "start": 7, "end": 9, "url": ""},
		M{"type": "MARK_TYPE_LINK", "start": 10, "end": 14, "url": "https://example.com/a"},
	}}, block["formatting"]); err != nil {
		t.Fatalf("cleaned marks: %v\n%s", err, raw)
	}
}

func TestNotesUnicodePreview(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	long := strings.Repeat("ї😀", 100)
	cut := string([]rune(long)[:119]) + "…"
	note := createNote(t, h.Owner, &notesv1.CreateNoteRequest{Blocks: []*notesv1.Block{paragraph("a", long)}})
	if note.GetTitle() != cut || note.GetPreview() != cut {
		t.Fatalf("title/preview of non-ASCII text = %q / %q, want 119 code points and …", note.GetTitle(), note.GetPreview())
	}
	exact := strings.Repeat("ї😀", 60)
	short := createNote(t, h.Owner, &notesv1.CreateNoteRequest{Blocks: []*notesv1.Block{paragraph("a", exact)}})
	if short.GetTitle() != exact {
		t.Fatalf("a 120 code point text was cut: %q", short.GetTitle())
	}
	addComment(t, h.Owner, note.GetId(), long)
	activity, _ := listActivity(t, h.Owner, note.GetId(), 1)
	if activity[0].GetDetail() != cut {
		t.Fatalf("comment activity detail = %q, want %q", activity[0].GetDetail(), cut)
	}
}

func TestNotesBlockTypes(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, editor := h.Owner, h.Members[0]
	blocks := []*notesv1.Block{
		{Id: "i", Type: notesv1.BlockType_BLOCK_TYPE_IMAGE, ImageUrl: "attachment:1"},
		{Id: "u", Type: notesv1.BlockType_BLOCK_TYPE_BULLET, Text: "bullet", Level: 1},
		{Id: "n", Type: notesv1.BlockType_BLOCK_TYPE_NUMBERED, Text: "numbered", Level: 2},
		{Id: "h", Type: notesv1.BlockType_BLOCK_TYPE_HEADING, Text: "head", Level: 3},
	}
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Types", Blocks: blocks})
	want := L{
		JBlock(M{"id": "i", "type": "BLOCK_TYPE_IMAGE", "imageUrl": "attachment:1", "revision": 1}),
		JBlock(M{"id": "u", "type": "BLOCK_TYPE_BULLET", "text": "bullet", "level": 1, "revision": 2}),
		JBlock(M{"id": "n", "type": "BLOCK_TYPE_NUMBERED", "text": "numbered", "level": 2, "revision": 3}),
		JBlock(M{"id": "h", "type": "BLOCK_TYPE_HEADING", "text": "head", "level": 3, "revision": 4}),
	}
	if err := match("$.note.blocks", want, Field(t, getNoteRaw(t, owner, note.GetId()), "note").(map[string]any)["blocks"]); err != nil {
		t.Fatal(err)
	}
	shareNote(t, owner, note.GetId(), editor, edit)
	updateNote(t, editor, note.GetId(), "Types", paragraph("x", "replaced"))
	versions, _ := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
	var one notesv1.GetNoteVersionResponse
	raw := owner.Call("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: versions.GetVersions()[0].GetId()}, &one)
	if err := match("$.version.blocks", want, Field(t, raw, "version").(map[string]any)["blocks"]); err != nil {
		t.Fatal(err)
	}
}

func TestNotesCheckOrder(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, viewer := h.Owner, h.Members[0]
	book := createNotebook(t, owner, "Ordered")
	Expect(t, viewer.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: " "}, &notesv1.UpdateNotebookResponse{}),
		Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})
	shareNotebook(t, owner, book.GetId(), viewer, edit)
	Expect(t, viewer.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: " "}, &notesv1.UpdateNotebookResponse{}),
		Want{Code: "permission_denied", Reason: "owner_required", Message: "only the notebook's owner can do that"})
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Ordered"})
	shareNote(t, owner, note.GetId(), viewer, view)
	Expect(t, viewer.Refuse("ListNoteVersions", &notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageToken: "abc"}, &notesv1.ListNoteVersionsResponse{}), viewOnly)

	shareNote(t, owner, note.GetId(), viewer, edit)
	upload, _ := createUpload(t, viewer, &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "a.txt", ContentType: "text/plain", SizeBytes: 1})
	shareNote(t, owner, note.GetId(), viewer, view)
	Expect(t, viewer.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: upload.GetAttachment().GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}), viewOnly)
	owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
	Expect(t, viewer.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: upload.GetAttachment().GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}), noteNotFound)
}
