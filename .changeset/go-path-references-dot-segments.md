---
'@solvapay/go': patch
---

Security: `PathSegment` now refuses a reference with a `.` or `..` piece (split on `/` and `\`) with an `*Error` (`Code: "invalid_argument"`) before sending. A piece also counts when written as `%2e`, with tabs or newlines inside, or followed by `;`, `?` or `#` (`%2e%2e`, `..;`, `..?x`), which an upstream that decodes the path once would read as `..` too. It also percent-encodes the same characters as the TypeScript SDK, including `$&+,:;=@`, which `url.PathEscape` left as they were.
