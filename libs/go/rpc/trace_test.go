package rpc

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"connectrpc.com/connect"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"
	"google.golang.org/protobuf/types/known/emptypb"
)

func recordSpans(t *testing.T) *tracetest.SpanRecorder {
	t.Helper()
	recorder := tracetest.NewSpanRecorder()
	provider, propagator := otel.GetTracerProvider(), otel.GetTextMapPropagator()
	otel.SetTracerProvider(sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder)))
	otel.SetTextMapPropagator(propagation.TraceContext{})
	t.Cleanup(func() {
		otel.SetTracerProvider(provider)
		otel.SetTextMapPropagator(propagator)
	})
	return recorder
}

func TestTraceClientAndServerSpansShareOneTrace(t *testing.T) {
	recorder := recordSpans(t)
	const procedure = "/trace.test.v1.Svc/Call"
	var inHandler trace.SpanContext
	mux := http.NewServeMux()
	mux.Handle(procedure, connect.NewUnaryHandler(procedure,
		func(ctx context.Context, _ *connect.Request[emptypb.Empty]) (*connect.Response[emptypb.Empty], error) {
			inHandler = trace.SpanContextFromContext(ctx)
			return connect.NewResponse(&emptypb.Empty{}), nil
		}, connect.WithInterceptors(Observe(nil))))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	client := connect.NewClient[emptypb.Empty, emptypb.Empty](
		srv.Client(), srv.URL+procedure, connect.WithInterceptors(ObserveClient()))

	if _, err := client.CallUnary(context.Background(), connect.NewRequest(&emptypb.Empty{})); err != nil {
		t.Fatalf("call: %v", err)
	}
	srv.Close()

	spans := map[trace.SpanKind]sdktrace.ReadOnlySpan{}
	for _, span := range recorder.Ended() {
		spans[span.SpanKind()] = span
	}
	server, caller := spans[trace.SpanKindServer], spans[trace.SpanKindClient]
	if server == nil || caller == nil {
		t.Fatalf("spans = %v, want one client and one server", recorder.Ended())
	}
	if server.Parent().SpanID() != caller.SpanContext().SpanID() {
		t.Errorf("server parent = %s, want client span %s", server.Parent().SpanID(), caller.SpanContext().SpanID())
	}
	if inHandler.SpanID() != server.SpanContext().SpanID() {
		t.Errorf("handler saw span %s, want the server span", inHandler.SpanID())
	}
	if server.Name() != "trace.test.v1.Svc/Call" {
		t.Errorf("name = %q", server.Name())
	}
}
