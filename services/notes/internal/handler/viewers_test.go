package handler

import (
	"strings"
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/internal/convert"
)

func TestHideRemovedTaskText(t *testing.T) {
	long := strings.Repeat("x", 200)
	blocks := []*notesv1.Block{{Text: "  bread\n"}, {Text: long}}
	entries := []*notesv1.Activity{
		{Kind: notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED, Detail: convert.Preview("  bread\n")},
		{Kind: notesv1.ActivityKind_ACTIVITY_KIND_TASK_UNCHECKED, Detail: "private errand"},
		{Kind: notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED, Detail: convert.Preview(long)},
		{Kind: notesv1.ActivityKind_ACTIVITY_KIND_COMMENTED, Detail: "a comment"},
	}
	hideRemovedTaskText(entries, blocks)
	want := []string{convert.Preview("  bread\n"), "", convert.Preview(long), "a comment"}
	for i, entry := range entries {
		if entry.GetDetail() != want[i] {
			t.Errorf("entry %d detail = %q, want %q", i, entry.GetDetail(), want[i])
		}
	}
}
