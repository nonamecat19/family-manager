package handler

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/storage"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/internal/attachments"
)

var h3PNG = append([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}, bytes.Repeat([]byte{7}, 56)...)

func TestAttachmentRulesMatchJava(t *testing.T) {
	if name, err := attachments.FileName(" a/b\\c\u200b\x07.png "); err != nil || name != "abc.png" {
		t.Fatalf("FileName = %q, %v", name, err)
	}
	for _, bad := range []string{" / \\ \u200b ", strings.Repeat("ф", 256)} {
		if _, err := attachments.FileName(bad); err == nil || err.Error() != "file_name holds 1 to 255 characters" {
			t.Fatalf("FileName(%q) = %v", bad, err)
		}
	}
	if ct, err := attachments.Type(" IMAGE/PNG "); err != nil || ct != "image/png" {
		t.Fatalf("Type = %q, %v", ct, err)
	}
	if _, err := attachments.Type("İMAGE/PNG"); err == nil || err.Error() != "unsupported content_type \"i̇mage/png\"" {
		t.Fatalf("a dotted capital I was lowered unlike Java: %v", err)
	}
	if _, err := attachments.Type(" Text/HTML "); err == nil || err.Error() != `unsupported content_type "text/html"` {
		t.Fatalf("Type(text/html) = %v", err)
	}
	for _, size := range []int32{0, -1, attachments.MaxBytes + 1} {
		if _, err := attachments.Size(size); err == nil || err.Error() != "size_bytes must be between 1 and 26214400" {
			t.Fatalf("Size(%d) = %v", size, err)
		}
	}
	if _, err := attachments.Size(attachments.MaxBytes); err != nil {
		t.Fatal("the size limit is not inclusive")
	}
	for _, id := range []string{"has space", strings.Repeat("u", 65), "ü"} {
		if _, err := attachments.ClientUploadID(id); err == nil {
			t.Fatalf("ClientUploadID(%q) was accepted", id)
		}
	}
	if got := attachments.Disposition("text/plain", "звіт 2026.txt"); got != "attachment; filename*=UTF-8''%D0%B7%D0%B2%D1%96%D1%82%202026.txt" {
		t.Fatalf("Disposition = %q", got)
	}
	if got := attachments.Disposition("image/png", "a~b*c+d.png"); got != "inline; filename*=UTF-8''a%7Eb*c%2Bd.png" {
		t.Fatalf("Disposition = %q", got)
	}
	if !attachments.LooksLike("application/pdf", []byte("%PDF-1.7")) || attachments.LooksLike("application/pdf", []byte("hello")) ||
		!attachments.LooksLike("text/plain", nil) || !attachments.LooksLike("image/webp", []byte("RIFF\x00\x00\x00\x00WEBP")) {
		t.Fatal("LooksLike disagrees with AttachmentRules.looksLike")
	}
	if key := attachments.ImageKey("fam", 7, []byte("x"), ".png"); key != "fam/7/2d711642b726b04401627ca9fbac32f5.png" {
		t.Fatalf("ImageKey = %q", key)
	}
}

func TestImageValidationMatchesJava(t *testing.T) {
	jpeg := append([]byte{0xFF, 0xD8, 0xFF}, bytes.Repeat([]byte{1}, 20)...)
	cases := []struct {
		contentType string
		data        []byte
		reason      string
		message     string
	}{
		{"image/heic", h3PNG, ReasonUnsupportedImageType, `unsupported content_type "image/heic"`},
		{"image/png", nil, ReasonImageRequired, "image is required"},
		{"image/png", bytes.Repeat([]byte{1}, 8<<20+1), ReasonImageTooLarge, "image exceeds 8MB limit"},
		{"image/png", jpeg, ReasonUnsupportedImageType, "image bytes are not a image/png file"},
		{"image/gif", []byte("GIF88a......"), ReasonUnsupportedImageType, "image bytes are not a image/gif file"},
		{"image/webp", []byte("RIFF"), ReasonUnsupportedImageType, "image bytes are not a image/webp file"},
	}
	for _, c := range cases {
		_, _, err := attachments.ValidateImage(c.contentType, c.data)
		var rejected *attachments.Rejected
		if !errors.As(err, &rejected) || rejected.Reason != c.reason || rejected.Message != c.message {
			t.Fatalf("ValidateImage(%s) = %v", c.contentType, err)
		}
		if _, known := ReasonCode(rejected.Reason); !known {
			t.Fatalf("reason %q is not in the reason table", rejected.Reason)
		}
	}
	if ct, ext, err := attachments.ValidateImage(" Image/PNG ", h3PNG); err != nil || ct != "image/png" || ext != ".png" {
		t.Fatalf("ValidateImage(png) = %q %q %v", ct, ext, err)
	}
}

