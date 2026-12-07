# AGENTS.md — python/

The `solvapay` Python SDK. It must pass the conformance cases in `../conformance`.

- Never edit `../conformance` or `../openapi` from here. If a case looks wrong, raise it.
- Adopt new cases: make them pass (a new `fn` needs a mapping in `conformance_runner/`), then
  `uv run python scripts/pin_conformance.py`. Cases newer than the pin are skipped.
- Generated, never by hand: `src/solvapay/_generated/` (`scripts/generate_client.py`),
  `src/solvapay/mcp/mcp-app.html` (`scripts/sync_widget.py`), the currency and tax tables
  (`scripts/tax_ids.mjs`), `conformance.lock`.
- Checks: `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .`,
  `uv run mypy`.
- Version: `python/package.json` is the source. Bump it with a changeset naming
  `@solvapay/python`; never edit the version in `pyproject.toml`.
