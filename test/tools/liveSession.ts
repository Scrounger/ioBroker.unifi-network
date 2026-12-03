import { existsSync } from 'node:fs';
import path from 'node:path';
import { NetworkApi } from '../../src/lib/api/network-api.js';
import type { NetworkLogging } from '../../src/lib/api/network-logging.js';

/**
 * Session helpers for a real UniFi Network controller. No mocha dependency, so the development tools in `tools/`
 * can use them. The live tests import them through `liveHelper.test.ts`, which adds the shared login and the root hook.
 *
 * Credentials are read from the git-ignored `.env` file in the project root.
 * Variables that are already set in the process environment take precedence.
 *
 * Required: UNIFI_HOST, UNIFI_USER, UNIFI_PASSWORD
 * Optional: UNIFI_PORT (default 443), UNIFI_SITE (default 'default')
 *
 * The file lives outside `src/`, so `tsconfig.build.json` (rootDir `src`) never compiles it into the build.
 */

export interface LiveConfig {
    host: string;
    port: number;
    site: string;
    user: string;
    password: string;
}

export interface LiveSession {
    api: NetworkApi;
    config: LiveConfig;
    /** Warning and error messages logged by the API client during the session. */
    messages: string[];
}

/**
 * Loads the live configuration from `.env` (project root) and the process environment.
 *
 * @returns the configuration or `undefined` if the required values are missing
 */
export function getLiveConfig(): LiveConfig | undefined {
    const envFile = path.resolve(process.cwd(), '.env');
    if (existsSync(envFile)) {
        process.loadEnvFile(envFile);
    }

    const { UNIFI_HOST, UNIFI_PORT, UNIFI_SITE, UNIFI_USER, UNIFI_PASSWORD } = process.env;
    if (!UNIFI_HOST || !UNIFI_USER || !UNIFI_PASSWORD) {
        return undefined;
    }

    return {
        host: UNIFI_HOST,
        port: Number(UNIFI_PORT || 443),
        site: UNIFI_SITE || 'default',
        user: UNIFI_USER,
        password: UNIFI_PASSWORD,
    };
}

/**
 * Creates a `NetworkApi` client for the given configuration.
 * The adapter is replaced by a minimal stub that provides logging and timers only.
 *
 * @param config connection settings
 */
export function createLiveApi(config: LiveConfig): LiveSession {
    const messages: string[] = [];
    const verbose = process.env.LIVE_DEBUG === '1';

    const record = (level: 'debug' | 'warn' | 'error', message: string): void => {
        if (level !== 'debug') {
            messages.push(`${level}: ${message}`);
        }
        if (verbose) {
            console.log(`[${level}] ${message}`);
        }
    };

    const log: NetworkLogging = {
        level: 'debug',
        silly: (message: string): void => record('debug', message),
        debug: (message: string): void => record('debug', message),
        info: (message: string): void => record('debug', message),
        warn: (message: string): void => record('warn', message),
        error: (message: string): void => record('error', message),
    };

    const adapter = {
        log,
        setTimeout: (callback: () => void, ms: number): NodeJS.Timeout => {
            const timer = globalThis.setTimeout(callback, ms);
            // Timeouts must not keep the process alive.
            timer.unref();
            return timer;
        },
        clearTimeout: (timer: NodeJS.Timeout): void => globalThis.clearTimeout(timer),
        setState: (): Promise<void> => Promise.resolve(),
    } as unknown as ioBroker.myAdapter;

    const api = new NetworkApi(config.host, config.port, config.site, config.user, config.password, adapter);

    return { api, config, messages };
}

/** Message fragment logged by the API client when the controller cannot be reached. */
const TRANSIENT_CONNECTION_ERROR = 'Unable to connect to the Network controller';

/** Message fragment logged for HTTP 429. The controller blocks logins for a while when they follow each other too fast. */
export const RATE_LIMIT_ERROR = 'code: 429';

/** Wait time after an HTTP 429 answer. Short waits do not help, the controller needs a while to accept logins again. */
export const RATE_LIMIT_DELAY_MS = 5_000;

/**
 * Waits for the given time.
 *
 * @param ms wait time in milliseconds
 */
export function sleep(ms: number): Promise<void> {
    return new Promise<void>((resolve: () => void): void => {
        globalThis.setTimeout(resolve, ms);
    });
}

/**
 * Logs in and retries after transient connection errors. A controller that is busy or rebooting
 * refuses connections for a short time, and HTTP 429 means that too many logins came in too fast.
 * Other failures, such as wrong credentials, are not retried.
 *
 * @param session live session to log in with
 * @param attempts maximum number of login attempts
 * @param delayMs wait time between attempts in milliseconds, used for transient errors other than 429
 */
export async function loginWithRetry(session: LiveSession, attempts = 4, delayMs = 5_000): Promise<boolean> {
    for (let attempt = 1; attempt <= attempts; attempt++) {
        const messagesBefore = session.messages.length;
        if (await session.api.login()) {
            return true;
        }

        const newMessages = session.messages.slice(messagesBefore);
        const transient = newMessages.some((message: string): boolean => message.includes(TRANSIENT_CONNECTION_ERROR));
        if (!transient || attempt === attempts) {
            return false;
        }

        const rateLimited = newMessages.some((message: string): boolean => message.includes(RATE_LIMIT_ERROR));
        await sleep(rateLimited ? RATE_LIMIT_DELAY_MS : delayMs);
    }
    return false;
}

/**
 * Formats the collected log messages for assertion output.
 *
 * @param messages messages collected by `createLiveApi`
 */
export function describeMessages(messages: string[]): string {
    return messages.length > 0 ? `Controller messages:\n${messages.join('\n')}` : 'no controller messages';
}

/**
 * The API returns `undefined` for empty result sets, so both an array and `undefined` are valid.
 *
 * @param value result of an API call
 */
export function isListOrEmpty(value: unknown): boolean {
    return value === undefined || Array.isArray(value);
}
