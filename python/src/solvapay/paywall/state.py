"""Paywall state and copy, ported from ``@solvapay/server``'s ``paywall-state.ts``.

Classifies a limits response into the recovery the customer needs, and writes
the gate and nudge messages. Inputs and outputs are JSON objects with the
API's camelCase keys. The conformance suite checks the result against the
TypeScript SDK, message text included.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any, Literal

from .._js import UNDEFINED, coalesce, get, num_str, number, to_locale_string, truthy
from ..money import credits_to_display_minor_units, format_minor

CHECKOUT_SESSION_TTL_MINUTES = 15

PaywallStateKind = Literal[
    "activation_required",
    "topup_required",
    "upgrade_required",
    "limit_reached",
    "reactivation_required",
]
PaywallNextAction = Literal["activate", "topup", "checkout", "account"]

Json = dict[str, Any]


def credit_signals(limits: Json | None) -> Json:
    """Coalesces the two credit-balance channels; nested ``balance`` wins."""
    if not limits:
        return {
            "creditBalance": UNDEFINED,
            "creditsPerCall": UNDEFINED,
            "shortfallCredits": UNDEFINED,
            "remainingCalls": UNDEFINED,
            "isCreditBased": False,
        }
    balance = get(limits, "balance")
    credit_balance = coalesce(get(balance, "creditBalance"), get(limits, "creditBalance"))
    credits_per_call = coalesce(get(balance, "creditsPerUnit"), get(limits, "creditsPerUnit"))
    is_credit_based = credit_balance is not UNDEFINED or credits_per_call is not UNDEFINED
    shortfall: Any = UNDEFINED
    if credit_balance is not UNDEFINED and credits_per_call is not UNDEFINED:
        shortfall = max(0, number(credits_per_call) - number(credit_balance))
        shortfall = _same_kind(shortfall, credits_per_call, credit_balance)
    remaining_calls: Any = UNDEFINED
    if get(balance, "remainingUnits") is not UNDEFINED:
        remaining_calls = balance["remainingUnits"]
    elif (
        credit_balance is not UNDEFINED
        and credits_per_call is not UNDEFINED
        and number(credits_per_call) > 0
    ):
        remaining_calls = math.floor(number(credit_balance) / number(credits_per_call))
    elif number(get(limits, "remaining")) >= 0:
        remaining_calls = get(limits, "remaining")
    return {
        "creditBalance": credit_balance,
        "creditsPerCall": credits_per_call,
        "shortfallCredits": shortfall,
        "remainingCalls": remaining_calls,
        "isCreditBased": is_credit_based,
    }


def _same_kind(value: float, *sources: Any) -> float | int:
    """Arithmetic on JSON ints stays an int, as it prints in JavaScript."""
    if all(isinstance(s, int) and not isinstance(s, bool) for s in sources if s is not None):
        return int(value)
    return value


def next_action_for(kind: PaywallStateKind) -> PaywallNextAction:
    return {
        "activation_required": "activate",
        "topup_required": "topup",
        "upgrade_required": "checkout",
        "limit_reached": "checkout",
        "reactivation_required": "account",
    }[kind]  # type: ignore[return-value]


def _active_plan_ref(limits: Json) -> Any:
    ref = coalesce(get(limits, "planRef"), get(limits, "plan"))
    return ref if truthy(ref) and len(ref) > 0 else UNDEFINED


def classify_paywall_state(limits: Json | None) -> PaywallStateKind:
    """Which recovery the customer needs. Same precedence as the TypeScript SDK."""
    if not limits:
        return "upgrade_required"
    reason = get(limits, "paywallReason")
    if get(limits, "activationRequired") is True or reason == "activation_required":
        return "activation_required"
    if reason == "limit_reached":
        return "limit_reached"
    if reason == "topup_required":
        return "topup_required"
    if get(limits, "needsTopUp") is True:
        return "topup_required"

    signals = credit_signals(limits)
    balance, cost = signals["creditBalance"], signals["creditsPerCall"]
    if signals["isCreditBased"]:
        if balance is not UNDEFINED and cost is not UNDEFINED and number(balance) < number(cost):
            return "topup_required"
        if balance == 0 and not isinstance(balance, bool):
            return "topup_required"
        if cost is UNDEFINED and get(limits, "remaining") == 0:
            return "topup_required"

    if (truthy(get(limits, "purchaseRef")) or truthy(_active_plan_ref(limits))) and number(
        get(limits, "remaining")
    ) <= 0:
        return "limit_reached"
    if signals["isCreditBased"]:
        return "topup_required"
    if truthy(get(limits, "purchaseRef")):
        return "limit_reached"
    return "upgrade_required"


def _format_credits(value: Any) -> str:
    return to_locale_string(number(value))


def _format_credits_with_money(credits: Any, gate: Json) -> str:
    amount = _format_credits(credits)
    peg = get(gate, "creditsPerMinorUnit")
    currency = get(gate, "currency")
    rate = get(gate, "displayExchangeRate")
    # `rate != null` in the TypeScript: neither null nor undefined.
    has_rate = rate is not None and rate is not UNDEFINED and number(rate) > 0
    if truthy(peg) and number(peg) > 0 and truthy(currency) and has_rate:
        minor = credits_to_display_minor_units(
            credits=number(credits),
            credits_per_minor_unit=number(peg),
            display_exchange_rate=number(rate),
            display_currency=currency,
        )
        if minor is not None:
            return f"{amount} credits (~{format_minor(minor, currency)})"
    return f"{amount} credits"


def _is_free_meter(name: Any) -> bool:
    return isinstance(name, str) and name.startswith("free-")


def _meter_label(gate: Json) -> str:
    name = get(gate, "meterName")
    if not truthy(name):
        return "units"
    return re.sub(r"[_-]", " ", name)


def _named_checkout_markdown(url: str, label: str = "Open checkout") -> str:
    return f"[{label}]({url})"


def link_label(name: str) -> str:
    """Escapes markdown link-label delimiters: plan names are merchant-authored."""
    return re.sub(r"([\[\]])", r"\\\1", name)


def plan_ladder(gate: Json) -> str | None:
    plans = coalesce(get(gate, "plans"), [])
    plan_ref = get(gate, "planRef")
    linkable = [
        p
        for p in plans
        if isinstance(get(p, "checkoutUrl"), str)
        and len(p["checkoutUrl"]) > 0
        and get(p, "reference") != plan_ref
    ]
    linkable = sorted(linkable, key=lambda p: number(get(p, "price")))[:4]
    if not linkable:
        return None
    links = " · ".join(
        f"[{link_label(coalesce(get(p, 'name'), get(p, 'reference')))}]({p['checkoutUrl']})"
        for p in linkable
    )
    return (
        f"{links} (first link used closes the rest; "
        f"links expire in {CHECKOUT_SESSION_TTL_MINUTES} minutes)"
    )


_VIEWER_TOOL = "account"

# Said when a refusal carries no checkout link and the server has no tool to
# get one. It gives no retry advice: a refusal the handler makes itself comes
# back the same on every call.
_NO_LINK = "No checkout link came with this refusal."


@dataclass(frozen=True)
class RecoveryTools:
    """The SolvaPay recovery tools an MCP server registers.

    ``views`` are the ``account`` tool's views it accepts (checkout, account,
    topup); ``activate_plan`` is whether it registers ``activate_plan``.
    Refusal and nudge text names a tool only when it is here; ``None`` names
    none.
    """

    views: tuple[str, ...] = ()
    activate_plan: bool = False


def _viewer(tools: RecoveryTools | None, view: str) -> str | None:
    if tools is not None and view in tools.views:
        return f"call the `{_VIEWER_TOOL}` tool with view: '{view}'"
    return None


def _capital(text: str) -> str:
    return "C" + text[1:] if text.startswith("c") else text


def _recover_clause(
    url: str | None, verb: str, call: str | None, label: str = "Open checkout"
) -> str:
    if url:
        link = (
            f"{_named_checkout_markdown(url, label)} to {verb} "
            f"(expires in {CHECKOUT_SESSION_TTL_MINUTES} minutes)"
        )
        return f" {link}, or {call}." if call else f" {link}."
    return f" {_capital(call)}." if call else f" {_NO_LINK}"


def _account_line(tools: RecoveryTools | None) -> str:
    call = _viewer(tools, "account")
    return f" {_capital(call)} for usage and recovery." if call else ""


def _has_active_plan(gate: Json) -> bool:
    plan_ref = get(gate, "planRef")
    return truthy(get(gate, "purchaseRef")) or (truthy(plan_ref) and len(plan_ref) > 0)


def _auto_recharge_disabled(gate: Json) -> bool:
    return get(get(gate, "autoRecharge"), "enabled") is False


def build_gate_message(
    kind: PaywallStateKind, gate: Json, tools: RecoveryTools | None = None
) -> str:
    """The gate message: inlines the checkout link, and names a recovery tool
    (the ``account`` viewer with a view, or ``activate_plan``) only when
    ``tools`` has it. ``None`` names no tool."""
    checkout_url = get(gate, "checkoutUrl")
    url = checkout_url if truthy(checkout_url) and len(checkout_url) > 0 else None
    ladder = plan_ladder(gate)
    checkout = _viewer(tools, "checkout")

    if kind == "limit_reached":
        included = get(gate, "included")
        if _is_free_meter(get(gate, "meterName")):
            total = get(included, "total")
            used_line = (
                f"You've used all {num_str(total)} {_meter_label(gate)} for this period."
                if total is not UNDEFINED
                else f"You've used all {_meter_label(gate)} for this period."
            )
            switch_line = (
                f" Pick a plan to keep going: {ladder}.{_account_line(tools)}"
                if ladder
                else _recover_clause(url, "keep going", checkout)
            )
            return f"{used_line}{switch_line}"
        unit_price = get(gate, "unitPriceMinor")
        currency = get(gate, "currency")
        price = (
            format_minor(number(unit_price), currency)
            if unit_price is not None and unit_price is not UNDEFINED and truthy(currency)
            else None
        )
        used_line = (
            f"You've used {num_str(get(included, 'used'))} of "
            f"{num_str(get(included, 'total'))} included {_meter_label(gate)} this period."
            if truthy(included)
            else "You've reached the included usage for this period."
        )
        next_line = f" The next call is {price}." if price else ""
        plan_name = coalesce(get(gate, "planName"), "This plan")
        credit_balance = get(gate, "creditBalance")
        credits_per_call = get(gate, "creditsPerCall")
        anti_trap = (
            f" Adding credits will not help, because {plan_name} does not spend them."
            if credit_balance is not UNDEFINED
            and number(credit_balance) > 0
            and (credits_per_call is UNDEFINED or credits_per_call == 0)
            else ""
        )
        switch_line = (
            f" Or switch plan: {ladder}.{_account_line(tools)}"
            if ladder
            else _recover_clause(url, "continue", checkout)
        )
        return f"{used_line}{next_line}{anti_trap}{switch_line}"

    if kind == "activation_required":
        activate = (
            " Or call `activate_plan` with a `planRef`."
            if tools is not None and tools.activate_plan
            else ""
        )
        return f"Your plan needs activation.{_recover_clause(url, 'activate', checkout)}{activate}"

    if kind == "topup_required":
        balance = get(gate, "creditBalance")
        cost = get(gate, "creditsPerCall")
        shortfall = get(gate, "shortfallCredits")
        if UNDEFINED not in (balance, cost, shortfall):
            have = _format_credits_with_money(balance, gate)
            need = _format_credits_with_money(cost, gate)
            lead = (
                f"Out of credits for this call. Balance {have}; this call costs {need} — "
                f"{_format_credits(shortfall)} short."
            )
        else:
            lead = "Included usage is exhausted."
        topup = _recover_clause(url, "add credits", _viewer(tools, "topup"), "Add credits")
        account = _viewer(tools, "account")
        if not _auto_recharge_disabled(gate):
            auto = ""
        elif account:
            auto = f" Auto-recharge is off — {account} to turn it on and avoid this next time."
        else:
            auto = " Auto-recharge is off — turn it on to avoid this next time."
        if ladder:
            switch_line = f" Or switch plan: {ladder}."
        elif _has_active_plan(gate) or not checkout:
            switch_line = ""
        else:
            switch_line = f" Or {checkout} to pick a plan."
        return f"{lead}{topup}{auto}{switch_line}"

    if kind == "upgrade_required":
        if ladder:
            or_checkout = f", or {checkout}" if checkout else ""
            return (
                f"You don't have an active plan for this tool. Pick a plan to use this tool: "
                f"{ladder}{or_checkout}.{_account_line(tools)}"
            )
        return (
            "You don't have an active plan for this tool."
            f"{_recover_clause(url, 'pick a plan', checkout)}"
        )

    lead = "Your previous plan is no longer active."
    account = _viewer(tools, "account")
    if account and checkout:
        return f"{lead} {_capital(account)} to reactivate it, or {checkout} to pick a new plan."
    if account:
        pick = (
            f" Or {_named_checkout_markdown(url)} to pick a new plan "
            f"(expires in {CHECKOUT_SESSION_TTL_MINUTES} minutes)."
            if url
            else ""
        )
        return f"{lead} {_capital(account)} to reactivate it.{pick}"
    return f"{lead}{_recover_clause(url, 'pick a new plan', checkout)}"


def build_nudge_message(
    kind: PaywallStateKind, limits: Json | None, tools: RecoveryTools | None = None
) -> str:
    """The softer message appended to a successful call that is near a limit.
    Names a recovery tool only when ``tools`` has it."""
    checkout_url = get(limits, "checkoutUrl")
    url = checkout_url if truthy(checkout_url) and len(checkout_url) > 0 else None
    visit = _named_checkout_markdown(url) if url else None

    def act(view: str, tail: str) -> str:
        call = _viewer(tools, view)
        if call:
            return f" {_capital(call)} {tail}{f', or {visit}' if visit else ''}."
        return f" {visit} {tail}." if visit else ""

    signals = credit_signals(limits)
    remaining = signals["remainingCalls"]
    # `limits && …` in the TypeScript: any object, even an empty one, is truthy.
    if kind == "topup_required" and limits is not None and not signals["isCreditBased"]:
        kind = "limit_reached"

    if kind == "topup_required":
        if remaining == 0:
            return "Heads up — 0 calls left — the next call needs a top-up." + act(
                "topup", "to add more"
            )
        return "Heads up — running low on credits." + act("topup", "to add more")
    if kind in ("upgrade_required", "limit_reached"):
        if remaining == 0:
            return "Heads up — 0 calls left — the next call needs a top-up." + act(
                "checkout", "for more headroom"
            )
        return "Heads up — approaching your plan's limit this period." + act(
            "checkout", "for more headroom"
        )
    if kind == "activation_required":
        if tools is not None and tools.activate_plan:
            return (
                "Heads up — this plan still needs activation. "
                f"Call the `activate_plan` tool with a `planRef`{f', or {visit}' if visit else ''}."
            )
        return "Heads up — this plan still needs activation." + (
            f" {visit} to activate it." if visit else ""
        )
    return "Heads up — your plan is no longer active." + act("account", "to reactivate it")
