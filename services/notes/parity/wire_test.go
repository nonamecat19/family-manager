//go:build parity

package parity

import (
	"bytes"
	"net/http"
	"strings"
	"testing"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

type procedure struct {
	Name string
	In   func() proto.Message
	Out  func() proto.Message
}

func procedures(t testing.TB) []procedure {
	t.Helper()
	service := notesv1.File_notes_v1_notes_proto.Services().ByName("NotesService")
	if service == nil {
		t.Fatal("notes.v1.NotesService is not registered")
	}
	methods := service.Methods()
	out := make([]procedure, 0, methods.Len())
	for i := 0; i < methods.Len(); i++ {
		method := methods.Get(i)
		in := messageType(t, method.Input().FullName())
		res := messageType(t, method.Output().FullName())
		out = append(out, procedure{
			Name: string(method.Name()),
			In:   func() proto.Message { return in.New().Interface() },
			Out:  func() proto.Message { return res.New().Interface() },
		})
	}
	if len(out) != 35 {
		t.Fatalf("notes.v1 declares %d procedures, the parity suite covers 35", len(out))
	}
	return out
}

func messageType(t testing.TB, name protoreflect.FullName) protoreflect.MessageType {
	t.Helper()
	mt, err := protoregistry.GlobalTypes.FindMessageByName(name)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return mt
}

func TestWireUnauthenticated(t *testing.T) {
	env := Environment(t)
	for _, codec := range Codecs {
		for _, token := range []string{"", "not-a-jwt", "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln"} {
			client := &Client{Base: env.NotesURL, Codec: codec, Token: func() string { return token }}
			for _, p := range procedures(t) {
				body, _ := proto.Marshal(p.In())
				contentType := "application/proto"
				if codec == JSON {
					body = []byte("{}")
					contentType = "application/json"
				}
				status, header, raw, err := client.Post(NotesService+"/"+p.Name, contentType, body)
				if err != nil {
					t.Fatalf("%s: %v", p.Name, err)
				}
				ExpectUnauthenticated(t, status, header.Get("Content-Type"), raw)
			}
		}
	}
}

type emptyOutcome struct {
	want    *Want
	success func(t *testing.T, raw []byte)
}

func TestWireNoFamily(t *testing.T) {
	familyless := Want{Code: "failed_precondition", Reason: "no_family", Message: "The caller belongs to no family yet."}
	early := map[string]Want{
		"UploadNoteImage": {Code: "invalid_argument", Reason: "unsupported_image_type", Message: `unsupported content_type ""`},
	}
	EachCodec(t, func(t *testing.T, codec Codec) {
		u := NewUser(t, codec)
		if _, ok := u.Claims()["family_id"]; ok {
			t.Fatalf("a new user already carries a family_id claim")
		}
		for _, p := range procedures(t) {
			want, ok := early[p.Name]
			if !ok {
				want = familyless
			}
			t.Run(p.Name, func(t *testing.T) {
				Expect(t, u.Refuse(p.Name, p.In(), p.Out()), want)
			})
		}
	})
}

func TestWireEmptyRequests(t *testing.T) {
	invalidID := func(field string) *Want {
		return &Want{Code: "invalid_argument", Message: field + " is not a valid id"}
	}
	outcomes := map[string]emptyOutcome{
		"CreateNotebook":          {want: &Want{Code: "invalid_argument", Reason: "name_required", Message: "name is required"}},
		"UpdateNotebook":          {want: invalidID("notebook_id")},
		"DeleteNotebook":          {want: invalidID("notebook_id")},
		"CreateNote":              {want: &Want{Code: "invalid_argument", Reason: "title_required", Message: "a note needs a title or at least one block"}},
		"GetNote":                 {want: invalidID("note_id")},
		"UpdateNote":              {want: invalidID("note_id")},
		"ApplyNoteOps":            {want: invalidID("note_id")},
		"LinkBlockTask":           {want: &Want{Code: "invalid_argument", Message: "task_id is not a uuid"}},
		"MoveNote":                {want: invalidID("note_id")},
		"ToggleStar":              {want: invalidID("note_id")},
		"ArchiveNote":             {want: invalidID("note_id")},
		"DeleteNote":              {want: invalidID("note_id")},
		"RestoreNote":             {want: invalidID("note_id")},
		"PurgeNote":               {want: invalidID("note_id")},
		"ListNoteVersions":        {want: invalidID("note_id")},
		"GetNoteVersion":          {want: invalidID("note_id")},
		"RestoreNoteVersion":      {want: invalidID("note_id")},
		"UploadNoteImage":         {want: &Want{Code: "invalid_argument", Reason: "unsupported_image_type", Message: `unsupported content_type ""`}},
		"CreateAttachmentUpload":  {want: &Want{Code: "invalid_argument", Message: "file_name holds 1 to 255 characters"}},
		"ConfirmAttachmentUpload": {want: invalidID("attachment_id")},
		"ListAttachments":         {want: invalidID("note_id")},
		"GetAttachmentUrl":        {want: invalidID("attachment_id")},
		"Search":                  {want: &Want{Code: "invalid_argument", Reason: "query_required", Message: "query is required"}},
		"ShareNote":               {want: &Want{Code: "invalid_argument", Message: "subject must be MEMBER or FAMILY"}},
		"ShareNotebook":           {want: &Want{Code: "invalid_argument", Message: "subject must be MEMBER or FAMILY"}},
		"Unshare":                 {want: invalidID("share_id")},
		"ListShares":              {want: &Want{Code: "invalid_argument", Message: "exactly one of note_id and notebook_id is required"}},
		"AddComment":              {want: invalidID("note_id")},
		"ListComments":            {want: invalidID("note_id")},
		"ResolveComment":          {want: invalidID("comment_id")},
		"ListActivity":            {want: invalidID("note_id")},
		"ListNotebooks": {success: func(t *testing.T, raw []byte) {
			Shape(t, raw, M{"notebooks": L{JNotebook(M{"name": "Дім"})}})
		}},
		"ListNotes": {success: func(t *testing.T, raw []byte) {
			Shape(t, raw, M{"notes": L{}, "nextPageToken": ""})
		}},
		"ListNoteChanges": {success: func(t *testing.T, raw []byte) {
			Shape(t, raw, M{"notes": L{}, "notebooks": L{JNotebook(M{"name": "Дім"})}, "removedNoteIds": L{},
				"removedNotebookIds": L{}, "nextCursor": "<b64>", "hasMore": false})
		}},
		"ListSharedWithMe": {success: func(t *testing.T, raw []byte) {
			Shape(t, raw, M{"notes": L{}, "notebooks": L{}})
		}},
	}
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 0)
		for _, p := range procedures(t) {
			outcome, ok := outcomes[p.Name]
			if !ok {
				t.Fatalf("%s has no expected outcome for an empty request", p.Name)
			}
			t.Run(p.Name, func(t *testing.T) {
				raw, rerr := h.Owner.Do(p.Name, p.In(), p.Out())
				if outcome.want != nil {
					Expect(t, rerr, *outcome.want)
					return
				}
				if rerr != nil {
					t.Fatalf("unexpected error %v", rerr)
				}
				outcome.success(t, raw)
			})
		}
	})
}

