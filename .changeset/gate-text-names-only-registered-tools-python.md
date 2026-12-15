---
'@solvapay/python': patch
---

Refusal and nudge text names a recovery tool only when the MCP server registers it, as in `@solvapay/server`. `RecoveryTools(views, activate_plan)` is exported from `solvapay.paywall`. `build_paywall_gate`, `build_gate_message` and `build_nudge_message` take it as an optional last argument, and `Paywall.decide`, `SolvaPay.gate`, `SolvaPay.payable`, `register_payable_tool` and `register_free_tool` take `recovery_tools=`. Without it the text names no tool: it keeps the checkout link, and with no link it says to call the tool again to get one. The SolvaPay MCP server passes the tools it registers (the `account` tool's enabled views and `activate_plan`), so its text is unchanged. The paid- and free-tool descriptions name `account` only when the account view is enabled.
