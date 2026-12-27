/**
 * Client trace of `record:all -- --client=<mac>` (recordAllEvents.ts). Development tool only, not part of the adapter.
 *
 * In contrast to the event fixtures (eventCapture.ts), which keep examples, a trace keeps every message of one client
 * in the order of arrival and with the time of arrival. Use it to analyze sequences, e.g. a wrong online state.
 *
 * Traces are stored in `test/fixtures/local/client-traces/`, outside the version directories, so they are never
 * picked up as fixtures by the tests. Every run writes a new file.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serializeDocuments } from './eventCapture.js';
import { isRecord, type WsItem, type WsMessage } from './eventScenarios.js';
import { FIXTURE_ROOT } from './fixtureVersions.js';

/** Directory of the client traces (git-ignored). */
export const CLIENT_TRACE_DIR = path.join(FIXTURE_ROOT, 'client-traces');

const CLIENT_OPTION = '--client';
const MAC = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/;

/** One item of a message that belongs to the client, stored as received. */
export interface TraceSample {
    /** Time of arrival, ISO timestamp. */
    receivedAt: string;
    meta: WsMessage['meta'];
    data: WsItem;
}

/**
 * Returns the MAC address in the notation of the controller: lower case, separated by colons.
 *
 * @param value MAC address, separated by colons or hyphens
 */
function normalizeMac(value: string): string {
    return value.trim().toLowerCase().replace(/-/g, ':');
}

/**
 * Reads the MAC address of the `--client=<mac>` option.
 *
 * @param args command line arguments
 * @returns the normalized MAC address, or `undefined` if the option is not set
 * @throws {Error} if the option has no valid MAC address
 */
export function parseClientOption(args: string[]): string | undefined {
    const arg = args.find((candidate: string): boolean => candidate === CLIENT_OPTION || candidate.startsWith(`${CLIENT_OPTION}=`));
    if (arg === undefined) {
        return undefined;
    }
    const mac = normalizeMac(arg.slice(CLIENT_OPTION.length + 1));
    if (!MAC.test(mac)) {
        throw new Error(`Invalid option, expected ${CLIENT_OPTION}=<mac>, e.g. ${CLIENT_OPTION}=aa:bb:cc:dd:ee:ff`);
    }
    return mac;
}

/**
 * Collects all messages of one client.
 */
export class ClientTraceCollector {
    private readonly samples: TraceSample[] = [];
    private seenMessages = 0;
    private lastMessageAt: string | undefined;

    /**
     * @param mac normalized MAC address of the client, see `parseClientOption`
     * @param log receives one line per kept item, e.g. for the progress output
     * @param now returns the current time
     */
    constructor(
        private readonly mac: string,
        private readonly log: (line: string) => void = (): void => undefined,
        private readonly now: () => Date = (): Date => new Date(),
    ) { }

    /** Number of kept items. */
    get count(): number {
        return this.samples.length;
    }

    /**
     * Keeps the items of a WebSocket message that belong to the client.
     *
     * @param message WebSocket message
     */
    handle(message: WsMessage): void {
        const now = this.now();
        this.seenMessages += 1;
        this.lastMessageAt = now.toISOString();

        const items: unknown[] = Array.isArray(message.data) ? message.data : [message.data];
        for (const item of items) {
            if (isRecord(item) && this.belongsToClient(item)) {
                this.samples.push({ receivedAt: now.toISOString(), meta: message.meta, data: item });
                this.log(describeItem(now, message.meta.message, item));
            }
        }
    }

    /**
     * Returns the trace document. `seenMessages` and `lastMessageAt` count the messages of all clients,
     * so a lost connection can be told apart from a silent client.
     *
     * @param version controller version
     * @param recordedAt ISO timestamp of the end of the recording
     */
    document(version: string, recordedAt: string): Record<string, unknown> {
        return {
            client: this.mac,
            controllerVersion: version,
            recordedAt,
            seenMessages: this.seenMessages,
            lastMessageAt: this.lastMessageAt,
            samples: this.samples,
        };
    }

    /**
     * Checks all top-level values, because the field depends on the message (`mac`, `user`, `guest`, ...).
     *
     * @param item item of a message
     */
    private belongsToClient(item: WsItem): boolean {
        return Object.values(item).some((value: unknown): boolean => typeof value === 'string' && normalizeMac(value) === this.mac);
    }
}

/**
 * Returns the progress line of an item with the fields that matter for the online state.
 *
 * @param now time of arrival
 * @param message `meta.message` of the message
 * @param item item that belongs to the client
 */
function describeItem(now: Date, message: string, item: WsItem): string {
    const parts = [`  ${now.toLocaleTimeString('de-DE')} ${typeof item.key === 'string' ? item.key : message}`];
    if (typeof item.last_seen === 'number') {
        parts.push(`last_seen ${Math.round(now.getTime() / 1000 - item.last_seen)}s ago`);
    }
    if (typeof item.status === 'string') {
        parts.push(`status ${item.status}`);
    }
    if (typeof item.key !== 'string') {
        parts.push(`ap_mac ${item.ap_mac ? 'yes' : 'no'}`, `essid ${item.essid ? 'yes' : 'no'}`);
    }
    if (typeof item.eagerly_discovered === 'boolean') {
        parts.push(`eagerly_discovered ${item.eagerly_discovered}`);
    }
    return parts.join(', ');
}

/**
 * Writes a trace document to a new file. Nothing is written if a leak is found.
 *
 * @param document document of `ClientTraceCollector.document()`
 * @param secrets host, user and password of the controller
 * @param options write options
 * @param options.dryRun writes nothing, only returns the path
 * @param options.noAnonymize writes the data unchanged
 * @param dir target directory
 * @returns the path of the file (also with `dryRun`), or `undefined` if a leak was found
 */
export function writeClientTrace(
    document: Record<string, unknown>,
    secrets: string[],
    options: { dryRun: boolean; noAnonymize: boolean },
    dir: string = CLIENT_TRACE_DIR,
): string | undefined {
    const content = serializeDocuments([document], secrets, options.noAnonymize)?.[0];
    if (content === undefined) {
        return undefined;
    }

    // no colons, they are not allowed in Windows file names
    const name = `${String(document.controllerVersion)}_${String(document.recordedAt).replace(/[:.]/g, '-')}`;
    const target = path.join(dir, `${name}.json`);
    if (existsSync(target)) {
        throw new Error(`${target} already exists`);
    }
    if (!options.dryRun) {
        mkdirSync(dir, { recursive: true });
        writeFileSync(target, content, 'utf8');
    }
    return target;
}
