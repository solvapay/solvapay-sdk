---
'@solvapay/python': patch
---

Security: the API client now refuses a `.` or `..` reference with a `SolvaPayError` (`code="invalid_argument"`) before sending. References were already percent-encoded, but httpx resolves those two values as path steps, so deleting the plan `..` deleted its product instead.
