package crypto

import (
	"github.com/nnc/family-manager/libs/go/seal"
)

var ErrCiphertext = seal.ErrCiphertext

type Box = seal.Box

func NewBox(keyB64 string) (*Box, error) {
	return seal.NewBox(keyB64, seal.WithErrorPrefix("crypto"))
}

func Owner(domain, familyID, userID, rowID, field string) []byte {
	return seal.Owner(domain, familyID, userID, rowID, field)
}
