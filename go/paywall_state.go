package solvapay

// Paywall state and copy, ported from @solvapay/server's paywall-state.ts
// (Python: paywall/state.py). Classifies a limits response into the recovery
// the customer needs, and writes the gate and nudge messages. Inputs and
// outputs are JSON objects with the API's camelCase keys; the conformance
// suite checks the result against TypeScript, message text included.

import (
	"fmt"
	"math"
	"sort"
	"strings"
)

// CheckoutSessionTTLMinutes is how long a checkout link in a gate lasts.
const CheckoutSessionTTLMinutes = 15

// PaywallStateKind is the recovery a customer needs.
type PaywallStateKind string

const (
	StateActivationRequired   PaywallStateKind = "activation_required"
	StateTopupRequired        PaywallStateKind = "topup_required"
	StateUpgradeRequired      PaywallStateKind = "upgrade_required"
	StateLimitReached         PaywallStateKind = "limit_reached"
	StateReactivationRequired PaywallStateKind = "reactivation_required"
)

// nextActionFor is the machine-readable next step for a state.
func nextActionFor(kind PaywallStateKind) string {
	switch kind {
	case StateActivationRequired:
		return "activate"
	case StateTopupRequired:
		return "topup"
	case StateUpgradeRequired, StateLimitReached:
		return "checkout"
	case StateReactivationRequired:
		return "account"
	}
	panic(fmt.Sprintf("solvapay: unknown paywall state %q", kind))
}

// creditSignals coalesces the two credit-balance channels; nested balance wins.
// Values are undefined when absent.
type creditSignals struct {
	creditBalance, creditsPerCall, shortfallCredits, remainingCalls any
	isCreditBased                                                   bool
}

func readCreditSignals(limits map[string]any) creditSignals {
	if limits == nil {
		return creditSignals{jsUndefined, jsUndefined, jsUndefined, jsUndefined, false}
	}
	balance := jsGet(limits, "balance")
	creditBalance := jsCoalesce(jsGet(balance, "creditBalance"), jsGet(limits, "creditBalance"))
	creditsPerCall := jsCoalesce(jsGet(balance, "creditsPerUnit"), jsGet(limits, "creditsPerUnit"))
	signals := creditSignals{
		creditBalance:    creditBalance,
		creditsPerCall:   creditsPerCall,
		shortfallCredits: jsUndefined,
		remainingCalls:   jsUndefined,
		isCreditBased:    creditBalance != jsUndefined || creditsPerCall != jsUndefined,
	}
	if creditBalance != jsUndefined && creditsPerCall != jsUndefined {
		signals.shortfallCredits = math.Max(0, jsNumber(creditsPerCall)-jsNumber(creditBalance))
	}
	switch {
	case jsGet(balance, "remainingUnits") != jsUndefined:
		signals.remainingCalls = jsGet(balance, "remainingUnits")
	case creditBalance != jsUndefined && creditsPerCall != jsUndefined && jsNumber(creditsPerCall) > 0:
		signals.remainingCalls = math.Floor(jsNumber(creditBalance) / jsNumber(creditsPerCall))
	case jsNumber(jsGet(limits, "remaining")) >= 0:
		signals.remainingCalls = jsGet(limits, "remaining")
	}
	return signals
}

func activePlanRef(limits map[string]any) any {
	ref := jsCoalesce(jsGet(limits, "planRef"), jsGet(limits, "plan"))
	if s, ok := jsNonEmptyString(ref); ok {
		return s
	}
	return jsUndefined
}

// ClassifyPaywallState says which recovery the customer needs, with the same
// precedence as the TypeScript SDK.
func ClassifyPaywallState(limits map[string]any) PaywallStateKind {
	if limits == nil {
		return StateUpgradeRequired
	}
	reason := jsGet(limits, "paywallReason")
	if jsGet(limits, "activationRequired") == true || reason == "activation_required" {
		return StateActivationRequired
	}
	if reason == "limit_reached" {
		return StateLimitReached
	}
	if reason == "topup_required" {
		return StateTopupRequired
	}
	if jsGet(limits, "needsTopUp") == true {
		return StateTopupRequired
	}
	signals := readCreditSignals(limits)
	balance, cost := signals.creditBalance, signals.creditsPerCall
	if signals.isCreditBased {
		if balance != jsUndefined && cost != jsUndefined && jsNumber(balance) < jsNumber(cost) {
			return StateTopupRequired
		}
		if n, ok := jsNum(balance); ok && n == 0 {
			return StateTopupRequired
		}
		if n, ok := jsNum(jsGet(limits, "remaining")); cost == jsUndefined && ok && n == 0 {
			return StateTopupRequired
		}
	}
	if (jsTruthy(jsGet(limits, "purchaseRef")) || activePlanRef(limits) != jsUndefined) && jsNumber(jsGet(limits, "remaining")) <= 0 {
		return StateLimitReached
	}
	if signals.isCreditBased {
		return StateTopupRequired
	}
	if jsTruthy(jsGet(limits, "purchaseRef")) {
		return StateLimitReached
	}
	return StateUpgradeRequired
}