func TestAttachmentStorageIsCheckedBeforeTheCaller(t *testing.T) {
	h := New(Options{})
	off := h3Want{connect.CodeUnavailable, ReasonImageStorageUnavailable, "file storage is not configured on this server"}
	ctx := context.Background()
	_, err := h.UploadNoteImage(ctx, connect.NewRequest(&notesv1.UploadNoteImageRequest{NoteId: "x"}))
	h3Expect(t, err, off)
	_, err = h.CreateAttachmentUpload(ctx, connect.NewRequest(&notesv1.CreateAttachmentUploadRequest{}))
	h3Expect(t, err, off)
	_, err = h.ConfirmAttachmentUpload(ctx, connect.NewRequest(&notesv1.ConfirmAttachmentUploadRequest{AttachmentId: "x"}))
	h3Expect(t, err, off)
	_, err = h.GetAttachmentUrl(ctx, connect.NewRequest(&notesv1.GetAttachmentUrlRequest{AttachmentId: "x"}))
	h3Expect(t, err, off)

	stored := New(Options{Attachments: newH3MemoryStore()})
	_, err = stored.UploadNoteImage(ctx, connect.NewRequest(&notesv1.UploadNoteImageRequest{NoteId: "x", ContentType: "image/png"}))
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, ReasonImageRequired, "image is required"})
}

type h3Fixture struct {
	ctx    context.Context
	pool   *pgxpool.Pool
	h      *Handler
	store  *h3MemoryStore
	owner  h3Person
	editor h3Person
	viewer h3Person
	note   string
}

func h3NewFixture(t *testing.T) h3Fixture {
	ctx, pool := h3Database(t)
	family := h3NewFamily(t)
	f := h3Fixture{ctx: ctx, pool: pool, store: newH3MemoryStore(),
		owner: h3NewPerson(t, family), editor: h3NewPerson(t, family), viewer: h3NewPerson(t, family)}
	f.h = New(Options{Attachments: f.store, Pool: pool})
	note := h3InsertNote(ctx, t, pool, f.owner, "Files", "", "")
	h3ShareNote(ctx, t, pool, f.owner, note, f.editor, 2)
	h3ShareNote(ctx, t, pool, f.owner, note, f.viewer, 1)
	f.note = fmt.Sprint(note)
	return f
}

func (f h3Fixture) create(p h3Person, req *notesv1.CreateAttachmentUploadRequest) (*notesv1.CreateAttachmentUploadResponse, error) {
	if req.NoteId == "" {
		req.NoteId = f.note
	}
	resp, err := f.h.CreateAttachmentUpload(p.ctx(f.ctx), connect.NewRequest(req))
	if err != nil {
		return nil, err
	}
	return resp.Msg, nil
}

func (f h3Fixture) confirm(p h3Person, id string) (*notesv1.ConfirmAttachmentUploadResponse, error) {
	resp, err := f.h.ConfirmAttachmentUpload(p.ctx(f.ctx), connect.NewRequest(&notesv1.ConfirmAttachmentUploadRequest{AttachmentId: id}))
	if err != nil {
		return nil, err
	}
	return resp.Msg, nil
}

func uploadKeyOf(t *testing.T, link string) string {
	t.Helper()
	u, err := url.Parse(link)
	if err != nil {
		t.Fatal(err)
	}
	return strings.TrimPrefix(u.Path, "/attachments/")
}

