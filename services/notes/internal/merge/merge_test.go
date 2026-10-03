package merge

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"testing"
	"unicode"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"google.golang.org/protobuf/proto"
)

type fixture struct {
	Name     string          `json:"name"`
	Category string          `json:"category"`
	Input    fixtureInput    `json:"input"`
	Expected json.RawMessage `json:"expected"`
}

type fixtureInput struct {
	Document documentJSON `json:"document"`
	Steps    []stepJSON   `json:"steps"`
}

type documentJSON struct {
	Title         string            `json:"title"`
	TitleRevision int32             `json:"titleRevision"`
	Sequence      int32             `json:"sequence"`
	Blocks        []blockJSON       `json:"blocks"`
	Tombstones    map[string]string `json:"tombstones"`
}

type blockJSON struct {
	ID                   string          `json:"id"`
	Type                 int32           `json:"type"`
	Text                 string          `json:"text"`
	Checked              bool            `json:"checked"`
	Level                int32           `json:"level"`
	ImageURL             string          `json:"imageUrl"`
	Language             string          `json:"language"`
	Revision             int32           `json:"revision"`
	ConflictOfBlockID    string          `json:"conflictOfBlockId"`
	ConflictAuthorUserID string          `json:"conflictAuthorUserId"`
	ConflictOfTitle      bool            `json:"conflictOfTitle"`
	Formatting           *formattingJSON `json:"formatting"`
	TaskID               string          `json:"taskId"`
}

type formattingJSON struct {
	Marks []markJSON `json:"marks"`
}

type markJSON struct {
	Type  int32  `json:"type"`
	Start int32  `json:"start"`
	End   int32  `json:"end"`
	URL   string `json:"url"`
}

type appliedJSON struct {
	BlockID       string `json:"blockId"`
	BaseBefore    *int32 `json:"baseBefore"`
	RevisionAfter *int32 `json:"revisionAfter"`
	Kind          int32  `json:"kind"`
	NewBlockID    string `json:"newBlockId"`
}

type stepJSON struct {
	Kind              string                 `json:"kind"`
	Author            string                 `json:"author"`
	Remembered        map[string]appliedJSON `json:"remembered"`
	Ops               []opJSON               `json:"ops"`
	Title             string                 `json:"title"`
	KeepIncomingMarks bool                   `json:"keepIncomingMarks"`
	Blocks            []blockJSON            `json:"blocks"`
	BlockID           string                 `json:"blockId"`
	TaskID            string                 `json:"taskId"`
	Text              string                 `json:"text"`
	Formatting        *formattingJSON        `json:"formatting"`
}

type opJSON struct {
	OpID     string `json:"opId"`
	SetTitle *struct {
		Title        string `json:"title"`
		BaseRevision int32  `json:"baseRevision"`
	} `json:"setTitle"`
	InsertBlock *struct {
		Block        blockJSON `json:"block"`
		AfterBlockID string    `json:"afterBlockId"`
	} `json:"insertBlock"`
	UpdateBlock *struct {
		Block        blockJSON `json:"block"`
		BaseRevision int32     `json:"baseRevision"`
	} `json:"updateBlock"`
	SetChecked *struct {
		BlockID string `json:"blockId"`
		Checked bool   `json:"checked"`
	} `json:"setChecked"`
	MoveBlock *struct {
		BlockID      string `json:"blockId"`
		AfterBlockID string `json:"afterBlockId"`
	} `json:"moveBlock"`
	DeleteBlock *struct {
		BlockID      string `json:"blockId"`
		BaseRevision int32  `json:"baseRevision"`
	} `json:"deleteBlock"`
}

func (f *formattingJSON) proto() *notesv1.Formatting {
	if f == nil {
		return nil
	}
	out := &notesv1.Formatting{Marks: []*notesv1.Mark{}}
	for _, mark := range f.Marks {
		out.Marks = append(out.Marks, &notesv1.Mark{Type: notesv1.MarkType(mark.Type), Start: mark.Start,
			End: mark.End, Url: mark.URL})
	}
	return out
}

