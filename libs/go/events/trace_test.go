package events

import (
	"context"
	"testing"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"
)

func TestTraceConsumerContinuesThePublishersTrace(t *testing.T) {
	recorder := tracetest.NewSpanRecorder()
	previous, propagator := otel.GetTracerProvider(), otel.GetTextMapPropagator()
	provider := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
	otel.SetTracerProvider(provider)
	otel.SetTextMapPropagator(propagation.TraceContext{})
	t.Cleanup(func() {
		otel.SetTracerProvider(previous)
		otel.SetTextMapPropagator(propagator)
	})

	ctx, root := provider.Tracer("test").Start(context.Background(), "request")
	sent := message(ctx, "family.member.joined", nil, "event-1")
	root.End()
	if sent.Header.Get("traceparent") == "" {
		t.Fatalf("headers = %v, want a traceparent", sent.Header)
	}

	var handled trace.SpanContext
	dispatch(context.Background(), func(ctx context.Context, _ Subject, _ []byte) error {
		handled = trace.SpanContextFromContext(ctx)
		return nil
	}, &fakeMsg{subject: sent.Subject, headers: sent.Header})

	if handled.TraceID() != root.SpanContext().TraceID() {
		t.Errorf("consumer trace = %s, want the publisher's %s", handled.TraceID(), root.SpanContext().TraceID())
	}
	spans := recorder.Ended()
	last := spans[len(spans)-1]
	if last.SpanKind() != trace.SpanKindConsumer || last.Parent().SpanID() != root.SpanContext().SpanID() {
		t.Errorf("last span = %s kind %s, want a consumer child of the request", last.Name(), last.SpanKind())
	}
}

func TestTraceParentRoundTripsThroughStorage(t *testing.T) {
	if got := TraceParent(context.Background()); got != nil {
		t.Fatalf("untraced context stored %q, want NULL", *got)
	}
	provider := sdktrace.NewTracerProvider()
	ctx, span := provider.Tracer("test").Start(context.Background(), "request")
	defer span.End()

	restored := trace.SpanContextFromContext(WithTraceParent(context.Background(), TraceParent(ctx)))
	if restored.TraceID() != span.SpanContext().TraceID() || restored.SpanID() != span.SpanContext().SpanID() {
		t.Errorf("restored %s/%s, want the request span", restored.TraceID(), restored.SpanID())
	}
	broken := "not-a-traceparent"
	if trace.SpanContextFromContext(WithTraceParent(context.Background(), &broken)).IsValid() {
		t.Error("a malformed value must restore nothing")
	}
}
