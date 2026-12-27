/**
 * Shared part of the event recorders `record:events` (recordEventFixtures.ts) and `record:all` (recordAllEvents.ts).
 * Development tool only, not part of the adapter.
 *
 * - `EventCollector` turns the WebSocket messages of one session into fixture documents. `selection` decides what is kept:
 *   `handled` keeps only the event keys the adapter evaluates plus the manual and cyclic messages, `all` keeps every message.
 * - Layout: `test/fixtures/local/<version>/events/{handled,ignored,unknown}/`. File names are `event-<KEY>` for event keys
 *   and `message-<name>` for all other messages. The folder is the category of `categoryOf()`.
 * - Cyclic messages (device, client, user, ...) keep up to `ENTITY_LIMIT` distinct entities. All other messages keep their first message.
 * - `writeEventFiles()` anonymizes all documents in one call, checks for leaks and writes them. `loadEventFixtures()` reads them back.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ignoredWebSocketMessages, WebSocketEventMessages } from '../src/lib/myTypes.js';
import { anonymize, findLeaks, removeSecretEntries } from './anonymizeFixtures.js';
import {
    ENTITY_LIMIT,
    entityId,
    HANDLED_EVENT_KEYS,
    handledEventItems,
    isCyclicMessage,
    isKnownMessage,
    isManualMessage,
    isRecord,
    KNOWN_EVENT_KEYS,
    toFileName,
    type WsItem,
    type WsMessage,
} from './eventScenarios.js';
import { FIXTURE_ROOT, fixtureDir, listFixtureVersions, recordFixtureFallback } from './fixtureVersions.js';

/**
 * Group of a fixture. Also the sub directory name.
 * - handled: the adapter evaluates the event key or message
 * - ignored: the adapter knows it, but only logs it or drops it
 * - unknown: the adapter does not know it and logs `not implemented`
 */
export type Category = 'handled' | 'ignored' | 'unknown';

/** `handled` keeps the events the adapter evaluates and the manual and cyclic messages, `all` keeps every message. */
export type Selection = 'handled' | 'all';

/** Sub directory of the events fixtures per category. */
export const EVENT_DIRS: Record<Category, string> = { handled: 'handled', ignored: 'ignored', unknown: 'unknown' };

/** One recorded message part, stored as received. */
export interface EventSample {
    meta: WsMessage['meta'];
    data: unknown;
}

/** One fixture file, ready to be written. `name` is the file name without `.json`. */
export interface EventFile {
    category: Category;
    name: string;
    seenMessages: number;
    document: Record<string, unknown>;
}

/** One fixture file read from disk. `file` is relative to the events directory, e.g. `handled/event-X.json`. */
export interface LoadedEventFixture {
    file: string;
    content: string;
    document: Record<string, unknown>;
}

/** Options for `writeEventFiles()`. */
export interface WriteOptions {
    /** Lists the files that would be written, writes nothing. */
    dryRun: boolean;
    /** Keeps existing files, only writes files that do not exist yet. */
    missing: boolean;
    /** Writes the data unchanged: no anonymization, no removal of secret entries, no leak check. */
    noAnonymize: boolean;
}

/** Collected data of one fixture file. */
interface CollectedRecord {
    category: Category;
    /** `events` for event keys, the message name otherwise. */
    message: string;
    /** Event key, only for items of `events` messages. */
    key: string | undefined;
    /** True for cyclic messages, they keep entities instead of a single sample. */
    cyclic: boolean;
    /** Number of messages or items that belong to this file, including those not kept. */
    seenMessages: number;
    /** Identifiers of the entities already kept, cyclic messages only. */
    entities: Set<string>;
    samples: EventSample[];
}

/**
 * Returns the category of an event key or message name.
 * - handled: an event key in `HANDLED_EVENT_KEYS`, or a message the adapter dispatches
 * - ignored: an event key the adapter knows but does not evaluate, or a message in `ignoredWebSocketMessages`
 * - unknown: everything else
 *
 * @param message `meta.message` of the message, `events` for event keys
 * @param key event key, only for items of `events` messages
 */
export function categoryOf(message: string, key?: string): Category {
    if (key !== undefined) {
        if (HANDLED_EVENT_KEYS.includes(key)) {
            return 'handled';
        }
        return KNOWN_EVENT_KEYS.includes(key) ? 'ignored' : 'unknown';
    }
    if (ignoredWebSocketMessages.includes(message)) {
        return 'ignored';
    }
    return isKnownMessage(message) ? 'handled' : 'unknown';
}

/**
 * Returns the file name (without `.json`) of an event key or message name.
 *
 * @param message `meta.message` of the message
 * @param key event key, only for items of `events` messages
 */
export function fixtureNameOf(message: string, key?: string): string {
    return key !== undefined ? `event-${toFileName(key)}` : `message-${toFileName(message)}`;
}

