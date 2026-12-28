import { expect } from 'chai';
import { disconnectDebounceList, isClientOnline, isLastSeenExpired, isWirelessWithoutAccessPoint } from '../../../src/lib/clientOnline.js';
import type { myNetworkClient } from '../../../src/lib/myTypes.js';

const MAC = '02:00:00:00:00:01';
const AP = '02:00:00:00:00:02';
const CONFIG = { clientOfflineTimeout: 200, vpnOfflineTimeout: 300 };

/**
 * Liefert einen Zeitstempel in Sekunden.
 *
 * @param seconds Alter in Sekunden
 */
function ago(seconds: number): number {
    return Math.floor(Date.now() / 1000) - seconds;
}

/**
 * Erzeugt Client-Daten, die nur die für den Status relevanten Felder enthalten.
 *
 * @param values Felder des Clients
 */
function client(values: Record<string, unknown>): myNetworkClient {
    return { mac: MAC, ...values } as unknown as myNetworkClient;
}

describe('clientOnline', () => {
    beforeEach(() => {
        delete disconnectDebounceList[MAC];
    });

    afterEach(() => {
        delete disconnectDebounceList[MAC];
    });

    describe('isLastSeenExpired', () => {
        const cases: [string, number, boolean][] = [
            ['gerade gesehen', 0, false],
            ['kurz vor Ablauf', 195, false],
            ['kurz nach Ablauf', 205, true],
            ['lange nicht gesehen', 100_000, true],
            ['Uhr des Controllers geht vor', -30, false],
        ];
        for (const [title, age, expected] of cases) {
            it(`${title} (${age}s) -> ${expected ? 'abgelaufen' : 'aktuell'}`, () => {
                expect(isLastSeenExpired(ago(age), 200)).to.equal(expected);
            });
        }

        it('zählt genau das Timeout noch als aktuell, eine Sekunde mehr als abgelaufen', () => {
            const nowSeconds = Date.now() / 1000;
            expect(isLastSeenExpired(nowSeconds - 200.5, 200)).to.equal(false);
            expect(isLastSeenExpired(nowSeconds - 201.5, 200)).to.equal(true);
        });

        it('zählt ungültige Werte als abgelaufen', () => {
            for (const value of [undefined, null, NaN, 0]) {
                expect(isLastSeenExpired(value as unknown as number, 200), String(value)).to.equal(true);
            }
        });
    });

    describe('isWirelessWithoutAccessPoint', () => {
        // jede Kombination der Felder, nur WLAN ganz ohne AP-Daten zählt
        for (const type of ['WIRELESS', 'WIRED', 'VPN', undefined]) {
            for (const isWired of [true, false, undefined]) {
                for (const apMac of [AP, '', undefined]) {
                    for (const essid of ['WLAN', '', undefined]) {
                        const expected = type !== 'VPN' && isWired === false && !apMac && !essid;
                        it(`type ${type}, is_wired ${isWired}, ap_mac ${JSON.stringify(apMac)}, essid ${JSON.stringify(essid)} -> ${expected}`, () => {
                            expect(isWirelessWithoutAccessPoint(client({ type, is_wired: isWired, ap_mac: apMac, essid }))).to.equal(expected);
                        });
                    }
                }
            }
        }
    });

    describe('isClientOnline', () => {
        const FRESH = 1;
        const OLD = 1000;
        const cases: { title: string; values: Record<string, unknown>; age: number; pending?: boolean; expected: boolean }[] = [
            { title: 'WLAN mit AP, aktuell', values: { type: 'WIRELESS', is_wired: false, ap_mac: AP, essid: 'WLAN' }, age: FRESH, expected: true },
            { title: 'WLAN mit AP, alt', values: { type: 'WIRELESS', is_wired: false, ap_mac: AP, essid: 'WLAN' }, age: OLD, expected: false },
            { title: 'WLAN nur mit ap_mac, aktuell', values: { type: 'WIRELESS', is_wired: false, ap_mac: AP }, age: FRESH, expected: true },
            { title: 'WLAN nur mit essid, aktuell', values: { type: 'WIRELESS', is_wired: false, essid: 'WLAN' }, age: FRESH, expected: true },
            { title: 'WLAN mit AP, alt, Trennung steht aus', values: { type: 'WIRELESS', is_wired: false, ap_mac: AP, essid: 'WLAN' }, age: OLD, pending: true, expected: false },
            { title: 'Geist, aktuell', values: { type: 'WIRELESS', is_wired: false, status: 'online', eagerly_discovered: true, last_uplink_mac: AP }, age: FRESH, expected: false },
            { title: 'Geist, alt', values: { type: 'WIRELESS', is_wired: false, status: 'online', eagerly_discovered: true }, age: OLD, expected: false },
            { title: 'Geist ohne type, aktuell', values: { is_wired: false }, age: FRESH, expected: false },
            { title: 'Geist, Trennung steht aus', values: { type: 'WIRELESS', is_wired: false, status: 'online' }, age: FRESH, pending: true, expected: true },
            { title: 'LAN, aktuell', values: { type: 'WIRED', is_wired: true }, age: FRESH, expected: true },
            { title: 'LAN, alt', values: { type: 'WIRED', is_wired: true }, age: OLD, expected: false },
            { title: 'LAN, alt, Trennung steht aus', values: { type: 'WIRED', is_wired: true }, age: OLD, pending: true, expected: false },
            { title: 'LAN ohne is_wired, aktuell', values: { type: 'WIRED' }, age: FRESH, expected: true },
            { title: 'ohne type und is_wired, aktuell', values: {}, age: FRESH, expected: true },
            { title: 'VPN online, alt', values: { type: 'VPN', status: 'online' }, age: OLD, expected: true },
            { title: 'VPN offline, aktuell', values: { type: 'VPN', status: 'offline' }, age: FRESH, expected: false },
            { title: 'VPN ohne Status, aktuell', values: { type: 'VPN' }, age: FRESH, expected: true },
            { title: 'VPN ohne Status, zwischen Client- und VPN-Timeout', values: { type: 'VPN' }, age: 250, expected: true },
            { title: 'VPN ohne Status, alt', values: { type: 'VPN' }, age: OLD, expected: false },
            { title: 'VPN mit is_wired false und ohne AP', values: { type: 'VPN', status: 'online', is_wired: false }, age: FRESH, expected: true },
        ];

        for (const { title, values, age, pending, expected } of cases) {
            it(`${title} -> ${expected ? 'online' : 'offline'}`, () => {
                if (pending) {
                    disconnectDebounceList[MAC] = { lc: 0, timeout: undefined };
                }
                expect(isClientOnline(client(values), ago(age), CONFIG)).to.equal(expected);
            });
        }

        it('berücksichtigt nur die ausstehende Trennung des eigenen Clients', () => {
            disconnectDebounceList[AP] = { lc: 0, timeout: undefined };
            try {
                expect(isClientOnline(client({ type: 'WIRELESS', is_wired: false }), ago(FRESH), CONFIG)).to.equal(false);
            } finally {
                delete disconnectDebounceList[AP];
            }
        });
    });
});
