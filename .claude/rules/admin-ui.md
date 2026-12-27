---
paths:
  - "admin/**"
  - "io-package.json"
  - "src/lib/adapter-config.d.ts"
---

# Admin UI and io-package.json

Ask `search_adapter_development` before changes: the repository checker also validates jsonConfig elements, size attributes and `io-package.json` fields.

- Every setting exists in three places: `native` in `io-package.json`, `src/lib/adapter-config.d.ts` and `admin/<tab>.jsonConfig.json`. `test/unit/adapter-config.test.ts` checks this.
- Tabs are included with `#include` in `admin/jsonConfig.json`.
- Always set `xs: 12`, sizes never grow towards larger displays (`xs` >= `sm` >= `md` >= `lg` >= `xl`).
- `hidden` must use the switch of its own tab. Watch out when copying between tabs, `test/unit/adapter-config.test.ts` checks it for devices, LAN, WLAN and firewall.
- Selection lists (`autocompleteSendTo`) ask the running instance: they need a command in `onMessage` and `messageHandler.ts`. The result stays in memory until the restart.
- Add secrets to `encryptedNative` and `protectedNative` and leave the default empty.
- Texts are English and also the i18n keys. Add new texts to `admin/i18n/en.json`, run `npm run translate` and check the other 10 languages for leftover English. Do not format these files with Prettier.
- Use `common.messages` only for changes where the user has to act.
