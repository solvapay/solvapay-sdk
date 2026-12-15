package solvapay

// The details the SDK sends when it creates a customer for a merchant's user.
//
//   - With no email, the customer gets one made up from the user id: the same
//     address every time for the same id, so the API's unique email index also
//     covers two first calls at once, and an id with characters an address
//     can't hold (auth0|…) still gives a valid one.
//   - A name is sent only when the API would accept it. Identity providers
//     often set the name to the email address or a username; the API takes
//     letters, numbers, spaces and . , ' " & / ( ) + : -, up to 100
//     characters. Another name is left out, with a warning, and the customer
//     is created without one.
//
// Same rules as TypeScript's customer-details.ts; the conformance case
// customer-details-from-sign-in keeps them in step.

import (
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
)

const nameMaxLength = 100

// madeUpEmail is user-<first 32 hex characters of sha256(id)>@auto-created.local.
func madeUpEmail(id string) string {
	sum := sha256.Sum256([]byte(id))
	return "user-" + hex.EncodeToString(sum[:])[:32] + "@auto-created.local"
}

// uniqueMadeUpEmail is user-<hex>.<unique>@auto-created.local: for the one case
// where another user's customer holds the plain address.
func uniqueMadeUpEmail(id string, unique int64) string {
	sum := sha256.Sum256([]byte(id))
	return "user-" + hex.EncodeToString(sum[:])[:32] + "." + strconv.FormatInt(unique, 10) + "@auto-created.local"
}

// acceptedName is the name trimmed, or "" when there is none or the API would refuse it.
func acceptedName(name string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return ""
	}
	// The API counts length in UTF-16 code units, as JavaScript does.
	if len(utf16.Encode([]rune(trimmed))) > nameMaxLength {
		return ""
	}
	for _, r := range trimmed {
		if unicode.IsLetter(r) || unicode.IsNumber(r) || strings.ContainsRune(" .,'\"&/()+:-", r) {
			continue
		}
		return ""
	}
	return trimmed
}