func TestWireNUL(t *testing.T) {
	want := Want{Code: "invalid_argument", Message: "text must not contain the NUL character"}
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 0)
		Expect(t, h.Owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: "a\x00b"}, &notesv1.CreateNoteResponse{}), want)
		Expect(t, h.Owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{
			Title:  "fine",
			Blocks: []*notesv1.Block{{Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: "x\x00"}},
		}, &notesv1.CreateNoteResponse{}), want)
		Expect(t, h.Owner.Refuse("ApplyNoteOps", &notesv1.ApplyNoteOpsRequest{
			NoteId: "1",
			Ops:    []*notesv1.NoteOp{{OpId: "o", Op: &notesv1.NoteOp_SetTitle{SetTitle: &notesv1.SetTitleOp{Title: "\x00"}}}},
		}, &notesv1.ApplyNoteOpsResponse{}), want)
		Expect(t, h.Owner.Refuse("Search", &notesv1.SearchRequest{Query: "\x00"}, &notesv1.SearchResponse{}), want)
		stranger := NewUser(t, codec)
		Expect(t, stranger.Refuse("CreateNotebook", &notesv1.CreateNotebookRequest{Name: "\x00"}, &notesv1.CreateNotebookResponse{}), want)
	})
}

func TestWireUnknownProcedure(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	for _, path := range []string{NotesService + "/NoSuchMethod", "notes.v1.NoSuchService/ListNotes"} {
		status, header, raw, err := h.Owner.Notes().Post(path, "application/json", []byte("{}"))
		if err != nil {
			t.Fatal(err)
		}
		if status == http.StatusNotFound {
			continue
		}
		got := ParseError(status, header.Get("Content-Type"), raw)
		if got.Code != "unimplemented" || status != http.StatusNotImplemented {
			t.Fatalf("%s answered %d %s, want 501 unimplemented (Java) or 404 (connect-go, ADR 0026)", path, status, raw)
		}
	}
}

func TestWireBodyLimits(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	client := h.Owner.Notes()
	over := bytes.Repeat([]byte("a"), 12<<20+16)
	body := append(append([]byte(`{"query":"`), over...), []byte(`"}`)...)
	status, header, raw, err := client.Post(NotesService+"/Search", "application/json", body)
	if err != nil {
		t.Fatal(err)
	}
	got := ParseError(status, header.Get("Content-Type"), raw)
	if got.Code != "resource_exhausted" || status != http.StatusTooManyRequests {
		t.Fatalf("a %d byte body answered %d %s, want 429 resource_exhausted", len(body), status, raw)
	}
	under := bytes.Repeat([]byte("a"), 11<<20)
	body = append(append([]byte(`{"query":"zzzq`), under...), []byte(`"}`)...)
	status, _, raw, err = client.Post(NotesService+"/Search", "application/json", body)
	if err != nil {
		t.Fatal(err)
	}
	if status != http.StatusOK {
		t.Fatalf("an 11 MiB body answered %d %s, want 200", status, raw)
	}
}

