package dbfs

import (
	"bytes"
	"regexp"
)

const (
	SchemaFile          = "schema.sql"
	FlywayBaseline      = 17
	SchemaDumpArguments = "--schema-only --no-owner --no-privileges --exclude-table=flyway_schema_history"
)

var (
	publicQualifier = regexp.MustCompile(`\bpublic\.`)
	blankRuns       = regexp.MustCompile(`\n{3,}`)
)

func NormalizeDump(dump []byte) []byte {
	var out bytes.Buffer
	for line := range bytes.Lines(dump) {
		trimmed := bytes.TrimRight(line, "\r\n")
		switch {
		case bytes.HasPrefix(trimmed, []byte("--")),
			bytes.HasPrefix(trimmed, []byte(`\restrict `)),
			bytes.HasPrefix(trimmed, []byte(`\unrestrict `)),
			bytes.Equal(trimmed, []byte("SELECT pg_catalog.set_config('search_path', '', false);")):
			continue
		}
		out.Write(publicQualifier.ReplaceAll(trimmed, nil))
		out.WriteByte('\n')
	}
	text := blankRuns.ReplaceAll(out.Bytes(), []byte("\n\n"))
	return append(bytes.TrimSpace(text), '\n')
}
