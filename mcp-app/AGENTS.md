# AGENTS.md — mcp-app/

Bundles `@solvapay/react`'s MCP views into one `mcp-app.html` widget, copied into each
language's package.

- Change the widget in `packages/react`, not here.
- After a change, refresh the copies: `python3 python/scripts/sync_widget.py` and
  `node go/scripts/sync_widget.mjs`. CI fails on a stale Python copy only.
- The build must stay reproducible: workspace packages resolve from source
  (`vite.config.ts`), never from a `dist/`.
