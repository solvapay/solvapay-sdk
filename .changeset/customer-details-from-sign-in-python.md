---
'@solvapay/python': patch
---

Customers created for a signed-in user get details SolvaPay accepts. With no email, the made-up address is now `user-<first 32 hex characters of sha256(user id)>@auto-created.local`: the same for every call, and valid for ids with `|` such as Auth0's `auth0|…`, which SolvaPay refused before. Because it no longer changes with the clock, the API's unique email index also covers two first calls at once for a new user with no email. A name SolvaPay would refuse (an email address, an underscore, `!` and similar) is left out with a warning, and the customer is created without a name. On an email conflict, a customer with the email sent and no user id is linked to the user; one linked to another user is refused with `customer_conflict`. Applies to `Paywall.ensure_customer` and the web routes.
