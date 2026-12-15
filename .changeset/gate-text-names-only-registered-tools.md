---
'@solvapay/server': patch
'@solvapay/mcp-core': patch
'@solvapay/mcp': patch
---

Refusal and nudge text names a recovery tool only when the MCP server registers it. Before, every refusal told the model to call the `account` tool (with a view) or `activate_plan`, so a merchant's own MCP server on `payable({...}).mcp(...)`, which registers neither, sent the model to tools that do not exist. `payable()` takes a new `recoveryTools` option (`{ views, activatePlan }`), and `buildPaywallGate`, `buildGateMessage` and `buildNudgeMessage` take it as a last argument. Without it the text names no tool: it keeps the checkout link, and with no link it says to call the tool again to get one. `createSolvaPayMcpServer` passes the tools it registers (the `account` tool's enabled views and `activate_plan`), so its text is unchanged. The paid- and free-tool descriptions name `account` only when the account view is enabled. If you register the SolvaPay tools yourself (`buildSolvaPayDescriptors` with `buildPayableHandler`, `registerPayableTool` or `registerFreeTool`), pass `recoveryTools: descriptors.recoveryTools` to keep naming them; without it the text names no tool. A tool passed to `registerPayable` or `registerFree` with its own `recoveryTools` keeps that value.
