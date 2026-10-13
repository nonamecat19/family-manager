//go:build parity

package parity

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"testing"
)

type M = map[string]any

type L = []any

type absent struct{}

var Absent = absent{}

type Re string

var patterns = map[string]*regexp.Regexp{
	"<ts>":   regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3}|\.\d{6}|\.\d{9})?Z$`),
	"<id>":   regexp.MustCompile(`^[1-9][0-9]*$`),
	"<sid>":  regexp.MustCompile(`^s-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`),
	"<uuid>": regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`),
	"<url>":  regexp.MustCompile(`^https?://`),
	"<b64>":  regexp.MustCompile(`^[A-Za-z0-9_-]+$`),
}

func Decode(t testing.TB, raw []byte) any {
	t.Helper()
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var out any
	if err := dec.Decode(&out); err != nil {
		t.Fatalf("response is not JSON: %v: %s", err, raw)
	}
	if dec.More() {
		t.Fatalf("response holds trailing data: %s", raw)
	}
	return out
}

func Shape(t testing.TB, raw []byte, want any) {
	t.Helper()
	got := Decode(t, raw)
	if err := match("$", want, got); err != nil {
		t.Fatalf("raw JSON mismatch: %v\n got: %s", err, raw)
	}
}

func match(path string, want, got any) error {
	switch w := want.(type) {
	case absent:
		return fmt.Errorf("%s: Absent used as a value", path)
	case Re:
		s, ok := got.(string)
		if !ok || !regexp.MustCompile(string(w)).MatchString(s) {
			return fmt.Errorf("%s: %#v does not match %s", path, got, w)
		}
		return nil
	case string:
		if w == "<any>" {
			return nil
		}
		if w == "<num>" {
			if _, ok := got.(json.Number); !ok {
				return fmt.Errorf("%s: %#v is not a JSON number", path, got)
			}
			return nil
		}
		if re, ok := patterns[w]; ok {
			s, ok := got.(string)
			if !ok || !re.MatchString(s) {
				return fmt.Errorf("%s: %#v is not %s", path, got, w)
			}
			return nil
		}
		s, ok := got.(string)
		if !ok || s != w {
			return fmt.Errorf("%s: got %#v, want %q", path, got, w)
		}
		return nil
	case bool:
		b, ok := got.(bool)
		if !ok || b != w {
			return fmt.Errorf("%s: got %#v, want %v", path, got, w)
		}
		return nil
	case int, int32, int64:
		n, ok := got.(json.Number)
		if !ok || n.String() != fmt.Sprint(w) {
			return fmt.Errorf("%s: got %#v, want the JSON number %v", path, got, w)
		}
		return nil
	case json.Number:
		n, ok := got.(json.Number)
		if !ok || n.String() != w.String() {
			return fmt.Errorf("%s: got %#v, want the JSON number %v", path, got, w)
		}
		return nil
	case nil:
		if got != nil {
			return fmt.Errorf("%s: got %#v, want null", path, got)
		}
		return nil
	case L:
		g, ok := got.([]any)
		if !ok {
			return fmt.Errorf("%s: got %#v, want an array", path, got)
		}
		if len(g) != len(w) {
			return fmt.Errorf("%s: array holds %d items, want %d", path, len(g), len(w))
		}
		for i := range w {
			if err := match(fmt.Sprintf("%s[%d]", path, i), w[i], g[i]); err != nil {
				return err
			}
		}
		return nil
	case M:
		g, ok := got.(map[string]any)
		if !ok {
			return fmt.Errorf("%s: got %#v, want an object", path, got)
		}
		var missing, extra []string
		for key, value := range w {
			if _, isAbsent := value.(absent); isAbsent {
				if _, present := g[key]; present {
					extra = append(extra, key)
				}
				continue
			}
			if _, present := g[key]; !present {
				missing = append(missing, key)
			}
		}
		for key := range g {
			if _, known := w[key]; !known {
				extra = append(extra, key)
			}
		}
		if len(missing) > 0 || len(extra) > 0 {
			sort.Strings(missing)
			sort.Strings(extra)
			return fmt.Errorf("%s: missing keys %v, unexpected keys %v", path, missing, extra)
		}
		keys := make([]string, 0, len(w))
		for key := range w {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			if _, isAbsent := w[key].(absent); isAbsent {
				continue
			}
			if err := match(path+"."+key, w[key], g[key]); err != nil {
				return err
			}
		}
		return nil
	}
	return fmt.Errorf("%s: unsupported expectation %T", path, want)
}

