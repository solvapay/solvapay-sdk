---
'@solvapay/python': patch
---

Security: the API client now refuses a reference with a `.` or `..` piece (split on `/` and `\`) with a `SolvaPayError` (`code="invalid_argument"`) before sending. References were already percent-encoded, but httpx resolves `.` and `..` as path steps, so deleting the plan `..` deleted its product instead, and a proxy that decodes `%2F` would read the pieces of `../x` the same way.
