---
'@solvapay/go': patch
---

Security: `PathSegment` now refuses a `.` or `..` reference with an `*Error` (`Code: "invalid_argument"`) before sending. It also percent-encodes the same characters as the TypeScript SDK, including `$&+,:;=@`, which `url.PathEscape` left as they were.