func formatCredits(value any) string { return formatCount(value) }

func formatCreditsWithMoney(credits any, gate map[string]any) string {
	amount := formatCredits(credits)
	peg := jsGet(gate, "creditsPerMinorUnit")
	currency, hasCurrency := jsNonEmptyString(jsGet(gate, "currency"))
	rate := jsGet(gate, "displayExchangeRate")
	// `rate != null` in the TypeScript: neither null nor undefined.
	hasRate := !jsNullish(rate) && jsNumber(rate) > 0
	if jsTruthy(peg) && jsNumber(peg) > 0 && hasCurrency && hasRate {
		minor, ok := CreditsToDisplayMinorUnits(jsNumber(credits), jsNumber(peg), jsNumber(rate), currency)
		if ok {
			return fmt.Sprintf("%s credits (~%s)", amount, FormatMinor(minor, currency))
		}
	}
	return amount + " credits"
}

func isFreeMeter(name any) bool {
	s, ok := name.(string)
	return ok && strings.HasPrefix(s, "free-")
}

func meterLabel(gate map[string]any) string {
	name := jsGet(gate, "meterName")
	if !jsTruthy(name) {
		return "units"
	}
	return strings.NewReplacer("_", " ", "-", " ").Replace(jsString(name))
}

func paywallCheckoutMarkdown(url, label string) string { return "[" + label + "](" + url + ")" }

// linkLabel escapes markdown link-label delimiters: plan names are merchant-authored.
func linkLabel(name string) string {
	return strings.NewReplacer("[", `\[`, "]", `\]`).Replace(name)
}

func planLadder(gate map[string]any) (string, bool) {
	plans, _ := jsCoalesce(jsGet(gate, "plans"), []any{}).([]any)
	planRef := jsGet(gate, "planRef")
	var linkable []map[string]any
	for _, p := range plans {
		plan, _ := p.(map[string]any)
		if _, ok := jsNonEmptyString(jsGet(plan, "checkoutUrl")); ok && !jsStrictEqual(jsGet(plan, "reference"), planRef) {
			linkable = append(linkable, plan)
		}
	}
	sort.SliceStable(linkable, func(i, j int) bool {
		return jsNumber(jsGet(linkable[i], "price")) < jsNumber(jsGet(linkable[j], "price"))
	})
	if len(linkable) > 4 {
		linkable = linkable[:4]
	}
	if len(linkable) == 0 {
		return "", false
	}
	links := make([]string, len(linkable))
	for i, p := range linkable {
		name := jsString(jsCoalesce(jsGet(p, "name"), jsGet(p, "reference")))
		links[i] = fmt.Sprintf("[%s](%s)", linkLabel(name), p["checkoutUrl"])
	}
	return fmt.Sprintf("%s (first link used closes the rest; links expire in %d minutes)",
		strings.Join(links, " · "), CheckoutSessionTTLMinutes), true
}

const viewerTool = "account"

// RecoveryTools are the SolvaPay recovery tools an MCP server registers:
// Views are the `account` tool's views it accepts (checkout, account, topup),
// ActivatePlan is whether it registers `activate_plan`. Refusal and nudge text
// names a tool only when it is here; nil names none.
type RecoveryTools struct {
	Views        []string
	ActivatePlan bool
}

// oneRecoveryTools is the optional RecoveryTools argument: nil when none is
// passed. More than one is a caller bug, so it panics.
func oneRecoveryTools(tools []RecoveryTools) *RecoveryTools {
	switch len(tools) {
	case 0:
		return nil
	case 1:
		return &tools[0]
	}
	panic("solvapay: pass at most one RecoveryTools")
}

// noLink is said when a refusal carries no checkout link and the server has
// no tool to get one. It gives no retry advice: a refusal the handler makes
// itself comes back the same on every call.
const noLink = "No checkout link came with this refusal."

// viewer is "call the `account` tool with view: '…'", or "" when the server
// has no such view.
func viewer(tools *RecoveryTools, view string) string {
	if tools == nil {
		return ""
	}
	for _, v := range tools.Views {
		if v == view {
			return fmt.Sprintf("call the `%s` tool with view: '%s'", viewerTool, view)
		}
	}
	return ""
}

func capital(text string) string {
	if strings.HasPrefix(text, "c") {
		return "C" + text[1:]
	}
	return text
}