func TestAttachmentUploadAgainstPostgres(t *testing.T) {
	f := h3NewFixture(t)
	missing := h3Want{connect.CodeNotFound, "", "that attachment does not exist"}

	resp, err := f.create(f.editor, &notesv1.CreateAttachmentUploadRequest{FileName: " a/b.png ", ContentType: " IMAGE/PNG ", SizeBytes: int32(len(h3PNG))})
	if err != nil {
		t.Fatal(err)
	}
	a := resp.GetAttachment()
	if a.GetFileName() != "ab.png" || a.GetContentType() != "image/png" || a.GetNoteId() != f.note || a.GetUploadedByUserId() != f.editor.id {
		t.Fatalf("attachment = %v", a)
	}
	if !strings.Contains(resp.GetUploadUrl(), "size=64") || !strings.HasPrefix(uploadKeyOf(t, resp.GetUploadUrl()), "uploads/") {
		t.Fatalf("the upload URL is not signed for the declared size: %s", resp.GetUploadUrl())
	}
	_, err = f.create(f.viewer, &notesv1.CreateAttachmentUploadRequest{FileName: "x.txt", ContentType: "text/plain", SizeBytes: 1})
	h3Expect(t, err, h3Want{connect.CodePermissionDenied, ReasonViewOnly, "this note is shared with you to view, not to edit"})
	_, err = f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{NoteId: "x", FileName: "a", ContentType: " Text/HTML "})
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", `unsupported content_type "text/html"`})

	_, err = f.confirm(f.editor, a.GetId())
	h3Expect(t, err, h3Want{connect.CodeFailedPrecondition, "", "nothing has been uploaded yet"})
	_, err = f.confirm(f.owner, a.GetId())
	h3Expect(t, err, missing)
	_, err = f.h.GetAttachmentUrl(f.owner.ctx(f.ctx), connect.NewRequest(&notesv1.GetAttachmentUrlRequest{AttachmentId: a.GetId()}))
	h3Expect(t, err, missing)
	_, err = f.h.GetAttachmentUrl(f.owner.ctx(f.ctx), connect.NewRequest(&notesv1.GetAttachmentUrlRequest{AttachmentId: "a"}))
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", "attachment_id is not a valid id"})

	uploadKey := uploadKeyOf(t, resp.GetUploadUrl())
	f.store.set(uploadKey, h3PNG)
	var idle atomic.Int32
	f.store.duringOps = func(string) {
		var n int32
		if err := f.pool.QueryRow(context.Background(),
			"SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state LIKE 'idle in transaction%'").Scan(&n); err == nil && n > 0 {
			idle.Add(n)
		}
	}
	confirmed, err := f.confirm(f.editor, a.GetId())
	if err != nil {
		t.Fatal(err)
	}
	f.store.duringOps = nil
	if idle.Load() != 0 {
		t.Fatal("a storage call ran while a transaction was open (O6)")
	}
	if confirmed.GetAttachment().GetId() != a.GetId() || f.store.has(uploadKey) {
		t.Fatalf("confirm: %v, upload still there: %v", confirmed, f.store.has(uploadKey))
	}
	again, err := f.confirm(f.editor, a.GetId())
	if err != nil || again.GetAttachment().GetCreatedAt().AsTime() != confirmed.GetAttachment().GetCreatedAt().AsTime() {
		t.Fatalf("a second confirm: %v %v", again, err)
	}

	list, err := f.h.ListAttachments(f.viewer.ctx(f.ctx), connect.NewRequest(&notesv1.ListAttachmentsRequest{NoteId: f.note}))
	if err != nil || len(list.Msg.GetAttachments()) != 1 {
		t.Fatalf("ListAttachments = %v %v", list, err)
	}
	link, err := f.h.GetAttachmentUrl(f.viewer.ctx(f.ctx), connect.NewRequest(&notesv1.GetAttachmentUrlRequest{AttachmentId: a.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(link.Msg.GetUrl(), url.QueryEscape("inline; filename*=UTF-8''ab.png")) {
		t.Fatalf("download link = %s", link.Msg.GetUrl())
	}

	fake, err := f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{FileName: "fake.pdf", ContentType: "application/pdf", SizeBytes: 5})
	if err != nil {
		t.Fatal(err)
	}
	fakeKey := uploadKeyOf(t, fake.GetUploadUrl())
	f.store.set(fakeKey, []byte("hello"))
	_, err = f.confirm(f.owner, fake.GetAttachment().GetId())
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", "the uploaded file does not match the declared size and type"})
	_, err = f.confirm(f.owner, fake.GetAttachment().GetId())
	h3Expect(t, err, h3Want{connect.CodeFailedPrecondition, "", "nothing has been uploaded yet"})

	long, err := f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{FileName: "big.txt", ContentType: "text/plain", SizeBytes: 3})
	if err != nil {
		t.Fatal(err)
	}
	longKey := uploadKeyOf(t, long.GetUploadUrl())
	f.store.set(longKey, []byte("four"))
	_, err = f.confirm(f.owner, long.GetAttachment().GetId())
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", "the uploaded file does not match the declared size and type"})
	if f.store.has(longKey) {
		t.Fatal("a refused upload was left in the store")
	}
}

