---
'solvapay': minor
---

`solvapay launch openbot <merchant>` runs CopilotKit's OpenBot in Docker with every model call paid by the agent key: the merchant's Anthropic-compatible API and default model from its catalog listing, CopilotKit Intelligence (local or managed) from the environment or the `.env` that `copilotkit local connect` writes, and OpenBot's own two keys made once per Docker volume and kept in `~/.solvapay/openbot/`. Secrets reach Docker by name only. The port is bound to this machine only; `--port`, `--data <volume>` and `--no-browser` change the defaults. Once OpenBot answers, the browser opens signed in. Ctrl-C now stops the agent without ending the launch, so every launch still prints the session's spend.
