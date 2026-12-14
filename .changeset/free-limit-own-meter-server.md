---
'@solvapay/server': patch
---

A `payable()` with both `freeLimit` and its own `meterName` now records a call its plan allows on that `meterName` when the API names no meter. Before, such calls were recorded on `requests`. The limits check still uses the free meter. A free-limited check that the plan answered is no longer cached under the free meter, so a tool on the free allowance and a paid tool on the same plan meter can't each count down the plan's remaining units separately within the cache window.
