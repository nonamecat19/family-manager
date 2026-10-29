package convert

import (
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
)

var errJava = errors.New("convert: not accepted by the Java parser")

func javaBase64URLDecode(s string) ([]byte, error) {
	if strings.ContainsAny(s, "\r\n") {
		return nil, errJava
	}
	if i := strings.IndexByte(s, '='); i >= 0 {
		pad := s[i:]
		body := s[:i]
		switch {
		case pad == "==" && len(body)%4 == 2:
		case pad == "=" && len(body)%4 == 3:
		default:
			return nil, errJava
		}
		s = body
	}
	out, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return nil, errJava
	}
	return out, nil
}

func javaBase64URLEncode(b []byte) string {
	return base64.RawURLEncoding.EncodeToString(b)
}

func javaUTF8(b []byte) string {
	if utf8.Valid(b) {
		return string(b)
	}
	var sb strings.Builder
	for i := 0; i < len(b); {
		r, size := utf8.DecodeRune(b[i:])
		if r != utf8.RuneError || size > 1 {
			sb.WriteRune(r)
			i += size
			continue
		}
		sb.WriteRune(utf8.RuneError)
		i += malformedLength(b[i:])
	}
	return sb.String()
}

func malformedLength(b []byte) int {
	lead := b[0]
	var need int
	low, high := byte(0x80), byte(0xbf)
	switch {
	case lead >= 0xc2 && lead <= 0xdf:
		need = 1
	case lead >= 0xe0 && lead <= 0xef:
		need = 2
		switch lead {
		case 0xe0:
			low = 0xa0
		case 0xed:
			high = 0x9f
		}
	case lead >= 0xf0 && lead <= 0xf4:
		need = 3
		switch lead {
		case 0xf0:
			low = 0x90
		case 0xf4:
			high = 0x8f
		}
	default:
		return 1
	}
	n := 1
	for k := 0; k < need && n < len(b); k++ {
		c := b[n]
		if k == 0 {
			if c < low || c > high {
				return n
			}
		} else if c < 0x80 || c > 0xbf {
			return n
		}
		n++
	}
	return n
}

func javaDigit(r rune, radix int) int {
	if r > 0xffff {
		return -1
	}
	switch {
	case r >= '0' && r <= '9':
		return int(r - '0')
	case radix == 16 && r >= 'a' && r <= 'f':
		return int(r-'a') + 10
	case radix == 16 && r >= 'A' && r <= 'F':
		return int(r-'A') + 10
	case radix == 16 && r >= 'Ａ' && r <= 'Ｆ':
		return int(r-'Ａ') + 10
	case radix == 16 && r >= 'ａ' && r <= 'ｆ':
		return int(r-'ａ') + 10
	}
	if !unicode.Is(unicode.Nd, r) {
		return -1
	}
	zero := r
	for zero > 0 && unicode.Is(unicode.Nd, zero-1) {
		zero--
	}
	return int(r-zero) % 10
}

func javaParseLong(s string, radix int) (int64, error) {
	if s == "" {
		return 0, errJava
	}
	negative := false
	limit := int64(-math.MaxInt64)
	rest := s
	switch s[0] {
	case '-':
		negative = true
		limit = math.MinInt64
		rest = s[1:]
	case '+':
		rest = s[1:]
	}
	if rest == "" {
		return 0, errJava
	}
	multmin := limit / int64(radix)
	var result int64
	for _, r := range rest {
		d := javaDigit(r, radix)
		if d < 0 || result < multmin {
			return 0, errJava
		}
		result *= int64(radix)
		if result < limit+int64(d) {
			return 0, errJava
		}
		result -= int64(d)
	}
	if negative {
		return result, nil
	}
	return -result, nil
}

func javaParseInt(s string) (int32, error) {
	v, err := javaParseLong(s, 10)
	if err != nil || v < math.MinInt32 || v > math.MaxInt32 {
		return 0, errJava
	}
	return int32(v), nil
}

func javaUUID(s string) (uuid.UUID, error) {
	if utf16Length(s) > 36 {
		return uuid.UUID{}, errJava
	}
	parts := strings.Split(s, "-")
	if len(parts) != 5 {
		return uuid.UUID{}, errJava
	}
	var v [5]int64
	for i, part := range parts {
		n, err := javaParseLong(part, 16)
		if err != nil {
			return uuid.UUID{}, errJava
		}
		v[i] = n
	}
	msb := uint64(v[0])&0xffffffff<<32 | uint64(v[1])&0xffff<<16 | uint64(v[2])&0xffff
	lsb := uint64(v[3])&0xffff<<48 | uint64(v[4])&0xffffffffffff
	var out uuid.UUID
	for i := range 8 {
		out[i] = byte(msb >> (56 - 8*i))
		out[8+i] = byte(lsb >> (56 - 8*i))
	}
	return out, nil
}

