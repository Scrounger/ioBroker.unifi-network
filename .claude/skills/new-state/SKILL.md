---
name: new-state
description: Adds a new state (German "Datenpunkt") to the adapter, read-only or writable. Use when another field of a device, client, WLAN, LAN, firewall group or the system information should appear as a state or become controllable.
---

# New state

1. **Check the data.** Search the field in the fixtures (`test/fixtures/local/<newest version>/api` and `events`). Clarify: type, unit, is it missing on some devices, does it also arrive via WebSocket? If it is nowhere to be found, ask the user instead of guessing field names.
2. **Check the ioBroker rules.** Look up the matching role with its type and `read`/`write` with `search_adapter_development`.
3. **Extend the type** in `src/lib/api/network-types-*.ts`, optional if the field is not always delivered.
4. **Extend the tree definition** in `src/lib/tree/`. Use a similar definition in the same file as a template.
   - Writable: endpoint, method and payload must be proven (existing command, information from the user). Do not try out the command on the real controller.
   - If the definition reads subfields of an object: extend `getKeys()`.
5. **Clarify the default visibility.** If the state should be hidden by default, add it to the matching `*StatesBlackList` in `io-package.json`. Ask if in doubt.
6. **Translate the name:** add it to `admin/i18n/en.json`, run `npm run translate`, check the other languages.
7. **Add a test** in `test/unit/lib/tree/`: condition, conversion and, for writes, the request that was sent (`ctx.sent`).
8. For controllable states extend `HELP` in `src/lib/help.ts`, for risky commands also the section about asking the user for confirmation.
9. Changelog line in `README.md`, then `npm run check`, `npm run lint`, `npm run test:ts`.
