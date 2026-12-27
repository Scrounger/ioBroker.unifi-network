/**
 * Records all real-time events of the UniFi controller as local, anonymized fixtures. Development tool only.
 *
 * Every WebSocket message that arrives during the session is recorded, known and unknown ones alike.
 * The collection and the file layout are shared with `record:events` (eventCapture.ts).
 *
 * - Writes to `test/fixtures/local/<version>/events/{handled,ignored,unknown}/`.
 *   `<version>` is the network application version from `sysinfo`, read before the recording starts.
 * - Asks for the recording duration in minutes at start. Enter uses 15 minutes.
 * - `q` + Enter ends the recording early and saves, Ctrl+C does the same, the timeout saves as well.
 * - Existing files are replaced by the next run, `--missing` keeps them.
 * - All documents are anonymized in one call. Nothing is written if a leak of the host, user or password is detected.
 *
 * With `--client=<mac>` it records a trace of one client instead: every message of this client with its time of arrival,
 * written to a new file in `test/fixtures/local/client-traces/` (clientTrace.ts). The event fixtures are not changed.
 *
 * Usage: npm run record:all [-- --dry-run] [-- --no-anonymize] [-- --missing] [-- --client=<mac>]
 *   --dry-run        lists the files that would be written, writes nothing
 *   --no-anonymize   writes the data unchanged: no anonymization, no removal of secret entries, no leak check
 *   --missing        writes only files that do not exist yet, existing files are kept (no effect with --client)
 *   --client=<mac>   records all messages of one client instead of the event fixtures
 * Required: UNIFI_HOST, UNIFI_USER, UNIFI_PASSWORD (see liveSession.ts)
 */
import path from 'node:path';
import { createInterface, type Interface } from 'node:readline/promises';
import { ApiEndpoints } from '../src/lib/api/network-api.js';
import { createLiveApi, describeMessages, getLiveConfig, type LiveSession } from '../test/tools/liveSession.js';
import { ClientTraceCollector, parseClientOption, writeClientTrace } from './clientTrace.js';
import { EventCollector, writeEventFiles } from './eventCapture.js';
import type { WsMessage } from './eventScenarios.js';
import { fixtureDir, versionFromSysInfo } from './fixtureVersions.js';

/** Default maximum runtime in minutes, used when the prompt is answered with Enter. */
const DEFAULT_MINUTES = 15;

/** Lists the files that would be written without writing them. Enabled with `--dry-run`. */
const DRY_RUN = process.argv.includes('--dry-run');

/** Writes the data unchanged: no anonymization, no removal of secret entries, no leak check. Enabled with `--no-anonymize`. */
const NO_ANONYMIZE = process.argv.includes('--no-anonymize');

/** Keeps existing files, only writes files that do not exist yet. Enabled with `--missing`. */
const MISSING = process.argv.includes('--missing');

/** Why the capture ended. */
type Stop = 'quit' | 'timeout' | 'error';

/**
 * Asks for the maximum runtime in minutes. Enter selects `DEFAULT_MINUTES`.
 *
 * @param rl readline interface of the terminal
 */
async function askMinutes(rl: Interface): Promise<number> {
    for (; ;) {
        const answer = (await rl.question(`Maximum runtime in minutes [${DEFAULT_MINUTES}]: `)).trim();
        if (answer === '') {
            return DEFAULT_MINUTES;
        }
        const minutes = Number(answer);
        if (Number.isInteger(minutes) && minutes > 0) {
            return minutes;
        }
        console.log('Please enter a whole number greater than 0.');
    }
}

/**
 * Listens to the event WebSocket until `q` + Enter, Ctrl+C or the runtime is over.
 *
 * @param api logged in API of the live session
 * @param rl readline interface of the terminal
 * @param collector collector that receives all messages
 * @param minutes maximum runtime in minutes
 */
