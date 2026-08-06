package convert

import (
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
)

var jsonParser = protojson.UnmarshalOptions{DiscardUnknown: true}

func MarshalJSON(m proto.Message) ([]byte, error) {
	var b []byte
	b, err := appendMessage(b, m.ProtoReflect())
	if err != nil {
		return nil, err
	}
	return b, nil
}

func UnmarshalJSON(data []byte, m proto.Message) error {
	if len(data) == 0 {
		proto.Reset(m)
		return nil
	}
	return jsonParser.Unmarshal(data, m)
}

type jsonCodec struct {
	name string
}

func (c jsonCodec) Name() string {
	return c.name
}

func (c jsonCodec) Marshal(v any) ([]byte, error) {
	m, ok := v.(proto.Message)
	if !ok {
		return nil, fmt.Errorf("convert: %T is not a proto.Message", v)
	}
	return MarshalJSON(m)
}

func (c jsonCodec) Unmarshal(data []byte, v any) error {
	m, ok := v.(proto.Message)
	if !ok {
		return fmt.Errorf("convert: %T is not a proto.Message", v)
	}
	return UnmarshalJSON(data, m)
}

func JSONCodecs() []connect.Codec {
	return []connect.Codec{jsonCodec{name: "json"}, jsonCodec{name: "json; charset=utf-8"}}
}

func CodecOptions() []connect.HandlerOption {
	codecs := append(JSONCodecs(), protoCodec{})
	opts := make([]connect.HandlerOption, 0, len(codecs)+1)
	for _, c := range codecs {
		opts = append(opts, connect.WithCodec(markingCodec{c}))
	}
	return append(opts, connect.WithInterceptors(RejectMalformed()))
}

var errUnsupported = errors.New("convert: no Java-compatible JSON form")

func appendMessage(b []byte, m protoreflect.Message) ([]byte, error) {
	desc := m.Descriptor()
	switch desc.FullName() {
	case "google.protobuf.Timestamp":
		return appendTimestamp(b, m)
	case "google.protobuf.Duration":
		return appendDuration(b, m)
	case "google.protobuf.Empty":
		return append(b, '{', '}'), nil
	case "google.protobuf.BoolValue", "google.protobuf.Int32Value", "google.protobuf.Int64Value",
		"google.protobuf.UInt32Value", "google.protobuf.UInt64Value", "google.protobuf.FloatValue",
		"google.protobuf.DoubleValue", "google.protobuf.StringValue", "google.protobuf.BytesValue":
		fd := desc.Fields().ByNumber(1)
		return appendSingular(b, fd, m.Get(fd))
	}
	if desc.FullName().Parent() == "google.protobuf" {
		return nil, fmt.Errorf("%w: %s", errUnsupported, desc.FullName())
	}
	fields := desc.Fields()
	ordered := make([]protoreflect.FieldDescriptor, 0, fields.Len())
	for i := range fields.Len() {
		ordered = append(ordered, fields.Get(i))
	}
	slices.SortFunc(ordered, func(a, b protoreflect.FieldDescriptor) int {
		return int(a.Number()) - int(b.Number())
	})
	b = append(b, '{')
	first := true
	for _, fd := range ordered {
		if !m.Has(fd) && !alwaysPrinted(fd) {
			continue
		}
		if !first {
			b = append(b, ',')
		}
		first = false
		b = appendString(b, fd.JSONName())
		b = append(b, ':')
		var err error
		b, err = appendField(b, fd, m.Get(fd))
		if err != nil {
			return nil, err
		}
	}
	return append(b, '}'), nil
}

func alwaysPrinted(fd protoreflect.FieldDescriptor) bool {
	return fd.IsList() || fd.IsMap() || !fd.HasPresence()
}

