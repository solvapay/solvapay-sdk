package solvapay

import (
	"errors"
	"testing"
)

// A reference stays one percent-encoded path segment. "." and ".." are
// refused: PathEscape leaves dots alone, and a server or proxy that resolves
// dot segments would read them as "this level" and "one level up".
func TestPathSegment(t *testing.T) {
	got, err := PathSegment("../customers/cus_1?x=1#y é$&+,:;@!*'()~")
	if err != nil || got != "..%2Fcustomers%2Fcus_1%3Fx%3D1%23y%20%C3%A9%24%26%2B%2C%3A%3B%40!*'()~" {
		t.Fatalf("PathSegment encoded = %q, %v", got, err)
	}
	for _, ref := range []string{"", ".", ".."} {
		_, err := PathSegment(ref)
		var e *Error
		if !errors.As(err, &e) || e.Code != "invalid_argument" {
			t.Fatalf("PathSegment(%q) error = %v, want invalid_argument", ref, err)
		}
	}
}
