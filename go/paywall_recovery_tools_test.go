package solvapay

import (
	"regexp"
	"strings"
	"testing"
)

// A merchant's own MCP server registers none of the SolvaPay recovery tools:
// with nil tools the text names none and keeps the checkout link.
func TestGateTextWithoutRecoveryTools(t *testing.T) {
	namesATool := regexp.MustCompile("`account`|activate_plan|view:")
	url := "https://example.test/checkout"
	kinds := []PaywallStateKind{StateLimitReached, StateActivationRequired, StateTopupRequired, StateUpgradeRequired, StateReactivationRequired}
	for _, kind := range kinds {
		withLink := BuildGateMessage(kind, map[string]any{"checkoutUrl": url})
		if namesATool.MatchString(withLink) || !strings.Contains(withLink, "("+url+")") {
			t.Errorf("%s with a link: %q", kind, withLink)
		}
		noLinkText := BuildGateMessage(kind, map[string]any{})
		if namesATool.MatchString(noLinkText) || !strings.Contains(noLinkText, "No checkout link came with this refusal.") {
			t.Errorf("%s without a link: %q", kind, noLinkText)
		}
	}
	if got := BuildNudgeMessage(StateActivationRequired, nil); got != "Heads up — this plan still needs activation." {
		t.Errorf("activation nudge: %q", got)
	}
	if got := FreeToolDescriptionSuffix(FreeLimit{Cap: 3, Scope: "lifetime"}, nil); strings.Contains(got, "account") {
		t.Errorf("free tool description: %q", got)
	}
}

// Passing more than one RecoveryTools is a caller bug and panics.
func TestMoreThanOneRecoveryToolsPanics(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Error("want a panic")
		}
	}()
	BuildGateMessage(StateUpgradeRequired, map[string]any{}, RecoveryTools{}, RecoveryTools{})
}

// A server with only the account view names only that view.
func TestGateTextNamesOnlyRegisteredViews(t *testing.T) {
	got := BuildGateMessage(StateReactivationRequired, map[string]any{"checkoutUrl": "https://example.test/c"}, RecoveryTools{Views: []string{"account"}})
	want := "Your previous plan is no longer active. Call the `account` tool with view: 'account' to reactivate it. Or [Open checkout](https://example.test/c) to pick a new plan (expires in 15 minutes)."
	if got != want {
		t.Errorf("got %q\nwant %q", got, want)
	}
}

// A server whose Views leave out the account view (an empty list leaves the
// account tool out) gets descriptions that do not name it.
func TestToolHintsFollowTheServersViews(t *testing.T) {
	client, err := NewClient(Config{APIKey: "sk_test", APIBaseURL: "https://api.example.test"})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		views []string
		want  string
	}{
		{nil, PaidToolHint},
		{[]string{"checkout"}, "Paid tool."},
		{[]string{}, "Paid tool."},
	} {
		server, err := NewMCPServer(MCPServerOptions{Client: client, ProductRef: "prd_1", PublicBaseURL: "https://mcp.example.com", Views: c.views})
		if err != nil {
			t.Fatal(err)
		}
		if got := paidToolHint(server.recoveryTools()); got != c.want {
			t.Errorf("views %v: paid hint %q, want %q", c.views, got, c.want)
		}
	}
}
