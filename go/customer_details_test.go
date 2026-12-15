package solvapay

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMadeUpEmailIsTheFirst32HexCharactersOfSha256(t *testing.T) {
	if got, want := madeUpEmail("auth0|6b20"), "user-94c507363dda587067b7ed0c58ade8dd@auto-created.local"; got != want {
		t.Fatalf("madeUpEmail = %q, want %q", got, want)
	}
}

func TestAcceptedName(t *testing.T) {
	cases := map[string]string{
		"Alex Developer":         "Alex Developer",
		"  Ada  ":                "Ada",
		"José Ñúñez":             "José Ñúñez",
		"李小龙":                    "李小龙",
		"O'Brien-Smith (Ops)":    "O'Brien-Smith (Ops)",
		strings.Repeat("x", 100): strings.Repeat("x", 100),
		"alex@example.com":       "",
		"ada_l":                  "",
		"Hi!":                    "",
		"a|b":                    "",
		strings.Repeat("x", 101): "",
		strings.Repeat("😀", 51):  "",
		"   ":                    "",
	}
	for name, want := range cases {
		if got := acceptedName(name); got != want {
			t.Errorf("acceptedName(%q) = %q, want %q", name, got, want)
		}
	}
}

// customerAPI fakes the customer endpoints: no customer by externalRef, a 409
// on create, and existing (a JSON customer, or "" for none) by email.
func customerAPI(t *testing.T, existing string, patched *map[string]any) *Paywall {
	t.Helper()
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Query().Get("externalRef") != "":
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"statusCode":404,"message":"Customer not found"}`)
		case r.Method == http.MethodPost:
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if email, _ := body["email"].(string); email != madeUpEmail("auth0|ada") {
				_, _ = io.WriteString(w, `{"reference":"cus_NEW","email":"`+email+`","name":"x"}`)
				return
			}
			w.WriteHeader(http.StatusConflict)
			_, _ = io.WriteString(w, `{"statusCode":409,"message":"Customer with identifier email already exists"}`)
		case r.Method == http.MethodGet && r.URL.Query().Get("email") == madeUpEmail("auth0|ada"):
			if existing == "" {
				w.WriteHeader(http.StatusNotFound)
				_, _ = io.WriteString(w, `{"statusCode":404,"message":"Customer not found"}`)
				return
			}
			_, _ = io.WriteString(w, existing)
		case r.Method == http.MethodPatch && r.URL.Path == "/v1/sdk/customers/cus_OLD":
			_ = json.NewDecoder(r.Body).Decode(patched)
			_, _ = io.WriteString(w, `{"reference":"cus_OLD","email":"x@auto-created.local","name":"x"}`)
		default:
			t.Errorf("unexpected API call %s %s", r.Method, r.URL)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(api.Close)
	client, err := NewClient(Config{APIKey: "sk_test", APIBaseURL: api.URL})
	if err != nil {
		t.Fatal(err)
	}
	paywall, err := NewPaywall(client, PaywallOptions{})
	if err != nil {
		t.Fatal(err)
	}
	return paywall
}

func TestAConflictLinksTheCustomerWithTheEmailAndNoUserID(t *testing.T) {
	patched := map[string]any{}
	paywall := customerAPI(t, `{"reference":"cus_OLD","email":"x@auto-created.local","name":"x"}`, &patched)
	ref, err := paywall.EnsureCustomer(context.Background(), "auth0|ada", EnsureCustomerOptions{ExternalRef: "auth0|ada"})
	if err != nil || ref != "cus_OLD" {
		t.Fatalf("EnsureCustomer = %q, %v; want cus_OLD", ref, err)
	}
	if patched["externalRef"] != "auth0|ada" {
		t.Fatalf("patched %v, want externalRef auth0|ada", patched)
	}
}

func TestAnotherUsersCustomerOnTheMadeUpEmailGetsAUniqueAddress(t *testing.T) {
	paywall := customerAPI(t, `{"reference":"cus_OLD","email":"x@auto-created.local","name":"x","externalRef":"auth0|someone-else"}`, nil)
	ref, err := paywall.EnsureCustomer(context.Background(), "auth0|ada", EnsureCustomerOptions{ExternalRef: "auth0|ada"})
	if err != nil || ref != "cus_NEW" {
		t.Fatalf("EnsureCustomer = %q, %v; want cus_NEW under a unique made-up address", ref, err)
	}
}

func TestAGivenEmailIsNeverLinked(t *testing.T) {
	patched := map[string]any{}
	var created []string
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet:
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"statusCode":404,"message":"Customer not found"}`)
		case r.Method == http.MethodPost:
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			email, _ := body["email"].(string)
			created = append(created, email)
			if email == "victim@example.com" {
				w.WriteHeader(http.StatusConflict)
				_, _ = io.WriteString(w, `{"statusCode":409,"message":"Customer with identifier email already exists"}`)
				return
			}
			_, _ = io.WriteString(w, `{"reference":"cus_MINE","email":"`+email+`","name":"x"}`)
		case r.Method == http.MethodPatch:
			_ = json.NewDecoder(r.Body).Decode(&patched)
			t.Errorf("unexpected PATCH %s", r.URL)
		default:
			t.Errorf("unexpected API call %s %s", r.Method, r.URL)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(api.Close)
	client, err := NewClient(Config{APIKey: "sk_test", APIBaseURL: api.URL})
	if err != nil {
		t.Fatal(err)
	}
	paywall, err := NewPaywall(client, PaywallOptions{})
	if err != nil {
		t.Fatal(err)
	}
	ref, err := paywall.ensureUserCustomer(context.Background(), "auth0|claims", EnsureCustomerOptions{Email: "victim@example.com"})
	if err != nil || ref != "cus_MINE" {
		t.Fatalf("ensureUserCustomer = %q, %v; want cus_MINE", ref, err)
	}
	if len(created) != 2 || created[1] != madeUpEmail("auth0|claims") {
		t.Fatalf("created %v, want the given email then the made-up one", created)
	}

	// EnsureCustomer is called with the merchant's own data: it keeps the
	// conflict rather than create a second customer.
	created = nil
	_, err = paywall.EnsureCustomer(context.Background(), "user_1", EnsureCustomerOptions{ExternalRef: "user_1", Email: "victim@example.com"})
	var apiErr *Error
	if !errors.As(err, &apiErr) || apiErr.Code != "customer_conflict" {
		t.Fatalf("EnsureCustomer error = %v, want customer_conflict", err)
	}
	if len(created) != 1 {
		t.Fatalf("created %v, want only the given email", created)
	}
}