func TestAttachmentConfirmRetryAfterStorageStepAgainstPostgres(t *testing.T) {
	f := h3NewFixture(t)
	resp, err := f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{FileName: "a.txt", ContentType: "text/plain", SizeBytes: 5})
	if err != nil {
		t.Fatal(err)
	}
	var objectKey string
	if err := f.pool.QueryRow(f.ctx, "SELECT object_key FROM note_attachments WHERE id = $1::bigint", resp.GetAttachment().GetId()).Scan(&objectKey); err != nil {
		t.Fatal(err)
	}
	f.store.set(objectKey, []byte("hello"))
	if _, err := f.confirm(f.owner, resp.GetAttachment().GetId()); err != nil {
		t.Fatalf("a confirm whose storage step already succeeded did not complete: %v", err)
	}
	if !f.store.has(objectKey) {
		t.Fatal("the verified object was removed")
	}

	f.store.failWith = fmt.Errorf("connection refused")
	second, err := f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{FileName: "b.txt", ContentType: "text/plain", SizeBytes: 5})
	h3Expect(t, err, h3Want{connect.CodeUnavailable, ReasonImageStorageUnavailable, "file storage is unavailable"})
	if second != nil {
		t.Fatal("a failed signature returned a response")
	}
	var rows int
	if err := f.pool.QueryRow(f.ctx, "SELECT count(*) FROM note_attachments").Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 1 {
		t.Fatalf("a failed signature left a row behind (%d rows)", rows)
	}
}

func TestAttachmentClientUploadIDAgainstPostgres(t *testing.T) {
	f := h3NewFixture(t)
	req := func() *notesv1.CreateAttachmentUploadRequest {
		return &notesv1.CreateAttachmentUploadRequest{FileName: "photo.png", ContentType: "image/png", SizeBytes: int32(len(h3PNG)), ClientUploadId: "up-1"}
	}
	first, err := f.create(f.owner, req())
	if err != nil {
		t.Fatal(err)
	}
	second, err := f.create(f.owner, req())
	if err != nil {
		t.Fatal(err)
	}
	if first.GetAttachment().GetId() != second.GetAttachment().GetId() || uploadKeyOf(t, first.GetUploadUrl()) != uploadKeyOf(t, second.GetUploadUrl()) {
		t.Fatal("a retried client_upload_id made a second upload")
	}
	theirs, err := f.create(f.editor, req())
	if err != nil || theirs.GetAttachment().GetId() == first.GetAttachment().GetId() {
		t.Fatalf("client_upload_id was shared across users: %v", err)
	}
	for _, change := range []func(*notesv1.CreateAttachmentUploadRequest){
		func(r *notesv1.CreateAttachmentUploadRequest) { r.FileName = "other.png" },
		func(r *notesv1.CreateAttachmentUploadRequest) { r.ContentType = "image/jpeg" },
		func(r *notesv1.CreateAttachmentUploadRequest) { r.SizeBytes = 9 },
	} {
		changed := req()
		change(changed)
		_, err := f.create(f.owner, changed)
		h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", "client_upload_id was already used for another file"})
	}
	f.store.set(uploadKeyOf(t, first.GetUploadUrl()), h3PNG)
	if _, err := f.confirm(f.owner, first.GetAttachment().GetId()); err != nil {
		t.Fatal(err)
	}
	after, err := f.create(f.owner, req())
	if err != nil || after.GetAttachment().GetId() == first.GetAttachment().GetId() {
		t.Fatalf("a confirmed upload was reused: %v", err)
	}
	var pending int
	if err := f.pool.QueryRow(f.ctx, "SELECT count(*) FROM note_attachments WHERE client_upload_id = 'up-1' AND confirmed_at IS NULL").Scan(&pending); err != nil {
		t.Fatal(err)
	}
	if pending != 2 {
		t.Fatalf("pending rows for up-1 = %d, want one per user", pending)
	}
}

