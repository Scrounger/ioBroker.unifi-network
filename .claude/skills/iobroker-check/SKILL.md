---
name: iobroker-check
description: Checks changes or the whole adapter against the ioBroker requirements, using the docs MCP and the official repository checker. Use before a release, after bigger changes or for questions whether something follows the ioBroker rules.
---

# Check against the ioBroker requirements

1. **Define the scope.** Without further information: the changes compared to `main`, including uncommitted files. If there are none, the whole adapter.
2. **Local checks:** `npm run check` and `npm run lint` in parallel, then `npm run test:ts`, then `npm run test:package`.
3. **Repository checker**, read-only, needs network access:

   ```bash
   npx --yes @iobroker/repochecker https://github.com/Scrounger/ioBroker.unifi-network --local
   ```

   Relevant are entries with `[E...]`, `[W...]` and `[S...]` in the summary. Known and irrelevant: `W3050`/`W3052` (CI log not available without a token) and `S5005` for files in `coverage/`.
4. **Compare with the docs.** Ask `search_adapter_development` for every affected area instead of judging from memory:
   - Objects and states: role, type, `read`/`write`, hierarchy, `ack`
   - Lifecycle: timers, `onUnload`, compact mode
   - `io-package.json`: required fields, `supportedMessages`, dependencies
   - jsonConfig: elements, size attributes, translations
   - CI and release: current actions and Node.js versions
5. **Report:** for each finding the file and line, what the docs require (with source file), the impact and a suggestion. Separate violations from mere recommendations. Do not change anything unasked.
