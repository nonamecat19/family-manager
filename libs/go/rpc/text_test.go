package rpc

import (
	"context"
	"testing"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/structpb"
	"google.golang.org/protobuf/types/known/wrapperspb"
)

func callRejectNUL(t *testing.T, msg any) (bool, error) {
	t.Helper()
	called := false
	next := connect.UnaryFunc(func(context.Context, connect.AnyRequest) (connect.AnyResponse, error) {
		called = true
		return nil, nil
	})
	var req connect.AnyRequest
	switch m := msg.(type) {
	case *wrapperspb.StringValue:
		req = connect.NewRequest(m)
	case *structpb.Struct:
		req = connect.NewRequest(m)
	case *wrapperspb.BytesValue:
		req = connect.NewRequest(m)
	default:
		t.Fatalf("unexpected message %T", msg)
	}
	_, err := RejectNUL()(next)(context.Background(), req)
	return called, err
}

func TestRejectNULRefusesTextWithANULCharacter(t *testing.T) {
	nested, err := structpb.NewStruct(map[string]any{
		"list": []any{"fine", map[string]any{"deep": "bad\x00"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	key, err := structpb.NewStruct(map[string]any{"k\x00": "v"})
	if err != nil {
		t.Fatal(err)
	}
	for name, msg := range map[string]any{
		"top level": wrapperspb.String("a\x00b"),
		"nested":    nested,
		"map key":   key,
	} {
		called, err := callRejectNUL(t, msg)
		if called || connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Errorf("%s: called = %v, err = %v; want refused as invalid_argument", name, called, err)
		}
	}
}

func TestRejectNULPassesOrdinaryText(t *testing.T) {
	ok, err := structpb.NewStruct(map[string]any{"name": "Борщ ✓", "n": 1.0, "list": []any{"a", true}})
	if err != nil {
		t.Fatal(err)
	}
	for name, msg := range map[string]any{
		"unicode":      wrapperspb.String("Борщ\tз\nсметаною"),
		"struct":       ok,
		"binary bytes": wrapperspb.Bytes([]byte{0, 1, 2}),
	} {
		called, err := callRejectNUL(t, msg)
		if !called || err != nil {
			t.Errorf("%s: called = %v, err = %v; want passed through", name, called, err)
		}
	}
}