func TestImageUploadAgainstPostgres(t *testing.T) {
	f := h3NewFixture(t)
	upload := func(p h3Person, note string, data []byte, contentType string) (string, error) {
		resp, err := f.h.UploadNoteImage(p.ctx(f.ctx), connect.NewRequest(&notesv1.UploadNoteImageRequest{NoteId: note, Image: data, ContentType: contentType}))
		if err != nil {
			return "", err
		}
		return resp.Msg.GetImageUrl(), nil
	}
	first, err := upload(f.editor, f.note, h3PNG, " Image/PNG ")
	if err != nil {
		t.Fatal(err)
	}
	again, err := upload(f.owner, f.note, h3PNG, "image/png")
	if err != nil || again != first || !strings.HasPrefix(first, "attachment:") {
		t.Fatalf("the same bytes made another attachment: %s %s %v", first, again, err)
	}
	_, err = upload(f.viewer, f.note, h3PNG, "image/png")
	h3Expect(t, err, h3Want{connect.CodePermissionDenied, ReasonViewOnly, "this note is shared with you to view, not to edit"})
	_, err = upload(f.owner, "i", h3PNG, "image/png")
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", "note_id is not a valid id"})
	stranger := h3NewPerson(t, h3NewFamily(t))
	_, err = upload(stranger, f.note, []byte{0xFF, 0xD8, 0xFF, 1}, "image/png")
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, ReasonUnsupportedImageType, "image bytes are not a image/png file"})
	_, err = upload(stranger, f.note, h3PNG, "image/png")
	h3Expect(t, err, h3Want{connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist"})

	var name, key string
	var stored []byte
	if err := f.pool.QueryRow(f.ctx, "SELECT file_name, object_key FROM note_attachments WHERE id = $1::bigint", strings.TrimPrefix(first, "attachment:")).Scan(&name, &key); err != nil {
		t.Fatal(err)
	}
	f.store.mu.Lock()
	stored = f.store.objects[key]
	f.store.mu.Unlock()
	if name != "image.png" || !strings.HasPrefix(key, f.owner.family+"/"+f.note+"/") || !bytes.Equal(stored, h3PNG) {
		t.Fatalf("image row %q %q, stored %d bytes", name, key, len(stored))
	}
}

func TestAttachmentOversizedPutIsRefusedByTheStore(t *testing.T) {
	endpoint := os.Getenv("NOTES_TEST_STORAGE_ENDPOINT")
	if endpoint == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("NOTES_TEST_STORAGE_ENDPOINT is not set, and REQUIRE_INTEGRATION is set")
		}
		t.Skip("NOTES_TEST_STORAGE_ENDPOINT is not set")
	}
	f := h3NewFixture(t)
	private, err := storage.NewPrivate(storage.Config{
		Endpoint:  endpoint,
		AccessKey: os.Getenv("NOTES_TEST_STORAGE_ACCESS_KEY"),
		SecretKey: os.Getenv("NOTES_TEST_STORAGE_SECRET_KEY"),
	}, "notes-attachments-test")
	if err != nil {
		t.Fatal(err)
	}
	f.h = New(Options{Attachments: private, Pool: f.pool})
	resp, err := f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{FileName: "a.png", ContentType: "image/png", SizeBytes: int32(len(h3PNG))})
	if err != nil {
		t.Fatal(err)
	}
	put := func(body []byte) int {
		req, err := http.NewRequest(http.MethodPut, resp.GetUploadUrl(), bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.ContentLength = int64(len(body))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			return 0
		}
		_, _ = io.Copy(io.Discard, res.Body)
		_ = res.Body.Close()
		return res.StatusCode
	}
	if status := put(append(append([]byte{}, h3PNG...), bytes.Repeat([]byte{1}, 8<<20)...)); status >= 200 && status < 300 {
		t.Fatalf("an oversized PUT was accepted (%d)", status)
	}
	_, err = f.confirm(f.owner, resp.GetAttachment().GetId())
	h3Expect(t, err, h3Want{connect.CodeFailedPrecondition, "", "nothing has been uploaded yet"})
	if status := put(h3PNG); status != http.StatusOK {
		t.Fatalf("the declared PUT answered %d", status)
	}
	if _, err := f.confirm(f.owner, resp.GetAttachment().GetId()); err != nil {
		t.Fatal(err)
	}
}