func appendField(b []byte, fd protoreflect.FieldDescriptor, v protoreflect.Value) ([]byte, error) {
	switch {
	case fd.IsList():
		list := v.List()
		b = append(b, '[')
		for i := range list.Len() {
			if i > 0 {
				b = append(b, ',')
			}
			var err error
			b, err = appendSingular(b, fd, list.Get(i))
			if err != nil {
				return nil, err
			}
		}
		return append(b, ']'), nil
	case fd.IsMap():
		return appendMap(b, fd, v.Map())
	default:
		return appendSingular(b, fd, v)
	}
}

func appendMap(b []byte, fd protoreflect.FieldDescriptor, m protoreflect.Map) ([]byte, error) {
	keys := make([]protoreflect.MapKey, 0, m.Len())
	m.Range(func(k protoreflect.MapKey, _ protoreflect.Value) bool {
		keys = append(keys, k)
		return true
	})
	slices.SortFunc(keys, func(a, b protoreflect.MapKey) int {
		return strings.Compare(a.String(), b.String())
	})
	b = append(b, '{')
	for i, k := range keys {
		if i > 0 {
			b = append(b, ',')
		}
		b = appendString(b, k.String())
		b = append(b, ':')
		var err error
		b, err = appendSingular(b, fd.MapValue(), m.Get(k))
		if err != nil {
			return nil, err
		}
	}
	return append(b, '}'), nil
}

func appendSingular(b []byte, fd protoreflect.FieldDescriptor, v protoreflect.Value) ([]byte, error) {
	switch fd.Kind() {
	case protoreflect.BoolKind:
		return strconv.AppendBool(b, v.Bool()), nil
	case protoreflect.Int32Kind, protoreflect.Sint32Kind, protoreflect.Sfixed32Kind:
		return strconv.AppendInt(b, v.Int(), 10), nil
	case protoreflect.Uint32Kind, protoreflect.Fixed32Kind:
		return strconv.AppendUint(b, v.Uint(), 10), nil
	case protoreflect.Int64Kind, protoreflect.Sint64Kind, protoreflect.Sfixed64Kind:
		b = append(b, '"')
		b = strconv.AppendInt(b, v.Int(), 10)
		return append(b, '"'), nil
	case protoreflect.Uint64Kind, protoreflect.Fixed64Kind:
		b = append(b, '"')
		b = strconv.AppendUint(b, v.Uint(), 10)
		return append(b, '"'), nil
	case protoreflect.FloatKind:
		return appendJavaFloat(b, v.Float(), 32), nil
	case protoreflect.DoubleKind:
		return appendJavaFloat(b, v.Float(), 64), nil
	case protoreflect.StringKind:
		return appendString(b, v.String()), nil
	case protoreflect.BytesKind:
		b = append(b, '"')
		b = base64.StdEncoding.AppendEncode(b, v.Bytes())
		return append(b, '"'), nil
	case protoreflect.EnumKind:
		if fd.Enum().FullName() == "google.protobuf.NullValue" {
			return append(b, "null"...), nil
		}
		if ev := fd.Enum().Values().ByNumber(v.Enum()); ev != nil {
			return appendString(b, string(ev.Name())), nil
		}
		return strconv.AppendInt(b, int64(v.Enum()), 10), nil
	case protoreflect.MessageKind, protoreflect.GroupKind:
		return appendMessage(b, v.Message())
	}
	return nil, fmt.Errorf("%w: field kind %v", errUnsupported, fd.Kind())
}

func appendJavaFloat(b []byte, f float64, bits int) []byte {
	switch {
	case math.IsNaN(f):
		return append(b, `"NaN"`...)
	case math.IsInf(f, 1):
		return append(b, `"Infinity"`...)
	case math.IsInf(f, -1):
		return append(b, `"-Infinity"`...)
	}
	return append(b, javaFloatString(f, bits)...)
}

