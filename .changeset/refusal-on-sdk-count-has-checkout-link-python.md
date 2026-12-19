---
'@solvapay/python': patch
---

A refusal on the SDK's own count now carries the checkout link. When the last cached unit is used (or more parallel callers than units shared one check), the limits answer the SDK counted down from allowed the call, and an allowing answer has no checkout link, plans or usage. The refusal asks the API again and is built from the API's refusal: checkout link, plan links and usage. When the API still allows (the last call's usage not yet counted), the call is refused as before, without a link. Each such refusal costs one more limits call, which creates a checkout session; refusals that arrive together share one. If that call fails, the call fails with its error.
