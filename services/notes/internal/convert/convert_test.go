package convert

import (
	"errors"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"
	"google.golang.org/protobuf/types/known/durationpb"
	"google.golang.org/protobuf/types/known/structpb"
	"google.golang.org/protobuf/types/known/timestamppb"
	"google.golang.org/protobuf/types/known/wrapperspb"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func block(id string, kind notesv1.BlockType, text string, checked bool) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: kind, Text: text, Checked: checked}
}

func encode(t *testing.T, blocks []*notesv1.Block) string {
	t.Helper()
	out, err := EncodeBlocks(blocks)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestBlocksSurviveARoundTrip(t *testing.T) {
	blocks := []*notesv1.Block{
		block("b1", notesv1.BlockType_BLOCK_TYPE_HEADING, "Shopping", false),
		block("b2", notesv1.BlockType_BLOCK_TYPE_TODO, "milk", true),
		block("b3", notesv1.BlockType_BLOCK_TYPE_TODO, "bread", false),
	}
	decoded := DecodeBlocks(encode(t, blocks), "")
	if len(decoded) != 3 || !proto.Equal(decoded[0], blocks[0]) || !decoded[1].GetChecked() ||
		decoded[2].GetText() != "bread" {
		t.Fatalf("round trip = %v", decoded)
	}
}

func TestTextWithBracesAndQuotesSurvives(t *testing.T) {
	text := `a {"tricky"} } value`
	decoded := DecodeBlocks(encode(t, []*notesv1.Block{block("b1", notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, text,
		false)}), "")
	if len(decoded) != 1 || decoded[0].GetText() != text {
		t.Fatalf("decoded = %v", decoded)
	}
}

func TestANoteWrittenBeforeBlocksExistedReadsAsParagraphs(t *testing.T) {
	decoded := DecodeBlocks("", "first line\n\nsecond line")
	if len(decoded) != 2 || decoded[0].GetType() != notesv1.BlockType_BLOCK_TYPE_PARAGRAPH ||
		decoded[0].GetText() != "first line" || decoded[1].GetText() != "second line" || decoded[1].GetId() != "b2" {
		t.Fatalf("decoded = %v", decoded)
	}
}

func TestMalformedStoredBlocksFallBackToTheLegacyContent(t *testing.T) {
	decoded := DecodeBlocks("{not json at all", "legacy body")
	if len(decoded) != 1 || decoded[0].GetText() != "legacy body" {
		t.Fatalf("decoded = %v", decoded)
	}
}

func TestAnEmptyNoteHasNoBlocks(t *testing.T) {
	if got := DecodeBlocks("", ""); len(got) != 0 {
		t.Fatalf("decoded = %v", got)
	}
	if got := DecodeBlocks("[]", ""); len(got) != 0 {
		t.Fatalf("decoded = %v", got)
	}
}

func TestBlocksWithoutAnIDGetStableOnes(t *testing.T) {
	stored := `[{"text":"a"},{"id":"l1","text":"b"},{"id":"l1","text":"c"}]`
	first := DecodeBlocks(stored, "")
	second := DecodeBlocks(stored, "")
	ids := []string{first[0].GetId(), first[1].GetId(), first[2].GetId()}
	if strings.Join(ids, ",") != "l2,l1,l3" {
		t.Fatalf("ids = %v", ids)
	}
	for i := range first {
		if !proto.Equal(first[i], second[i]) {
			t.Fatal("decoding is not stable")
		}
	}
}

func TestTaskCountsAndPreviewAreDerived(t *testing.T) {
	blocks := []*notesv1.Block{
		block("b1", notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, "Plan", false),
		block("b2", notesv1.BlockType_BLOCK_TYPE_TODO, "one", true),
		block("b3", notesv1.BlockType_BLOCK_TYPE_TODO, "two", false),
	}
	if TaskTotal(blocks) != 2 || TaskDone(blocks) != 1 || PreviewBlocks(blocks) != "Plan one two" {
		t.Fatalf("total=%d done=%d preview=%q", TaskTotal(blocks), TaskDone(blocks), PreviewBlocks(blocks))
	}
}

func TestPreviewIsTruncatedInCodePoints(t *testing.T) {
	got := PreviewBlocks([]*notesv1.Block{block("b1", notesv1.BlockType_BLOCK_TYPE_PARAGRAPH,
		strings.Repeat("😀", 400), false)})
	if n := len([]rune(got)); n != 120 || !strings.HasSuffix(got, "…") {
		t.Fatalf("preview has %d code points: %q", n, got)
	}
}

func TestALegacyRewriteKeepsUnchangedMultiLineBlocksWhole(t *testing.T) {
	intro := block("intro", notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, "intro", false)
	code := block("code", notesv1.BlockType_BLOCK_TYPE_CODE, "first\n\nsecond\n", false)
	todo := block("todo", notesv1.BlockType_BLOCK_TYPE_TODO, "buy\nmilk", true)
	existing := []*notesv1.Block{intro, code, todo}
	content := ToPlainText(existing)
	same := Rewrite(existing, content)
	if len(same) != 3 || same[0] != intro || same[1] != code || same[2] != todo {
		t.Fatalf("unchanged rewrite = %v", same)
	}
	edited := Rewrite(existing, strings.Replace(content, "intro", "changed", 1)+"\nadded")
	var texts []string
	for _, b := range edited {
		texts = append(texts, b.GetText())
	}
	if strings.Join(texts, "|") != "changed|first\n\nsecond\n|buy\nmilk|added" || edited[1] != code ||
		edited[2] != todo {
		t.Fatalf("edited rewrite = %v", edited)
	}
}

func TestALegacyReorderDoesNotSplitAMultiLineBlock(t *testing.T) {
	single := block("single", notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, "x", false)
	pair := block("pair", notesv1.BlockType_BLOCK_TYPE_CODE, "x\ny", false)
	got := Rewrite([]*notesv1.Block{single, pair}, "x\ny\nx")
	if len(got) != 2 || got[0] != pair || got[1] != single {
		t.Fatalf("rewrite = %v", got)
	}
}

func TestJSONPrintsEveryFieldWithoutPresenceLikeJava(t *testing.T) {
	got, err := MarshalJSON(&notesv1.Comment{Id: "1", Body: "<a href='x'>&="})
	if err != nil {
		t.Fatal(err)
	}
	want := `{"id":"1","noteId":"","authorUserId":"","body":"` + "\\u003ca href\\u003d\\u0027x\\u0027\\u003e\\u0026\\u003d" +
		`","resolved":false}`
	if string(got) != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
}

func TestJSONWellKnownTypes(t *testing.T) {
	cases := []struct {
		msg  proto.Message
		want string
	}{
		{timestamppb.New(time.Unix(1, 1000)), `"1970-01-01T00:00:01.000001Z"`},
		{&durationpb.Duration{Seconds: -1, Nanos: -500000000}, `"-1.500s"`},
		{&durationpb.Duration{Seconds: 3}, `"3s"`},
		{wrapperspb.Int64(5), `"5"`},
		{wrapperspb.String("a<b"), "\"a\\u003cb\""},
		{wrapperspb.Double(1), `1.0`},
		{wrapperspb.Double(1e7), `1.0E7`},
		{wrapperspb.Double(0.001), `0.001`},
		{wrapperspb.Double(1.5e-4), `1.5E-4`},
		{wrapperspb.Double(123456.75), `123456.75`},
		{wrapperspb.Double(math.NaN()), `"NaN"`},
		{wrapperspb.Double(math.Inf(-1)), `"-Infinity"`},
		{wrapperspb.Float(0.1), `0.1`},
		{wrapperspb.Bytes([]byte{0xff, 0}), `"/wA="`},
	}
	for _, c := range cases {
		got, err := MarshalJSON(c.msg)
		if err != nil {
			t.Fatal(err)
		}
		if string(got) != c.want {
			t.Errorf("%T: got %s, want %s", c.msg, got, c.want)
		}
	}
	if _, err := MarshalJSON(&timestamppb.Timestamp{Seconds: 253402300800}); err == nil {
		t.Error("a timestamp past year 9999 should not print, as in Java")
	}
	if _, err := MarshalJSON(&structpb.Struct{}); !errors.Is(err, errUnsupported) {
		t.Errorf("Struct: err = %v, want errUnsupported", err)
	}
}

func TestEveryNotesMessagePrints(t *testing.T) {
	files := notesv1.File_notes_v1_notes_proto
	messages := files.Messages()
	for i := range messages.Len() {
		desc := messages.Get(i)
		msg := populated(desc)
		if _, err := MarshalJSON(msg.Interface()); err != nil {
			t.Errorf("%s: %v", desc.FullName(), err)
		}
	}
}

func populated(desc protoreflect.MessageDescriptor) protoreflect.Message {
	msg := dynamicNew(desc)
	fields := desc.Fields()
	for i := range fields.Len() {
		fd := fields.Get(i)
		if fd.Message() != nil && !fd.IsList() && !fd.IsMap() && fd.Message().FullName() != desc.FullName() {
			msg.Set(fd, protoreflect.ValueOfMessage(populated(fd.Message())))
		}
	}
	return msg
}

func dynamicNew(desc protoreflect.MessageDescriptor) protoreflect.Message {
	mt, err := protoregistry.GlobalTypes.FindMessageByName(desc.FullName())
	if err != nil {
		panic(err)
	}
	return mt.New()
}

func TestCodecRefusesNonMessages(t *testing.T) {
	codec := JSONCodecs()[1]
	if codec.Name() != "json; charset=utf-8" {
		t.Fatalf("name = %q", codec.Name())
	}
	if _, err := codec.Marshal("x"); err == nil {
		t.Error("marshal of a string should fail")
	}
	if err := codec.Unmarshal([]byte("{}"), "x"); err == nil {
		t.Error("unmarshal into a string should fail")
	}
	if len(CodecOptions()) != 4 {
		t.Error("CodecOptions should replace both JSON codecs and the binary codec and add the malformed-body check")
	}
}

func TestCodecIgnoresUnknownFields(t *testing.T) {
	var req notesv1.GetNoteRequest
	if err := JSONCodecs()[0].Unmarshal([]byte(`{"noteId":"5","future":{"x":1}}`), &req); err != nil {
		t.Fatal(err)
	}
	if req.GetNoteId() != "5" {
		t.Fatalf("noteId = %q", req.GetNoteId())
	}
}

func TestCursorsRoundTrip(t *testing.T) {
	at := time.Date(2026, 12, 9, 10, 15, 30, 123456000, time.UTC)
	for _, sort := range []notesv1.NoteSort{notesv1.NoteSort_NOTE_SORT_UNSPECIFIED, notesv1.NoteSort_NOTE_SORT_CREATED,
		notesv1.NoteSort_NOTE_SORT_TITLE} {
		cursor := NoteCursorAfter(sort, NoteKey{ID: 7, Title: "Plan: a:b", CreatedAt: at, UpdatedAt: at})
		back, err := DecodeNoteCursor(cursor.Encode(), sort)
		if err != nil || back != cursor {
			t.Fatalf("%v: %+v %v", sort, back, err)
		}
		for _, other := range []notesv1.NoteSort{notesv1.NoteSort_NOTE_SORT_UPDATED, notesv1.NoteSort_NOTE_SORT_CREATED,
			notesv1.NoteSort_NOTE_SORT_TITLE} {
			if _, err := DecodeNoteCursor(cursor.Encode(), other); (err == nil) != (other == cursor.Sort) {
				t.Fatalf("%v token decoded for %v: err=%v", sort, other, err)
			}
		}
	}
	family, user := uuid.New(), uuid.New()
	start := StartChangeCursor(family, user, 42, at)
	back, err := DecodeChangeCursor(start.Encode())
	if err != nil || back.FamilyID != family || back.UserID != user || back.After != 0 || back.CaughtUp != 42 ||
		!back.CaughtUpAt.Equal(at.Truncate(time.Second)) {
		t.Fatalf("change cursor = %+v %v", back, err)
	}
	if _, err := DecodeChangeCursor("nonsense"); !errors.Is(err, ErrChangeCursor) {
		t.Fatalf("err = %v", err)
	}
	if _, err := DecodeNoteCursor("nonsense", 0); !errors.Is(err, ErrNoteCursor) {
		t.Fatalf("err = %v", err)
	}
}

func TestAnEmptyJSONBodyIsTheDefaultMessageLikeJava(t *testing.T) {
	req := &notesv1.GetNoteRequest{NoteId: "stale"}
	if err := JSONCodecs()[0].Unmarshal(nil, req); err != nil {
		t.Fatal(err)
	}
	if req.GetNoteId() != "" {
		t.Fatalf("noteId = %q, want the default message", req.GetNoteId())
	}
}