func utf16Length(s string) int {
	n := 0
	for _, r := range s {
		if r > 0xffff {
			n += 2
		} else {
			n++
		}
	}
	return n
}

const (
	secondsPer10000Years = 146097 * 25 * 86400
	seconds0000To1970    = (146097*5 - (30*365 + 7)) * 86400
	minInstantSeconds    = -31557014167219200
	maxInstantSeconds    = 31556889864403199
	maxOffsetSeconds     = 18 * 3600
)

func javaInstantString(t time.Time) string {
	sec := t.Unix()
	nano := t.Nanosecond()
	var sb strings.Builder
	if sec >= -seconds0000To1970 {
		zero := sec - secondsPer10000Years + seconds0000To1970
		hi := floorDiv(zero, secondsPer10000Years) + 1
		lo := floorMod(zero, secondsPer10000Years)
		if hi > 0 {
			sb.WriteByte('+')
			sb.WriteString(strconv.FormatInt(hi, 10))
		}
		sb.WriteString(localDateTime(lo - seconds0000To1970))
	} else {
		zero := sec + seconds0000To1970
		hi := zero / secondsPer10000Years
		lo := zero % secondsPer10000Years
		local := localDateTime(lo - seconds0000To1970)
		year := time.Unix(lo-seconds0000To1970, 0).UTC().Year()
		switch {
		case hi >= 0:
			sb.WriteString(local)
		case year == -10000:
			sb.WriteString(strconv.FormatInt(hi-1, 10))
			sb.WriteString(local[2:])
		case lo == 0:
			sb.WriteString(strconv.FormatInt(hi, 10))
			sb.WriteString(local)
		default:
			sb.WriteString(local[:1])
			sb.WriteString(strconv.FormatInt(-hi, 10))
			sb.WriteString(local[1:])
		}
	}
	if nano > 0 {
		switch {
		case nano%1_000_000 == 0:
			fmt.Fprintf(&sb, ".%03d", nano/1_000_000)
		case nano%1_000 == 0:
			fmt.Fprintf(&sb, ".%06d", nano/1_000)
		default:
			fmt.Fprintf(&sb, ".%09d", nano)
		}
	}
	sb.WriteByte('Z')
	return sb.String()
}

func localDateTime(epochSecond int64) string {
	t := time.Unix(epochSecond, 0).UTC()
	return fmt.Sprintf("%s-%02d-%02dT%02d:%02d:%02d", javaYear(t.Year()), int(t.Month()), t.Day(), t.Hour(),
		t.Minute(), t.Second())
}

func javaYear(year int) string {
	switch {
	case year < 0 && year > -1000:
		return fmt.Sprintf("-%04d", -year)
	case year < 0:
		return strconv.Itoa(year)
	case year > 9999:
		return "+" + strconv.Itoa(year)
	}
	return fmt.Sprintf("%04d", year)
}

func floorDiv(a, b int64) int64 {
	q := a / b
	if (a%b != 0) && ((a < 0) != (b < 0)) {
		q--
	}
	return q
}

func floorMod(a, b int64) int64 {
	return a - floorDiv(a, b)*b
}

type instantScanner struct {
	s   string
	pos int
}

func (p *instantScanner) digits(n int) (int64, bool) {
	if p.pos+n > len(p.s) {
		return 0, false
	}
	var v int64
	for i := range n {
		c := p.s[p.pos+i]
		if c < '0' || c > '9' {
			return 0, false
		}
		v = v*10 + int64(c-'0')
	}
	p.pos += n
	return v, true
}

func (p *instantScanner) literal(c byte) bool {
	if p.pos < len(p.s) && p.s[p.pos] == c {
		p.pos++
		return true
	}
	return false
}

func (p *instantScanner) literalFold(c byte) bool {
	if p.pos < len(p.s) && (p.s[p.pos] == c || p.s[p.pos] == c+'a'-'A') {
		p.pos++
		return true
	}
	return false
}

