package imagemeta

import (
	"bytes"
	"encoding/binary"
	"errors"
	"testing"
)

var gps = []byte("GPSLatitude=50.4501")

func segment(marker byte, payload []byte) []byte {
	out := []byte{0xff, marker, 0, 0}
	binary.BigEndian.PutUint16(out[2:], uint16(len(payload)+2))
	return append(out, payload...)
}

func jpeg(extra ...[]byte) []byte {
	out := []byte{0xff, 0xd8}
	out = append(out, segment(0xe0, []byte("JFIF\x00\x01\x02"))...)
	for _, e := range extra {
		out = append(out, e...)
	}
	out = append(out, segment(0xdb, bytes.Repeat([]byte{1}, 65))...)
	out = append(out, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0)
	out = append(out, 0x12, 0x34, 0xff, 0x00, 0x56)
	return append(out, 0xff, 0xd9)
}

func chunk(kind string, data []byte) []byte {
	out := make([]byte, 8, 12+len(data))
	binary.BigEndian.PutUint32(out, uint32(len(data)))
	copy(out[4:], kind)
	out = append(out, data...)
	return append(out, 0, 0, 0, 0)
}

func png(extra ...[]byte) []byte {
	out := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}
	out = append(out, chunk("IHDR", make([]byte, 13))...)
	for _, e := range extra {
		out = append(out, e...)
	}
	out = append(out, chunk("IDAT", []byte{1, 2, 3})...)
	return append(out, chunk("IEND", nil)...)
}

func riffChunk(kind string, data []byte) []byte {
	out := make([]byte, 8, 8+len(data)+1)
	copy(out, kind)
	binary.LittleEndian.PutUint32(out[4:], uint32(len(data)))
	out = append(out, data...)
	if len(data)%2 == 1 {
		out = append(out, 0)
	}
	return out
}

func webp(flags byte, extra ...[]byte) []byte {
	body := []byte("WEBP")
	vp8x := make([]byte, 10)
	vp8x[0] = flags
	body = append(body, riffChunk("VP8X", vp8x)...)
	body = append(body, riffChunk("VP8 ", []byte{9, 9, 9})...)
	for _, e := range extra {
		body = append(body, e...)
	}
	out := []byte("RIFF")
	out = binary.LittleEndian.AppendUint32(out, uint32(len(body)))
	return append(out, body...)
}

func TestJPEGLosesExifXMPAndComments(t *testing.T) {
	in := jpeg(segment(0xe1, append([]byte("Exif\x00\x00"), gps...)), segment(0xed, gps), segment(0xfe, gps))
	out, err := Strip("image/jpeg", in)
	if err != nil {
		t.Fatalf("Strip: %v", err)
	}
	if bytes.Contains(out, gps) {
		t.Fatal("location metadata survived")
	}
	if !bytes.Equal(out, jpeg()) {
		t.Fatalf("image data changed:\n got %x\nwant %x", out, jpeg())
	}
}

func TestJPEGDropsEverythingAfterTheEndOfImage(t *testing.T) {
	second := jpeg(segment(0xe1, append([]byte("Exif\x00\x00"), gps...)))
	in := append(jpeg(), second...)
	out, err := Strip("image/jpeg", in)
	if err != nil {
		t.Fatalf("Strip: %v", err)
	}
	if bytes.Contains(out, gps) {
		t.Fatal("a trailing secondary image kept its location")
	}
	if !bytes.Equal(out, jpeg()) {
		t.Fatalf("got %x\nwant %x", out, jpeg())
	}
}