func (b blockJSON) proto() *notesv1.Block {
	return &notesv1.Block{
		Id:                   b.ID,
		Type:                 notesv1.BlockType(b.Type),
		Text:                 b.Text,
		Checked:              b.Checked,
		Level:                b.Level,
		ImageUrl:             b.ImageURL,
		Language:             b.Language,
		Revision:             b.Revision,
		ConflictOfBlockId:    b.ConflictOfBlockID,
		ConflictAuthorUserId: b.ConflictAuthorUserID,
		ConflictOfTitle:      b.ConflictOfTitle,
		Formatting:           b.Formatting.proto(),
		TaskId:               b.TaskID,
	}
}

func blocksProto(blocks []blockJSON) []*notesv1.Block {
	out := make([]*notesv1.Block, 0, len(blocks))
	for _, block := range blocks {
		out = append(out, block.proto())
	}
	return out
}

func (o opJSON) proto() *notesv1.NoteOp {
	op := &notesv1.NoteOp{OpId: o.OpID}
	switch {
	case o.SetTitle != nil:
		op.Op = &notesv1.NoteOp_SetTitle{SetTitle: &notesv1.SetTitleOp{Title: o.SetTitle.Title,
			BaseRevision: o.SetTitle.BaseRevision}}
	case o.InsertBlock != nil:
		op.Op = &notesv1.NoteOp_InsertBlock{InsertBlock: &notesv1.InsertBlockOp{Block: o.InsertBlock.Block.proto(),
			AfterBlockId: o.InsertBlock.AfterBlockID}}
	case o.UpdateBlock != nil:
		op.Op = &notesv1.NoteOp_UpdateBlock{UpdateBlock: &notesv1.UpdateBlockOp{Block: o.UpdateBlock.Block.proto(),
			BaseRevision: o.UpdateBlock.BaseRevision}}
	case o.SetChecked != nil:
		op.Op = &notesv1.NoteOp_SetChecked{SetChecked: &notesv1.SetCheckedOp{BlockId: o.SetChecked.BlockID,
			Checked: o.SetChecked.Checked}}
	case o.MoveBlock != nil:
		op.Op = &notesv1.NoteOp_MoveBlock{MoveBlock: &notesv1.MoveBlockOp{BlockId: o.MoveBlock.BlockID,
			AfterBlockId: o.MoveBlock.AfterBlockID}}
	case o.DeleteBlock != nil:
		op.Op = &notesv1.NoteOp_DeleteBlock{DeleteBlock: &notesv1.DeleteBlockOp{BlockId: o.DeleteBlock.BlockID,
			BaseRevision: o.DeleteBlock.BaseRevision}}
	}
	return op
}

type field struct {
	key   string
	value any
}

type object []field

func writeJSON(out *bytes.Buffer, value any, indent int) {
	switch v := value.(type) {
	case nil:
		out.WriteString("null")
	case bool:
		out.WriteString(strconv.FormatBool(v))
	case int32:
		out.WriteString(strconv.FormatInt(int64(v), 10))
	case *int32:
		if v == nil {
			out.WriteString("null")
		} else {
			out.WriteString(strconv.FormatInt(int64(*v), 10))
		}
	case string:
		writeString(out, v)
	case object:
		if len(v) == 0 {
			out.WriteString("{}")
			return
		}
		out.WriteString("{\n")
		for i, f := range v {
			out.Write(bytes.Repeat([]byte("  "), indent+1))
			writeString(out, f.key)
			out.WriteString(": ")
			writeJSON(out, f.value, indent+1)
			if i+1 < len(v) {
				out.WriteString(",\n")
			} else {
				out.WriteString("\n")
			}
		}
		out.Write(bytes.Repeat([]byte("  "), indent))
		out.WriteByte('}')
	case []any:
		if len(v) == 0 {
			out.WriteString("[]")
			return
		}
		out.WriteString("[\n")
		for i, item := range v {
			out.Write(bytes.Repeat([]byte("  "), indent+1))
			writeJSON(out, item, indent+1)
			if i+1 < len(v) {
				out.WriteString(",\n")
			} else {
				out.WriteString("\n")
			}
		}
		out.Write(bytes.Repeat([]byte("  "), indent))
		out.WriteByte(']')
	default:
		panic(fmt.Sprintf("cannot write %T", value))
	}
}

