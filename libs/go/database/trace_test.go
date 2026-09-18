package database

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

func TestTraceQuerySpansCarryNoSQLOrArguments(t *testing.T) {
	recorder := tracetest.NewSpanRecorder()
	previous := otel.GetTracerProvider()
	provider := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
	otel.SetTracerProvider(provider)
	t.Cleanup(func() { otel.SetTracerProvider(previous) })

	const secret = "s3cret-value"
	run := func(ctx context.Context, sql string, err error) {
		q := queryTracer{}
		ctx = q.TraceQueryStart(ctx, nil, pgx.TraceQueryStartData{SQL: sql, Args: []any{secret}})
		q.TraceQueryEnd(ctx, nil, pgx.TraceQueryEndData{Err: err})
	}

	run(context.Background(), "SELECT 1", nil)
	if n := len(recorder.Ended()); n != 0 {
		t.Fatalf("a query outside a trace made %d spans, want none", n)
	}

	ctx, root := provider.Tracer("test").Start(context.Background(), "root")
	run(ctx, "-- name: GetThing :one\nSELECT * FROM things WHERE token = $1", nil)
	run(ctx, "UPDATE things SET token = '"+secret+"'",
		&pgconn.PgError{Code: "23505", Message: "duplicate " + secret})
	root.End()

	spans := recorder.Ended()
	if len(spans) != 3 || spans[0].Name() != "db.GetThing" || spans[1].Name() != "db.query" {
		t.Fatalf("spans = %v", spans)
	}
	for _, span := range spans[:2] {
		dump := fmt.Sprint(span.Name(), span.Attributes(), span.Events(), span.Status())
		for _, leak := range []string{secret, "SELECT", "UPDATE", "things"} {
			if strings.Contains(dump, leak) {
				t.Errorf("span %s carries %q: %s", span.Name(), leak, dump)
			}
		}
		if span.Parent().SpanID() != root.SpanContext().SpanID() {
			t.Errorf("span %s is not a child of the request span", span.Name())
		}
	}
}
