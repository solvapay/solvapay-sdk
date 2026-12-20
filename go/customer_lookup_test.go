package solvapay

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// principalAPI answers a lookup by principalRef: found answers with the customer,
// otherwise 404. It records the query it was asked.
func principalAPI(t *testing.T, found bool, query *map[string][]string) *Client {
	t.Helper()
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/v1/sdk/customers" {
			t.Errorf("unexpected API call %s %s", r.Method, r.URL)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		*query = r.URL.Query()
		if !found {
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"statusCode":404,"message":"Customer not found"}`)
			return
		}
		_, _ = io.WriteString(w, `{"reference":"cus_A1","email":"ada@example.com","name":"Ada","principalRef":"ppl_3J5DQOPECSRULKFW"}`)
	}))
	t.Cleanup(api.Close)
	client, err := NewClient(Config{APIKey: "sk_test", APIBaseURL: api.URL})
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func TestGetCustomerByPrincipalRefSendsOnlyThePrincipal(t *testing.T) {
	var query map[string][]string
	customer, err := principalAPI(t, true, &query).GetCustomerByPrincipalRef(context.Background(), "ppl_3J5DQOPECSRULKFW")
	if err != nil {
		t.Fatal(err)
	}
	if len(query) != 1 || query["principalRef"][0] != "ppl_3J5DQOPECSRULKFW" {
		t.Fatalf("query = %v, want only principalRef", query)
	}
	if customer.Reference != "cus_A1" || customer.PrincipalRef == nil || *customer.PrincipalRef != "ppl_3J5DQOPECSRULKFW" {
		t.Fatalf("customer = %+v", customer)
	}
}

func TestGetCustomerByPrincipalRefMissIsA404(t *testing.T) {
	var query map[string][]string
	_, err := principalAPI(t, false, &query).GetCustomerByPrincipalRef(context.Background(), "ppl_NOBODY")
	var apiErr *Error
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
		t.Fatalf("err = %v, want an *Error with Status 404", err)
	}
}