func writeString(out *bytes.Buffer, value string) {
	out.WriteByte('"')
	for i := range len(value) {
		c := value[i]
		switch {
		case c == '"':
			out.WriteString(`\"`)
		case c == '\\':
			out.WriteString(`\\`)
		case c == '\n':
			out.WriteString(`\n`)
		case c == '\r':
			out.WriteString(`\r`)
		case c == '\t':
			out.WriteString(`\t`)
		case c < 0x20:
			fmt.Fprintf(out, `\u%04x`, c)
		default:
			out.WriteByte(c)
		}
	}
	out.WriteByte('"')
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	sort.SliceStable(keys, func(i, j int) bool { return CompareUTF16(keys[i], keys[j]) < 0 })
	return keys
}

func formattingValue(formatting *notesv1.Formatting) any {
	if formatting == nil {
		return nil
	}
	marks := []any{}
	for _, mark := range formatting.GetMarks() {
		marks = append(marks, object{{"type", int32(mark.GetType())}, {"start", mark.GetStart()},
			{"end", mark.GetEnd()}, {"url", mark.GetUrl()}})
	}
	return object{{"marks", marks}}
}

func blockValue(block *notesv1.Block) any {
	return object{
		{"id", block.GetId()},
		{"type", int32(block.GetType())},
		{"text", block.GetText()},
		{"checked", block.GetChecked()},
		{"level", block.GetLevel()},
		{"imageUrl", block.GetImageUrl()},
		{"language", block.GetLanguage()},
		{"revision", block.GetRevision()},
		{"conflictOfBlockId", block.GetConflictOfBlockId()},
		{"conflictAuthorUserId", block.GetConflictAuthorUserId()},
		{"conflictOfTitle", block.GetConflictOfTitle()},
		{"formatting", formattingValue(block.GetFormatting())},
		{"taskId", block.GetTaskId()},
	}
}

func blocksValue(blocks []*notesv1.Block) []any {
	out := []any{}
	for _, block := range blocks {
		out = append(out, blockValue(block))
	}
	return out
}

func documentValue(document *Document) any {
	tombstones := object{}
	all := document.Tombstones()
	for _, key := range sortedKeys(all) {
		tombstones = append(tombstones, field{key, all[key]})
	}
	return object{
		{"title", document.Title()},
		{"titleRevision", document.TitleRevision()},
		{"sequence", document.Sequence()},
		{"blocks", blocksValue(document.Blocks())},
		{"tombstones", tombstones},
	}
}

func appliedValue(applied Applied) any {
	return object{
		{"blockId", applied.BlockID},
		{"baseBefore", applied.BaseBefore},
		{"revisionAfter", applied.RevisionAfter},
		{"kind", int32(applied.Kind)},
		{"newBlockId", applied.NewBlockID},
	}
}

func errorValue(err error) any {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, ErrOpRequired), errors.Is(err, ErrUnknownBlockType):
		return "invalid"
	case errors.Is(err, ErrBlockNotFound):
		return "missing"
	case errors.Is(err, ErrRememberedBase):
		return "null"
	default:
		return err.Error()
	}
}

func appliedFromJSON(applied appliedJSON) Applied {
	return Applied{BlockID: applied.BlockID, BaseBefore: applied.BaseBefore, RevisionAfter: applied.RevisionAfter,
		Kind: notesv1.NoteConflictKind(applied.Kind), NewBlockID: applied.NewBlockID}
}

