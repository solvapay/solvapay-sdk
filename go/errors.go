// Package solvapay is the SolvaPay Go SDK: the API client, paywall, webhooks
// and MCP server, behaving as the TypeScript SDK does (the shared conformance
// cases in ../conformance say how).
package solvapay

import (
	"errors"
	"fmt"
)

// Error is every error the SDK returns. Branch on Code (a stable identifier)
// and Status (the HTTP status, when the error came from the API), never on
// Message, which is for people and may change.
type Error struct {
	Code    string
	Message string
	Status  int
	Body    any

	answer *apiAnswer // the API's failed answer, when the error is one

	// refusedInput marks a value the SDK refused before sending it, which the
	// web routes answer with 400. The client's own invalid_argument failures,
	// such as a request it cannot build, are not marked and stay 500.
	refusedInput bool
}

func (e *Error) Error() string {
	if e.Status != 0 {
		return fmt.Sprintf("solvapay: %s (%s, status %d)", e.Message, e.Code, e.Status)
	}
	return fmt.Sprintf("solvapay: %s (%s)", e.Message, e.Code)
}

// ErrorCode is the Code of err when it is (or wraps) an *Error, else "".
func ErrorCode(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}

func newError(code, message string) *Error {
	return &Error{Code: code, Message: message}
}
