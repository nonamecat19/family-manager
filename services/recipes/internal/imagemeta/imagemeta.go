package imagemeta

import (
	"bytes"
	"encoding/binary"
	"errors"
)

var ErrNotImage = errors.New("imagemeta: the bytes are not a readable image of the declared type")

var pngSignature = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}

var pngDropped = map[string]bool{"eXIf": true, "tEXt": true, "iTXt": true, "zTXt": true, "tIME": true}

const (
	webpExifFlag = 0x08
	webpXMPFlag  = 0x04
)

func Strip(contentType string, data []byte) ([]byte, error) {
	switch contentType {
	case "image/jpeg":
		return stripJPEG(data)
	case "image/png":
		return stripPNG(data)
	case "image/webp":
		return stripWebP(data)
	}
	return nil, ErrNotImage
}

func jpegMetadata(marker byte) bool {
	return marker == 0xe1 || (marker >= 0xe3 && marker <= 0xed) || marker == 0xef || marker == 0xfe
}

func entropyEnd(data []byte, at int) int {
	for at+1 < len(data) {
		if data[at] == 0xff {
			next := data[at+1]
			if next != 0x00 && (next < 0xd0 || next > 0xd7) && next != 0xff {
				return at
			}
		}
		at++
	}
	return -1
}

func stripJPEG(data []byte) ([]byte, error) {
	if len(data) < 4 || data[0] != 0xff || data[1] != 0xd8 {
		return nil, ErrNotImage
	}
	out := make([]byte, 0, len(data))
	out = append(out, data[:2]...)
	at := 2
	for at+2 <= len(data) {
		if data[at] != 0xff {
			return nil, ErrNotImage
		}
		marker := data[at+1]
		if marker == 0xff {
			at++
			continue
		}
		if marker == 0xd9 {
			return append(out, 0xff, 0xd9), nil
		}
		if at+4 > len(data) {
			return nil, ErrNotImage
		}
		end := at + 2 + int(binary.BigEndian.Uint16(data[at+2:]))
		if end < at+4 || end > len(data) {
			return nil, ErrNotImage
		}
		if marker == 0xda {
			scanEnd := entropyEnd(data, end)
			if scanEnd < 0 {
				return nil, ErrNotImage
			}
			out = append(out, data[at:scanEnd]...)
			at = scanEnd
			continue
		}
		if !jpegMetadata(marker) {
			out = append(out, data[at:end]...)
		}
		at = end
	}
	return nil, ErrNotImage
}

func stripPNG(data []byte) ([]byte, error) {
	if !bytes.HasPrefix(data, pngSignature) {
		return nil, ErrNotImage
	}
	out := make([]byte, 0, len(data))
	out = append(out, pngSignature...)
	at := len(pngSignature)
	for at+12 <= len(data) {
		length := int(binary.BigEndian.Uint32(data[at:]))
		end := at + 12 + length
		if end < at+12 || end > len(data) {
			return nil, ErrNotImage
		}
		kind := string(data[at+4 : at+8])
		if !pngDropped[kind] {
			out = append(out, data[at:end]...)
		}
		at = end
		if kind == "IEND" {
			return out, nil
		}
	}
	return nil, ErrNotImage
}

func stripWebP(data []byte) ([]byte, error) {
	if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
		return nil, ErrNotImage
	}
	size := int(binary.LittleEndian.Uint32(data[4:]))
	if size < 4 || 8+size > len(data) {
		return nil, ErrNotImage
	}
	body := data[12 : 8+size]
	kept := make([]byte, 0, len(body))
	flagsAt := -1
	at := 0
	for at < len(body) {
		if at+8 > len(body) {
			return nil, ErrNotImage
		}
		kind := string(body[at : at+4])
		length := int(binary.LittleEndian.Uint32(body[at+4:]))
		end := at + 8 + length + length%2
		if end < at+8 || end > len(body) {
			return nil, ErrNotImage
		}
		if kind == "EXIF" || kind == "XMP " {
			at = end
			continue
		}
		if kind == "VP8X" && length >= 1 {
			flagsAt = len(kept) + 8
		}
		kept = append(kept, body[at:end]...)
		at = end
	}
	if flagsAt >= 0 {
		kept[flagsAt] &^= webpExifFlag | webpXMPFlag
	}
	out := make([]byte, 0, 12+len(kept))
	out = append(out, "RIFF"...)
	out = binary.LittleEndian.AppendUint32(out, uint32(4+len(kept)))
	out = append(out, "WEBP"...)
	return append(out, kept...), nil
}