func (p *instantScanner) year() (int64, bool) {
	sign := byte(0)
	if p.pos < len(p.s) && (p.s[p.pos] == '+' || p.s[p.pos] == '-') {
		sign = p.s[p.pos]
		p.pos++
	}
	start := p.pos
	var v int64
	for p.pos < len(p.s) && p.pos-start < 10 && p.s[p.pos] >= '0' && p.s[p.pos] <= '9' {
		v = v*10 + int64(p.s[p.pos]-'0')
		p.pos++
	}
	n := p.pos - start
	if n < 4 {
		return 0, false
	}
	switch sign {
	case '-':
		if v == 0 {
			return 0, false
		}
		return -v, true
	case '+':
		return v, n > 4
	}
	return v, n == 4
}

func (p *instantScanner) offsetPair(colon bool) (int64, bool) {
	save := p.pos
	if colon && !p.literal(':') {
		return 0, false
	}
	v, ok := p.digits(2)
	if !ok || v > 59 {
		p.pos = save
		return 0, false
	}
	return v, true
}

func (p *instantScanner) offset() (int64, bool) {
	if p.literalFold('Z') {
		return 0, true
	}
	if p.pos >= len(p.s) || (p.s[p.pos] != '+' && p.s[p.pos] != '-') {
		return 0, false
	}
	sign := int64(1)
	if p.s[p.pos] == '-' {
		sign = -1
	}
	colon := p.pos+3 < len(p.s) && p.s[p.pos+3] == ':'
	p.pos++
	hours, ok := p.digits(2)
	if !ok || hours > 59 {
		return 0, false
	}
	var minutes, seconds int64
	if m, ok := p.offsetPair(colon); ok {
		minutes = m
		if s, ok := p.offsetPair(colon); ok {
			seconds = s
		}
	}
	if hours > 23 {
		return 0, false
	}
	total := sign * (hours*3600 + minutes*60 + seconds)
	if total > maxOffsetSeconds || total < -maxOffsetSeconds {
		return 0, false
	}
	return total, true
}

func javaParseInstant(s string) (time.Time, error) {
	p := &instantScanner{s: s}
	year, ok := p.year()
	if !ok || !p.literal('-') {
		return time.Time{}, errJava
	}
	var fields [5]int64
	seps := []byte{'-', 'T', ':', ':', 0}
	for i := range fields {
		v, ok := p.digits(2)
		if !ok {
			return time.Time{}, errJava
		}
		fields[i] = v
		switch {
		case seps[i] == 'T':
			if !p.literalFold('T') {
				return time.Time{}, errJava
			}
		case seps[i] != 0:
			if !p.literal(seps[i]) {
				return time.Time{}, errJava
			}
		}
	}
	month, day, hour, minute, second := fields[0], fields[1], fields[2], fields[3], fields[4]
	var nano int64
	if p.literal('.') {
		start := p.pos
		for p.pos < len(p.s) && p.pos-start < 9 && p.s[p.pos] >= '0' && p.s[p.pos] <= '9' {
			p.pos++
		}
		if digits := p.s[start:p.pos]; digits != "" {
			v, _ := strconv.ParseInt(digits+strings.Repeat("0", 9-len(digits)), 10, 64)
			nano = v
		}
	}
	offset, ok := p.offset()
	if !ok || p.pos != len(p.s) {
		return time.Time{}, errJava
	}
	days := int64(0)
	switch {
	case hour == 24 && minute == 0 && second == 0 && nano == 0:
		hour, days = 0, 1
	case hour == 23 && minute == 59 && second == 60:
		second = 59
	}
	local := year % 10000
	if month < 1 || month > 12 || day < 1 || day > int64(daysIn(local, month)) || hour > 23 || minute > 59 ||
		second > 59 {
		return time.Time{}, errJava
	}
	epochDay := epochDayOf(local, month, day) + days
	secs := epochDay*86400 + hour*3600 + minute*60 + second - offset
	secs += (year / 10000) * secondsPer10000Years
	if secs < minInstantSeconds || secs > maxInstantSeconds {
		return time.Time{}, errJava
	}
	return time.Unix(secs, nano).UTC(), nil
}

func isLeap(year int64) bool {
	return year%4 == 0 && (year%100 != 0 || year%400 == 0)
}

func daysIn(year, month int64) int {
	switch month {
	case 2:
		if isLeap(year) {
			return 29
		}
		return 28
	case 4, 6, 9, 11:
		return 30
	}
	return 31
}

func epochDayOf(year, month, day int64) int64 {
	y := year
	m := month
	var total int64
	total += 365 * y
	if y >= 0 {
		total += (y+3)/4 - (y+99)/100 + (y+399)/400
	} else {
		total -= y/-4 - y/-100 + y/-400
	}
	total += (367*m - 362) / 12
	total += day - 1
	if m > 2 {
		total--
		if !isLeap(year) {
			total--
		}
	}
	return total - 719528
}
