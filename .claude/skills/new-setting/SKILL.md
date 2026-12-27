---
name: new-setting
description: Adds, changes or removes a setting of the adapter configuration. Use for new options, switches, intervals or lists in the admin UI (jsonConfig).
---

# Add or change a setting

1. **Ask the docs:** look up the matching jsonConfig element and its attributes with `search_adapter_development`.
2. **`io-package.json`:** default in `native`. It must keep the current behaviour, so nothing changes for existing users. Secrets also go into `encryptedNative` and `protectedNative`, with an empty default.
3. **`src/lib/adapter-config.d.ts`:** add the type.
4. **`admin/<tab>.jsonConfig.json`:** input field with size attributes, `min`/`max` for numbers and `hidden` with the switch of its own tab.
5. **Code:** use the value through `this.config`. Numbers that control a timer also need the range check in `onReady`, with the same limits as in the UI.
6. **Texts:** add them to `admin/i18n/en.json`, run `npm run translate`, check the other languages.
7. **Tests:** add the default to the test stubs if they need the setting (`tools/offlineAdapterStub.ts`, `tools/mainTestHelpers.ts`). Test the behaviour.
8. Extend README and changelog, then `npm run check`, `npm run lint`, `npm run test:ts`, `npm run test:package`.

Renaming or removing a setting loses the value the users saved. Agree on it first and suggest a migration in `src/lib/migration.ts`.
