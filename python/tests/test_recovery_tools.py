"""Refusal, nudge and description text names a recovery tool only when the
MCP server registers it. A merchant's own server has none of them."""

from __future__ import annotations

import re

import pytest

from solvapay.mcp.tools import PAID_TOOL_HINT, free_tool_description_suffix, paid_tool_hint
from solvapay.paywall import RecoveryTools, build_gate_message, build_nudge_message
from solvapay.paywall.decide import FreeLimit

URL = "https://example.test/checkout"
NAMES_A_TOOL = re.compile(r"`account`|activate_plan|view:")
STATES = [
    "limit_reached",
    "activation_required",
    "topup_required",
    "upgrade_required",
    "reactivation_required",
]


@pytest.mark.parametrize("kind", STATES)
def test_no_tools_names_none_and_keeps_the_link(kind: str) -> None:
    message = build_gate_message(kind, {"checkoutUrl": URL})  # type: ignore[arg-type]
    assert not NAMES_A_TOOL.search(message)
    assert f"({URL})" in message


@pytest.mark.parametrize("kind", STATES)
def test_no_tools_and_no_link_says_there_is_none(kind: str) -> None:
    message = build_gate_message(kind, {})  # type: ignore[arg-type]
    assert not NAMES_A_TOOL.search(message)
    assert "No checkout link came with this refusal." in message


def test_names_only_the_views_the_server_has() -> None:
    message = build_gate_message(
        "reactivation_required", {"checkoutUrl": URL}, RecoveryTools(views=("account",))
    )
    assert message == (
        "Your previous plan is no longer active. Call the `account` tool with view: 'account' "
        f"to reactivate it. Or [Open checkout]({URL}) to pick a new plan (expires in 15 minutes)."
    )


def test_activation_nudge_without_tools() -> None:
    assert build_nudge_message("activation_required", None) == (
        "Heads up — this plan still needs activation."
    )


def test_description_hints_follow_the_account_view() -> None:
    limit = FreeLimit(meter="free-search", cap=3, scope="lifetime")
    with_account = RecoveryTools(views=("checkout", "account", "topup"), activate_plan=True)
    assert paid_tool_hint(None) == "Paid tool."
    assert paid_tool_hint(with_account) == PAID_TOOL_HINT
    assert "account" not in free_tool_description_suffix(limit)
    assert free_tool_description_suffix(limit, None, with_account).endswith(
        "Call `account` for remaining usage."
    )


def test_server_built_directly_names_no_tool() -> None:
    from mcp.server.mcpserver import MCPServer

    from solvapay.mcp.auth import SolvaPayTokenVerifier
    from solvapay.mcp.server import SolvaPayMcpServer
    from solvapay.solvapay import create_solvapay

    server = SolvaPayMcpServer(
        server=MCPServer(name="t"),
        solvapay=create_solvapay(api_key="sk_test", product_ref="prd_1"),
        product_ref="prd_1",
        mcp_path="/mcp",
        public_base_url="https://mcp.example.test",
        resource_uri="ui://t/app.html",
        token_verifier=SolvaPayTokenVerifier(api_base_url="https://api.example.test"),
    )
    assert server.recovery_tools is None