func TestWireMalformedBodies(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	client := h.Owner.Notes()
	cases := []struct {
		name, contentType string
		body              []byte
	}{
		{"broken JSON", "application/json", []byte("{")},
		{"JSON array", "application/json", []byte("[]")},
		{"wrong JSON type", "application/json", []byte(`{"blocks": "x"}`)},
		{"broken binary", "application/proto", []byte{0x0a, 0x05, 'a'}},
	}
	for _, c := range cases {
		status, header, raw, err := client.Post(NotesService+"/CreateNote", c.contentType, c.body)
		if err != nil {
			t.Fatal(err)
		}
		Expect(t, ParseError(status, header.Get("Content-Type"), raw), Want{Code: "invalid_argument", Message: "the request body does not match this procedure"})
	}
}

func TestWireJSONRequestForms(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	client := h.Owner.Notes()
	post := func(method, body string) []byte {
		t.Helper()
		status, header, raw, err := client.Post(NotesService+"/"+method, "application/json", []byte(body))
		if err != nil {
			t.Fatal(err)
		}
		if status != http.StatusOK {
			t.Fatalf("%s %s answered %d %s", method, body, status, raw)
		}
		if ct := header.Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
			t.Fatalf("Content-Type = %q", ct)
		}
		return raw
	}
	empty := post("ListNotes", "")
	Shape(t, empty, M{"notes": L{}, "nextPageToken": ""})

	created := post("CreateNote", `{"title":"Forms","unknownField":{"x":[1,2]},"client_id":"forms-1"}`)
	var note notesv1.CreateNoteResponse
	if err := protojson.Unmarshal(created, &note); err != nil {
		t.Fatal(err)
	}
	id := note.GetNote().GetId()
	again := post("CreateNote", `{"title":"Forms","clientId":"forms-1"}`)
	if Field(t, again, "note.id") != id {
		t.Fatalf("client_id in snake_case and camelCase did not name the same note: %s vs %s", created, again)
	}
	post("UpdateNote", `{"noteId":"`+id+`","title":"Forms 2","expectedVersion":0}`)
	post("UpdateNote", `{"note_id":"`+id+`","title":"Forms 3","expected_version":"1"}`)
	post("ShareNote", `{"noteId":"`+id+`","subject":1,"memberUserId":"`+h.Members[0].ID+`","permission":"SHARE_PERMISSION_EDIT"}`)
	got := post("GetNote", `{"noteId":"`+id+`"}`)
	Shape(t, got, M{"note": JNote(M{
		"id": id, "familyId": h.ID, "ownerUserId": h.Owner.ID, "title": "Forms 3", "version": "2",
		"lastEditedByUserId": h.Owner.ID, "canEdit": true, "shared": true, "titleRevision": 2,
		"shares": L{JShare(M{"memberUserId": h.Members[0].ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": h.Owner.ID})},
	})})
}

func TestWireCodecsAgree(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	var created notesv1.CreateNoteResponse
	h.Owner.Call("CreateNote", &notesv1.CreateNoteRequest{
		Title: "Both codecs",
		Blocks: []*notesv1.Block{
			{Id: "a", Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: "milk", Checked: true},
			{Id: "b", Type: notesv1.BlockType_BLOCK_TYPE_HEADING, Text: "Big", Level: 2,
				Formatting: &notesv1.Formatting{Marks: []*notesv1.Mark{{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 0, End: 3}}}},
		},
	}, &created)
	id := created.GetNote().GetId()
	var viaJSON, viaBinary notesv1.GetNoteResponse
	rawJSON, rerr, err := h.Owner.NotesIn(JSON).Invoke(NotesService, "GetNote", &notesv1.GetNoteRequest{NoteId: id}, &viaJSON)
	if err != nil || rerr != nil {
		t.Fatalf("json GetNote: %v %v", err, rerr)
	}
	rawBinary, rerr, err := h.Owner.NotesIn(Binary).Invoke(NotesService, "GetNote", &notesv1.GetNoteRequest{NoteId: id}, &viaBinary)
	if err != nil || rerr != nil {
		t.Fatalf("binary GetNote: %v %v", err, rerr)
	}
	if !proto.Equal(&viaJSON, &viaBinary) {
		t.Fatalf("JSON and binary answers differ:\n%v\n%v", &viaJSON, &viaBinary)
	}
	want := M{"note": JNote(M{
		"id": id, "familyId": h.ID, "ownerUserId": h.Owner.ID, "title": "Both codecs",
		"lastEditedByUserId": h.Owner.ID, "canEdit": true, "taskTotal": 1, "taskDone": 1, "preview": "milk Big",
		"blocks": L{
			JBlock(M{"id": "a", "type": "BLOCK_TYPE_TODO", "text": "milk", "checked": true, "revision": 1}),
			JBlock(M{"id": "b", "type": "BLOCK_TYPE_HEADING", "text": "Big", "level": 2, "revision": 2,
				"formatting": M{"marks": L{M{"type": "MARK_TYPE_BOLD", "start": 0, "end": 3, "url": ""}}}}),
		},
	})}
	Shape(t, rawJSON, want)
	Shape(t, rawBinary, want)
}
