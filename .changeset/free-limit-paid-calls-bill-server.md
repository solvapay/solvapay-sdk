---
'@solvapay/server': patch
---

A call on a tool with a free limit is recorded as free only when the free allowance allowed it. Once the allowance is spent, the API checks the customer's plan, and a call that plan allows is now recorded as paid usage on the plan's meter (usageClass included or overage), so it counts against the plan's limits and billing. Before, every call on a free-limited tool carried the free meter, which billing leaves out of paid usage.
