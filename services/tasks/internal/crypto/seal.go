package crypto

import (
	"github.com/nnc/family-manager/libs/go/seal"
)

var ErrCiphertext = seal.ErrCiphertext

type Box = seal.Box

func NewBox(keyB64 string) (*Box, error) {
	return seal.NewBox(keyB64, seal.WithErrorPrefix("crypto"))
}

func Owner(familyID, userID string) []byte {
	return seal.Owner("google-refresh-token", familyID, userID)
}
