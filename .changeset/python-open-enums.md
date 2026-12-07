---
'@solvapay/python': patch
---

The generated models read an enum value this SDK version does not list yet, such as a new payment option type or webhook event, as a plain string instead of failing to parse the whole answer. An enum field is typed `Literal[...] | str`, so editors still offer the listed values. Two kinds of enum stay strict. The agent answers (key verification, authorize, complete, usage report) stay strict, because TypeScript refuses a value they do not list. Enums on union members stay strict too, because they tell the members apart.
