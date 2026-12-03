---
'@solvapay/agents': minor
---

`AgentCall` takes `onWaiting` and `firstWaitSeconds`. `onWaiting` is called once, with the call and approval references, SolvaPay's sentence and when the approval lapses, the first time SolvaPay answers that the call waits for its owner: a merchant that streams can tell its caller then, for example with a link to the approval. `firstWaitSeconds` shortens only the first authorize, so a wait is known within seconds instead of when a 55-second authorize ends. A short first wait also shortens SolvaPay's own waits within it, such as for the owner confirming their card at the merchant. `Held` is exported.
