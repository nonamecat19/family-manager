package merge

import (
	"slices"
	"unicode"
	"unicode/utf16"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"google.golang.org/protobuf/proto"
)

const (
	maxMarks     = 500
	maxURLLength = 2048
)

var linkSchemes = []string{"https", "http", "mailto", "tel"}

func Clean(text string, formatting *notesv1.Formatting) *notesv1.Formatting {
	units := utf16.Encode([]rune(text))
	marks := make([]*notesv1.Mark, 0, len(formatting.GetMarks()))
	for _, mark := range formatting.GetMarks() {
		clipped := clip(units, mark)
		if clipped.GetStart() < clipped.GetEnd() && allowed(clipped) {
			marks = append(marks, clipped)
		}
	}
	slices.SortStableFunc(marks, compareMarks)
	kept := make([]*notesv1.Mark, 0, min(len(marks), maxMarks))
	for _, mark := range marks {
		if len(kept) == maxMarks {
			break
		}
		if !duplicate(kept, mark) {
			kept = append(kept, mark)
		}
	}
	return &notesv1.Formatting{Marks: kept}
}

func duplicate(kept []*notesv1.Mark, mark *notesv1.Mark) bool {
	for i := len(kept) - 1; i >= 0; i-- {
		if compareMarks(kept[i], mark) != 0 {
			return false
		}
		if proto.Equal(kept[i], mark) {
			return true
		}
	}
	return false
}

func clip(units []uint16, mark *notesv1.Mark) *notesv1.Mark {
	length := int32(len(units))
	start := min(max(mark.GetStart(), 0), length)
	end := min(max(mark.GetEnd(), 0), length)
	if insidePair(units, start) {
		start--
	}
	if insidePair(units, end) {
		end++
	}
	clipped := proto.CloneOf(mark)
	clipped.Start = start
	clipped.End = end
	if mark.GetType() != notesv1.MarkType_MARK_TYPE_LINK {
		clipped.Url = ""
	}
	return clipped
}

func insidePair(units []uint16, offset int32) bool {
	return offset > 0 && int(offset) < len(units) &&
		isHighSurrogate(units[offset-1]) && isLowSurrogate(units[offset])
}

func isHighSurrogate(unit uint16) bool {
	return unit >= 0xD800 && unit <= 0xDBFF
}

func isLowSurrogate(unit uint16) bool {
	return unit >= 0xDC00 && unit <= 0xDFFF
}

func allowed(mark *notesv1.Mark) bool {
	switch mark.GetType() {
	case notesv1.MarkType_MARK_TYPE_BOLD, notesv1.MarkType_MARK_TYPE_ITALIC,
		notesv1.MarkType_MARK_TYPE_STRIKETHROUGH, notesv1.MarkType_MARK_TYPE_CODE:
		return true
	case notesv1.MarkType_MARK_TYPE_LINK:
		return utf16Length(mark.GetUrl()) <= maxURLLength && allowedURL(mark.GetUrl())
	default:
		return false
	}
}

func allowedURL(url string) bool {
	for _, scheme := range linkSchemes {
		if len(url) > len(scheme)+1 && asciiEqualFold(url[:len(scheme)], scheme) && url[len(scheme)] == ':' {
			return allowedURLRest(url[len(scheme)+1:])
		}
	}
	return false
}

func allowedURLRest(rest string) bool {
	for _, r := range rest {
		switch r {
		case ' ', '\t', '\n', '\v', '\f', '\r':
			return false
		}
		if unicode.Is(unicode.Cc, r) || unicode.Is(unicode.Cf, r) {
			return false
		}
	}
	return true
}

func asciiEqualFold(left, right string) bool {
	for i := range len(left) {
		if asciiLower(left[i]) != asciiLower(right[i]) {
			return false
		}
	}
	return true
}

func asciiLower(b byte) byte {
	if b >= 'A' && b <= 'Z' {
		return b + 'a' - 'A'
	}
	return b
}

func utf16Length(text string) int {
	length := 0
	for _, r := range text {
		length += utf16.RuneLen(r)
	}
	return length
}

func compareMarks(left, right *notesv1.Mark) int {
	if c := cmpInt32(left.GetStart(), right.GetStart()); c != 0 {
		return c
	}
	if c := cmpInt32(left.GetEnd(), right.GetEnd()); c != 0 {
		return c
	}
	if c := cmpInt32(int32(left.GetType()), int32(right.GetType())); c != 0 {
		return c
	}
	return CompareUTF16(left.GetUrl(), right.GetUrl())
}

func cmpInt32(left, right int32) int {
	switch {
	case left < right:
		return -1
	case left > right:
		return 1
	default:
		return 0
	}
}

func CompareUTF16(left, right string) int {
	a := utf16.Encode([]rune(left))
	b := utf16.Encode([]rune(right))
	for i := range min(len(a), len(b)) {
		if a[i] != b[i] {
			return int(a[i]) - int(b[i])
		}
	}
	return len(a) - len(b)
}
