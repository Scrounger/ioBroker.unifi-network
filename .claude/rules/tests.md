---
paths:
  - "test/**"
  - "tools/**"
---

# Tests and tools

Mocha, chai (`expect`). Use the existing helpers instead of building new stubs:

| Helper | Purpose |
| --- | --- |
| `tools/treeTestHelpers.ts` | `createTreeContext`, `getDefinition` for tree definitions |
| `tools/offlineAdapterStub.ts` | adapter stub with config and cache |
| `tools/mainTestHelpers.ts` | `createMainInstance` for `src/main.ts` |
| `tools/eventCapture.ts`, `tools/fixtureVersions.ts` | load recorded events and fixtures |
| `tools/eventScenarios.ts` | known and evaluated event keys |

- `createMainInstance` uses `Object.create`, so field initializers do not run. Add new class fields there with a default value.
- `@iobroker/adapter-core` is replaced by `test/stubs/adapter-core.cjs`. This only applies with `test/mocharc.custom.json`.
- Fixtures are stored locally in `test/fixtures/local/<version>/{api,events}/`. The newest version is used. If something is missing there, the tests fall back to older versions and warn at the end of the run. Names in the fixtures are anonymized.
- Event fixtures: for `message === 'events'`, `samples[0].data` is a single item. Pass it to `onNetworkMessage` as `[data]`.
- Do not import modules with a query string (`./x.js?case=1`), c8 loses coverage. Export a reset instead (`reset...ForTests`).
- Live tests: many logins in a row cause HTTP 429. Use `getSharedLogin()` instead of a new login per file.
- Lint: arrow functions need explicit return types, `async` without `await` is an error.