func runFixture(input fixtureInput) any {
	document := NewDocument(input.Document.Title, input.Document.TitleRevision, input.Document.Sequence,
		blocksProto(input.Document.Blocks), input.Document.Tombstones)
	generated := 0
	ids := func() string {
		generated++
		return "g" + strconv.Itoa(generated)
	}
	remembered := map[string]map[string]Applied{}
	steps := []any{}
	for _, step := range input.Steps {
		var out object
		switch step.Kind {
		case "apply":
			mine := remembered[step.Author]
			if mine == nil {
				mine = map[string]Applied{}
				remembered[step.Author] = mine
			}
			for id, applied := range step.Remembered {
				mine[id] = appliedFromJSON(applied)
			}
			merge := New(document, step.Author, ids, cloneMap(mine))
			applied := []any{}
			var failure error
			for _, op := range step.Ops {
				result, err := merge.Apply(op.proto())
				if err != nil {
					failure = err
					break
				}
				applied = append(applied, appliedValue(result))
			}
			if failure == nil {
				for id, value := range merge.Fresh() {
					mine[id] = value
				}
			}
			fresh := object{}
			for _, id := range sortedKeys(merge.Fresh()) {
				fresh = append(fresh, field{id, appliedValue(merge.Fresh()[id])})
			}
			out = object{{"applied", applied}, {"error", errorValue(failure)}, {"fresh", fresh}}
		case "replace":
			err := Replace(document, step.Title, blocksProto(step.Blocks), step.KeepIncomingMarks, ids)
			out = object{{"error", errorValue(err)}}
		case "identified":
			out = object{{"blocks", blocksValue(Identified(blocksProto(step.Blocks), ids))}}
		case "link":
			out = object{{"error", errorValue(Link(document, step.BlockID, step.TaskID))}}
		case "clean":
			out = object{{"formatting", formattingValue(Clean(step.Text, step.Formatting.proto()))}}
		default:
			panic("unknown step " + step.Kind)
		}
		steps = append(steps, append(out, field{"document", documentValue(document)}))
	}
	return object{{"steps", steps}}
}

func cloneMap(m map[string]Applied) map[string]Applied {
	out := make(map[string]Applied, len(m))
	for key, value := range m {
		out[key] = value
	}
	return out
}

func loadFixtures(t testing.TB) map[string]fixture {
	t.Helper()
	paths, err := filepath.Glob(filepath.Join("testdata", "*.json"))
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) < 20 {
		t.Fatalf("expected the Java golden fixtures in testdata, found %d", len(paths))
	}
	fixtures := map[string]fixture{}
	for _, path := range paths {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var f fixture
		if err := json.Unmarshal(raw, &f); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		fixtures[filepath.Base(path)] = f
	}
	return fixtures
}

func TestGoldenFixtures(t *testing.T) {
	fixtures := loadFixtures(t)
	for _, name := range sortedKeys(fixtures) {
		f := fixtures[name]
		t.Run(name, func(t *testing.T) {
			var got bytes.Buffer
			writeJSON(&got, runFixture(f.Input), 1)
			if !bytes.Equal(got.Bytes(), f.Expected) {
				t.Fatalf("Go merge differs from Java for %s\n%s", name, firstDifference(got.Bytes(), f.Expected))
			}
		})
	}
}

func firstDifference(got, want []byte) string {
	gotLines := bytes.Split(got, []byte("\n"))
	wantLines := bytes.Split(want, []byte("\n"))
	for i := range max(len(gotLines), len(wantLines)) {
		var g, w []byte
		if i < len(gotLines) {
			g = gotLines[i]
		}
		if i < len(wantLines) {
			w = wantLines[i]
		}
		if !bytes.Equal(g, w) {
			return fmt.Sprintf("line %d\n go:   %s\n java: %s", i+1, g, w)
		}
	}
	return "identical"
}