func recoverClause(url, verb, call, label string) string {
	if url != "" {
		link := fmt.Sprintf("%s to %s (expires in %d minutes)", paywallCheckoutMarkdown(url, label), verb, CheckoutSessionTTLMinutes)
		if call != "" {
			return " " + link + ", or " + call + "."
		}
		return " " + link + "."
	}
	if call != "" {
		return " " + capital(call) + "."
	}
	return " " + noLink
}

// accountLine is " Call the `account` tool with view: 'account' for usage and
// recovery.", or "".
func accountLine(tools *RecoveryTools) string {
	if call := viewer(tools, "account"); call != "" {
		return " " + capital(call) + " for usage and recovery."
	}
	return ""
}

func hasActivePlan(gate map[string]any) bool {
	_, hasPlan := jsNonEmptyString(jsGet(gate, "planRef"))
	return jsTruthy(jsGet(gate, "purchaseRef")) || hasPlan
}

func autoRechargeDisabled(gate map[string]any) bool {
	return jsGet(jsGet(gate, "autoRecharge"), "enabled") == false
}

// BuildGateMessage is the gate message. It inlines the checkout link and
// names a recovery tool (the `account` viewer with a view, or `activate_plan`)
// only when tools says the server registers it; nil tools names none.
//
// tools is optional: pass at most one RecoveryTools (more panics).
func BuildGateMessage(kind PaywallStateKind, gate map[string]any, tools ...RecoveryTools) string {
	return buildGateMessage(kind, gate, oneRecoveryTools(tools))
}

func buildGateMessage(kind PaywallStateKind, gate map[string]any, tools *RecoveryTools) string {
	url, _ := jsNonEmptyString(jsGet(gate, "checkoutUrl"))
	ladder, hasLadder := planLadder(gate)
	checkout := viewer(tools, "checkout")

	switch kind {
	case StateLimitReached:
		included := jsGet(gate, "included")
		if isFreeMeter(jsGet(gate, "meterName")) {
			total := jsGet(included, "total")
			usedLine := fmt.Sprintf("You've used all %s for this period.", meterLabel(gate))
			if total != jsUndefined {
				usedLine = fmt.Sprintf("You've used all %s %s for this period.", jsString(total), meterLabel(gate))
			}
			switchLine := recoverClause(url, "keep going", checkout, "Open checkout")
			if hasLadder {
				switchLine = fmt.Sprintf(" Pick a plan to keep going: %s.%s", ladder, accountLine(tools))
			}
			return usedLine + switchLine
		}
		price := ""
		unitPrice := jsGet(gate, "unitPriceMinor")
		if currency, ok := jsNonEmptyString(jsGet(gate, "currency")); ok && !jsNullish(unitPrice) {
			price = FormatMinor(jsNumber(unitPrice), currency)
		}
		usedLine := "You've reached the included usage for this period."
		if jsTruthy(included) {
			usedLine = fmt.Sprintf("You've used %s of %s included %s this period.",
				jsString(jsGet(included, "used")), jsString(jsGet(included, "total")), meterLabel(gate))
		}
		nextLine := ""
		if price != "" {
			nextLine = fmt.Sprintf(" The next call is %s.", price)
		}
		planName := jsString(jsCoalesce(jsGet(gate, "planName"), "This plan"))
		creditBalance := jsGet(gate, "creditBalance")
		creditsPerCall := jsGet(gate, "creditsPerCall")
		antiTrap := ""
		if creditBalance != jsUndefined && jsNumber(creditBalance) > 0 {
			if n, ok := jsNum(creditsPerCall); creditsPerCall == jsUndefined || (ok && n == 0) {
				antiTrap = fmt.Sprintf(" Adding credits will not help, because %s does not spend them.", planName)
			}
		}
		switchLine := recoverClause(url, "continue", checkout, "Open checkout")
		if hasLadder {
			switchLine = fmt.Sprintf(" Or switch plan: %s.%s", ladder, accountLine(tools))
		}
		return usedLine + nextLine + antiTrap + switchLine

	case StateActivationRequired:
		activate := ""
		if tools != nil && tools.ActivatePlan {
			activate = " Or call `activate_plan` with a `planRef`."
		}
		return "Your plan needs activation." + recoverClause(url, "activate", checkout, "Open checkout") + activate

	case StateTopupRequired:
		balance := jsGet(gate, "creditBalance")
		cost := jsGet(gate, "creditsPerCall")
		shortfall := jsGet(gate, "shortfallCredits")
		lead := "Included usage is exhausted."
		if balance != jsUndefined && cost != jsUndefined && shortfall != jsUndefined {
			lead = fmt.Sprintf("Out of credits for this call. Balance %s; this call costs %s — %s short.",
				formatCreditsWithMoney(balance, gate), formatCreditsWithMoney(cost, gate), formatCredits(shortfall))
		}
		topup := recoverClause(url, "add credits", viewer(tools, "topup"), "Add credits")
		auto := ""
		if autoRechargeDisabled(gate) {
			if account := viewer(tools, "account"); account != "" {
				auto = fmt.Sprintf(" Auto-recharge is off — %s to turn it on and avoid this next time.", account)
			} else {
				auto = " Auto-recharge is off — turn it on to avoid this next time."
			}
		}
		switchLine := ""
		switch {
		case hasLadder:
			switchLine = fmt.Sprintf(" Or switch plan: %s.", ladder)
		case hasActivePlan(gate), checkout == "":
		default:
			switchLine = fmt.Sprintf(" Or %s to pick a plan.", checkout)
		}
		return lead + topup + auto + switchLine

	case StateUpgradeRequired:
		if hasLadder {
			orCheckout := ""
			if checkout != "" {
				orCheckout = ", or " + checkout
			}
			return fmt.Sprintf("You don't have an active plan for this tool. Pick a plan to use this tool: %s%s.%s",
				ladder, orCheckout, accountLine(tools))
		}
		return "You don't have an active plan for this tool." + recoverClause(url, "pick a plan", checkout, "Open checkout")
	}

	lead := "Your previous plan is no longer active."
	account := viewer(tools, "account")
	if account != "" && checkout != "" {
		return fmt.Sprintf("%s %s to reactivate it, or %s to pick a new plan.", lead, capital(account), checkout)
	}
	if account != "" {
		pick := ""
		if url != "" {
			pick = fmt.Sprintf(" Or %s to pick a new plan (expires in %d minutes).", paywallCheckoutMarkdown(url, "Open checkout"), CheckoutSessionTTLMinutes)
		}
		return fmt.Sprintf("%s %s to reactivate it.%s", lead, capital(account), pick)
	}
	return lead + recoverClause(url, "pick a new plan", checkout, "Open checkout")
}

