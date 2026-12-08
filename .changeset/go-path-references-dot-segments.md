---
'@solvapay/go': patch
---

Security: `PathSegment` now refuses a reference with a `.` or `..` piece (split on `/` and `\`) with an `*Error` (`Code: "invalid_argument"`) before sending. It also percent-encodes the same characters as the TypeScript SDK, including `$&+,:;=@`, which `url.PathEscape` left as they were.
