---
'@solvapay/go': patch
---

When the plan answers a free-limited check, the units left are now cached once, under the plan's meter. The free-limited tool and any paid tool on that meter count down the same number. Before, each tool kept its own count within the cache window, so together they could allow more calls than the plan had left. The free-limited tool follows that entry for one cache TTL from its own check, then asks the API again. A `Meter` that repeats the free meter in a different case is no longer used as the paid meter. Adopts the conformance cases `free-limit-plan-bills-own-meter`, `free-limit-plan-answer-shares-plan-countdown` and `free-limit-plan-answer-expires-for-the-free-tool`.
