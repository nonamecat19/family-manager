package convert

import (
	"bytes"
	"context"
	"errors"
	"fmt"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
)

const MalformedMessage = "the request body does not match this procedure"

var malformedMark = protowire.AppendBytes(
	protowire.AppendTag(nil, protowire.MaxValidNumber, protowire.BytesType), []byte("notes.convert.malformed"))

type protoCodec struct{}

func (protoCodec) Name() string {
	return "proto"
}

func (protoCodec) Marshal(v any) ([]byte, error) {
	m, ok := v.(proto.Message)
	if !ok {
		return nil, fmt.Errorf("convert: %T is not a proto.Message", v)
	}
	return proto.Marshal(m)
}

func (protoCodec) Unmarshal(data []byte, v any) error {
	m, ok := v.(proto.Message)
	if !ok {
		return fmt.Errorf("convert: %T is not a proto.Message", v)
	}
	return proto.Unmarshal(data, m)
}

type markingCodec struct {
	connect.Codec
}

func (c markingCodec) Unmarshal(data []byte, v any) error {
	err := c.Codec.Unmarshal(data, v)
	if err == nil {
		return nil
	}
	m, ok := v.(proto.Message)
	if !ok {
		return err
	}
	proto.Reset(m)
	m.ProtoReflect().SetUnknown(bytes.Clone(malformedMark))
	return nil
}

func Malformed(m proto.Message) bool {
	return m != nil && bytes.Equal(m.ProtoReflect().GetUnknown(), malformedMark)
}

func RejectMalformed() connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			if m, ok := req.Any().(proto.Message); ok && Malformed(m) {
				return nil, connect.NewError(connect.CodeInvalidArgument, errors.New(MalformedMessage))
			}
			return next(ctx, req)
		}
	}
}
