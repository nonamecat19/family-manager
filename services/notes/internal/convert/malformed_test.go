package convert

import (
	"context"
	"errors"
	"testing"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func TestMarkingCodecMarksWhatItCannotRead(t *testing.T) {
	cases := []struct {
		codec connect.Codec
		body  []byte
	}{
		{JSONCodecs()[0], []byte("{")},
		{JSONCodecs()[1], []byte("[]")},
		{JSONCodecs()[0], []byte(`{"blocks": "x"}`)},
		{protoCodec{}, []byte{0x0a, 0x05, 'a'}},
	}
	for _, c := range cases {
		req := &notesv1.CreateNoteRequest{Title: "stale"}
		if err := (markingCodec{c.codec}).Unmarshal(c.body, req); err != nil {
			t.Fatalf("%s %q: %v", c.codec.Name(), c.body, err)
		}
		if !Malformed(req) || req.GetTitle() != "" {
			t.Fatalf("%s %q: %v not marked as malformed", c.codec.Name(), c.body, req)
		}
	}
}

func TestMarkingCodecLeavesGoodBodiesAlone(t *testing.T) {
	bin, err := proto.Marshal(&notesv1.CreateNoteRequest{Title: "Plan"})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		codec connect.Codec
		body  []byte
	}{
		{JSONCodecs()[0], []byte(`{"title":"Plan","future":1}`)},
		{JSONCodecs()[0], nil},
		{protoCodec{}, bin},
		{protoCodec{}, nil},
	} {
		req := &notesv1.CreateNoteRequest{}
		if err := (markingCodec{c.codec}).Unmarshal(c.body, req); err != nil || Malformed(req) {
			t.Fatalf("%s %q: %v %v", c.codec.Name(), c.body, req, err)
		}
	}
	if err := (markingCodec{protoCodec{}}).Unmarshal([]byte{0x0a}, "x"); err == nil {
		t.Fatal("a value that is not a message keeps the codec error")
	}
}

func TestProtoCodecRoundTrips(t *testing.T) {
	want := &notesv1.CreateNoteRequest{Title: "Plan", ClientId: "c-1"}
	bin, err := protoCodec{}.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	got := &notesv1.CreateNoteRequest{}
	if err := (protoCodec{}).Unmarshal(bin, got); err != nil || !proto.Equal(got, want) {
		t.Fatalf("%v %v", got, err)
	}
	if _, err := (protoCodec{}).Marshal("x"); err == nil {
		t.Fatal("marshal of a string should fail")
	}
	if err := (protoCodec{}).Unmarshal(nil, "x"); err == nil {
		t.Fatal("unmarshal into a string should fail")
	}
}

func TestRejectMalformedAnswersLikeTheJavaController(t *testing.T) {
	called := false
	next := connect.UnaryFunc(func(context.Context, connect.AnyRequest) (connect.AnyResponse, error) {
		called = true
		return nil, nil
	})
	marked := &notesv1.CreateNoteRequest{}
	if err := (markingCodec{JSONCodecs()[0]}).Unmarshal([]byte("{"), marked); err != nil {
		t.Fatal(err)
	}
	_, err := RejectMalformed()(next)(context.Background(), connect.NewRequest(marked))
	var cerr *connect.Error
	if !errors.As(err, &cerr) || cerr.Code() != connect.CodeInvalidArgument || cerr.Message() != MalformedMessage ||
		len(cerr.Details()) != 0 || called {
		t.Fatalf("err = %v, called = %v", err, called)
	}
	if _, err := RejectMalformed()(next)(context.Background(), connect.NewRequest(&notesv1.CreateNoteRequest{})); err != nil || !called {
		t.Fatalf("a good request: %v, called = %v", err, called)
	}
}
