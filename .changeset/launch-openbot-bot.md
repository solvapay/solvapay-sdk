---
'solvapay': minor
---

`solvapay launch openbot <merchant> --bot <prov_… or name> --bot-url <AG-UI address> [--bot-title <title>]` adds a merchant's own agent to OpenBot as a private Bot, paid with an agent key for that merchant. The launch connects both merchants and checks both keys before OpenBot starts, then adds the Bot with `Bearer <agent key>` as its header once OpenBot answers. A later launch on the same data changes that Bot instead of adding another. If OpenBot refuses the Bot, the launch says why and OpenBot keeps running. On exit the launch prints the Bot's spend beside the session's.
