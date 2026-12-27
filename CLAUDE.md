# Project instructions: iobroker.unifi-network

ioBroker adapter for UniFi Network. Mirrors devices, clients, WLANs, LANs and firewall groups of the controller (UniFi OS) as states and controls it through state writes. Real-time data arrives via WebSocket. Node.js >= 22.19, TypeScript in ESM mode.

## ioBroker docs first (MCP `iobroker-docs`)

ioBroker changes faster than training data. Before every change that touches ioBroker behaviour, ask the MCP server (`https://rag.iobroker.net/mcp`) instead of working from memory:

- `search_adapter_development`: adapter API, templates, objects, states and roles, `io-package.json`, jsonConfig, translations, tests, CI, release, rules of the repository checker.
- `search_iobroker_docs`: behaviour from the user's point of view (admin, scripts, VIS, error messages).

Ask in English and name the source file in the answer. If the docs contradict your memory, the docs win. If existing code deviates from the docs, report it, do not rebuild it unasked. If the server is not available, say so and look into `node_modules/@iobroker/types` and `node_modules/@iobroker/adapter-core`.

If you verified something that the docs miss or get wrong, suggest a contribution to the user. Call `propose_knowledge` only after the user agreed, because it publishes the content. If the tool is not available, offer a pull request to https://github.com/ioBroker/ai-knowledge instead.

## Rules

- Reply to the user briefly and in German. Everything in the repository is in English: code, comments, log messages, README, commit messages, rules and skills. Exception: test titles are in German.
- Make only the changes the task needs. Keep the indentation of each file (tabs and spaces are mixed).
- Do not present assumptions as facts. Ask if something is unclear.
- Do not weaken checks (`eslint-disable`, `@ts-ignore`, skipped tests), fix the cause.
- No commits and no pushes without a request. Commit style: Conventional Commits with scope, e.g. `fix(api): ...`.
- No release (`npm run release`, `./myrelease.sh`) without an explicit request. The release script maintains `version` and `common.news`.
- No dependency changes without a request, Dependabot handles updates.
- Do not delete objects in the running ioBroker instance, the user does that. Deletion in the adapter code (blacklist, disabled areas) is intended.
- Never print credentials from `.env`. Do not commit `.env` or `test/fixtures/local/`. Share controller data only anonymized (`tools/anonymizeFixtures.ts`).

## Commands

| Purpose | Command |
| --- | --- |
| Type check (src, test, tools) | `npm run check` |
| Lint (required by CI) | `npm run lint` |
| Offline tests | `npm run test:ts` |
| Single test file | `node tools/withMyIobCopy.mjs npx mocha --config test/mocharc.custom.json <file> --exit` |
| Package tests | `npm run test:package` |
| Build | `npm run build` |
| Build locally and restart the adapter | `./mybuild.sh` (`-a` also translates and uploads) |

- A code change is finished only when `check`, `lint` and the affected tests pass. The tests themselves do not check types.
- `test:live`, `test:all`, `test:coverage` and `record:*` access the real controller. Run them only after asking the user. `record:events -- --destructive` deletes data on the controller.
- CI tests Node 22, 24 and 26 on Linux, Windows and macOS: write platform-independent code.
- Before every commit, check that the changelog in `README.md` lists all user-visible changes of the commit under `### **WORK IN PROGRESS**`, and include the README change in the same commit. If the heading is missing (after a release), add it from the placeholder in the comment there. Leave out internal changes (docs, tests, tooling, refactoring).
- Changelog format: `- (<author>) <change>`. `<author>` is the GitHub nickname (login, without `@`) of the person who made the change, not the real name, e.g. `krobipd`. For merged pull requests take the login of the PR author, for own changes `git config user.name` if it is the GitHub nickname. Do not copy it from older entries. Ask if the nickname is unclear. Do not change the names in existing entries.

## Architecture

- `src/main.ts`: adapter class. Connection and alive check, one `update*` method per area, routing of WebSocket messages, `onStateChange`, `onMessage`.
- `src/lib/api/network-api.ts`: login, HTTP requests and WebSocket. `network-types-*.ts`: types of the controller data.
- `src/lib/tree/*.ts`: declarative definition of all states. `src/lib/myIob.ts` creates the objects from it and writes the values.
- `src/lib/eventHandler.ts`: single events. `src/lib/messageHandler.ts`: selection lists for the admin UI. `src/lib/help.ts`: answer to `help`.
- `admin/`: one jsonConfig per tab and the translations. `test/unit/` mirrors `src/`, test helpers and recorders are in `tools/`.
- `build/` is generated but tracked in git: never edit it by hand, run `npm run build`.

Data flow: on start all areas are loaded via HTTP and the objects are created (`isAdapterStart`). After that the WebSocket delivers changes, which are compared with `this.cache` and written only if they differ. Writes with `ack: false` go through `onStateChange` to the `writeVal` function of the tree definition.

Details are in `.claude/rules/` and load with matching files. Recurring workflows are skills in `.claude/skills/`.

## myIob.ts is a symlink

Locally, `src/lib/myIob.ts` points to `../shared/myIob.ts` (next to the repository). Several adapters use this file.

- Changes affect all these adapters. Point that out first and edit the file in `../shared/`.
- Never replace the symlink with a copy. Git holds a regular file with `skip-worktree`, so `git status` does not show changes to it.
- The local pre-commit hook writes the content into the index. Do not bypass it with `--no-verify`.
- Run tests through `tools/withMyIobCopy.mjs`. The script temporarily swaps the symlink for a copy, so never start two runs in parallel. After an aborted run, check that the symlink is back.
