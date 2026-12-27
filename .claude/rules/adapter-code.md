---
paths:
  - "src/main.ts"
  - "src/lib/*.ts"
  - "src/lib/api/**/*.ts"
---

# Adapter code

Ask `search_adapter_development` before changing the lifecycle, objects, states or messages.

## ioBroker

- Create timers only with `this.setTimeout` or `adapter.setTimeout`, type the field as `ioBroker.Timeout | undefined` and clear it in `onUnload`. To stop, use `this.stop?.()` or `this.terminate()`, never `process.exit()` (the adapter also runs in compact mode).
- `onUnload` calls `callback()` in every case and closes everything that `onReady` opened.
- Write values from the controller with `ack: true`, if possible only on change (`setStateChangedAsync`). `ack: false` is a command from the user.
- Deprecated according to `node_modules/@iobroker/types`: `setObjectAsync`, `extendObjectAsync`, `setStateAsync`, `createState`, `createChannel`, `createDevice`. Use `setObject`, `extendObject`, `setState` without a callback instead. `setObject` overwrites user settings, use `extendObject` for existing objects.
- Create devices, channels and states through `myIob`, not directly.

## Controller data

- On start the data is V2 (`getWlanConfig_V2`, `getLanConfig_V2`), events use the V1 format. `updateWlanConfig` and `updateLanConfig` merge V2 (`configuration`, `details`, `statistics`) into V1. Check new fields in both formats.
- Cache keys: devices and clients by MAC, VPN clients by IP (with `_` instead of `.` in the state id), WLAN, LAN and firewall by `_id`. `cache.isOnline` uses MAC or IP.
- LAN and WLAN ids are UUIDs since Network 11.x. Do not assume an id format.
- Fields can be missing depending on the controller version: make them optional in the types and guard them in the code.
- Real-time data is throttled by `realTimeApiDebounceTime`. `last_seen` is in seconds, `dayjs().valueOf()` in milliseconds.
- Check that the object exists before writing (`setStateIfExists`, `setStateChangedIfExists` in `eventHandler.ts`): the user can hide states.

## Style

- Every method has `const logPrefix = '[methodName]:'` and catches errors with `log.error`, including `logPrefix`, the error and `error.stack`. A faulty record must not stop the adapter.
- `info` only for important events, details with `debug`, cyclic data with `silly`. Never log credentials, cookies or tokens.
- Relative imports end with `.js`.
- New command in `onMessage`: also extend `COMMANDS` and `HELP` in `help.ts` and the README. `help.test.ts` checks the code against the list, lines in `HELP` have at most 120 characters.
