# AGENTS.md — conformance/

The contract every SDK is judged by, owned by the TypeScript SDK. Case format: README.md.

- Change cases only from a TypeScript change. Never edit a case to make another language pass:
  fix the language, or raise a TypeScript bug.
- Write the input and description, then record:
  `pnpm --filter @solvapay/conformance-typescript record`. It writes `expect` and
  `cases.lock`; never type either. To change an expectation on purpose, edit it by hand so it
  shows in review, then record.
- A new operation (`fn`) needs a mapping in `runners/typescript/src/`.
- Read cases with `node conformance/show.mjs` (`--list`, `--keys <suite>/<case>`,
  `<suite>/<case> [path]`) instead of opening the pretty-printed JSON.
