---
name: new-event
description: Handles a WebSocket event of the UniFi controller that is unknown or not evaluated yet. Use for log messages "not implemented event" or "not implemented!", for fixtures in the folder events/unknown or for a GitHub issue about a missing event.
---

# New WebSocket event

First tell the two cases apart:

- **Event key** (`meta.message` is `events`, field `key` such as `EVT_AP_Connected`): path A.
- **Message type** (`meta.message` itself is new, e.g. `ping-test:update`): path B.

Work from real data: log excerpt, issue or fixture. If there is none, ask the user for a recording (`npm run record:all`, accesses the controller). Anonymize data from issues before using it in tests.

Then decide whether the event should change a state or only has to be known. Ask if in doubt.

## Path A: event key

1. Add the key to `WebSocketEvent` (`src/lib/myTypes.ts`), in a matching or a new group. It is then known and only logged with `debug`. If that is enough, continue with step 5. If it belongs to a group that is already evaluated, skip steps 2 to 4.
2. Add a handler in `src/lib/eventHandler.ts`, following the existing ones: check `mac`, check the config switch, `setState...IfExists`, `logHandlerError`.
3. Add a branch in `onNetworkEvent` (`src/main.ts`).
4. Add the group to `HANDLED_EVENT_KEYS` (`tools/eventScenarios.ts`) and to `EVENT_ROUTES` (`test/unit/main.events.test.ts`).
5. Tests in `test/unit/lib/eventHandler.test.ts` if there is a new handler.

## Path B: message type

1. Not needed: add it to `ignoredWebSocketMessages` (`src/lib/myTypes.ts`) with a short comment.
2. Needed: entry in `WebSocketEventMessages`, branch in `onNetworkMessage` (`src/main.ts`) and processing in an `update*` or `onNetwork*` method. Mind the order: `startsWith` branches further up may already catch the type.
3. Extend `expectedRoute` and, for a new method, `ROUTE_METHODS` in `test/unit/main.onNetworkMessage.test.ts`.

## Finish

`npm run check`, `npm run lint`, `npm run test:ts`, changelog line in `README.md`. If new states are created, follow the skill `new-state`.
