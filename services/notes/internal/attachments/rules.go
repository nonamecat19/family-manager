package attachments

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	MaxBytes      = 25 << 20
	HeaderBytes   = 12
	MaxImageBytes = 8 << 20
	UploadValid   = 10 * time.Minute
	LinkValid     = 5 * time.Minute

	maxNameCodePoints = 255
)

var imageObject = regexp.MustCompile(`/[0-9a-f]{32}\.(jpg|png|webp|gif)$`)

var clientUploadID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

var types = map[string]bool{
	"image/jpeg":      true,
	"image/png":       true,
	"image/webp":      true,
	"image/gif":       true,
	"image/heic":      true,
	"image/heif":      true,
	"application/pdf": true,
	"text/plain":      true,
	"text/csv":        true,
	"audio/mpeg":      true,
	"audio/mp4":       true,
	"video/mp4":       true,
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   true,
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         true,
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": true,
	"application/vnd.oasis.opendocument.text":                                   true,
	"application/vnd.oasis.opendocument.spreadsheet":                            true,
}

var shownInline = map[string]bool{"image/jpeg": true, "image/png": true, "image/webp": true, "image/gif": true}

var imageExtensions = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
	"image/gif":  ".gif",
}

type Rejected struct {
	Message string
	Reason  string
}

func (r *Rejected) Error() string {
	return r.Message
}

var errName = errors.New("file_name holds 1 to " + strconv.Itoa(maxNameCodePoints) + " characters")

func JavaTrim(s string) string {
	start, end := 0, len(s)
	for start < end && s[start] <= ' ' {
		start++
	}
	for end > start && s[end-1] <= ' ' {
		end--
	}
	return s[start:end]
}

func JavaLower(s string) string {
	runes := []rune(s)
	var b strings.Builder
	for i, r := range runes {
		switch {
		case r == 'İ':
			b.WriteString("i̇")
		case r == 'Σ' && finalSigma(runes, i):
			b.WriteRune('ς')
		default:
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

func cased(r rune) bool {
	return unicode.IsUpper(r) || unicode.IsLower(r) || unicode.IsTitle(r)
}

func caseIgnorable(r rune) bool {
	return unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf, unicode.Lm, unicode.Sk) ||
		strings.ContainsRune("'.:·‘’․﹒＇．：\u00AD\u2027", r)
}

func finalSigma(runes []rune, at int) bool {
	before := false
	for i := at - 1; i >= 0; i-- {
		if caseIgnorable(runes[i]) {
			continue
		}
		before = cased(runes[i])
		break
	}
	if !before {
		return false
	}
	for i := at + 1; i < len(runes); i++ {
		if caseIgnorable(runes[i]) {
			continue
		}
		return !cased(runes[i])
	}
	return true
}

func Type(contentType string) (string, error) {
	t := JavaLower(JavaTrim(contentType))
	if !types[t] {
		return "", errors.New(`unsupported content_type "` + t + `"`)
	}
	return t, nil
}

func ClientUploadID(requested string) (string, error) {
	if requested == "" {
		return "", nil
	}
	if !clientUploadID.MatchString(requested) {
		return "", errors.New("client_upload_id holds 1 to 64 letters, digits, '-' or '_'")
	}
	return requested, nil
}

func Size(bytes int32) (int32, error) {
	if bytes <= 0 || bytes > MaxBytes {
		return 0, errors.New("size_bytes must be between 1 and " + strconv.Itoa(MaxBytes))
	}
	return bytes, nil
}

func FileName(requested string) (string, error) {
	var b strings.Builder
	for _, r := range requested {
		if unicode.Is(unicode.Cc, r) || unicode.Is(unicode.Cf, r) || r == '/' || r == '\\' {
			continue
		}
		b.WriteRune(r)
	}
	name := JavaTrim(b.String())
	if name == "" || utf8.RuneCountInString(name) > maxNameCodePoints {
		return "", errName
	}
	return name, nil
}

func LooksLike(contentType string, header []byte) bool {
	switch contentType {
	case "image/jpeg":
		return at(header, 0, 0xFF, 0xD8, 0xFF)
	case "image/png":
		return at(header, 0, 0x89, 'P', 'N', 'G')
	case "image/gif":
		return at(header, 0, 'G', 'I', 'F', '8')
	case "image/webp":
		return at(header, 8, 'W', 'E', 'B', 'P')
	case "application/pdf":
		return at(header, 0, '%', 'P', 'D', 'F')
	}
	return true
}

func at(header []byte, offset int, expected ...byte) bool {
	return len(header) >= offset+len(expected) && bytes.Equal(header[offset:offset+len(expected)], expected)
}

func Disposition(contentType, fileName string) string {
	kind := "attachment"
	if shownInline[contentType] {
		kind = "inline"
	}
	return kind + "; filename*=UTF-8''" + urlEncode(fileName)
}

func urlEncode(s string) string {
	const hexDigits = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9',
			c == '.', c == '-', c == '*', c == '_':
			b.WriteByte(c)
		case c == ' ':
			b.WriteString("%20")
		default:
			b.WriteByte('%')
			b.WriteByte(hexDigits[c>>4])
			b.WriteByte(hexDigits[c&0x0F])
		}
	}
	return b.String()
}

func ValidateImage(contentType string, data []byte) (string, string, error) {
	t := JavaLower(JavaTrim(contentType))
	extension, ok := imageExtensions[t]
	if !ok {
		return "", "", &Rejected{Message: `unsupported content_type "` + t + `"`, Reason: "unsupported_image_type"}
	}
	if len(data) == 0 {
		return "", "", &Rejected{Message: "image is required", Reason: "image_required"}
	}
	if len(data) > MaxImageBytes {
		return "", "", &Rejected{Message: "image exceeds 8MB limit", Reason: "image_too_large"}
	}
	if !imageMatches(t, data) {
		return "", "", &Rejected{Message: "image bytes are not a " + t + " file", Reason: "unsupported_image_type"}
	}
	return t, extension, nil
}

func imageMatches(contentType string, data []byte) bool {
	switch contentType {
	case "image/jpeg":
		return bytes.HasPrefix(data, []byte{0xFF, 0xD8, 0xFF})
	case "image/png":
		return bytes.HasPrefix(data, []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'})
	case "image/gif":
		return bytes.HasPrefix(data, []byte("GIF87a")) || bytes.HasPrefix(data, []byte("GIF89a"))
	case "image/webp":
		return bytes.HasPrefix(data, []byte("RIFF")) && len(data) >= 12 && bytes.Equal(data[8:12], []byte("WEBP"))
	}
	return false
}

func ImageKey(family string, noteID int64, data []byte, extension string) string {
	sum := sha256.Sum256(data)
	return family + "/" + strconv.FormatInt(noteID, 10) + "/" + hex.EncodeToString(sum[:16]) + extension
}

func IsImageKey(key string) bool {
	return imageObject.MatchString(key)
}
