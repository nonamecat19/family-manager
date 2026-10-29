package convert

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
)

func readGolden(t *testing.T, name string, into any) {
	t.Helper()
	body, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(body, into); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
}

func b64(t *testing.T, s string) []byte {
	t.Helper()
	out, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func blocksOf(t *testing.T, s string) []*notesv1.Block {
	t.Helper()
	note := &notesv1.Note{}
	if err := proto.Unmarshal(b64(t, s), note); err != nil {
		t.Fatal(err)
	}
	return note.GetBlocks()
}

func blocksBinary(t *testing.T, blocks []*notesv1.Block) []byte {
	t.Helper()
	out, err := proto.Marshal(&notesv1.Note{Blocks: blocks})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

type blockGoldens struct {
	Encode []struct {
		Blocks string `json:"blocks"`
		JSON   string `json:"json"`
	} `json:"encode"`
	Decode []struct {
		Name      string  `json:"name"`
		JSON      *string `json:"json"`
		Fallback  *string `json:"fallback"`
		Blocks    string  `json:"blocks"`
		Encoded   string  `json:"encoded"`
		Plain     string  `json:"plain"`
		Preview   string  `json:"preview"`
		TaskTotal int32   `json:"taskTotal"`
		TaskDone  int32   `json:"taskDone"`
	} `json:"decode"`
	Rewrite []struct {
		Name     string  `json:"name"`
		Existing string  `json:"existing"`
		Content  *string `json:"content"`
		Result   string  `json:"result"`
	} `json:"rewrite"`
	Preview []struct {
		Raw     string `json:"raw"`
		Preview string `json:"preview"`
	} `json:"preview"`
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

var acceptedByGsonLenientOnly = map[string]bool{
	"one bad object falls back": true,
}

func TestBlocksMatchJava(t *testing.T) {
	var g blockGoldens
	readGolden(t, "blocks.json", &g)
	if len(g.Encode) < 300 || len(g.Decode) < 300 || len(g.Rewrite) < 300 || len(g.Preview) < 60 {
		t.Fatalf("golden file is short: %d %d %d %d", len(g.Encode), len(g.Decode), len(g.Rewrite), len(g.Preview))
	}
	for i, c := range g.Encode {
		blocks := blocksOf(t, c.Blocks)
		got, err := EncodeBlocks(blocks)
		if err != nil {
			t.Fatal(err)
		}
		if got != c.JSON {
			t.Errorf("encode %d:\n got %s\nwant %s", i, got, c.JSON)
		}
		if bin := blocksBinary(t, blocks); !bytes.Equal(bin, b64(t, c.Blocks)) {
			t.Errorf("encode %d: binary differs from Java", i)
		}
	}
	for _, c := range g.Decode {
		blocks := DecodeBlocks(deref(c.JSON), deref(c.Fallback))
		if acceptedByGsonLenientOnly[c.Name] {
			if got := ToPlainText(blocks); got != ToPlainText(FromPlainText(deref(c.Fallback))) {
				t.Errorf("decode %q: lenient-only JSON should fall back to the legacy text, got %q", c.Name, got)
			}
			continue
		}
		if !bytes.Equal(blocksBinary(t, blocks), b64(t, c.Blocks)) {
			t.Errorf("decode %q: blocks differ from Java", c.Name)
		}
		encoded, err := EncodeBlocks(blocks)
		if err != nil {
			t.Fatal(err)
		}
		if encoded != c.Encoded {
			t.Errorf("decode %q: encoded\n got %s\nwant %s", c.Name, encoded, c.Encoded)
		}
		if got := ToPlainText(blocks); got != c.Plain {
			t.Errorf("decode %q: plain %q, want %q", c.Name, got, c.Plain)
		}
		if got := PreviewBlocks(blocks); got != c.Preview {
			t.Errorf("decode %q: preview %q, want %q", c.Name, got, c.Preview)
		}
		if TaskTotal(blocks) != c.TaskTotal || TaskDone(blocks) != c.TaskDone {
			t.Errorf("decode %q: tasks %d/%d, want %d/%d", c.Name, TaskDone(blocks), TaskTotal(blocks), c.TaskDone,
				c.TaskTotal)
		}
	}
	for _, c := range g.Rewrite {
		got := Rewrite(blocksOf(t, c.Existing), deref(c.Content))
		if !bytes.Equal(blocksBinary(t, got), b64(t, c.Result)) {
			want := blocksOf(t, c.Result)
			t.Errorf("rewrite %q:\n got %v\nwant %v", c.Name, got, want)
		}
	}
	for _, c := range g.Preview {
		if got := Preview(c.Raw); got != c.Preview {
			t.Errorf("preview(%q) = %q, want %q", c.Raw, got, c.Preview)
		}
	}
}

type cursorGoldens struct {
	NoteEncode []struct {
		Sort           int32  `json:"sort"`
		ID             string `json:"id"`
		Title          string `json:"title"`
		CreatedSeconds int64  `json:"createdSeconds"`
		CreatedNanos   int64  `json:"createdNanos"`
		UpdatedSeconds int64  `json:"updatedSeconds"`
		UpdatedNanos   int64  `json:"updatedNanos"`
		Value          string `json:"value"`
		Token          string `json:"token"`
	} `json:"noteEncode"`
	NoteDecode []struct {
		Token     string `json:"token"`
		Requested int32  `json:"requested"`
		OK        bool   `json:"ok"`
		Sort      int32  `json:"sort"`
		Value     string `json:"value"`
		ID        string `json:"id"`
		AtSeconds *int64 `json:"atSeconds"`
		AtNanos   *int64 `json:"atNanos"`
	} `json:"noteDecode"`
	ChangeEncode []struct {
		Family     string `json:"family"`
		User       string `json:"user"`
		After      string `json:"after"`
		CaughtUp   string `json:"caughtUp"`
		CaughtUpAt string `json:"caughtUpAt"`
		Token      string `json:"token"`
	} `json:"changeEncode"`
	ChangeDecode []struct {
		Token      string `json:"token"`
		OK         bool   `json:"ok"`
		Family     string `json:"family"`
		User       string `json:"user"`
		After      string `json:"after"`
		CaughtUp   string `json:"caughtUp"`
		CaughtUpAt string `json:"caughtUpAt"`
	} `json:"changeDecode"`
	InstantParse []struct {
		Text    string `json:"text"`
		OK      bool   `json:"ok"`
		Seconds int64  `json:"seconds"`
		Nanos   int64  `json:"nanos"`
	} `json:"instantParse"`
	InstantFormat []struct {
		Seconds int64  `json:"seconds"`
		Nanos   int64  `json:"nanos"`
		Text    string `json:"text"`
	} `json:"instantFormat"`
}

func mustInt(t *testing.T, s string) int64 {
	t.Helper()
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func TestCursorsMatchJava(t *testing.T) {
	var g cursorGoldens
	readGolden(t, "cursors.json", &g)
	if len(g.NoteEncode) == 0 || len(g.NoteDecode) == 0 || len(g.ChangeEncode) == 0 || len(g.ChangeDecode) == 0 ||
		len(g.InstantParse) == 0 || len(g.InstantFormat) == 0 {
		t.Fatal("cursors.json is missing a section")
	}
	for _, c := range g.InstantFormat {
		if got := javaInstantString(time.Unix(c.Seconds, c.Nanos)); got != c.Text {
			t.Errorf("Instant(%d, %d).toString = %q, want %q", c.Seconds, c.Nanos, got, c.Text)
		}
	}
	for _, c := range g.InstantParse {
		got, err := javaParseInstant(c.Text)
		if (err == nil) != c.OK {
			t.Errorf("Instant.parse(%q): err=%v, Java ok=%v", c.Text, err, c.OK)
			continue
		}
		if c.OK && (got.Unix() != c.Seconds || int64(got.Nanosecond()) != c.Nanos) {
			t.Errorf("Instant.parse(%q) = %d.%09d, want %d.%09d", c.Text, got.Unix(), got.Nanosecond(), c.Seconds,
				c.Nanos)
		}
	}
	for _, c := range g.NoteEncode {
		cursor := NoteCursorAfter(notesv1.NoteSort(c.Sort), NoteKey{
			ID: mustInt(t, c.ID), Title: c.Title,
			CreatedAt: time.Unix(c.CreatedSeconds, c.CreatedNanos),
			UpdatedAt: time.Unix(c.UpdatedSeconds, c.UpdatedNanos),
		})
		if cursor.Value != c.Value || cursor.Encode() != c.Token {
			t.Errorf("note cursor %+v: value %q token %q, want %q %q", c, cursor.Value, cursor.Encode(), c.Value, c.Token)
		}
		back, err := DecodeNoteCursor(c.Token, notesv1.NoteSort(c.Sort))
		if err != nil || back != cursor {
			t.Errorf("note cursor %q does not decode back: %+v %v", c.Token, back, err)
		}
	}
	for _, c := range g.NoteDecode {
		got, err := DecodeNoteCursor(c.Token, notesv1.NoteSort(c.Requested))
		if (err == nil) != c.OK {
			t.Errorf("DecodeNoteCursor(%q, %d): err=%v, Java ok=%v", c.Token, c.Requested, err, c.OK)
			continue
		}
		if !c.OK {
			continue
		}
		if int32(got.Sort) != c.Sort || got.Value != c.Value || got.ID != mustInt(t, c.ID) {
			t.Errorf("DecodeNoteCursor(%q) = %+v, want %d %q %s", c.Token, got, c.Sort, c.Value, c.ID)
		}
		if c.AtSeconds != nil {
			at, err := got.At()
			if err != nil || at.Unix() != *c.AtSeconds || int64(at.Nanosecond()) != *c.AtNanos {
				t.Errorf("DecodeNoteCursor(%q).At() = %v %v, want %d.%d", c.Token, at, err, *c.AtSeconds, *c.AtNanos)
			}
		}
	}
	for _, c := range g.ChangeEncode {
		cursor := ChangeCursor{
			FamilyID: uuid.MustParse(c.Family), UserID: uuid.MustParse(c.User),
			After: mustInt(t, c.After), CaughtUp: mustInt(t, c.CaughtUp),
			CaughtUpAt: time.Unix(mustInt(t, c.CaughtUpAt), 999),
		}
		if got := cursor.Encode(); got != c.Token {
			t.Errorf("change cursor %+v: token %q, want %q", c, got, c.Token)
		}
	}
	for _, c := range g.ChangeDecode {
		got, err := DecodeChangeCursor(c.Token)
		if (err == nil) != c.OK {
			t.Errorf("DecodeChangeCursor(%q): err=%v, Java ok=%v", c.Token, err, c.OK)
			continue
		}
		if !c.OK {
			continue
		}
		if got.FamilyID.String() != c.Family || got.UserID.String() != c.User || got.After != mustInt(t, c.After) ||
			got.CaughtUp != mustInt(t, c.CaughtUp) || got.CaughtUpAt.Unix() != mustInt(t, c.CaughtUpAt) {
			t.Errorf("DecodeChangeCursor(%q) = %+v, want %+v", c.Token, got, c)
		}
	}
}

type instantJSON struct {
	Seconds int64 `json:"seconds"`
	Nanos   int64 `json:"nanos"`
}

func (i *instantJSON) ts() pgtype.Timestamptz {
	if i == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: time.Unix(i.Seconds, i.Nanos), Valid: true}
}

type shareJSON struct {
	ID              int64        `json:"id"`
	NoteID          *int64       `json:"noteId"`
	NotebookID      *int64       `json:"notebookId"`
	Subject         int16        `json:"subject"`
	MemberUserID    *string      `json:"memberUserId"`
	Permission      int16        `json:"permission"`
	GrantedByUserID *string      `json:"grantedByUserId"`
	CreatedAt       *instantJSON `json:"createdAt"`
}

func (s shareJSON) model() db.Share {
	return db.Share{
		ID: s.ID, NoteID: s.NoteID, NotebookID: s.NotebookID, Subject: s.Subject,
		MemberUserID: pgUUID(s.MemberUserID), Permission: s.Permission, GrantedByUserID: pgUUID(s.GrantedByUserID),
		CreatedAt: s.CreatedAt.ts(),
	}
}

func pgUUID(s *string) pgtype.UUID {
	if s == nil {
		return pgtype.UUID{}
	}
	return pgtype.UUID{Bytes: uuid.MustParse(*s), Valid: true}
}

type mapperInput struct {
	ID                 int64        `json:"id"`
	FamilyID           *string      `json:"familyId"`
	OwnerUserID        *string      `json:"ownerUserId"`
	Title              string       `json:"title"`
	TitleRevision      int32        `json:"titleRevision"`
	LastEditedByUserID *string      `json:"lastEditedByUserId"`
	Blocks             *string      `json:"blocks"`
	Content            *string      `json:"content"`
	Archived           bool         `json:"archived"`
	Version            int64        `json:"version"`
	DeletedAt          *instantJSON `json:"deletedAt"`
	CreatedAt          *instantJSON `json:"createdAt"`
	UpdatedAt          *instantJSON `json:"updatedAt"`
	GroupID            *int64       `json:"groupId"`
	Starred            bool         `json:"starred"`
	CanEdit            bool         `json:"canEdit"`
	Shared             bool         `json:"shared"`
	Shares             []shareJSON  `json:"shares"`
	NoteCount          int64        `json:"noteCount"`
	NoteID             *int64       `json:"noteId"`
	AuthorUserID       *string      `json:"authorUserId"`
	EditorUserID       *string      `json:"editorUserId"`
	WithBlocks         bool         `json:"withBlocks"`
	Body               string       `json:"body"`
	Resolved           bool         `json:"resolved"`
	ActorUserID        *string      `json:"actorUserId"`
	Kind               int16        `json:"kind"`
	Detail             string       `json:"detail"`
	UploadedByUserID   *string      `json:"uploadedByUserId"`
	FileName           string       `json:"fileName"`
	ContentType        string       `json:"contentType"`
	SizeBytes          int32        `json:"sizeBytes"`
}

func mapped(t *testing.T, kind string, raw json.RawMessage) proto.Message {
	t.Helper()
	var in mapperInput
	if err := json.Unmarshal(raw, &in); err != nil {
		t.Fatal(err)
	}
	switch kind {
	case "note":
		shares := make([]db.Share, 0, len(in.Shares))
		for _, s := range in.Shares {
			shares = append(shares, s.model())
		}
		return Note(db.Note{
			ID: in.ID, FamilyID: pgUUID(in.FamilyID), OwnerUserID: pgUUID(in.OwnerUserID), Title: in.Title,
			TitleRevision: in.TitleRevision, LastEditedByUserID: pgUUID(in.LastEditedByUserID), Blocks: in.Blocks,
			Content: in.Content, Archived: in.Archived, Version: in.Version, DeletedAt: in.DeletedAt.ts(),
			CreatedAt: in.CreatedAt.ts(), UpdatedAt: in.UpdatedAt.ts(), GroupID: in.GroupID,
		}, Access{CanEdit: in.CanEdit, Shared: in.Shared, Shares: shares}, in.Starred)
	case "notebook":
		return Notebook(db.Group{
			ID: in.ID, FamilyID: pgUUID(in.FamilyID), OwnerUserID: pgUUID(in.OwnerUserID), Title: in.Title,
			CreatedAt: in.CreatedAt.ts(), UpdatedAt: in.UpdatedAt.ts(),
		}, in.NoteCount)
	case "share":
		var s shareJSON
		if err := json.Unmarshal(raw, &s); err != nil {
			t.Fatal(err)
		}
		return Share(s.model())
	case "version":
		return NoteVersion(db.NoteVersion{
			ID: in.ID, NoteID: *in.NoteID, AuthorUserID: pgUUID(in.AuthorUserID), EditorUserID: pgUUID(in.EditorUserID),
			Title: in.Title, Blocks: deref(in.Blocks), CreatedAt: in.CreatedAt.ts(),
		}, in.WithBlocks)
	case "comment":
		return Comment(db.NoteComment{
			ID: in.ID, NoteID: *in.NoteID, AuthorUserID: pgUUID(in.AuthorUserID), Body: in.Body, Resolved: in.Resolved,
			CreatedAt: in.CreatedAt.ts(),
		})
	case "activity":
		return Activity(db.NoteActivity{
			ID: in.ID, NoteID: *in.NoteID, ActorUserID: pgUUID(in.ActorUserID), Kind: in.Kind, Detail: in.Detail,
			CreatedAt: in.CreatedAt.ts(),
		})
	case "attachment":
		return Attachment(db.NoteAttachment{
			ID: in.ID, NoteID: in.NoteID, UploadedByUserID: pgUUID(in.UploadedByUserID), FileName: in.FileName,
			ContentType: in.ContentType, SizeBytes: in.SizeBytes, CreatedAt: in.CreatedAt.ts(),
		})
	}
	t.Fatalf("unknown kind %q", kind)
	return nil
}

func TestMapperMatchesJava(t *testing.T) {
	var g struct {
		Cases []struct {
			Kind   string          `json:"kind"`
			Name   string          `json:"name"`
			Input  json.RawMessage `json:"input"`
			Binary string          `json:"binary"`
			JSON   string          `json:"json"`
		} `json:"cases"`
	}
	readGolden(t, "mapper.json", &g)
	kinds := map[string]bool{}
	for _, c := range g.Cases {
		kinds[c.Kind] = true
		msg := mapped(t, c.Kind, c.Input)
		bin, err := proto.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(bin, b64(t, c.Binary)) {
			t.Errorf("%s: binary differs from Java", c.Name)
		}
		js, err := MarshalJSON(msg)
		if err != nil {
			t.Fatal(err)
		}
		if string(js) != c.JSON {
			t.Errorf("%s: JSON\n got %s\nwant %s", c.Name, js, c.JSON)
		}
	}
	if len(kinds) != 7 {
		t.Fatalf("mapper.json covers %d kinds, want 7", len(kinds))
	}
}

func TestWireMatchesJava(t *testing.T) {
	var g struct {
		Cases []struct {
			Name   string `json:"name"`
			Type   string `json:"type"`
			Binary string `json:"binary"`
			JSON   string `json:"json"`
		} `json:"cases"`
	}
	readGolden(t, "wire.json", &g)
	if len(g.Cases) < 300 {
		t.Fatalf("wire.json has %d cases", len(g.Cases))
	}
	codec := JSONCodecs()[0]
	for _, c := range g.Cases {
		mt, err := protoregistry.GlobalTypes.FindMessageByName(protoreflect.FullName(c.Type))
		if err != nil {
			t.Fatal(err)
		}
		msg := mt.New().Interface()
		if err := proto.Unmarshal(b64(t, c.Binary), msg); err != nil {
			t.Fatal(err)
		}
		bin, err := proto.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(bin, b64(t, c.Binary)) {
			t.Errorf("%s: binary re-marshal differs from Java", c.Name)
		}
		js, err := codec.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		if string(js) != c.JSON {
			t.Errorf("%s: JSON\n got %s\nwant %s", c.Name, js, c.JSON)
		}
		parsed := mt.New().Interface()
		if err := codec.Unmarshal([]byte(c.JSON), parsed); err != nil {
			t.Fatalf("%s: parse Java JSON: %v", c.Name, err)
		}
		if !proto.Equal(parsed, msg) {
			t.Errorf("%s: Java JSON parses to a different message", c.Name)
		}
	}
}
