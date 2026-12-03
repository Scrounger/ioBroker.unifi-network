/**
 * Records real-time events of the UniFi controller as local, anonymized fixtures.
 *
 * - Events the adapter evaluates are recorded interactively. The recorder names the action to trigger
 *   and waits until the matching event arrives. Enter or `s` skips a scenario, `q` ends the session.
 * - Cyclic messages (device, client, user) are recorded automatically, with at most `ENTITY_LIMIT` entities each.
 * - The collection and the file layout are shared with `record:all` (eventCapture.ts). Only the handled events,
 *   the manual and the cyclic messages are kept here.
 * - Writes to `test/fixtures/local/<version>/events/{handled,ignored,unknown}/`.
 *   `<version>` is the network application version from `sysinfo`, read before the recording starts.
 * - All documents are anonymized in one call, so placeholders match across files.
 * - Nothing is written if a leak of the controller host, user or password is detected.
 *
 * Usage: npm run record:events [-- --destructive] [-- --only=client-connected,device-restarted] [-- --missing] [-- --dry-run] [-- --no-anonymize]
 *   --destructive    also asks for scenarios that delete data on the controller
 *   --only=ids       asks only for the listed scenario ids
 *   --missing        asks only for scenarios without a recorded message and does not overwrite existing files
 *   --dry-run        lists the files that would be written, writes nothing
 *   --no-anonymize   writes the data unchanged: no anonymization, no removal of secret entries, no leak check
 * Required: UNIFI_HOST, UNIFI_USER, UNIFI_PASSWORD (see liveSession.ts)
 */
import { createInterface, type Interface } from 'node:readline/promises';
import { ApiEndpoints } from '../src/lib/api/network-api.js';
import { createLiveApi, describeMessages, getLiveConfig, type LiveSession } from '../test/tools/liveSession.js';
import { EventCollector, loadEventFixtures, writeEventFiles } from './eventCapture.js';
import {
    CYCLIC_MESSAGES,
    ENTITY_LIMIT,
    REQUIRED_CYCLIC_MESSAGES,
    SCENARIOS,
    type Scenario,
    type WsMessage,
} from './eventScenarios.js';
import { fixtureDir, versionFromSysInfo } from './fixtureVersions.js';

/** Maximum time the recorder waits for the cyclic messages at the end. */
const CYCLIC_WAIT_MS = 60_000;

type Outcome = { kind: 'done' } | { kind: 'skipped' } | { kind: 'quit' } | { kind: 'timeout' };

interface Options {
    destructive: boolean;
    only: string[] | undefined;
    missing: boolean;
    dryRun: boolean;
    noAnonymize: boolean;
}

/**
 * Reads the command line options.
 *
 * @param args arguments without the node and script path
 * @throws {Error} if an unknown scenario id is passed to `--only`
 */
function parseOptions(args: string[]): Options {
    const onlyArg = args.find((arg: string): boolean => arg.startsWith('--only='));
    const only = onlyArg
        ? onlyArg.slice('--only='.length).split(',').map((id: string): string => id.trim()).filter((id: string): boolean => id !== '')
        : undefined;

    const unknown = (only ?? []).filter((id: string): boolean => !SCENARIOS.some((scenario: Scenario): boolean => scenario.id === id));
    if (unknown.length > 0) {
        throw new Error(`Unknown scenarios in --only: ${unknown.join(', ')}`);
    }

    return {
        destructive: args.includes('--destructive'),
        only,
        missing: args.includes('--missing'),
        dryRun: args.includes('--dry-run'),
        noAnonymize: args.includes('--no-anonymize'),
    };
}

/**
 * Selects the scenarios to ask for, depending on the options.
 *
 * @param options command line options
 * @param covered ids of scenarios that already have a recorded message, skipped with `--missing`
 */