func TestJPEGDropsMetadataBetweenScansAndKeepsRestartMarkers(t *testing.T) {
	scan := []byte{0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12, 0xff, 0x00, 0xff, 0xd0, 0x34}
	head := append([]byte{0xff, 0xd8}, segment(0xdb, bytes.Repeat([]byte{1}, 65))...)
	in := append(append([]byte{}, head...), scan...)
	in = append(in, segment(0xe1, gps)...)
	in = append(in, scan...)
	in = append(in, 0xff, 0xd9)
	want := append(append([]byte{}, head...), scan...)
	want = append(want, scan...)
	want = append(want, 0xff, 0xd9)
	out, err := Strip("image/jpeg", in)
	if err != nil {
		t.Fatalf("Strip: %v", err)
	}
	if !bytes.Equal(out, want) {
		t.Fatalf("got %x\nwant %x", out, want)
	}
}

func TestJPEGKeepsTheAdobeColourSegment(t *testing.T) {
	in := jpeg(segment(0xee, []byte("Adobe\x00\x64\x00\x00\x00\x00\x02")))
	out, err := Strip("image/jpeg", in)
	if err != nil {
		t.Fatalf("Strip: %v", err)
	}
	if !bytes.Equal(out, in) {
		t.Fatal("the APP14 Adobe segment was dropped")
	}
}

func TestJPEGWithoutEndOfImageIsRefused(t *testing.T) {
	full := jpeg()
	if _, err := Strip("image/jpeg", full[:len(full)-2]); !errors.Is(err, ErrNotImage) {
		t.Fatalf("err = %v, want ErrNotImage", err)
	}
}

func TestPNGLosesTextAndExifChunks(t *testing.T) {
	in := png(chunk("eXIf", gps), chunk("tEXt", gps), chunk("iTXt", gps), chunk("zTXt", gps), chunk("tIME", make([]byte, 7)))
	out, err := Strip("image/png", in)
	if err != nil {
		t.Fatalf("Strip: %v", err)
	}
	if !bytes.Equal(out, png()) {
		t.Fatalf("got %x\nwant %x", out, png())
	}
}

func TestWebPLosesExifAndXMPAndClearsTheirFlags(t *testing.T) {
	in := webp(0x08|0x04|0x10, riffChunk("EXIF", gps), riffChunk("XMP ", gps))
	out, err := Strip("image/webp", in)
	if err != nil {
		t.Fatalf("Strip: %v", err)
	}
	if want := webp(0x10); !bytes.Equal(out, want) {
		t.Fatalf("got %x\nwant %x", out, want)
	}
}

func TestBytesThatAreNotTheDeclaredTypeAreRefused(t *testing.T) {
	html := []byte("<html><script>alert(1)</script></html>")
	for _, kind := range []string{"image/jpeg", "image/png", "image/webp"} {
		if _, err := Strip(kind, html); !errors.Is(err, ErrNotImage) {
			t.Errorf("%s: err = %v, want ErrNotImage", kind, err)
		}
	}
	if _, err := Strip("image/png", jpeg()); !errors.Is(err, ErrNotImage) {
		t.Errorf("a JPEG declared as PNG: err = %v, want ErrNotImage", err)
	}
	if _, err := Strip("image/gif", []byte("GIF89a")); !errors.Is(err, ErrNotImage) {
		t.Errorf("an unsupported type: err = %v, want ErrNotImage", err)
	}
}

func TestTruncatedImagesAreRefused(t *testing.T) {
	full := jpeg(segment(0xe1, gps))
	for _, cut := range []int{3, 7, 30} {
		if _, err := Strip("image/jpeg", full[:cut]); !errors.Is(err, ErrNotImage) {
			t.Errorf("jpeg cut at %d: err = %v", cut, err)
		}
	}
	p := png(chunk("tEXt", gps))
	if _, err := Strip("image/png", p[:len(p)-14]); !errors.Is(err, ErrNotImage) {
		t.Errorf("png without IEND: err = %v", err)
	}
	w := webp(0x08, riffChunk("EXIF", gps))
	if _, err := Strip("image/webp", w[:len(w)-3]); !errors.Is(err, ErrNotImage) {
		t.Errorf("truncated webp: err = %v", err)
	}
}
