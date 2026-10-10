package seal

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
)

const (
	KeyBytes          = 32
	version1     byte = 1
	defaultLabel      = "seal"
)

var ErrCiphertext = errors.New(defaultLabel + ": malformed or foreign ciphertext")

type ciphertextError struct {
	msg string
}

func (e *ciphertextError) Error() string { return e.msg }

func (e *ciphertextError) Is(target error) bool { return target == ErrCiphertext }

type Option func(*options)

type options struct {
	prefix string
}

func WithErrorPrefix(prefix string) Option {
	return func(o *options) { o.prefix = prefix }
}

type Box struct {
	aead          cipher.AEAD
	prefix        string
	errCiphertext error
}

func NewBox(keyB64 string, opts ...Option) (*Box, error) {
	o := options{prefix: defaultLabel}
	for _, opt := range opts {
		opt(&o)
	}
	key, err := base64.StdEncoding.DecodeString(keyB64)
	if err != nil {
		return nil, fmt.Errorf("%s: key must be base64: %w", o.prefix, err)
	}
	if len(key) != KeyBytes {
		return nil, fmt.Errorf("%s: key must decode to 32 bytes, got %d", o.prefix, len(key))
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("%s: new cipher: %w", o.prefix, err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("%s: new gcm: %w", o.prefix, err)
	}
	b := &Box{aead: aead, prefix: o.prefix, errCiphertext: ErrCiphertext}
	if o.prefix != defaultLabel {
		b.errCiphertext = &ciphertextError{msg: o.prefix + ": malformed or foreign ciphertext"}
	}
	return b, nil
}

func Owner(domain string, parts ...string) []byte {
	out := []byte(domain)
	for _, part := range parts {
		out = binary.BigEndian.AppendUint32(out, uint32(len(part)))
		out = append(out, part...)
	}
	return out
}

func aad(version byte, owner []byte) []byte {
	return append([]byte{version}, owner...)
}

func (b *Box) Seal(plaintext string, owner []byte) ([]byte, error) {
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, fmt.Errorf("%s: read nonce: %w", b.prefix, err)
	}
	return b.aead.Seal(append([]byte{version1}, nonce...), nonce, []byte(plaintext), aad(version1, owner)), nil
}

func (b *Box) Open(sealed []byte, owner []byte) (string, error) {
	if len(sealed) < 1+b.aead.NonceSize() || sealed[0] != version1 {
		return "", b.errCiphertext
	}
	sealed = sealed[1:]
	nonce, body := sealed[:b.aead.NonceSize()], sealed[b.aead.NonceSize():]
	plaintext, err := b.aead.Open(nil, nonce, body, aad(version1, owner))
	if err != nil {
		return "", b.errCiphertext
	}
	return string(plaintext), nil
}

func GenerateKey() (string, error) {
	key := make([]byte, KeyBytes)
	if _, err := rand.Read(key); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(key), nil
}
