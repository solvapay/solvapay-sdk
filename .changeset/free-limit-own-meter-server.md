---
'@solvapay/server': patch
---

A `payable()` with both `freeLimit` and its own `meterName` now records a call its plan allows on that `meterName` when the API names no meter. Before, such calls were recorded on `requests`. The limits check still uses the free meter.

When the plan answers a free-limited check, the units left are now cached once, under the plan's meter. The free-limited tool and any paid tool on that meter count down the same number. Before, each tool kept its own count within the cache window, so together they could allow more calls than the plan had left. The free-limited tool follows that entry for one cache TTL from its own check, then asks the API again.