async function capture(api: LiveSession['api'], rl: Interface, collector: Pick<EventCollector, 'handle'>, minutes: number): Promise<Stop> {
    let finish!: (reason: Stop) => void;
    const stopped = new Promise<Stop>((resolve: (reason: Stop) => void): void => {
        finish = resolve;
    });

    const onMessage = (message: WsMessage): void => {
        try {
            collector.handle(message);
        } catch (error) {
            console.error(`Message could not be processed: ${String(error)}`);
        }
    };

    const onLine = (line: string): void => {
        if (line.trim().toLowerCase() === 'q') {
            finish('quit');
        } else {
            console.log('  q + Enter = quit and save, Ctrl+C = quit and save');
        }
    };

    const onSigint = (): void => {
        console.log('\nStopping and saving.');
        finish('quit');
    };

    api.on('message', onMessage);
    rl.on('line', onLine);
    rl.on('SIGINT', onSigint);

    const timer = setTimeout((): void => finish('timeout'), minutes * 60_000);
    try {
        if (!(await api.launchEventsWs())) {
            console.error('Could not open the event WebSocket.');
            return 'error';
        }
        console.log(`Recording, max. ${minutes} min. Quit: q + Enter or Ctrl+C (both save).`);
        return await stopped;
    } finally {
        clearTimeout(timer);
        api.off('message', onMessage);
        rl.off('line', onLine);
        rl.off('SIGINT', onSigint);
    }
}

/**
 * Runs the capture and writes the recorded event files to the handled, ignored and unknown directories,
 * or the trace of one client with `--client`.
 */
async function main(): Promise<number> {
    const clientMac = parseClientOption(process.argv.slice(2));
    const config = getLiveConfig();
    if (!config) {
        console.error('Missing credentials: UNIFI_HOST, UNIFI_USER and UNIFI_PASSWORD must be set.');
        return 1;
    }

    const secrets = [config.host, config.user, config.password];
    const session: LiveSession = createLiveApi(config);
    const { api } = session;

    if (!(await api.login())) {
        console.error(`Login failed. ${describeMessages(session.messages)}`);
        return 1;
    }

    const version = versionFromSysInfo(await api.retrievData(api.getApiEndpoint(ApiEndpoints.sysinfo)));
    if (!version) {
        api.logout();
        console.error('No version found in the sysinfo response, nothing was written.');
        return 1;
    }
    console.log(`Controller-Version ${version}`);

    const eventsDir = fixtureDir(version, 'events');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const log = (line: string): void => console.log(line);
    const collector = new EventCollector('all', log);
    const trace = clientMac !== undefined ? new ClientTraceCollector(clientMac, log) : undefined;

    let stop: Stop;
    try {
        const minutes = await askMinutes(rl);
        stop = await capture(api, rl, trace ?? collector, minutes);
        if (stop === 'timeout') {
            console.log('\nMaximum runtime reached.');
        }
    } finally {
        rl.close();
        api.logout();
    }

    if (stop === 'error') {
        return 1;
    }

    if (trace) {
        if (trace.count === 0) {
            console.log('No messages of this client recorded, nothing was written.');
            return 0;
        }
        const target = writeClientTrace(trace.document(version, new Date().toISOString()), secrets, { dryRun: DRY_RUN, noAnonymize: NO_ANONYMIZE });
        if (target === undefined) {
            return 1;
        }
        console.log(`\n${DRY_RUN ? 'Dry run, nothing written. Would write' : 'Written:'} ${path.relative(process.cwd(), target)} (${trace.count} messages)`);
        return 0;
    }

    const files = collector.files(new Date().toISOString());
    if (files.length === 0) {
        console.log('No events recorded, nothing was written.');
        return 0;
    }

    const written = writeEventFiles(eventsDir, files, secrets, { dryRun: DRY_RUN, missing: MISSING, noAnonymize: NO_ANONYMIZE });
    return written ? 0 : 1;
}

main()
    .then((code: number): void => {
        process.exitCode = code;
    })
    .catch((error: unknown): void => {
        console.error(`Recording failed: ${String(error)}`);
        process.exitCode = 1;
    });
