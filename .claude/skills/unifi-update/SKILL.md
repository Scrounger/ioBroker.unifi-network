---
name: unifi-update
description: Adapts the adapter to a new version of the UniFi Network application. Use when the controller was updated, when data is missing after an update or when types and fixtures should be checked for a new version (e.g. 11.x, 12.x).
---

# Adapting to a new UniFi Network version

1. **Record fixtures.** This accesses the real controller, so ask the user first:
   - `npm run record:api` (read-only, `-- --dry-run` shows the files in advance)
   - `npm run record:all` runs interactively for several minutes, it is best started by the user.
   Check the existing recordings in `test/fixtures/local/<version>/` first.
2. **Compare the structure.** For every file in `api/` and `events/` compare the old and the new version by field names and types, not by values (values are anonymized). Write a short script in the scratchpad for this. Result as a list: new, removed, type changed. Fields missing in only one recording can also be caused by different devices.
3. **Check the impact.** Find out where removed and changed fields are used: `src/lib/tree/`, `src/main.ts`, `src/lib/eventHandler.ts`. Pay special attention to changed ids, they create new objects for the user.
4. **Adapt the types** in `src/lib/api/network-types-*.ts`. Keep supporting older controllers: make fields optional or widen types, do not replace them.
5. **Unknown events** from `events/unknown/`: use the skill `new-event`.
6. **New fields:** only list them and suggest them to the user as possible states, do not implement them unasked.
7. If users have to act themselves (e.g. delete old objects), suggest an entry in `common.messages`. Check the format with `search_adapter_development`. Example: the entry for 1.7.0.
8. `npm run check`, `npm run lint`, `npm run test:ts`, changelog line in `README.md`. Look for warnings about fixtures of older versions at the end of the test run.
