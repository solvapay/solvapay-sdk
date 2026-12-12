package solvapay

import (
	"errors"
	"testing"
)

// A reference stays one percent-encoded path segment, encoded like
// JavaScript's encodeURIComponent. Empty values and any "." or ".." piece are
// refused: a server or proxy that resolves dot segments, after decoding %2F
// or not, would read them as "this level" and "one level up".
func TestPathSegment(t *testing.T) {
	got, err := PathSegment("v1.2..3/customers/cus_1?x=1#y é$&+,:;@!*'()~")
	if err != nil || got != "v1.2..3%2Fcustomers%2Fcus_1%3Fx%3D1%23y%20%C3%A9%24%26%2B%2C%3A%3B%40!*'()~" {
		t.Fatalf("PathSegment encoded = %q, %v", got, err)
	}
	for _, ref := range []string{
		"", ".", "..", "../keys", "a/../b", `a\..\b`, "x/.",
		// An upstream that decodes the path once reads these as "." or "..".
		"%2e", "%2e%2e", "%2E%2e/keys", ".%2e", "..;x", ".\t.", "a/%2e\n%2e/b",
		// After one decode, "?" and "#" end the path, leaving ".." as a step.
		"..?x", "..#x", "%2e%2e?x=1",
	} {
		_, err := PathSegment(ref)
		var e *Error
		if !errors.As(err, &e) || e.Code != "invalid_argument" {
			t.Fatalf("PathSegment(%q) error = %v, want invalid_argument", ref, err)
		}
	}
}