func javaFloatString(f float64, bits int) string {
	if f == 0 {
		if math.Signbit(f) {
			return "-0.0"
		}
		return "0.0"
	}
	sign := ""
	if f < 0 {
		sign = "-"
		f = -f
	}
	sci := strconv.FormatFloat(f, 'e', -1, bits)
	mantissa, expText, _ := strings.Cut(sci, "e")
	exp, _ := strconv.Atoi(expText)
	digits := strings.Replace(mantissa, ".", "", 1)
	if f >= 1e-3 && f < 1e7 {
		point := exp + 1
		var out string
		switch {
		case point <= 0:
			out = "0." + strings.Repeat("0", -point) + digits
		case point >= len(digits):
			out = digits + strings.Repeat("0", point-len(digits)) + ".0"
		default:
			out = digits[:point] + "." + digits[point:]
		}
		return sign + out
	}
	frac := digits[1:]
	if frac == "" {
		frac = "0"
	}
	return sign + digits[:1] + "." + frac + "E" + strconv.Itoa(exp)
}

const hexDigits = "0123456789abcdef"

func appendString(b []byte, s string) []byte {
	b = append(b, '"')
	for _, r := range s {
		switch r {
		case '"':
			b = append(b, '\\', '"')
		case '\\':
			b = append(b, '\\', '\\')
		case '\t':
			b = append(b, '\\', 't')
		case '\b':
			b = append(b, '\\', 'b')
		case '\n':
			b = append(b, '\\', 'n')
		case '\r':
			b = append(b, '\\', 'r')
		case '\f':
			b = append(b, '\\', 'f')
		case '<', '>', '&', '=', '\'', ' ', ' ':
			b = appendUnicodeEscape(b, r)
		default:
			if r < 0x20 {
				b = appendUnicodeEscape(b, r)
				continue
			}
			b = append(b, string(r)...)
		}
	}
	return append(b, '"')
}

func appendUnicodeEscape(b []byte, r rune) []byte {
	return append(b, '\\', 'u', hexDigits[r>>12&0xf], hexDigits[r>>8&0xf], hexDigits[r>>4&0xf], hexDigits[r&0xf])
}

const (
	minTimestampSeconds = -62135596800
	maxTimestampSeconds = 253402300799
	maxDurationSeconds  = 315576000000
)

func appendNanos(b []byte, nanos int32) []byte {
	switch {
	case nanos%1_000_000 == 0:
		return fmt.Appendf(b, ".%03d", nanos/1_000_000)
	case nanos%1_000 == 0:
		return fmt.Appendf(b, ".%06d", nanos/1_000)
	default:
		return fmt.Appendf(b, ".%09d", nanos)
	}
}

func secondsAndNanos(m protoreflect.Message) (int64, int32) {
	fields := m.Descriptor().Fields()
	return m.Get(fields.ByNumber(1)).Int(), int32(m.Get(fields.ByNumber(2)).Int())
}

func appendTimestamp(b []byte, m protoreflect.Message) ([]byte, error) {
	seconds, nanos := secondsAndNanos(m)
	if seconds < minTimestampSeconds || seconds > maxTimestampSeconds || nanos < 0 || nanos >= 1e9 {
		return nil, fmt.Errorf("convert: timestamp is not valid: seconds=%d nanos=%d", seconds, nanos)
	}
	b = append(b, '"')
	b = time.Unix(seconds, 0).UTC().AppendFormat(b, "2006-01-02T15:04:05")
	if nanos != 0 {
		b = appendNanos(b, nanos)
	}
	return append(b, 'Z', '"'), nil
}

func appendDuration(b []byte, m protoreflect.Message) ([]byte, error) {
	seconds, nanos := secondsAndNanos(m)
	if seconds < -maxDurationSeconds || seconds > maxDurationSeconds || nanos <= -1e9 || nanos >= 1e9 ||
		(seconds < 0 && nanos > 0) || (seconds > 0 && nanos < 0) {
		return nil, fmt.Errorf("convert: duration is not valid: seconds=%d nanos=%d", seconds, nanos)
	}
	b = append(b, '"')
	if seconds < 0 || nanos < 0 {
		b = append(b, '-')
		seconds, nanos = -seconds, -nanos
	}
	b = strconv.AppendInt(b, seconds, 10)
	if nanos != 0 {
		b = appendNanos(b, nanos)
	}
	return append(b, 's', '"'), nil
}
