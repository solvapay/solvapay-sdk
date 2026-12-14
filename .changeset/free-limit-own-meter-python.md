---
'@solvapay/python': patch
---

A free-limited check that the customer's plan answered (its meter is not the free one) is no longer cached under the free meter. A free tool and a paid tool on the same plan meter can no longer each count down the plan's remaining units separately within the cache window. Adopts the conformance cases `free-limit-plan-bills-own-meter` and `free-limit-plan-answer-is-not-cached`.
