---
'@solvapay/python': patch
---

The generated models read an enum value this SDK version does not list yet, such as a new payment option type or webhook event, as a plain string instead of failing to parse the whole answer. An enum field is typed `Literal[...] | str`, so editors still offer the listed values. A one-value enum on a union member stays strict, because it tells the members apart. The agent calls and agent key checks still refuse an unknown `source`, `reason` or `environment`, now in their own code, as the conformance cases require.
