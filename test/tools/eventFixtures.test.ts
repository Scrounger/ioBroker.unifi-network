import { expect } from 'chai';
import { findLeaks } from '../../tools/anonymizeFixtures.js';
import { categoryOf, loadEventFixtures } from '../../tools/eventCapture.js';
import { ENTITY_LIMIT, entityId, isRecord, type WsItem } from '../../tools/eventScenarios.js';
import { fixtureDir, requireFixtures, resolveFixtureVersion } from '../../tools/fixtureVersions.js';
import { getLiveConfig } from './liveHelper.test.js';

/**
 * Offline checks for the event fixtures written by `npm run record:events` and `npm run record:all`.
 * The fixtures are read from the `known` and `unknown` sub directories of the newest controller version.
 * The tests fail if the events directory is missing or holds no fixtures.
 */

/** Newest controller version with event fixtures. The tests always run against it. */
const FIXTURE_VERSION = resolveFixtureVersion('events', (dir: string): boolean => loadEventFixtures(dir).length > 0).version;
const FIXTURE_DIR = fixtureDir(FIXTURE_VERSION, 'events');

interface EventSample {
    meta: { message: string; rc?: string };
    data: unknown;
}

interface EventFixture {
    category: 'handled' | 'ignored' | 'unknown';
    message: string;
    key?: string;
    recordedAt: string;
    /** False if the fixture was recorded with `--no-anonymize`. Missing in fixtures recorded before the flag existed. */
    anonymized?: boolean;
    seenMessages: number;
    entityLimit?: number;
    samples: EventSample[];
}

interface LoadedFixture {
    file: string;
    content: string;
    fixture: EventFixture;
}

/**
 * Returns the object items of a sample's data.
 *
 * @param sample recorded sample
 */
function itemsOf(sample: EventSample): WsItem[] {
    return Array.isArray(sample.data) ? sample.data.filter(isRecord) : [];
}

describe(`Recorded event fixtures ${FIXTURE_VERSION} (offline)`, function () {
    let fixtures: LoadedFixture[] = [];

    before(() => {
        requireFixtures(FIXTURE_DIR);
        fixtures = loadEventFixtures(FIXTURE_DIR).map((loaded) => ({
            file: loaded.file,
            content: loaded.content,
            fixture: loaded.document as unknown as EventFixture,
        }));
        if (fixtures.length === 0) {
            throw new Error(`No event fixtures in ${FIXTURE_DIR}/known or ${FIXTURE_DIR}/unknown. Record them with npm run record:events or npm run record:all.`);
        }
    });

    it('every file has message, recordedAt, seenMessages and samples', function () {
        for (const { file, fixture } of fixtures) {
            expect(fixture.message, file).to.be.a('string');
            expect(Number.isNaN(Date.parse(fixture.recordedAt)), file).to.equal(false);
            expect(fixture.seenMessages, file).to.be.a('number');
            expect(fixture.samples, file).to.be.an('array').that.is.not.empty;
        }
    });

    it('the folder matches the category of every fixture', function () {
        for (const { file, fixture } of fixtures) {
            expect(file.startsWith(`${fixture.category}/`), file).to.equal(true);

            if (fixture.message === 'events') {
                expect(fixture.key, file).to.be.a('string');
            }
            expect(categoryOf(fixture.message, fixture.key), file).to.equal(fixture.category);
        }
    });

    it('event items carry the key of their fixture', function () {
        for (const { file, fixture } of fixtures.filter(({ fixture: f }: LoadedFixture): boolean => f.message === 'events')) {
            for (const sample of fixture.samples) {
                for (const item of itemsOf(sample)) {
                    expect(item.key, file).to.equal(fixture.key);
                }
            }
        }
    });

    it('cyclic fixtures contain at most ENTITY_LIMIT distinct entities', function () {
        for (const { file, fixture } of fixtures.filter(({ fixture: f }: LoadedFixture): boolean => f.entityLimit !== undefined)) {
            expect(fixture.entityLimit, file).to.equal(ENTITY_LIMIT);

            const ids = new Set(fixture.samples.flatMap((sample: EventSample): string[] => itemsOf(sample).map(entityId)));
            expect(ids.size, file).to.be.at.most(ENTITY_LIMIT);
        }
    });

    it('contains no anonymization leaks', function () {
        const anonymized = fixtures.filter((item: LoadedFixture): boolean => item.fixture.anonymized !== false);
        if (anonymized.length === 0) {
            this.skip();
        }
        const config = getLiveConfig();
        const secrets = config ? [config.host, config.user, config.password] : [];

        for (const { file, content } of anonymized) {
            expect(findLeaks(content, secrets), file).to.deep.equal([]);
        }
    });
});