/**
 * Collects the messages of one session as fixture documents, one per event key or message name.
 */
export class EventCollector {
    private readonly records = new Map<string, CollectedRecord>();

    /**
     * @param selection what is kept, see `Selection`
     * @param log receives one line per new fixture, e.g. for the progress output
     */
    constructor(
        private readonly selection: Selection,
        private readonly log: (line: string) => void = (): void => undefined,
    ) { }

    /**
     * Sorts one WebSocket message into its fixture documents.
     *
     * @param message WebSocket message
     */
    handle(message: WsMessage): void {
        const name = message.meta.message;

        if (name === WebSocketEventMessages.events) {
            for (const item of this.eventItems(message)) {
                const key = String(item.key);
                const record = this.recordFor(fixtureNameOf('events', key), 'events', key, false);
                this.keepFirst(record, { meta: message.meta, data: item });
            }
        } else if (isCyclicMessage(name)) {
            this.keepCyclic(message);
        } else if (this.selection === 'all' || isManualMessage(message)) {
            const record = this.recordFor(fixtureNameOf(name), name, undefined, false);
            this.keepFirst(record, { meta: message.meta, data: message.data });
        }
    }

    /**
     * Returns the number of distinct entities kept for a cyclic message name.
     *
     * @param message `meta.message` of the cyclic message
     */
    entityCount(message: string): number {
        return this.records.get(fixtureNameOf(message))?.entities.size ?? 0;
    }

    /**
     * Returns the fixture documents, sorted by file name. Files without any sample are left out.
     *
     * @param recordedAt ISO timestamp written into every document
     */
    files(recordedAt: string): EventFile[] {
        return [...this.records.entries()]
            .filter(([, record]: [string, CollectedRecord]): boolean => record.samples.length > 0)
            .sort(([a]: [string, CollectedRecord], [b]: [string, CollectedRecord]): number => a.localeCompare(b))
            .map(([name, record]: [string, CollectedRecord]): EventFile => ({
                category: record.category,
                name,
                seenMessages: record.seenMessages,
                document: {
                    category: record.category,
                    message: record.message,
                    ...(record.key !== undefined ? { key: record.key } : {}),
                    recordedAt,
                    ...(record.cyclic ? { entityLimit: ENTITY_LIMIT } : {}),
                    seenMessages: record.seenMessages,
                    samples: record.samples,
                },
            }));
    }

    /**
     * Returns the items of an `events` message that are kept by the selection. Items without a string key are skipped.
     *
     * @param message `events` message
     */
    private eventItems(message: WsMessage): WsItem[] {
        if (this.selection === 'handled') {
            return handledEventItems(message);
        }
        const items: WsItem[] = Array.isArray(message.data) ? message.data.filter(isRecord) : [];
        return items.filter((item: WsItem): boolean => typeof item.key === 'string');
    }

    /**
     * Keeps new entities of a cyclic message until the entity limit is reached. Non-array data is kept as single sample.
     *
     * @param message cyclic WebSocket message
     */
    private keepCyclic(message: WsMessage): void {
        const name = message.meta.message;
        const record = this.recordFor(fixtureNameOf(name), name, undefined, true);
        if (!Array.isArray(message.data)) {
            this.keepFirst(record, { meta: message.meta, data: message.data });
            return;
        }

        const fresh: unknown[] = [];
        for (const item of message.data) {
            if (record.entities.size >= ENTITY_LIMIT) {
                break;
            }
            const id = entityId(item);
            if (!record.entities.has(id)) {
                record.entities.add(id);
                fresh.push(item);
            }
        }

        if (fresh.length > 0) {
            record.samples.push({ meta: message.meta, data: fresh });
        }
    }

    /**
     * Keeps the sample only if the record has none yet.
     *
     * @param record target record
     * @param sample sample to keep
     */
    private keepFirst(record: CollectedRecord, sample: EventSample): void {
        if (record.samples.length === 0) {
            record.samples.push(sample);
        }
    }

    /**
     * Returns the record of a fixture file, creates it on first use and counts the message.
     *
     * @param name file name without `.json`
     * @param message `meta.message` of the message
     * @param key event key, only for items of `events` messages
     * @param cyclic true for cyclic messages
     */
    private recordFor(name: string, message: string, key: string | undefined, cyclic: boolean): CollectedRecord {
        let record = this.records.get(name);
        if (!record) {
            record = { category: categoryOf(message, key), message, key, cyclic, seenMessages: 0, entities: new Set<string>(), samples: [] };
            this.records.set(name, record);
            this.log(`  new ${record.category}: ${key ?? message}`);
        }
        record.seenMessages += 1;
        return record;
    }
}

