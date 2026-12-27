---
paths:
  - "src/lib/tree/**/*.ts"
  - "src/lib/myIob.ts"
---

# Tree definitions (states)

Structure and fields: `myTreeState`, `myTreeObject`, `myTreeArray` in `src/lib/myIob.ts`. Ask `search_adapter_development` about roles and `common` fields ("state roles").

- The key is the field name in the controller data. `id` sets a different state id, `valFromProperty` reads the value from another field.
- Defaults are `read: true` and `write: false`. `role` is derived from type, unit and id (`assignPredefinedRoles`). Check that the result matches the docs, otherwise set `role`. Buttons always need `role: 'button'`, `read: false`, `write: true`.
- `name` is an English text and also the key in `admin/i18n/*.json`. It must exist in all 11 languages, otherwise the adapter warns on start (`findMissingTranslation`).
- Use `conditionToCreateState` for fields that only some devices have. Use `required` only if the state must never be hidden.
- `readVal` converts the value, `writeVal` sends the command: `sendData(...)`, then `checkCommandSuccessful(result, logPrefix, text, id)`. With `id` the state is confirmed on success (`ack: true`), without `id` only when the controller reports the change. Pass `id` if no feedback arrives, e.g. for buttons.
- Except for buttons, `writeVal` returns `true` or `false`. On `false`, also when the adapter itself refuses the command, `main.ts` restores the last confirmed value with `ack: true`. `test/unit/lib/tree/rejectedCommands.test.ts` checks all writable states, add new ones there.
- Important for updates: `getKeys()` defines which fields are compared. If `readVal` or `valFromProperty` reads subfields of an object, add them there by hand (see `client.ts`), otherwise changes are missed.
- Do not rename existing state ids: scripts, history and blacklists of the users depend on them. If it is necessary, agree on it first and announce it in `common.messages`.
- If needed, add new states to the matching `*StatesBlackList` in `io-package.json` (`native`). It lists the states that are hidden by default.