function selectScenarios(options: Options, covered: ReadonlySet<string>): Scenario[] {
    return SCENARIOS.filter((scenario: Scenario): boolean => {
        if (options.missing && covered.has(scenario.id)) {
            return false;
        }
        if (options.only) {
            return options.only.includes(scenario.id);
        }
        return options.destructive || !scenario.destructive;
    });
}

/**
 * Returns the ids of the scenarios that already have a message in the events directories.
 * The stored samples are checked with the same matchers that are used during a recording.
 *
 * @param eventsDir events directory of the controller version
 */
function coveredScenarioIds(eventsDir: string): Set<string> {
    const covered = new Set<string>();

    for (const { document } of loadEventFixtures(eventsDir)) {
        const message = document.message as string;
        const samples = (document.samples ?? []) as { meta: WsMessage['meta']; data: unknown }[];
        for (const sample of samples) {
            // event samples store one item, the matchers expect the data of the whole message
            const wsMessage: WsMessage = { meta: sample.meta, data: message === 'events' ? [sample.data] : sample.data };
            for (const scenario of SCENARIOS) {
                if (scenario.matches(wsMessage)) {
                    covered.add(scenario.id);
                }
            }
        }
    }
    return covered;
}

/**
 * Asks the user for each scenario in turn and checks the messages against the scenario matchers.
 */
class EventRecorder {
    private readonly matched = new Set<string>();
    private waiting: ((outcome: Outcome) => void) | undefined;
    private waitingDone: (() => boolean) | undefined;

    constructor(
        private readonly scenarios: readonly Scenario[],
        private readonly rl: Interface,
        private readonly collector: EventCollector,
    ) { }

    /**
     * Processes one message from the events WebSocket: matches the scenarios and passes it to the collector.
     *
     * @param message WebSocket message
     */
    handle(message: WsMessage): void {
        for (const scenario of this.scenarios) {
            if (scenario.matches(message)) {
                this.matched.add(scenario.id);
            }
        }

        this.collector.handle(message);

        if (this.waitingDone?.()) {
            this.waiting?.({ kind: 'done' });
        }
    }

    /**
     * Asks for each scenario in turn. Returns `true` if the user quit.
     */
    async askScenarios(): Promise<boolean> {
        const total = this.scenarios.length;

        for (const [index, scenario] of this.scenarios.entries()) {
            const step = `[${index + 1}/${total}]`;

            if (this.matched.has(scenario.id)) {
                console.log(`${step} ${scenario.prompt}: already recorded`);
                continue;
            }

            console.log(`\n${step} ${scenario.prompt}`);
            console.log('    Waiting for the event. Enter or s = skip, q = quit and save.');

            const outcome = await this.waitFor((): boolean => this.matched.has(scenario.id));
            if (outcome.kind === 'quit') {
                return true;
            }
            console.log(outcome.kind === 'done' ? '    recorded' : '    skipped');
        }

        return false;
    }

    /**
     * Waits until the cyclic messages delivered their entity quota or the time is up.
     */
    async waitForCyclic(): Promise<void> {
        if (this.cyclicComplete()) {
            return;
        }

        console.log(`\nWaiting for cyclic data (max. ${CYCLIC_WAIT_MS / 1000} s). Enter = quit.`);
        const outcome = await this.waitFor((): boolean => this.cyclicComplete(), CYCLIC_WAIT_MS);
        if (outcome.kind === 'timeout') {
            console.log('  Time is up, saving the existing data.');
        }
    }

    /** Returns the scenarios that have not matched a message. */
    missingScenarios(): Scenario[] {
        return this.scenarios.filter((scenario: Scenario): boolean => !this.matched.has(scenario.id));
    }

    /** Returns true if every required cyclic message delivered its full entity quota. */
    private cyclicComplete(): boolean {
        return REQUIRED_CYCLIC_MESSAGES.every((name: string): boolean => this.collector.entityCount(name) >= ENTITY_LIMIT);
    }