func TestImageKeyTellsImagesFromFiles(t *testing.T) {
	for key, want := range map[string]bool{
		attachments.ImageKey("fam", 7, []byte("x"), ".png"): true,
		"fam/7/2d711642b726b04401627ca9fbac32f5.jpg":        true,
		"fam/7/0b9c2625-dc21-4a83-8a4b-3d4d2f8e3a11":        false,
		"fam/7/2d711642b726b04401627ca9fbac32f5.pdf":        false,
		"fam/7/2d711642b726b04401627ca9fbac32f.png":         false,
	} {
		if got := attachments.IsImageKey(key); got != want {
			t.Fatalf("IsImageKey(%q) = %v, want %v", key, got, want)
		}
	}
}

func TestViewersSeeOnlyImagesTheNoteShows(t *testing.T) {
	f := h3NewFixture(t)
	image, err := f.h.UploadNoteImage(f.editor.ctx(f.ctx), connect.NewRequest(&notesv1.UploadNoteImageRequest{NoteId: f.note, Image: h3PNG, ContentType: "image/png"}))
	if err != nil {
		t.Fatal(err)
	}
	imageID := strings.TrimPrefix(image.Msg.GetImageUrl(), "attachment:")
	file, err := f.create(f.owner, &notesv1.CreateAttachmentUploadRequest{FileName: "a.png", ContentType: "image/png", SizeBytes: int32(len(h3PNG))})
	if err != nil {
		t.Fatal(err)
	}
	f.store.mu.Lock()
	f.store.objects[uploadKeyOf(t, file.GetUploadUrl())] = h3PNG
	f.store.mu.Unlock()
	if _, err := f.confirm(f.owner, file.GetAttachment().GetId()); err != nil {
		t.Fatal(err)
	}
	fileID := file.GetAttachment().GetId()

	listed := func(p h3Person) string {
		t.Helper()
		resp, err := f.h.ListAttachments(p.ctx(f.ctx), connect.NewRequest(&notesv1.ListAttachmentsRequest{NoteId: f.note}))
		if err != nil {
			t.Fatal(err)
		}
		ids := []string{}
		for _, a := range resp.Msg.GetAttachments() {
			ids = append(ids, a.GetId())
		}
		return strings.Join(ids, ",")
	}
	link := func(p h3Person, id string) error {
		_, err := f.h.GetAttachmentUrl(p.ctx(f.ctx), connect.NewRequest(&notesv1.GetAttachmentUrlRequest{AttachmentId: id}))
		return err
	}
	setBlocks := func(blocks string) {
		t.Helper()
		if _, err := f.pool.Exec(f.ctx, "UPDATE notes SET blocks = $1 WHERE id = $2::bigint", blocks, f.note); err != nil {
			t.Fatal(err)
		}
	}
	missing := h3Want{connect.CodeNotFound, "", "that attachment does not exist"}
	both := imageID + "," + fileID

	for _, p := range []h3Person{f.owner, f.editor} {
		if got := listed(p); got != both {
			t.Fatalf("an editor lists %s, want %s", got, both)
		}
		if err := link(p, imageID); err != nil {
			t.Fatalf("an editor cannot open an image no block shows: %v", err)
		}
	}
	if got := listed(f.viewer); got != fileID {
		t.Fatalf("a viewer lists %s before any block shows the image", got)
	}
	h3Expect(t, link(f.viewer, imageID), missing)
	if err := link(f.viewer, fileID); err != nil {
		t.Fatalf("a viewer cannot open a file attachment: %v", err)
	}

	setBlocks(`[{"id":"i","type":"BLOCK_TYPE_IMAGE","imageUrl":"attachment:` + imageID + `","revision":1}]`)
	if got := listed(f.viewer); got != both {
		t.Fatalf("a viewer lists %s while a block shows the image", got)
	}
	if err := link(f.viewer, imageID); err != nil {
		t.Fatalf("a viewer cannot open an image the note shows: %v", err)
	}

	setBlocks(`[{"id":"p","type":"BLOCK_TYPE_PARAGRAPH","text":"attachment:` + imageID + `","revision":1}]`)
	if got := listed(f.viewer); got != fileID {
		t.Fatalf("a viewer lists %s after the image block was removed", got)
	}
	h3Expect(t, link(f.viewer, imageID), missing)
}
