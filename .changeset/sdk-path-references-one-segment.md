---
'@solvapay/server': patch
'@solvapay/agents': patch
---

Security: the API client now percent-encodes every reference it puts into a path, and refuses empty references and any reference with a `.` or `..` piece (split on `/` and `\`) with a `SolvaPayError` (`code: 'invalid_argument'`) before sending. A piece also counts when written as `%2e`, with tabs or newlines inside, or followed by `;`, `?` or `#` (`%2e%2e`, `..;`, `..?x`), which an upstream that decodes the path once would read as `..` too. Some product, plan and payment intent methods inserted the reference unencoded, so a reference from an untrusted source, such as a payment intent ID sent by the browser, could reach a different SolvaPay API endpoint with your secret key.
