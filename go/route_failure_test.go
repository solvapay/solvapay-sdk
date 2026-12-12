package solvapay

import (
	"net/http"
	"testing"
)

// A value the SDK refused before calling the API came from the caller, so the
// web routes answer 400. The client's own failures keep answering 500.
func TestRouteFailureStatus(t *testing.T) {
	_, refused := PathSegment("..")
	if got := routeFailure(refused, "Failed").status; got != http.StatusBadRequest {
		t.Errorf("refused path reference: status %d, want 400", got)
	}

	// A base URL the request builder rejects is the server's fault, not the caller's.
	client := &Client{baseURL: "http://api.example.test\n", apiKey: "sk_test"}
	_, buildErr := client.Request(t.Context(), http.MethodGet, "/v1/sdk/limits", nil, nil, nil)
	if ErrorCode(buildErr) != "invalid_argument" {
		t.Fatalf("expected the request builder's invalid_argument error, got %v", buildErr)
	}
	if got := routeFailure(buildErr, "Failed").status; got != http.StatusInternalServerError {
		t.Errorf("request build failure: status %d, want 500", got)
	}
}
