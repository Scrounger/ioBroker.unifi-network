/**
 * Versioned layout of the local fixtures: `test/fixtures/local/<version>/{api,events}/`.
 *
 * `<version>` is the network application version from `sysinfo` (e.g. `10.6.109`). Fixtures of different
 * versions stay apart, so a changed API response can be traced to the version that changed it.
 * The tests always run against the newest version directory.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Root of all local fixtures (git-ignored). */
export const FIXTURE_ROOT = fileURLToPath(new URL('../test/fixtures/local/', import.meta.url));

/** Kinds of fixture directories below a version directory. */
export type FixtureKind = 'api' | 'events';

/** Directory names that are controller versions, e.g. `10.6.109`. */
const VERSION_PATTERN = /^\d+(\.\d+)*$/;

/**
 * Compares two version strings numerically, part by part (so `10.6.109` is newer than `10.6.9`).
 *
 * @param a first version
 * @param b second version
 * @returns negative if `a` is older, positive if `a` is newer, 0 if both are equal
 */
export function compareVersions(a: string, b: string): number {
    const partsA = a.split('.').map(Number);
    const partsB = b.split('.').map(Number);
    for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
        const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
        if (diff !== 0) {
            return diff;
        }
    }
    return 0;
}

/**
 * Returns the version of a `sysinfo` response.
 *
 * @param response raw controller response with the version in `data[0].version`
 * @returns the version, or `undefined` if it is missing or not a version string
 */
export function versionFromSysInfo(response: unknown): string | undefined {
    if (typeof response !== 'object' || response === null) {
        return undefined;
    }
    const data = (response as { data?: unknown }).data;
    const version = Array.isArray(data) ? (data[0] as { version?: unknown } | undefined)?.version : undefined;
    return typeof version === 'string' && VERSION_PATTERN.test(version) ? version : undefined;
}

/**
 * Lists the versions that have a fixture directory, oldest first.
 *
 * @param root directory that contains the version directories
 */
export function listFixtureVersions(root: string = FIXTURE_ROOT): string[] {
    if (!existsSync(root)) {
        return [];
    }
    return readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && VERSION_PATTERN.test(entry.name))
        .map((entry) => entry.name)
        .sort(compareVersions);
}

/**
 * Returns the newest version that has a fixture directory.
 *
 * @param root directory that contains the version directories
 * @returns the version, or `undefined` if there are no fixtures yet
 */
export function latestFixtureVersion(root: string = FIXTURE_ROOT): string | undefined {
    return listFixtureVersions(root).at(-1);
}

/** Fallback warnings of this test run. Printed by `printFixtureFallbacks()`. */
const fallbackWarnings: string[] = [];

/** True once the exit hook that prints the warnings is registered. */
let exitHookRegistered = false;

/** Result of `resolveFixtureVersion()`. */
export interface ResolvedFixtureVersion {
    version: string;
    /** True if an older version than the newest one is used. */
    fallback: boolean;
}

/**
 * Returns the newest version whose fixtures of `kind` are usable. If the newest version has none, an older one is used
 * and a warning is recorded for `printFixtureFallbacks()`.
 *
 * @param kind `api` or `events`
 * @param hasFixtures returns true if a fixture directory holds usable fixtures
 * @param root directory that contains the version directories
 * @returns the version to test against, `no-version` if no version has fixtures
 */
export function resolveFixtureVersion(kind: FixtureKind, hasFixtures: (dir: string) => boolean, root: string = FIXTURE_ROOT): ResolvedFixtureVersion {
    const versions = listFixtureVersions(root).reverse();
    const latest = versions[0];
    const version = versions.find((candidate: string): boolean => hasFixtures(fixtureDir(candidate, kind, root)));
    if (version === undefined || version === latest) {
        return { version: version ?? latest ?? 'no-version', fallback: false };
    }

    recordFixtureFallback(`${kind} fixtures of ${latest} are missing or empty, the tests run against the fixtures of ${version}`);
    return { version, fallback: true };
}

/**
 * Records a fallback to an older fixture version. The warning is printed once, at the end of the process.
 *
 * @param warning text of the warning
 */
export function recordFixtureFallback(warning: string): void {
    if (!fallbackWarnings.includes(warning)) {
        fallbackWarnings.push(warning);
    }
    if (!exitHookRegistered) {
        exitHookRegistered = true;
        // Printed at the end of the process, after the test summary.
        process.once('exit', (): void => printFixtureFallbacks());
    }
}

/**
 * Prints the fallback warnings recorded in this run and clears them. Runs at process exit, so the warnings
 * appear after the test summary.
 */
export function printFixtureFallbacks(): void {
    for (const warning of fallbackWarnings.splice(0)) {
        console.warn(`WARNING: ${warning}`);
    }
}

/**
 * Returns true if a fixture directory holds at least one JSON file.
 *
 * @param dir fixture directory
 */
export function hasJsonFixtures(dir: string): boolean {
    return existsSync(dir) && readdirSync(dir).some((name: string): boolean => name.endsWith('.json'));
}

/**
 * Returns the directory of one kind of fixtures for a version.
 *
 * @param version controller version, e.g. `10.6.109`
 * @param kind `api` or `events`
 * @param root directory that contains the version directories
 */
export function fixtureDir(version: string, kind: FixtureKind, root: string = FIXTURE_ROOT): string {
    return path.join(root, version, kind);
}

/**
 * Fails if a fixture directory is missing or empty, or if a required fixture file is missing.
 * Fixtures are git-ignored and must be recorded locally first (`npm run record:api`, `npm run record:events`).
 *
 * @param dir fixture directory of one kind, e.g. `test/fixtures/local/10.6.109/api`
 * @param required names of fixture files without `.json` that must exist in `dir`
 */
export function requireFixtures(dir: string, required: string[] = []): void {
    if (!existsSync(dir) || readdirSync(dir).length === 0) {
        throw new Error(`No fixtures in ${dir}. Record them first with npm run record:api or npm run record:events.`);
    }
    const missing = required.filter((name: string): boolean => !existsSync(path.join(dir, `${name}.json`)));
    if (missing.length > 0) {
        throw new Error(`Missing fixtures in ${dir}: ${missing.join(', ')}`);
    }
}