/**
 * Anonymizes the documents in one call, checks them for leaks and returns them as JSON text.
 *
 * @param documents documents to serialize
 * @param secrets host, user and password of the controller
 * @param noAnonymize keeps the data unchanged: no anonymization, no removal of secret entries, no leak check
 * @returns the file contents in the order of `documents`, or `undefined` if a leak was found
 */
export function serializeDocuments(documents: Record<string, unknown>[], secrets: string[], noAnonymize: boolean): string[] | undefined {
    if (noAnonymize) {
        console.warn('Warning: without anonymization, the data is stored unchanged.');
    }
    const prepared = noAnonymize ? documents : anonymize(removeSecretEntries(documents), secrets);
    const contents = prepared.map((document: Record<string, unknown>): string => `${JSON.stringify({ ...document, anonymized: !noAnonymize }, null, 2)}\n`);

    const leaks = noAnonymize ? [] : [...new Set(contents.flatMap((content: string): string[] => findLeaks(content, secrets)))];
    if (leaks.length > 0) {
        console.error(`Aborted, non-anonymized data found (${leaks.length} matches). Nothing was written.`);
        return undefined;
    }
    return contents;
}

/**
 * Anonymizes the documents in one call, checks them for leaks and writes them to `<eventsDir>/<category>/<name>.json`.
 * Nothing is written if a leak is found.
 *
 * @param eventsDir events directory of the controller version
 * @param files documents to write
 * @param secrets host, user and password of the controller
 * @param options write options
 * @returns false if a leak was found, true otherwise
 */
export function writeEventFiles(eventsDir: string, files: EventFile[], secrets: string[], options: WriteOptions): boolean {
    const contents = serializeDocuments(files.map((file: EventFile): Record<string, unknown> => file.document), secrets, options.noAnonymize);
    if (!contents) {
        return false;
    }

    const entries = files.map((file: EventFile, index: number) => ({
        file,
        target: path.join(eventsDir, EVENT_DIRS[file.category], `${file.name}.json`),
        content: contents[index],
    }));

    const toWrite = options.missing ? entries.filter((entry) => !existsSync(entry.target)) : entries;
    const kept = entries.length - toWrite.length;

    if (options.dryRun) {
        console.log(`\nDry run, nothing written. ${toWrite.length} file(s) would be written:`);
    } else {
        for (const entry of toWrite) {
            mkdirSync(path.dirname(entry.target), { recursive: true });
            writeFileSync(entry.target, entry.content, 'utf8');
        }
        console.log(`\n${toWrite.length} file(s) written to ${path.relative(process.cwd(), eventsDir)}:`);
    }
    for (const entry of toWrite) {
        console.log(`  ${entry.file.category}/${entry.file.name}.json (seen ${String(entry.file.seenMessages)}x)`);
    }
    if (kept > 0) {
        console.log(`${kept} existing file(s) kept (--missing).`);
    }
    return true;
}

/**
 * Reads all event fixtures of the `known` and `unknown` sub directories. Files directly in the events directory
 * (layout before the split into known and unknown) are not read.
 *
 * @param eventsDir events directory of the controller version
 */
export function loadEventFixtures(eventsDir: string): LoadedEventFixture[] {
    const loaded: LoadedEventFixture[] = [];
    for (const category of Object.keys(EVENT_DIRS) as Category[]) {
        const dir = path.join(eventsDir, EVENT_DIRS[category]);
        if (!existsSync(dir)) {
            continue;
        }
        for (const name of readdirSync(dir).filter((file: string): boolean => file.endsWith('.json')).sort()) {
            const content = readFileSync(path.join(dir, name), 'utf8');
            loaded.push({ file: `${EVENT_DIRS[category]}/${name}`, content, document: JSON.parse(content) as Record<string, unknown> });
        }
    }
    return loaded;
}

/**
 * Finds an event fixture by name in the newest controller version that holds it. An older version is used only for a
 * fixture the newer ones lack, and each such fallback is recorded as a warning for `printFixtureFallbacks()`.
 *
 * @param name fixture name, with or without the `event-` / `message-` prefix, e.g. `EVT_WG_Connected` or `user-delete`
 * @param root directory that contains the version directories
 * @returns the fixture, or `undefined` if no version holds it
 */
export function findEventFixture(name: string, root: string = FIXTURE_ROOT): LoadedEventFixture | undefined {
    const versions = listFixtureVersions(root).reverse();
    const latest = versions[0];
    const names = new Set([name, `event-${name}`, `message-${name}`]);

    for (const version of versions) {
        const found = loadEventFixtures(fixtureDir(version, 'events', root)).find(({ file }: LoadedEventFixture): boolean => names.has(path.basename(file, '.json')));
        if (found) {
            if (version !== latest) {
                recordFixtureFallback(`events fixture '${name}' is missing in ${latest}, the tests run against the fixture of ${version}`);
            }
            return found;
        }
    }
    return undefined;
}