func TestFormatCharactersMatchJava(t *testing.T) {
	fixtures := loadFixtures(t)
	f, ok := fixtures["formatting-link-every-control-and-format-char.json"]
	if !ok {
		t.Fatal("fixture with every control and format character is missing")
	}
	java := map[rune]bool{}
	for _, mark := range f.Input.Steps[0].Formatting.Marks {
		runes := []rune(mark.URL)
		java[runes[len("https://a")]] = true
	}
	for r := rune(0); r <= unicode.MaxRune; r++ {
		if unicode.Is(unicode.Cc, r) || unicode.Is(unicode.Cf, r) {
			if !java[r] {
				t.Errorf("Go treats %U as a control or format character, Java does not", r)
			}
			delete(java, r)
		}
	}
	for r := range java {
		t.Errorf("Java treats %U as a control or format character, Go does not", r)
	}
}

func paragraph(id, text string, revision int32) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: text, Revision: revision}
}

func updateOp(opID string, block *notesv1.Block, base int32) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: opID, Op: &notesv1.NoteOp_UpdateBlock{UpdateBlock: &notesv1.UpdateBlockOp{
		Block: block, BaseRevision: base}}}
}

func deleteOp(opID, blockID string, base int32) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: opID, Op: &notesv1.NoteOp_DeleteBlock{DeleteBlock: &notesv1.DeleteBlockOp{
		BlockId: blockID, BaseRevision: base}}}
}

func counter(prefix string) func() string {
	n := 0
	return func() string {
		n++
		return prefix + strconv.Itoa(n)
	}
}

func texts(document *Document) []string {
	out := []string{document.Title()}
	for _, block := range document.Blocks() {
		out = append(out, block.GetText())
	}
	return out
}

func TestConcurrentEditsOfOneBlockKeepBoth(t *testing.T) {
	document := NewDocument("Note", 0, 2, []*notesv1.Block{paragraph("a", "alpha", 1), paragraph("b", "beta", 2)}, nil)
	ids := counter("g")
	if _, err := New(document, "alice", ids, nil).Apply(updateOp("o1", paragraph("b", "alice", 0), 2)); err != nil {
		t.Fatal(err)
	}
	applied, err := New(document, "bob", ids, nil).Apply(updateOp("o2", paragraph("b", "bob", 0), 2))
	if err != nil {
		t.Fatal(err)
	}
	if applied.Kind != notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED || applied.NewBlockID != "g1" {
		t.Fatalf("expected a conflict copy, got %+v", applied)
	}
	blocks := document.Blocks()
	if len(blocks) != 3 || blocks[1].GetText() != "alice" || blocks[2].GetText() != "bob" ||
		blocks[2].GetConflictOfBlockId() != "b" || blocks[2].GetConflictAuthorUserId() != "bob" {
		t.Fatalf("both versions must be kept, got %v", texts(document))
	}
}

func TestStaleDeleteLosesToEdit(t *testing.T) {
	document := NewDocument("Note", 0, 1, []*notesv1.Block{paragraph("a", "alpha", 1)}, nil)
	ids := counter("g")
	if _, err := New(document, "alice", ids, nil).Apply(updateOp("o1", paragraph("a", "edited", 0), 1)); err != nil {
		t.Fatal(err)
	}
	applied, err := New(document, "bob", ids, nil).Apply(deleteOp("o2", "a", 1))
	if err != nil {
		t.Fatal(err)
	}
	if applied.Kind != notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_DELETE_IGNORED || len(document.Blocks()) != 1 {
		t.Fatalf("a stale delete must be ignored, got %+v and %v", applied, texts(document))
	}
}

func TestEditRestoresDeletedBlockWhereItWas(t *testing.T) {
	document := NewDocument("Note", 0, 3, []*notesv1.Block{paragraph("a", "alpha", 1), paragraph("b", "beta", 2),
		paragraph("c", "gamma", 3)}, nil)
	ids := counter("g")
	if _, err := New(document, "alice", ids, nil).Apply(deleteOp("o1", "b", 2)); err != nil {
		t.Fatal(err)
	}
	if _, err := New(document, "bob", ids, nil).Apply(updateOp("o2", paragraph("b", "beta!", 0), 2)); err != nil {
		t.Fatal(err)
	}
	if got := texts(document); !slices.Equal(got, []string{"Note", "alpha", "beta!", "gamma"}) {
		t.Fatalf("restored block in the wrong place: %v", got)
	}
}