    /**
     * Waits for a message from the user or until `done` returns true.
     *
     * @param done condition that ends the wait, checked on every message
     * @param timeoutMs optional timeout
     */
    private async waitFor(done: () => boolean, timeoutMs?: number): Promise<Outcome> {
        if (done()) {
            return { kind: 'done' };
        }

        const controller = new AbortController();
        let resolveWait: (outcome: Outcome) => void = (): void => undefined;
        const arrived = new Promise<Outcome>((resolve: (outcome: Outcome) => void): void => {
            resolveWait = resolve;
        });

        this.waiting = resolveWait;
        this.waitingDone = done;
        const timer = timeoutMs ? setTimeout((): void => resolveWait({ kind: 'timeout' }), timeoutMs) : undefined;

        try {
            for (; ;) {
                const input = this.rl
                    .question('> ', { signal: controller.signal })
                    .then((answer: string): Outcome | undefined => this.interpret(answer), (): Outcome => ({ kind: 'quit' }));

                const outcome = await Promise.race([arrived, input]);
                if (outcome) {
                    return outcome;
                }
                console.log('    Please enter Enter, s or q.');
            }
        } finally {
            controller.abort();
            clearTimeout(timer);
            this.waiting = undefined;
            this.waitingDone = undefined;
        }
    }

    /**
     * Maps a typed answer to an outcome. Returns `undefined` for unknown input.
     *
     * @param answer text typed by the user
     */
    private interpret(answer: string): Outcome | undefined {
        const normalized = answer.trim().toLowerCase();
        if (normalized === '' || normalized === 's') {
            return { kind: 'skipped' };
        }
        if (normalized === 'q') {
            return { kind: 'quit' };
        }
        return undefined;
    }
}

async function main(): Promise<number> {
    const options = parseOptions(process.argv.slice(2));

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
    const scenarios = selectScenarios(options, coveredScenarioIds(eventsDir));
    if (options.missing && scenarios.length === 0) {
        api.logout();
        console.log('All scenarios are already recorded, nothing to do.');
        return 0;
    }

    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.on('SIGINT', (): void => {
        rl.close();
        process.exit(130);
    });

    const collector = new EventCollector('handled');
    const recorder = new EventRecorder(scenarios, rl, collector);
    api.on('message', (message: WsMessage): void => {
        try {
            recorder.handle(message);
        } catch (error) {
            console.error(`Message could not be processed: ${String(error)}`);
        }
    });

    const skippedDestructive = SCENARIOS.filter((scenario: Scenario): boolean => scenario.destructive && !scenarios.includes(scenario));
    console.log(`Cyclic (automatic): ${CYCLIC_MESSAGES.join(', ')}`);
    console.log(`Scenarios: ${scenarios.length}${skippedDestructive.length > 0 ? ` (excluding destructive, start with --destructive: ${skippedDestructive.length})` : ''}`);

    try {
        if (!(await api.launchEventsWs())) {
            console.error(`Event WebSocket could not be opened. ${describeMessages(session.messages)}`);
            return 1;
        }

        const quit = await recorder.askScenarios();
        if (!quit) {
            await recorder.waitForCyclic();
        }
    } finally {
        rl.close();
        api.logout();
    }

    const files = collector.files(new Date().toISOString());
    if (files.length === 0) {
        console.error('No events recorded, nothing was written.');
        return 1;
    }

    const written = writeEventFiles(eventsDir, files, secrets, {
        dryRun: options.dryRun,
        missing: options.missing,
        noAnonymize: options.noAnonymize,
    });
    if (!written) {
        return 1;
    }

    const missing = recorder.missingScenarios();
    if (missing.length > 0) {
        console.log(`Not recorded: ${missing.map((scenario: Scenario): string => scenario.id).join(', ')}`);
    }

    return 0;
}

main()
    .then((code: number): void => {
        process.exitCode = code;
    })
    .catch((error: unknown): void => {
        console.error(`Recording failed: ${String(error)}`);
        process.exitCode = 1;
    });