// BuildNudgeMessage is the softer message appended to a successful call that
// is near a limit. limits may be nil. It names a recovery tool only when tools
// has it; nil tools names none.
//
// tools is optional: pass at most one RecoveryTools (more panics).
func BuildNudgeMessage(kind PaywallStateKind, limits map[string]any, tools ...RecoveryTools) string {
	return buildNudgeMessage(kind, limits, oneRecoveryTools(tools))
}

func buildNudgeMessage(kind PaywallStateKind, limits map[string]any, tools *RecoveryTools) string {
	visit := ""
	if url, ok := jsNonEmptyString(jsGet(limits, "checkoutUrl")); ok {
		visit = paywallCheckoutMarkdown(url, "Open checkout")
	}
	// " Call the `account` tool with view: '…' <tail>, or [Open checkout](…).",
	// the link alone when the server has no such view, or "".
	act := func(view, tail string) string {
		if call := viewer(tools, view); call != "" {
			orVisit := ""
			if visit != "" {
				orVisit = ", or " + visit
			}
			return " " + capital(call) + " " + tail + orVisit + "."
		}
		if visit != "" {
			return " " + visit + " " + tail + "."
		}
		return ""
	}
	signals := readCreditSignals(limits)
	remaining := signals.remainingCalls
	outOfCalls := false
	if n, ok := jsNum(remaining); ok && n == 0 {
		outOfCalls = true
	}
	// `limits && …` in the TypeScript: any object, even an empty one, is truthy.
	if kind == StateTopupRequired && limits != nil && !signals.isCreditBased {
		kind = StateLimitReached
	}
	switch kind {
	case StateTopupRequired:
		if outOfCalls {
			return "Heads up — 0 calls left — the next call needs a top-up." + act("topup", "to add more")
		}
		return "Heads up — running low on credits." + act("topup", "to add more")
	case StateUpgradeRequired, StateLimitReached:
		if outOfCalls {
			return "Heads up — 0 calls left — the next call needs a top-up." + act("checkout", "for more headroom")
		}
		return "Heads up — approaching your plan's limit this period." + act("checkout", "for more headroom")
	case StateActivationRequired:
		if tools != nil && tools.ActivatePlan {
			orVisit := ""
			if visit != "" {
				orVisit = ", or " + visit
			}
			return "Heads up — this plan still needs activation. Call the `activate_plan` tool with a `planRef`" + orVisit + "."
		}
		if visit != "" {
			return "Heads up — this plan still needs activation. " + visit + " to activate it."
		}
		return "Heads up — this plan still needs activation."
	}
	return "Heads up — your plan is no longer active." + act("account", "to reactivate it")
}
