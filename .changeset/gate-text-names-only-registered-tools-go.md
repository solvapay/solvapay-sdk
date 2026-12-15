---
'@solvapay/go': patch
---

Refusal and nudge text names a recovery tool only when the MCP server registers it, as in `@solvapay/server`. `BuildPaywallGate`, `BuildGateMessage`, `BuildNudgeMessage` and `FreeToolDescriptionSuffix` take an optional `RecoveryTools` as a last argument (none names no tool; existing calls compile unchanged), and `DecideParams` and `PayableOptions` take a `RecoveryTools` field. Without tools the text keeps the checkout link, and with no link it says to call the tool again to get one. `MCPServer` passes the tools it registers (the `account` tool's enabled views and `activate_plan`), so its text is unchanged. The paid- and free-tool descriptions name `account` only when the account view is enabled.
