package convert

import (
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"google.golang.org/protobuf/proto"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/internal/merge"
)

const (
	previewRunes  = 120
	previewPrefix = 119
	ellipsis      = "…"
)

func EncodeBlocks(blocks []*notesv1.Block) (string, error) {
	var b []byte
	b = append(b, '[')
	for i, block := range blocks {
		if i > 0 {
			b = append(b, ',')
		}
		if block == nil {
			block = &notesv1.Block{}
		}
		var err error
		b, err = appendMessage(b, block.ProtoReflect())
		if err != nil {
			return "", err
		}
	}
	return string(append(b, ']')), nil
}

func DecodeBlocks(stored, fallback string) []*notesv1.Block {
	if isBlank(stored) {
		return FromPlainText(fallback)
	}
	var blocks []*notesv1.Block
	for _, object := range splitObjects(stored) {
		block := &notesv1.Block{}
		if err := jsonParser.Unmarshal([]byte(object), block); err != nil {
			return FromPlainText(fallback)
		}
		blocks = append(blocks, block)
	}
	if len(blocks) == 0 {
		return FromPlainText(fallback)
	}
	next := 0
	return merge.Identified(blocks, func() string {
		next++
		return "l" + strconv.Itoa(next)
	})
}

func FromPlainText(content string) []*notesv1.Block {
	if isBlank(content) {
		return []*notesv1.Block{}
	}
	blocks := []*notesv1.Block{}
	index := 0
	for _, line := range strings.Split(content, "\n") {
		if isBlank(line) {
			continue
		}
		index++
		blocks = append(blocks, paragraph("b"+strconv.Itoa(index), line))
	}
	return blocks
}

func paragraph(id, text string) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: text}
}

func Rewrite(existing []*notesv1.Block, content string) []*notesv1.Block {
	unused := append([]*notesv1.Block(nil), existing...)
	ids := map[string]bool{}
	for _, block := range existing {
		ids[block.GetId()] = true
	}
	var result []*notesv1.Block
	lines := strings.Split(content, "\n")
	next, following, at := 0, 0, 0
	for at < len(lines) {
		match := unchanged(existing[following:], unused, lines[at:])
		if match != nil {
			unused = removeFirst(unused, match)
			result = append(result, match)
			following = indexOf(existing, match) + 1
			at += len(linesOf(match))
			continue
		}
		line := lines[at]
		at++
		if isBlank(line) {
			continue
		}
		var id string
		for {
			next++
			id = "r" + strconv.Itoa(next)
			if !ids[id] {
				ids[id] = true
				break
			}
		}
		result = append(result, paragraph(id, line))
	}
	var previous *notesv1.Block
	for _, block := range existing {
		if isBlank(block.GetText()) {
			position := 0
			if previous != nil {
				position = indexOf(result, previous) + 1
			}
			result = insertAt(result, position, block)
			previous = block
		} else if indexOf(result, block) >= 0 {
			previous = block
		}
	}
	if result == nil {
		result = []*notesv1.Block{}
	}
	return result
}

func unchanged(after, unused []*notesv1.Block, lines []string) *notesv1.Block {
	var expected *notesv1.Block
	for _, block := range after {
		if !isBlank(block.GetText()) {
			expected = block
			break
		}
	}
	var longest *notesv1.Block
	for _, block := range unused {
		if isBlank(block.GetText()) || !startsWith(lines, block) {
			continue
		}
		if longest == nil || len(linesOf(block)) > len(linesOf(longest)) {
			longest = block
		}
	}
	inOrder := longest != nil && expected != nil && indexOf(unused, expected) >= 0 &&
		startsWith(lines, expected) && len(linesOf(expected)) == len(linesOf(longest))
	if inOrder {
		return expected
	}
	return longest
}

func startsWith(lines []string, block *notesv1.Block) bool {
	own := linesOf(block)
	if len(own) > len(lines) {
		return false
	}
	for i, line := range own {
		if lines[i] != line {
			return false
		}
	}
	return true
}

func linesOf(block *notesv1.Block) []string {
	return strings.Split(block.GetText(), "\n")
}

func indexOf(blocks []*notesv1.Block, target *notesv1.Block) int {
	for i, block := range blocks {
		if proto.Equal(block, target) {
			return i
		}
	}
	return -1
}

func removeFirst(blocks []*notesv1.Block, target *notesv1.Block) []*notesv1.Block {
	i := indexOf(blocks, target)
	if i < 0 {
		return blocks
	}
	return append(blocks[:i:i], blocks[i+1:]...)
}

func insertAt(blocks []*notesv1.Block, position int, block *notesv1.Block) []*notesv1.Block {
	out := make([]*notesv1.Block, 0, len(blocks)+1)
	out = append(out, blocks[:position]...)
	out = append(out, block)
	return append(out, blocks[position:]...)
}

func ToPlainText(blocks []*notesv1.Block) string {
	var sb strings.Builder
	for _, block := range blocks {
		if isBlank(block.GetText()) {
			continue
		}
		if sb.Len() > 0 {
			sb.WriteByte('\n')
		}
		sb.WriteString(block.GetText())
	}
	return sb.String()
}

func PreviewBlocks(blocks []*notesv1.Block) string {
	return Preview(ToPlainText(blocks))
}

func Preview(raw string) string {
	text := strings.TrimFunc(strings.ReplaceAll(raw, "\n", " "), func(r rune) bool { return r <= ' ' })
	if utf8.RuneCountInString(text) <= previewRunes {
		return text
	}
	cut, count := 0, 0
	for i := range text {
		if count == previewPrefix {
			cut = i
			break
		}
		count++
	}
	return text[:cut] + ellipsis
}

func TaskTotal(blocks []*notesv1.Block) int32 {
	var n int32
	for _, block := range blocks {
		if block.GetType() == notesv1.BlockType_BLOCK_TYPE_TODO {
			n++
		}
	}
	return n
}

func TaskDone(blocks []*notesv1.Block) int32 {
	var n int32
	for _, block := range blocks {
		if block.GetType() == notesv1.BlockType_BLOCK_TYPE_TODO && block.GetChecked() {
			n++
		}
	}
	return n
}

func isBlank(s string) bool {
	for _, r := range s {
		if !javaWhitespace(r) {
			return false
		}
	}
	return true
}

func javaWhitespace(r rune) bool {
	switch r {
	case '\t', '\n', '\u000b', '\f', '\r', '\u001c', '\u001d', '\u001e', '\u001f':
		return true
	case ' ', ' ', ' ':
		return false
	}
	return unicode.In(r, unicode.Zs, unicode.Zl, unicode.Zp)
}

func splitObjects(json string) []string {
	var objects []string
	depth, start := 0, -1
	inString, escaped := false, false
	for i := 0; i < len(json); i++ {
		c := json[i]
		if inString {
			switch {
			case escaped:
				escaped = false
			case c == '\\':
				escaped = true
			case c == '"':
				inString = false
			}
			continue
		}
		switch c {
		case '"':
			inString = true
		case '{':
			if depth == 0 {
				start = i
			}
			depth++
		case '}':
			depth--
			if depth == 0 && start >= 0 {
				objects = append(objects, json[start:i+1])
				start = -1
			}
		}
	}
	return objects
}
