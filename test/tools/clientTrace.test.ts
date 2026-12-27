import { expect } from 'chai';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ClientTraceCollector, parseClientOption, writeClientTrace } from '../../tools/clientTrace.js';

const MAC = 'aa:bb:cc:dd:ee:01';
const OTHER_MAC = 'aa:bb:cc:dd:ee:02';
const NOW = new Date('2026-12-27T12:00:00.000Z');
const VERSION = '11.1.61';

/**
 * Zeichnet Verbindungsabbruch und anschließende Datensätze ohne AP-Zuordnung auf.
 *
 * @param log erhält eine Zeile pro behaltenem Datensatz
 */
function recordDisconnect(log?: (line: string) => void): ClientTraceCollector {
    let seconds = 0;
    const collector = new ClientTraceCollector(MAC, log, (): Date => new Date(NOW.getTime() + 1000 * seconds++));
    const lastSeen = NOW.getTime() / 1000;
    collector.handle({ meta: { message: 'client:sync' }, data: [{ mac: MAC, last_seen: lastSeen, ap_mac: OTHER_MAC, essid: 'Heimnetz' }, { mac: OTHER_MAC }] });
    collector.handle({ meta: { message: 'events' }, data: [{ key: 'EVT_WU_Disconnected', user: MAC.toUpperCase() }] });
    collector.handle({ meta: { message: 'client:sync' }, data: [{ mac: MAC, last_seen: lastSeen, status: 'online', eagerly_discovered: true }] });
    collector.handle({ meta: { message: 'user:sync' }, data: [{ mac: MAC, last_seen: lastSeen }] });
    collector.handle({ meta: { message: 'client:sync' }, data: [{ mac: OTHER_MAC }] });
    collector.handle({ meta: { message: 'session-metadata:sync' } });
    return collector;
}

describe('clientTrace', () => {
    describe('parseClientOption', () => {
        it('liefert undefined ohne die Option', () => {
            expect(parseClientOption(['--dry-run'])).to.equal(undefined);
        });

        it('normalisiert die MAC-Adresse', () => {
            expect(parseClientOption(['--client=AA-BB-CC-DD-EE-01'])).to.equal(MAC);
        });

        it('lehnt eine fehlende oder ungültige MAC-Adresse ab', () => {
            for (const arg of ['--client', '--client=', '--client=handy']) {
                expect(() => parseClientOption([arg]), arg).to.throw('Invalid option');
            }
        });
    });

    describe('ClientTraceCollector', () => {
        it('behält alle Nachrichten des Clients in der Reihenfolge und mit Empfangszeit', () => {
            const document = recordDisconnect().document(VERSION, NOW.toISOString());
            const samples = document.samples as { receivedAt: string; meta: { message: string } }[];

            expect(samples.map((sample) => sample.meta.message)).to.deep.equal(['client:sync', 'events', 'client:sync', 'user:sync']);
            expect(samples.map((sample) => sample.receivedAt.slice(17, 19))).to.deep.equal(['00', '01', '02', '03']);
        });

        it('zählt auch die Nachrichten anderer Clients', () => {
            const document = recordDisconnect().document(VERSION, NOW.toISOString());

            expect(document.seenMessages).to.equal(6);
            expect(document.lastMessageAt).to.equal('2026-12-27T12:00:05.000Z');
        });

        it('meldet die für den Online-Status wichtigen Felder', () => {
            const lines: string[] = [];
            recordDisconnect((line: string): void => void lines.push(line));

            expect(lines).to.have.length(4);
            expect(lines[1]).to.contain('EVT_WU_Disconnected');
            expect(lines[2]).to.contain('last_seen 2s ago, status online, ap_mac no, essid no, eagerly_discovered true');
        });
    });

    describe('writeClientTrace', () => {
        let dir: string;

        beforeEach(() => {
            dir = mkdtempSync(path.join(tmpdir(), 'client-trace-'));
        });

        afterEach(() => {
            rmSync(dir, { recursive: true, force: true });
        });

        it('schreibt den Mitschnitt anonymisiert und behält Zeiten und Status', () => {
            const target = writeClientTrace(recordDisconnect().document(VERSION, NOW.toISOString()), [], { dryRun: false, noAnonymize: false }, dir);
            const content = readFileSync(target as string, 'utf8');
            const document = JSON.parse(content);

            expect(content).to.not.match(/aa:bb:cc|Heimnetz/i);
            expect(document.anonymized).to.equal(true);
            expect(document.samples[0].data.mac).to.equal(document.client);
            expect(document.samples[1].data).to.deep.equal({ key: 'EVT_WU_Disconnected', user: document.client });
            expect(document.samples[2]).to.deep.include({ receivedAt: '2026-12-27T12:00:02.000Z' });
            expect(document.samples[2].data).to.deep.include({ last_seen: NOW.getTime() / 1000, status: 'online', eagerly_discovered: true });
        });

        it('schreibt mit dryRun nichts', () => {
            const target = writeClientTrace(recordDisconnect().document(VERSION, NOW.toISOString()), [], { dryRun: true, noAnonymize: false }, dir);

            expect(existsSync(target as string)).to.equal(false);
        });
    });
});
