//go:build parity

package parity

import (
	"bytes"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

var pngBytes = append([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}, bytes.Repeat([]byte{7}, 56)...)

func createUpload(t *testing.T, u *User, req *notesv1.CreateAttachmentUploadRequest) (*notesv1.CreateAttachmentUploadResponse, []byte) {
	t.Helper()
	var resp notesv1.CreateAttachmentUploadResponse
	raw := u.Call("CreateAttachmentUpload", req, &resp)
	return &resp, raw
}

func put(t *testing.T, target string, body []byte, length int64) int {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, target, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.ContentLength = length
	res, err := httpClient.Do(req)
	if err != nil {
		return 0
	}
	io.Copy(io.Discard, res.Body)
	res.Body.Close()
	return res.StatusCode
}

func fetch(t *testing.T, target string) (int, http.Header, []byte) {
	t.Helper()
	res, err := httpClient.Get(target)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res.StatusCode, res.Header, body
}

var uuidPath = regexp.MustCompile(`^/notes-attachments/uploads/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func checkSigned(t *testing.T, raw string, expires string, method string) *url.URL {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		t.Fatalf("%s URL %q is not absolute", method, raw)
	}
	q := u.Query()
	if q.Get("X-Amz-Algorithm") != "AWS4-HMAC-SHA256" || q.Get("X-Amz-Expires") != expires || q.Get("X-Amz-Signature") == "" {
		t.Fatalf("%s URL is not a SigV4 presign valid for %ss: %s", method, expires, raw)
	}
	return u
}

func within(t *testing.T, what string, got time.Time, want time.Duration) {
	t.Helper()
	delta := time.Until(got) - want
	if delta < -30*time.Second || delta > 30*time.Second {
		t.Fatalf("%s = %v, want about now + %s", what, got, want)
	}
}

func TestAttachments(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Files"})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)

		resp, raw := createUpload(t, editor, &notesv1.CreateAttachmentUploadRequest{
			NoteId: note.GetId(), FileName: " a/b\\c​\x07.png ", ContentType: " IMAGE/PNG ", SizeBytes: int32(len(pngBytes)),
		})
		Shape(t, raw, M{
			"attachment": JAttachment(M{"noteId": note.GetId(), "fileName": "abc.png", "contentType": "image/png",
				"sizeBytes": len(pngBytes), "uploadedByUserId": editor.ID}),
			"uploadUrl": "<url>", "expiresAt": "<ts>",
		})
		within(t, "upload expires_at", resp.GetExpiresAt().AsTime(), 10*time.Minute)
		upload := checkSigned(t, resp.GetUploadUrl(), "600", "upload")
		if !uuidPath.MatchString(upload.Path) {
			t.Fatalf("upload path %q is not /notes-attachments/uploads/<uuid>", upload.Path)
		}
		if signed := upload.Query().Get("X-Amz-SignedHeaders"); !strings.Contains(signed, "content-length") || !strings.Contains(signed, "host") {
			t.Fatalf("upload URL does not sign the length: %s", signed)
		}
		attachment := resp.GetAttachment()

		pending := Want{Code: "failed_precondition", Message: "nothing has been uploaded yet"}
		Expect(t, editor.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: attachment.GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}), pending)
		missing := Want{Code: "not_found", Message: "that attachment does not exist"}
		Expect(t, owner.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: attachment.GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}), missing)
		Expect(t, owner.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: attachment.GetId()}, &notesv1.GetAttachmentUrlResponse{}), missing)
		var list notesv1.ListAttachmentsResponse
		raw = viewer.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"attachments": L{}})

		if status := put(t, resp.GetUploadUrl(), append(append([]byte{}, pngBytes...), 1, 2, 3), int64(len(pngBytes)+3)); status >= 200 && status < 300 {
			t.Fatalf("an upload longer than the declared size was accepted (%d)", status)
		}
		if status := put(t, resp.GetUploadUrl(), pngBytes, int64(len(pngBytes))); status != http.StatusOK {
			t.Fatalf("upload PUT answered %d", status)
		}
		var confirmed notesv1.ConfirmAttachmentUploadResponse
		raw = editor.Call("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: attachment.GetId()}, &confirmed)
		Shape(t, raw, M{"attachment": JAttachment(M{"id": attachment.GetId(), "noteId": note.GetId(), "fileName": "abc.png",
			"contentType": "image/png", "sizeBytes": len(pngBytes), "uploadedByUserId": editor.ID})})
		again := editor.Call("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: attachment.GetId()}, &confirmed)
		Shape(t, again, Decode(t, raw))

		raw = viewer.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"attachments": L{JAttachment(M{"id": attachment.GetId(), "noteId": note.GetId(), "fileName": "abc.png",
			"contentType": "image/png", "sizeBytes": len(pngBytes), "uploadedByUserId": editor.ID})}})

		var link notesv1.GetAttachmentUrlResponse
		raw = viewer.Call("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: attachment.GetId()}, &link)
		Shape(t, raw, M{"url": "<url>", "expiresAt": "<ts>"})
		within(t, "download expires_at", link.GetExpiresAt().AsTime(), 5*time.Minute)
		download := checkSigned(t, link.GetUrl(), "300", "download")
		if !strings.HasPrefix(download.Path, "/notes-attachments/"+h.ID+"/"+note.GetId()+"/") {
			t.Fatalf("download path %q is not in the private attachments bucket under family/note", download.Path)
		}
		if download.Host != upload.Host {
			t.Fatalf("upload and download hosts differ: %s vs %s", upload.Host, download.Host)
		}
		status, header, body := fetch(t, link.GetUrl())
		if status != http.StatusOK || !bytes.Equal(body, pngBytes) {
			t.Fatalf("download answered %d with %d bytes", status, len(body))
		}
		if header.Get("Content-Type") != "image/png" || header.Get("Content-Disposition") != "inline; filename*=UTF-8''abc.png" {
			t.Fatalf("download headers: %q %q", header.Get("Content-Type"), header.Get("Content-Disposition"))
		}
		unsigned := *download
		unsigned.RawQuery = ""
		if status, _, _ := fetch(t, unsigned.String()); status == http.StatusOK {
			t.Fatalf("the attachments bucket serves objects without a signature")
		}

		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: attachment.GetId()}, &notesv1.GetAttachmentUrlResponse{}), missing)
		Expect(t, stranger.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: attachment.GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}), missing)
		Expect(t, stranger.Refuse("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &notesv1.ListAttachmentsResponse{}), noteNotFound)
		Expect(t, owner.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: "999999999"}, &notesv1.GetAttachmentUrlResponse{}), missing)
		Expect(t, owner.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: "a"}, &notesv1.GetAttachmentUrlResponse{}),
			Want{Code: "invalid_argument", Message: "attachment_id is not a valid id"})
		Expect(t, owner.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: "999999999"}, &notesv1.ConfirmAttachmentUploadResponse{}), missing)

		doc, _ := createUpload(t, owner, &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "звіт 2026.txt", ContentType: "text/plain", SizeBytes: 5})
		put(t, doc.GetUploadUrl(), []byte("hello"), 5)
		owner.Call("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: doc.GetAttachment().GetId()}, &confirmed)
		owner.Call("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: doc.GetAttachment().GetId()}, &link)
		_, header, body = fetch(t, link.GetUrl())
		if string(body) != "hello" || header.Get("Content-Disposition") != "attachment; filename*=UTF-8''%D0%B7%D0%B2%D1%96%D1%82%202026.txt" {
			t.Fatalf("text download: %q %q", body, header.Get("Content-Disposition"))
		}
		owner.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		if len(list.GetAttachments()) != 2 || list.GetAttachments()[0].GetId() != attachment.GetId() {
			t.Fatalf("attachments are not listed in id order: %v", list.GetAttachments())
		}

		fake, _ := createUpload(t, owner, &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "fake.pdf", ContentType: "application/pdf", SizeBytes: 5})
		put(t, fake.GetUploadUrl(), []byte("hello"), 5)
		Expect(t, owner.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: fake.GetAttachment().GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}),
			Want{Code: "invalid_argument", Message: "the uploaded file does not match the declared size and type"})
		Expect(t, owner.Refuse("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: fake.GetAttachment().GetId()}, &notesv1.ConfirmAttachmentUploadResponse{}), pending)

		Expect(t, viewer.Refuse("CreateAttachmentUpload", &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "x.txt", ContentType: "text/plain", SizeBytes: 1}, &notesv1.CreateAttachmentUploadResponse{}), viewOnly)
		owner.Call("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: getNote(t, owner, note.GetId()).GetShares()[0].GetId()}, &notesv1.UnshareResponse{})
		Expect(t, editor.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: attachment.GetId()}, &notesv1.GetAttachmentUrlResponse{}), missing)
		Expect(t, editor.Refuse("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &notesv1.ListAttachmentsResponse{}), noteNotFound)
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: attachment.GetId()}, &notesv1.GetAttachmentUrlResponse{}), missing)
		Expect(t, owner.Refuse("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &notesv1.ListAttachmentsResponse{}), noteNotFound)
	})
}

func TestAttachmentsValidation(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	owner := h.Owner
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Rules"})
	refuse := func(req *notesv1.CreateAttachmentUploadRequest, want Want) {
		t.Helper()
		Expect(t, owner.Refuse("CreateAttachmentUpload", req, &notesv1.CreateAttachmentUploadResponse{}), want)
	}
	name := Want{Code: "invalid_argument", Message: "file_name holds 1 to 255 characters"}
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: " / \\ ​ ", ContentType: "text/plain", SizeBytes: 1}, name)
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: strings.Repeat("ф", 256), ContentType: "bogus", SizeBytes: 0}, name)
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: "x", FileName: "a", ContentType: " Text/HTML ", SizeBytes: 0},
		Want{Code: "invalid_argument", Message: `unsupported content_type "text/html"`})
	size := Want{Code: "invalid_argument", Message: "size_bytes must be between 1 and 26214400"}
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "a", ContentType: "text/plain", SizeBytes: 0}, size)
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "a", ContentType: "text/plain", SizeBytes: -1}, size)
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "a", ContentType: "text/plain", SizeBytes: 26214401}, size)
	clientID := Want{Code: "invalid_argument", Message: "client_upload_id holds 1 to 64 letters, digits, '-' or '_'"}
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "a", ContentType: "text/plain", SizeBytes: 1, ClientUploadId: "has space"}, clientID)
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "a", ContentType: "text/plain", SizeBytes: 1, ClientUploadId: strings.Repeat("u", 65)}, clientID)
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: "x", FileName: "a", ContentType: "text/plain", SizeBytes: 1},
		Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
	refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: "999999999", FileName: "a", ContentType: "text/plain", SizeBytes: 1}, noteNotFound)
	resp, _ := createUpload(t, owner, &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: strings.Repeat("ф", 255), ContentType: "video/mp4", SizeBytes: 26214400, ClientUploadId: strings.Repeat("u", 64)})
	if resp.GetAttachment().GetSizeBytes() != 26214400 {
		t.Fatalf("the size limit is not inclusive")
	}
	for _, ct := range []string{"image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "application/pdf", "text/plain", "text/csv",
		"audio/mpeg", "audio/mp4", "video/mp4", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
		"application/vnd.oasis.opendocument.text", "application/vnd.oasis.opendocument.spreadsheet"} {
		createUpload(t, owner, &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "f", ContentType: ct, SizeBytes: 1})
	}
	for _, ct := range []string{"application/zip", "image/svg+xml", "application/octet-stream", ""} {
		refuse(&notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "f", ContentType: ct, SizeBytes: 1},
			Want{Code: "invalid_argument", Message: `unsupported content_type "` + ct + `"`})
	}
}

func TestAttachmentsClientUploadID(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, editor := h.Owner, h.Members[0]
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Retries"})
	shareNote(t, owner, note.GetId(), editor, edit)
	req := &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "photo.png", ContentType: "image/png", SizeBytes: int32(len(pngBytes)), ClientUploadId: "up-1"}
	first, _ := createUpload(t, owner, req)
	second, _ := createUpload(t, owner, req)
	if second.GetAttachment().GetId() != first.GetAttachment().GetId() {
		t.Fatalf("a retried client_upload_id made a second attachment")
	}
	firstURL, _ := url.Parse(first.GetUploadUrl())
	secondURL, _ := url.Parse(second.GetUploadUrl())
	if firstURL.Path != secondURL.Path {
		t.Fatalf("a retry signed a different object: %s vs %s", firstURL.Path, secondURL.Path)
	}
	theirs, _ := createUpload(t, editor, req)
	if theirs.GetAttachment().GetId() == first.GetAttachment().GetId() {
		t.Fatalf("client_upload_id is shared across users")
	}
	plain := &notesv1.CreateAttachmentUploadRequest{NoteId: note.GetId(), FileName: "photo.png", ContentType: "image/png", SizeBytes: int32(len(pngBytes))}
	a, _ := createUpload(t, owner, plain)
	b, _ := createUpload(t, owner, plain)
	if a.GetAttachment().GetId() == b.GetAttachment().GetId() {
		t.Fatalf("uploads without a client id were merged")
	}
	for _, changed := range []*notesv1.CreateAttachmentUploadRequest{
		{NoteId: note.GetId(), FileName: "other.png", ContentType: "image/png", SizeBytes: int32(len(pngBytes)), ClientUploadId: "up-1"},
		{NoteId: note.GetId(), FileName: "photo.png", ContentType: "image/jpeg", SizeBytes: int32(len(pngBytes)), ClientUploadId: "up-1"},
		{NoteId: note.GetId(), FileName: "photo.png", ContentType: "image/png", SizeBytes: 9, ClientUploadId: "up-1"},
	} {
		Expect(t, owner.Refuse("CreateAttachmentUpload", changed, &notesv1.CreateAttachmentUploadResponse{}),
			Want{Code: "invalid_argument", Message: "client_upload_id was already used for another file"})
	}
	put(t, second.GetUploadUrl(), pngBytes, int64(len(pngBytes)))
	owner.Call("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: first.GetAttachment().GetId()}, &notesv1.ConfirmAttachmentUploadResponse{})
	after, _ := createUpload(t, owner, req)
	if after.GetAttachment().GetId() == first.GetAttachment().GetId() {
		t.Fatalf("a confirmed upload was reused for a new one")
	}
	other := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Elsewhere"})
	req.NoteId = other.GetId()
	elsewhere, _ := createUpload(t, owner, req)
	if elsewhere.GetAttachment().GetId() == after.GetAttachment().GetId() {
		t.Fatalf("client_upload_id crossed notes")
	}
}

func TestImages(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Pictures"})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)

		var uploaded notesv1.UploadNoteImageResponse
		raw := editor.Call("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: pngBytes, ContentType: " Image/PNG "}, &uploaded)
		Shape(t, raw, M{"imageUrl": Re(`^attachment:[1-9][0-9]*$`)})
		id := strings.TrimPrefix(uploaded.GetImageUrl(), "attachment:")
		var again notesv1.UploadNoteImageResponse
		owner.Call("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: pngBytes, ContentType: "image/png"}, &again)
		if again.GetImageUrl() != uploaded.GetImageUrl() {
			t.Fatalf("the same image bytes made a second attachment: %s vs %s", again.GetImageUrl(), uploaded.GetImageUrl())
		}
		shown := L{JAttachment(M{"id": id, "noteId": note.GetId(), "fileName": "image.png", "contentType": "image/png",
			"sizeBytes": len(pngBytes), "uploadedByUserId": editor.ID})}
		var list notesv1.ListAttachmentsResponse
		raw = editor.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"attachments": shown})
		raw = viewer.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"attachments": L{}})
		missing := Want{Code: "not_found", Message: "that attachment does not exist"}
		Expect(t, viewer.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: id}, &notesv1.GetAttachmentUrlResponse{}), missing)

		var placed notesv1.UpdateNoteResponse
		owner.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), ExpectedVersion: getNote(t, owner, note.GetId()).GetVersion(),
			Blocks: []*notesv1.Block{{Id: "i", Type: notesv1.BlockType_BLOCK_TYPE_IMAGE, ImageUrl: uploaded.GetImageUrl()}}}, &placed)
		raw = viewer.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"attachments": shown})
		var link notesv1.GetAttachmentUrlResponse
		viewer.Call("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: id}, &link)
		download := checkSigned(t, link.GetUrl(), "300", "image")
		if !regexp.MustCompile(`^/notes-attachments/` + h.ID + `/` + note.GetId() + `/[0-9a-f]{32}\.png$`).MatchString(download.Path) {
			t.Fatalf("image object path %q is not family/note/<sha256 prefix>.png in the private bucket", download.Path)
		}
		status, header, body := fetch(t, link.GetUrl())
		if status != http.StatusOK || !bytes.Equal(body, pngBytes) || header.Get("Content-Disposition") != "inline; filename*=UTF-8''image.png" {
			t.Fatalf("image download: %d %q", status, header.Get("Content-Disposition"))
		}
		owner.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), ExpectedVersion: placed.GetNote().GetVersion(),
			Blocks: []*notesv1.Block{paragraph("p", uploaded.GetImageUrl())}}, &notesv1.UpdateNoteResponse{})
		raw = viewer.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"attachments": L{}})
		Expect(t, viewer.Refuse("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: id}, &notesv1.GetAttachmentUrlResponse{}), missing)
		editor.Call("GetAttachmentUrl", &notesv1.GetAttachmentUrlRequest{AttachmentId: id}, &link)

		other := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Same picture elsewhere"})
		var elsewhere notesv1.UploadNoteImageResponse
		owner.Call("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: other.GetId(), Image: pngBytes, ContentType: "image/png"}, &elsewhere)
		if elsewhere.GetImageUrl() == uploaded.GetImageUrl() {
			t.Fatalf("an image on another note reused the attachment")
		}

		Expect(t, viewer.Refuse("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: pngBytes, ContentType: "image/png"}, &notesv1.UploadNoteImageResponse{}), viewOnly)
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: pngBytes, ContentType: "image/png"}, &notesv1.UploadNoteImageResponse{}), noteNotFound)
		Expect(t, owner.Refuse("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: "i", Image: pngBytes, ContentType: "image/png"}, &notesv1.UploadNoteImageResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})

		jpeg := append([]byte{0xFF, 0xD8, 0xFF}, bytes.Repeat([]byte{1}, 20)...)
		gif := append([]byte("GIF89a"), bytes.Repeat([]byte{1}, 20)...)
		webp := append(append([]byte("RIFF\x00\x00\x00\x00"), []byte("WEBP")...), bytes.Repeat([]byte{1}, 20)...)
		for ct, data := range map[string][]byte{"image/jpeg": jpeg, "image/gif": gif, "image/webp": webp, "image/png": append(pngBytes, 9)} {
			var ok notesv1.UploadNoteImageResponse
			owner.Call("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: data, ContentType: ct}, &ok)
		}
		owner.Call("ListAttachments", &notesv1.ListAttachmentsRequest{NoteId: note.GetId()}, &list)
		names := []string{}
		for _, a := range list.GetAttachments() {
			names = append(names, a.GetFileName())
		}
		if len(names) != 5 {
			t.Fatalf("image attachments = %v", names)
		}

		refuse := func(u *User, req *notesv1.UploadNoteImageRequest, want Want) {
			t.Helper()
			Expect(t, u.Refuse("UploadNoteImage", req, &notesv1.UploadNoteImageResponse{}), want)
		}
		refuse(owner, &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: pngBytes, ContentType: "image/heic"},
			Want{Code: "invalid_argument", Reason: "unsupported_image_type", Message: `unsupported content_type "image/heic"`})
		refuse(owner, &notesv1.UploadNoteImageRequest{NoteId: "x", ContentType: "image/png"},
			Want{Code: "invalid_argument", Reason: "image_required", Message: "image is required"})
		refuse(owner, &notesv1.UploadNoteImageRequest{NoteId: "x", Image: bytes.Repeat([]byte{1}, 8<<20+1), ContentType: "image/png"},
			Want{Code: "invalid_argument", Reason: "image_too_large", Message: "image exceeds 8MB limit"})
		refuse(owner, &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: jpeg, ContentType: "image/png"},
			Want{Code: "invalid_argument", Reason: "unsupported_image_type", Message: "image bytes are not a image/png file"})
		refuse(owner, &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: []byte("GIF88a......"), ContentType: "image/gif"},
			Want{Code: "invalid_argument", Reason: "unsupported_image_type", Message: "image bytes are not a image/gif file"})
		refuse(owner, &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: []byte("RIFF"), ContentType: "image/webp"},
			Want{Code: "invalid_argument", Reason: "unsupported_image_type", Message: "image bytes are not a image/webp file"})
		refuse(stranger, &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: jpeg, ContentType: "image/png"},
			Want{Code: "invalid_argument", Reason: "unsupported_image_type", Message: "image bytes are not a image/png file"})
		refuse(NewUser(t, codec), &notesv1.UploadNoteImageRequest{NoteId: "x", Image: pngBytes, ContentType: "image/png"},
			Want{Code: "failed_precondition", Reason: "no_family", Message: "The caller belongs to no family yet."})
		big := append(append([]byte{}, pngBytes...), bytes.Repeat([]byte{0}, 8<<20-len(pngBytes))...)
		var max notesv1.UploadNoteImageResponse
		owner.Call("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: note.GetId(), Image: big, ContentType: "image/png"}, &max)
	})
}
