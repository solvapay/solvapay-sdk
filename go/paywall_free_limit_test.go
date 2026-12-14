package solvapay

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// runAllowUsage runs one allowed call on a free-limited tool and returns the
// usage event's metadata the paywall sent.
func runAllowUsage(t *testing.T, limits map[string]any) map[string]any {
	t.Helper()
	api := &webTestAPI{answer: `{"success":true}`}
	retries := 0
	client, err := NewClient(Config{APIKey: "sk_sandbox_test", APIBaseURL: "https://api.test", MaxRetries: &retries, HTTPClient: &http.Client{Transport: api}})
	if err != nil {
		t.Fatal(err)
	}
	paywall, err := NewPaywall(client, PaywallOptions{ProductRef: "prd_1"})
	if err != nil {
		t.Fatal(err)
	}
	decision := Decision{Outcome: OutcomeAllow, CustomerRef: "cus_1", RequestID: "req_1", Limits: limits}
	free := &FreeLimit{Meter: "free-search", Cap: 5, Scope: "lifetime"}
	if err := paywall.RunAllow(context.Background(), decision, RunParams{FreeLimit: free, ToolName: "search"}, func(context.Context) error { return nil }); err != nil {
		t.Fatal(err)
	}
	for i, call := range api.calls {
		if strings.HasSuffix(call, "/v1/sdk/usages") {
			var body struct {
				Metadata map[string]any `json:"metadata"`
			}
			if err := json.Unmarshal([]byte(api.bodies[i]), &body); err != nil {
				t.Fatal(err)
			}
			return body.Metadata
		}
	}
	t.Fatalf("no usage event sent; calls %v", api.calls)
	return nil
}

func TestRunAllowMarksAFreeAllowedCallFree(t *testing.T) {
	metadata := runAllowUsage(t, map[string]any{"withinLimits": true, "remaining": float64(4), "meterName": "free-search"})
	if metadata["meterName"] != "free-search" {
		t.Fatalf("meterName = %v, want free-search", metadata["meterName"])
	}
	if _, ok := metadata["usageClass"]; ok {
		t.Fatalf("a free call has no usageClass: %v", metadata)
	}
}

// Once the allowance is spent, the API checks the customer's plan and answers
// with the plan's meter (here none: an unlimited plan). That call bills.
func TestRunAllowBillsACallThePlanAllowedAfterTheFreeLimit(t *testing.T) {
	metadata := runAllowUsage(t, map[string]any{"withinLimits": true, "remaining": float64(-1)})
	if _, ok := metadata["meterName"]; ok {
		t.Fatalf("a plan-allowed call is not stamped free: %v", metadata)
	}
	if metadata["usageClass"] != "included" {
		t.Fatalf("usageClass = %v, want included", metadata["usageClass"])
	}
	if metadata["action"] != "requests" {
		t.Fatalf("action = %v, want requests", metadata["action"])
	}
}

func TestPaidMeterOfNeverReturnsTheFreeMeterInAnyCase(t *testing.T) {
	free, err := (&FreeLimit{Meter: "Free-Searches", Cap: 1, Scope: "lifetime"}).normalised()
	if err != nil {
		t.Fatal(err)
	}
	if got := paidMeterOf("Free-Searches", &free); got != "requests" {
		t.Fatalf("paidMeterOf = %q, want requests", got)
	}
	if got := paidMeterOf("searches", &free); got != "searches" {
		t.Fatalf("paidMeterOf = %q, want searches", got)
	}
}