func TestCleanAdjustsMarksToSurrogatePairs(t *testing.T) {
	got := Clean("a\U0001F600b", &notesv1.Formatting{Marks: []*notesv1.Mark{
		{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 2, End: 2},
		{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 2, End: 3},
		{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 2, End: 3},
	}})
	want := &notesv1.Formatting{Marks: []*notesv1.Mark{{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 1, End: 3}}}
	if !proto.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestCleanRejectsUnicodeCaseFoldedScheme(t *testing.T) {
	for _, url := range []string{"httpſ://a", "Ka:b", "HTTPS://a"} {
		got := Clean("text", &notesv1.Formatting{Marks: []*notesv1.Mark{
			{Type: notesv1.MarkType_MARK_TYPE_LINK, Start: 0, End: 1, Url: url}}})
		if want := url == "HTTPS://a"; (len(got.GetMarks()) == 1) != want {
			t.Errorf("%q: kept=%v, want %v", url, len(got.GetMarks()) == 1, want)
		}
	}
}

type world struct {
	random     *rand.Rand
	tokens     int
	document   *Document
	ids        func() string
	remembered []map[string]Applied
}

type batch struct {
	author int
	ops    []*notesv1.NoteOp
}

const authors = 3

func newWorld(random *rand.Rand) *world {
	w := &world{random: random, ids: counter("g")}
	var blocks []*notesv1.Block
	for i := range 1 + random.IntN(4) {
		blocks = append(blocks, paragraph("start"+strconv.Itoa(i), w.token(), 0))
	}
	w.document = NewDocument("title", 0, 0, blocks, nil)
	for range authors {
		w.remembered = append(w.remembered, map[string]Applied{})
	}
	return w
}

func (w *world) token() string {
	w.tokens++
	return "t" + strconv.Itoa(w.tokens)
}

func (w *world) snapshot() *Document {
	return NewDocument(w.document.Title(), w.document.TitleRevision(), w.document.Sequence(), w.document.Blocks(),
		w.document.Tombstones())
}

func (w *world) batch(author int, view *Document) batch {
	var ops []*notesv1.NoteOp
	known := view.Blocks()
	written := map[string]bool{}
	for range 1 + w.random.IntN(4) {
		w.tokens++
		op := &notesv1.NoteOp{OpId: "op" + strconv.Itoa(w.tokens)}
		var target *notesv1.Block
		if len(known) > 0 {
			target = known[w.random.IntN(len(known))]
		}
		anchor := ""
		if target != nil && w.random.IntN(2) == 0 {
			anchor = target.GetId()
		}
		kind := 0
		if target != nil {
			kind = w.random.IntN(6)
		}
		if kind == 1 && written[target.GetId()] {
			kind = 4
		}
		if kind == 1 {
			written[target.GetId()] = true
		}
		if kind == 5 && written["title"] {
			kind = 4
		}
		if kind == 5 {
			written["title"] = true
		}
		switch kind {
		case 0:
			w.tokens++
			op.Op = &notesv1.NoteOp_InsertBlock{InsertBlock: &notesv1.InsertBlockOp{
				Block: paragraph("new"+strconv.Itoa(w.tokens), w.token(), 0), AfterBlockId: anchor}}
		case 1:
			op.Op = &notesv1.NoteOp_UpdateBlock{UpdateBlock: &notesv1.UpdateBlockOp{
				Block: paragraph(target.GetId(), w.token(), 0), BaseRevision: target.GetRevision()}}
		case 2:
			op.Op = &notesv1.NoteOp_DeleteBlock{DeleteBlock: &notesv1.DeleteBlockOp{BlockId: target.GetId(),
				BaseRevision: target.GetRevision()}}
		case 3:
			op.Op = &notesv1.NoteOp_MoveBlock{MoveBlock: &notesv1.MoveBlockOp{BlockId: target.GetId(),
				AfterBlockId: known[w.random.IntN(len(known))].GetId()}}
		case 4:
			op.Op = &notesv1.NoteOp_SetChecked{SetChecked: &notesv1.SetCheckedOp{BlockId: target.GetId(),
				Checked: w.random.IntN(2) == 0}}
		default:
			op.Op = &notesv1.NoteOp_SetTitle{SetTitle: &notesv1.SetTitleOp{Title: w.token(),
				BaseRevision: view.TitleRevision()}}
		}
		ops = append(ops, op)
	}
	return batch{author: author, ops: ops}
}

func (w *world) apply(t testing.TB, b batch) {
	t.Helper()
	merge := New(w.document, "author"+strconv.Itoa(b.author), w.ids, cloneMap(w.remembered[b.author]))
	for _, op := range b.ops {
		if _, err := merge.Apply(op); err != nil {
			t.Fatal(err)
		}
	}
	for id, applied := range merge.Fresh() {
		w.remembered[b.author][id] = applied
	}
}

func written(op *notesv1.NoteOp) (string, bool) {
	switch body := op.GetOp().(type) {
	case *notesv1.NoteOp_InsertBlock:
		return body.InsertBlock.GetBlock().GetText(), true
	case *notesv1.NoteOp_UpdateBlock:
		return body.UpdateBlock.GetBlock().GetText(), true
	case *notesv1.NoteOp_SetTitle:
		return body.SetTitle.GetTitle(), true
	}
	return "", false
}

func uniqueIDs(t testing.TB, document *Document) {
	t.Helper()
	seen := map[string]bool{}
	for _, block := range document.Blocks() {
		if seen[block.GetId()] {
			t.Fatalf("duplicate block id %q in %v", block.GetId(), texts(document))
		}
		seen[block.GetId()] = true
	}
}

func deletedLater(b batch, write int) bool {
	update := b.ops[write].GetUpdateBlock()
	if update == nil {
		return false
	}
	for _, later := range b.ops[write+1:] {
		if later.GetDeleteBlock().GetBlockId() == update.GetBlock().GetId() && later.GetDeleteBlock() != nil {
			return true
		}
	}
	return false
}

func checkReorderAndReplay(t testing.TB, seed uint64) {
	w := newWorld(rand.New(rand.NewPCG(seed, 0x0015)))
	base := w.snapshot()
	var batches []batch
	for author := range authors {
		batches = append(batches, w.batch(author, base))
	}
	var arrivals []batch
	if w.random.IntN(2) == 0 {
		arrivals = append(arrivals, batches...)
	} else {
		for _, b := range batches {
			for _, op := range b.ops {
				arrivals = append(arrivals, batch{author: b.author, ops: []*notesv1.NoteOp{op}})
			}
		}
	}
	w.random.Shuffle(len(arrivals), func(i, j int) { arrivals[i], arrivals[j] = arrivals[j], arrivals[i] })
	for _, b := range arrivals {
		w.apply(t, b)
	}
	before := w.snapshot()
	for _, b := range arrivals {
		w.apply(t, b)
	}
	if before.Title() != w.document.Title() || before.Sequence() != w.document.Sequence() ||
		!slices.EqualFunc(before.Blocks(), w.document.Blocks(), func(a, b *notesv1.Block) bool { return proto.Equal(a, b) }) {
		t.Fatalf("seed %d: replaying every batch changed the note: %v -> %v", seed, texts(before), texts(w.document))
	}
	present := texts(w.document)
	for _, b := range batches {
		for i, op := range b.ops {
			if text, ok := written(op); ok && !deletedLater(b, i) && !slices.Contains(present, text) {
				t.Fatalf("seed %d: lost %q written by %v; note is %v", seed, text, op, present)
			}
		}
	}
	uniqueIDs(t, w.document)
}

func TestReorderAndReplayNeverLoseWrittenText(t *testing.T) {
	for seed := range uint64(1500) {
		checkReorderAndReplay(t, seed)
	}
}

func TestReplayingAnyEarlierBatchChangesNothing(t *testing.T) {
	for seed := range uint64(800) {
		w := newWorld(rand.New(rand.NewPCG(seed, 0x0019)))
		var sent []batch
		stale := w.snapshot()
		for range 10 {
			if w.random.IntN(3) == 0 {
				stale = w.snapshot()
			}
			view := w.snapshot()
			if w.random.IntN(2) == 0 {
				view = stale
			}
			b := w.batch(w.random.IntN(authors), view)
			w.apply(t, b)
			sent = append(sent, b)
			again := sent[w.random.IntN(len(sent))]
			before := w.snapshot()
			w.apply(t, again)
			if before.Title() != w.document.Title() || before.Sequence() != w.document.Sequence() ||
				!slices.EqualFunc(before.Blocks(), w.document.Blocks(),
					func(a, b *notesv1.Block) bool { return proto.Equal(a, b) }) {
				t.Fatalf("seed %d: replay changed the note", seed)
			}
		}
	}
}

func FuzzMergeInvariants(f *testing.F) {
	for seed := range uint64(16) {
		f.Add(seed, []byte{byte(seed), 3, 1, 4, 1, 5, 9, 2, 6})
	}
	f.Fuzz(func(t *testing.T, seed uint64, script []byte) {
		checkReorderAndReplay(t, seed)
		w := newWorld(rand.New(rand.NewPCG(seed, uint64(len(script)))))
		views := []*Document{w.snapshot(), w.snapshot(), w.snapshot()}
		for _, step := range script {
			author := int(step) % authors
			if step&0x10 != 0 {
				views[author] = w.snapshot()
			}
			b := w.batch(author, views[author])
			merge := New(w.document, "author"+strconv.Itoa(author), w.ids, cloneMap(w.remembered[author]))
			own := map[string]bool{}
			for _, op := range b.ops {
				before := texts(w.document)
				allowed := replaceable(w.document, op, own)
				if _, err := merge.Apply(op); err != nil {
					t.Fatal(err)
				}
				after := texts(w.document)
				for _, text := range before {
					if !slices.Contains(after, text) && text != allowed {
						t.Fatalf("seed %d: %v lost %q", seed, op, text)
					}
				}
				if text, ok := written(op); ok {
					if !slices.Contains(after, text) {
						t.Fatalf("seed %d: %v did not keep %q", seed, op, text)
					}
					own[text] = true
				}
				uniqueIDs(t, w.document)
			}
			for id, applied := range merge.Fresh() {
				w.remembered[author][id] = applied
			}
		}
	})
}

func replaceable(document *Document, op *notesv1.NoteOp, own map[string]bool) string {
	var text string
	var base int32
	revision := int32(-1)
	found := false
	switch body := op.GetOp().(type) {
	case *notesv1.NoteOp_UpdateBlock, *notesv1.NoteOp_DeleteBlock:
		id := op.GetUpdateBlock().GetBlock().GetId()
		base = op.GetUpdateBlock().GetBaseRevision()
		if _, isDelete := body.(*notesv1.NoteOp_DeleteBlock); isDelete {
			id = op.GetDeleteBlock().GetBlockId()
			base = op.GetDeleteBlock().GetBaseRevision()
		}
		if index := document.indexOf(id); index >= 0 {
			text = document.block(index).GetText()
			revision = document.block(index).GetRevision()
			found = true
		}
	case *notesv1.NoteOp_SetTitle:
		text = document.Title()
		base = body.SetTitle.GetBaseRevision()
		revision = document.TitleRevision()
		found = true
	}
	if found && (base == revision || own[text]) {
		return text
	}
	return "\x00none"
}