func with(base M, over M) M {
	out := M{}
	for key, value := range base {
		out[key] = value
	}
	for key, value := range over {
		out[key] = value
	}
	return out
}

func JNote(over M) M {
	return with(M{
		"id": "<id>", "familyId": "<uuid>", "ownerUserId": "<uuid>", "notebookId": "", "title": "",
		"blocks": L{}, "starred": false, "archived": false, "version": "0", "lastEditedByUserId": "",
		"createdAt": "<ts>", "updatedAt": "<ts>", "shares": L{}, "shared": false, "taskTotal": 0,
		"taskDone": 0, "preview": "", "canEdit": false, "deletedAt": Absent, "titleRevision": 0,
	}, over)
}

func JBlock(over M) M {
	return with(M{
		"id": "<sid>", "type": "BLOCK_TYPE_PARAGRAPH", "text": "", "checked": false, "level": 0,
		"imageUrl": "", "language": "", "revision": 0, "conflictOfBlockId": "", "conflictAuthorUserId": "",
		"conflictOfTitle": false, "formatting": Absent, "taskId": "",
	}, over)
}

func JNotebook(over M) M {
	return with(M{
		"id": "<id>", "familyId": "<uuid>", "ownerUserId": "<uuid>", "parentId": "", "name": "",
		"archived": false, "noteCount": 0, "createdAt": "<ts>", "updatedAt": "<ts>",
	}, over)
}

func JShare(over M) M {
	return with(M{
		"id": "<id>", "subject": "SHARE_SUBJECT_MEMBER", "memberUserId": "", "permission": "SHARE_PERMISSION_VIEW",
		"grantedByUserId": "<uuid>", "createdAt": "<ts>",
	}, over)
}

func JVersion(over M) M {
	return with(M{
		"id": "<id>", "noteId": "<id>", "authorUserId": "<uuid>", "title": "", "blocks": L{},
		"preview": "", "createdAt": "<ts>",
	}, over)
}

func JComment(over M) M {
	return with(M{
		"id": "<id>", "noteId": "<id>", "authorUserId": "<uuid>", "body": "", "resolved": false,
		"createdAt": "<ts>",
	}, over)
}

func JActivity(over M) M {
	return with(M{
		"id": "<id>", "noteId": "<id>", "actorUserId": "<uuid>", "kind": "ACTIVITY_KIND_UNSPECIFIED",
		"detail": "", "createdAt": "<ts>",
	}, over)
}

func JAttachment(over M) M {
	return with(M{
		"id": "<id>", "noteId": "<id>", "fileName": "", "contentType": "", "sizeBytes": 0,
		"uploadedByUserId": "<uuid>", "createdAt": "<ts>",
	}, over)
}

func JHit(over M) M {
	return with(M{
		"kind": "SEARCH_FACET_NOTES", "noteId": "<id>", "notebookId": "", "title": "", "context": "",
		"snippet": "", "updatedAt": "<ts>",
	}, over)
}

func JConflict(over M) M {
	return with(M{"opId": "", "kind": "NOTE_CONFLICT_KIND_UNSPECIFIED", "blockId": "", "newBlockId": ""}, over)
}

func Field(t testing.TB, raw []byte, path string) any {
	t.Helper()
	var node any = Decode(t, raw)
	for _, part := range strings.Split(path, ".") {
		object, ok := node.(map[string]any)
		if !ok {
			t.Fatalf("%s: %q is not inside an object", path, part)
		}
		node = object[part]
	}
	return node
}
