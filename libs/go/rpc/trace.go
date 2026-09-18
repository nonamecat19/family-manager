package rpc

import (
	"context"
	"net/http"
	"strings"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/trace"
)

const tracerName = "github.com/nnc/family-manager/libs/go/rpc"

func startServerSpan(ctx context.Context, procedure string, header http.Header) (context.Context, trace.Span) {
	ctx = otel.GetTextMapPropagator().Extract(ctx, propagation.HeaderCarrier(header))
	return startSpan(ctx, procedure, trace.SpanKindServer)
}

func startClientSpan(ctx context.Context, procedure string, header http.Header) (context.Context, trace.Span) {
	ctx, span := startSpan(ctx, procedure, trace.SpanKindClient)
	otel.GetTextMapPropagator().Inject(ctx, propagation.HeaderCarrier(header))
	return ctx, span
}

func startSpan(ctx context.Context, procedure string, kind trace.SpanKind) (context.Context, trace.Span) {
	return otel.Tracer(tracerName).Start(ctx, strings.TrimPrefix(procedure, "/"),
		trace.WithSpanKind(kind),
		trace.WithAttributes(attribute.String("rpc.system", "connect_rpc")))
}

func endSpan(span trace.Span, code string) {
	span.SetAttributes(attribute.String("rpc.connect_rpc.error_code", code))
	if code != "ok" {
		span.SetStatus(codes.Error, code)
	}
	span.End()
}
