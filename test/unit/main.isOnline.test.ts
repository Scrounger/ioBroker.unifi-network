/**
 * Abläufe des Online-Status durch den echten Code: onNetworkMessage, eventHandler, updateClients, myIob, onStateChange und
 * die Offline-Prüfung. Die Datensätze und Zeitabstände entsprechen Mitschnitten eines Controllers 11.1.61 (`record:all --client`).
 */
import { expect } from 'chai';
import * as utils from '@iobroker/adapter-core';
import { disconnectDebounceList } from '../../src/lib/clientOnline.js';
import { resetEventHandlerStateForTests } from '../../src/lib/eventHandler.js';
import { myIob } from '../../src/lib/myIob.js';
import { createFakeUfn, createMainInstance, createMainStub, type MainInstance } from '../../tools/mainTestHelpers.js';

type Data = Record<string, unknown>;

const MAC = '02:00:00:00:00:01';
const AP = '02:00:00:00:00:02';
const WLAN = 'wlan1';
const NETWORK = 'net1';
const NAMESPACE = 'unifi-network.0';
const START = Date.UTC(2026, 11, 28, 10, 43, 0);

/** Standardwerte aus io-package.json. */
const DEFAULTS = {
    clientOfflineTimeout: 200,
    vpnOfflineTimeout: 300,
    realTimeApiDebounceTime: 15,
    clientRealtimeDisconnectDebounceTime: 0,
    clientDebouncingList: [],
    deleteClientsOlderThan: 60,
    deleteGuestsOlderThan: 60,
};

const RealDate = Date;
let clock = START;

/** Ersetzt die Uhr, damit Timeouts und Entprellung mit den Standardwerten geprüft werden können. */
function installClock(): void {
    clock = START;
    globalThis.Date = class extends RealDate {
        constructor(...args: unknown[]) {
            super(...((args.length === 0 ? [clock] : args) as [number]));
        }

        static override now(): number {
            return clock;
        }
    } as DateConstructor;
}

/** Simulierter Adapter mit Objekten, States, Timern und verzögert zugestellten State-Änderungen. */
class World {
    readonly instance: MainInstance;
    readonly isGuest: boolean;
    /** Alle geschriebenen Werte von isOnline, aufeinanderfolgende gleiche Werte nur einmal. */
    readonly history: unknown[] = [];
    readonly timers: { callback: () => unknown; due: number; cleared: boolean }[] = [];
    /** Wird vor jedem Schreiben von isOnline aufgerufen. */
    beforeOnlineWrite: ((val: unknown) => Promise<void>) | undefined;
    private readonly stub;
    private readonly objects = new Map<string, unknown>();
    private readonly changes: { id: string; val: unknown }[] = [];

    constructor(isGuest: boolean, config: Data = {}, ufn: Data = {}) {
        this.isGuest = isGuest;
        this.stub = createMainStub({ ...DEFAULTS, ...config });
        const create = (id: string, obj: unknown): Promise<void> => {
            this.stub.objects.add(id);
            this.objects.set(id, obj);
            return Promise.resolve();
        };
        const write = (id: string, state: unknown): Promise<{ notChanged: boolean }> => this.write(id, state);

        this.instance = createMainInstance(this.stub, undefined as unknown as myIob, {
            ufn: createFakeUfn(ufn),
            language: 'en',
            setState: write,
            setStateChanged: write,
            setStateChangedAsync: write,
            setObject: create,
            setObjectNotExistsAsync: create,
            extendObject: create,
            getObjectAsync: (id: string): Promise<unknown> => Promise.resolve(this.objects.get(id)),
            subscribeStatesAsync: (): Promise<void> => Promise.resolve(),
            setTimeout: (callback: () => unknown, delay: number): unknown => {
                const timer = { callback, due: clock + delay, cleared: false };
                this.timers.push(timer);
                return timer;
            },
            clearTimeout: (timer: { cleared: boolean } | undefined): void => {
                if (timer) {
                    timer.cleared = true;
                }
            },
        });
        const translations = { ...utils, I18n: { getTranslatedObject: (text: string): Data => ({ en: text }) } };
        this.instance.myIob = new myIob(this.instance as unknown as ioBroker.Adapter, translations as unknown as typeof utils, []);

        this.instance.cache.wlan[WLAN] = { _id: WLAN, name: 'WLAN', is_guest: isGuest };
        this.stub.objects.add(this.counterId);
    }

    get id(): string {
        return `clients.${this.isGuest ? 'guests' : 'users'}.${MAC}.isOnline`;
    }

    get counterId(): string {
        return `wlan.${WLAN}.connected_${this.isGuest ? 'guests' : 'clients'}`;
    }

    get online(): unknown {
        return this.stub.states.get(this.id);
    }

    get connectedClients(): unknown {
        return this.stub.states.get(this.counterId);
    }

    state(id: string): unknown {
        return this.stub.states.get(id);
    }

    get errors(): string[] {
        return this.stub.errors;
    }

    /**
     * Lässt die Zeit vergehen und führt fällige Timer aus.
     *
     * @param seconds Dauer in Sekunden
     */
    async wait(seconds: number): Promise<void> {
        const end = clock + seconds * 1000;
        for (; ;) {
            const next = this.timers.filter((timer) => !timer.cleared && timer.due <= end).sort((a, b) => a.due - b.due)[0];
            if (!next) {
                break;
            }
            clock = next.due;
            next.cleared = true;
            await next.callback();
            await this.deliver();
        }
        clock = end;
    }

    async send(message: string, data: Data): Promise<void> {
        await this.instance.onNetworkMessage({ meta: { message, rc: 'ok' }, data: [data] });
        await this.deliver();
    }

    async event(state: 'Connected' | 'Disconnected', subsystem: 'wlan' | 'lan' = 'wlan'): Promise<void> {
        const key = `EVT_${subsystem === 'wlan' ? 'W' : 'L'}${this.isGuest ? 'G' : 'U'}_${state}`;
        await this.send('events', { key, [this.isGuest ? 'guest' : 'user']: MAC, subsystem, ...(subsystem === 'wlan' ? { ssid: 'WLAN', ap: AP, ap_name: 'AP' } : {}) });
    }

    /** Offline-Prüfung, die der Adapter alle 30 s ausführt. */
    async offlineCheck(): Promise<void> {
        await this.instance.updateIsOnlineState();
        await this.deliver();
    }

    async start(): Promise<void> {
        await this.instance.updateRealTimeApiData(true);
        await this.deliver();
    }

    /**
     * Vollständiger Datensatz eines mit dem AP verbundenen Clients.
     *
     * @param values abweichende Felder
     */
    connected(values: Data = {}): Data {
        return { ...this.record(), ap_mac: AP, essid: 'WLAN', bssid: AP, radio: 'na', signal: -61, ...values };
    }

    /**
     * Geist: der Client ist weg, der Controller meldet ihn mit frischem last_seen erneut, nur ohne AP-Zuordnung.
     *
     * @param values abweichende Felder
     */
    ghost(values: Data = {}): Data {
        return { ...this.record(), eagerly_discovered: true, rx_packets: 0, tx_packets: 0, wifi_experience_average: 0, ...values };
    }

    /**
     * LAN-Client, hat nie eine AP-Zuordnung.
     *
     * @param values abweichende Felder
     */
    wired(values: Data = {}): Data {
        return { ...this.record(), type: 'WIRED', is_wired: true, wlanconf_id: undefined, ...values };
    }

    private record(): Data {
        return {
            mac: MAC, id: MAC, display_name: 'Handy', hostname: 'handy', ip: '198.18.0.1', type: 'WIRELESS', status: 'online',
            is_guest: this.isGuest, is_wired: false, is_mlo: false, network_id: NETWORK, network_name: 'LAN', wlanconf_id: WLAN,
            last_uplink_mac: AP, last_uplink_name: 'AP', uplink_mac: AP, last_radio: 'na', last_seen: seconds(),
        };
    }

    private async write(id: string, state: unknown): Promise<{ notChanged: boolean }> {
        const val = typeof state === 'object' && state !== null && 'val' in state ? state.val : state;
        if (id === this.id) {
            await this.beforeOnlineWrite?.(val);
        }
        const notChanged = this.stub.states.has(id) && this.stub.states.get(id) === val;
        this.stub.states.set(id, val);
        if (id === this.id && this.history.at(-1) !== val) {
            this.history.push(val);
        }
        this.changes.push({ id, val });
        return { notChanged };
    }

    /** Stellt die eigenen State-Änderungen zu, wie js-controller erst nach dem Schreiben. */
    private async deliver(): Promise<void> {
        for (let change = this.changes.shift(); change; change = this.changes.shift()) {
            await this.instance.onStateChange(`${NAMESPACE}.${change.id}`, { val: change.val, ack: true, from: `system.adapter.${NAMESPACE}` });
        }
    }
}

/**
 * Aktuelle Zeit in Sekunden.
 *
 * @param age Alter in Sekunden
 */
function seconds(age = 0): number {
    return Math.floor(clock / 1000) - age;
}

for (const isGuest of [false, true]) {
    describe(`isOnline-Abläufe: ${isGuest ? 'Gast' : 'Client'}`, () => {
        let world: World;

        /**
         * Erzeugt die Umgebung für einen Test.
         *
         * @param config abweichende Einstellungen
         * @param ufn abweichende API-Methoden
         */
        function create(config: Data = {}, ufn: Data = {}): World {
            world = new World(isGuest, config, ufn);
            return world;
        }

        /**
         * Verbundener Client, der das WLAN verlässt.
         *
         * @param config abweichende Einstellungen
         */
        async function leave(config: Data = {}): Promise<World> {
            create(config);
            await world.send('client:sync', world.connected());
            expect(world.online, 'verbunden').to.equal(true);
            await world.wait(20);
            await world.send('client:sync', world.connected());
            await world.wait(2);
            await world.event('Disconnected');
            return world;
        }

        beforeEach(() => {
            resetEventHandlerStateForTests();
            installClock();
        });

        afterEach(() => {
            globalThis.Date = RealDate;
            resetEventHandlerStateForTests();
            expect(world.errors).to.deep.equal([]);
        });

        describe('Geist nach der Trennung (#172)', () => {
            it('bleibt offline wie im Mitschnitt: Trennung, Geist nach 41 s, danach weitere Geister', async () => {
                await leave();
                expect(world.online).to.equal(false);

                await world.wait(41);
                const lastSeen = seconds(1);
                await world.send('client:sync', world.ghost({ last_seen: lastSeen }));
                expect(world.online).to.equal(false);
                for (let i = 0; i < 20; i++) {
                    await world.wait(1);
                    await world.send('client:sync', world.ghost({ last_seen: lastSeen, wan_usage_bytes: i }));
                }

                expect(world.history).to.deep.equal([true, false]);
            });

            it('bleibt über 2 Stunden offline, wenn der Controller last_seen immer wieder erneuert', async () => {
                await leave();
                for (let i = 0; i < 240; i++) {
                    await world.wait(30);
                    await world.send('client:sync', world.ghost());
                    await world.offlineCheck();
                }
                expect(world.history).to.deep.equal([true, false]);
            });

            it('bleibt ohne Echtzeit-Entprellung offline', async () => {
                await leave({ realTimeApiDebounceTime: 0 });
                await world.send('client:sync', world.ghost());
                await world.wait(1);
                await world.send('client:sync', world.ghost());
                expect(world.history).to.deep.equal([true, false]);
            });

            it('zählt den Client nicht mehr als verbunden im WLAN', async () => {
                await leave();
                expect(world.connectedClients).to.equal(0);
                await world.wait(41);
                await world.send('client:sync', world.ghost());
                expect(world.connectedClients).to.equal(0);
                expect(world.instance.cache.isOnline[MAC].val).to.equal(false);
            });

            it('setzt den Client offline, wenn das Disconnect-Event verloren ging', async () => {
                create();
                await world.send('client:sync', world.connected());
                await world.wait(60);
                await world.send('client:sync', world.ghost());
                expect(world.history).to.deep.equal([true, false]);
                expect(world.connectedClients).to.equal(0);
            });

            it('bleibt offline, wenn nach dem Geist ein user:sync kommt', async () => {
                await leave();
                await world.wait(41);
                await world.send('client:sync', world.ghost());
                await world.wait(5);
                await world.send('user:sync', { mac: MAC, is_guest: isGuest, name: 'Neuer Name', last_seen: seconds() });
                expect(world.history).to.deep.equal([true, false]);
            });

            it('bleibt offline, wenn schon vor dem ersten Geist ein user:sync kommt', async () => {
                await leave();
                await world.wait(5);
                await world.send('user:sync', { mac: MAC, is_guest: isGuest, name: 'Neuer Name', last_seen: seconds(7) });
                expect(world.history).to.deep.equal([true, false]);
            });

            it('user:sync ändert während der Entprellzeit nichts, danach bleibt der Client offline', async () => {
                await leave({ clientRealtimeDisconnectDebounceTime: 15 });
                await world.wait(5);
                await world.send('user:sync', { mac: MAC, is_guest: isGuest, name: 'Neuer Name', last_seen: seconds(7) });
                expect(world.history).to.deep.equal([true]);
                await world.wait(15);
                await world.send('user:sync', { mac: MAC, is_guest: isGuest, name: 'Neuer Name 2', last_seen: seconds(22) });
                expect(world.history).to.deep.equal([true, false]);
            });

            it('bleibt nach dem Connect-Event bei user:sync online, auch wenn noch kein voller Datensatz kam', async () => {
                await leave();
                await world.wait(41);
                await world.send('client:sync', world.ghost());
                await world.wait(5);
                await world.event('Connected');
                await world.send('user:sync', { mac: MAC, is_guest: isGuest, name: 'Neuer Name', last_seen: seconds() });
                expect(world.history).to.deep.equal([true, false, true]);
            });

            it('meldet den Geist im Debug-Log einmal pro Trennung', async () => {
                const messages: string[] = [];
                await leave();
                const log = world.instance.log as unknown as { debug: (message: string) => void };
                log.debug = (message): void => {
                    if (message.includes('without access point')) {
                        messages.push(message);
                    }
                };
                for (let cycle = 1; cycle <= 2; cycle++) {
                    for (let i = 0; i < 5; i++) {
                        await world.wait(41);
                        await world.send('client:sync', world.ghost());
                        // der Controller schickt das Disconnect-Event teils verspätet noch einmal
                        await world.event('Disconnected');
                    }
                    expect(messages).to.have.length(cycle);
                    expect(messages.at(-1)).to.include(`${isGuest ? 'guest' : 'client'} 'Handy' (mac: ${MAC})`);

                    await world.wait(41);
                    await world.send('client:sync', world.connected());
                    await world.event('Connected');
                    expect(world.online).to.equal(true);
                    await world.wait(41);
                    await world.send('client:sync', world.connected());
                    await world.event('Disconnected');
                }
                expect(messages, 'verbundene Datensätze und Events lösen keine Meldung aus').to.have.length(2);
            });

            it('meldet LAN-Clients nicht als Geist', async () => {
                const messages: string[] = [];
                create();
                (world.instance.log as unknown as { debug: (message: string) => void }).debug = (message): void => {
                    messages.push(message);
                };
                await world.send('client:sync', world.wired());
                await world.wait(41);
                await world.send('client:sync', world.wired());
                expect(messages.filter((message) => message.includes('without access point'))).to.deep.equal([]);
                expect(world.online).to.equal(true);
            });

            it('schreibt die übrigen Felder des Geists weiterhin', async () => {
                await leave();
                await world.wait(41);
                await world.send('client:sync', world.ghost({ ip: '198.18.0.99' }));
                expect(world.state(world.id.replace('isOnline', 'ip'))).to.equal('198.18.0.99');
                expect(world.state(world.id.replace('isOnline', 'last_seen'))).to.equal(seconds());
            });
        });

        describe('Wiederverbinden', () => {
            it('wird wie im Mitschnitt online: voller Datensatz 2,4 s vor dem Connect-Event', async () => {
                await leave();
                await world.wait(41);
                const ghostSeen = seconds(1);
                await world.send('client:sync', world.ghost({ last_seen: ghostSeen }));
                await world.wait(77);
                await world.send('client:sync', world.ghost({ last_seen: ghostSeen }));
                expect(world.online).to.equal(false);

                const lastSeen = seconds();
                await world.send('client:sync', world.connected({ last_seen: lastSeen }));
                expect(world.online).to.equal(true);
                await world.wait(2.4);
                await world.event('Connected');
                for (let i = 0; i < 10; i++) {
                    await world.wait(1);
                    await world.send('client:sync', world.connected({ last_seen: lastSeen, wifi_experience_average: i }));
                }

                expect(world.history).to.deep.equal([true, false, true]);
                expect(world.connectedClients).to.equal(1);
            });

            it('wird durch das Connect-Event online, auch wenn die Echtzeit-Entprellung den vollen Datensatz verwirft', async () => {
                await leave();
                await world.wait(41);
                await world.send('client:sync', world.ghost());
                await world.wait(3);
                await world.send('client:sync', world.connected());
                expect(world.online, 'voller Datensatz verworfen').to.equal(false);
                await world.event('Connected');
                expect(world.online).to.equal(true);
                await world.wait(20);
                await world.send('client:sync', world.connected());
                expect(world.history).to.deep.equal([true, false, true]);
            });

            it('wird ohne Connect-Event durch den vollen Datensatz online', async () => {
                await leave();
                await world.wait(41);
                await world.send('client:sync', world.ghost());
                await world.wait(20);
                await world.send('client:sync', world.connected());
                expect(world.online).to.equal(true);
            });

            it('erkennt mehrere Zyklen aus Gehen und Kommen, je Zyklus genau ein Wechsel', async () => {
                await leave();
                for (let i = 0; i < 5; i++) {
                    await world.wait(60);
                    await world.send('client:sync', world.ghost());
                    await world.wait(60);
                    await world.event('Connected');
                    await world.send('client:sync', world.connected());
                    await world.wait(60);
                    await world.send('client:sync', world.connected());
                    await world.event('Disconnected');
                }
                expect(world.history).to.deep.equal([true, ...Array.from({ length: 5 }, () => [false, true]).flat(), false]);
            });
        });

        describe('verbundener Client', () => {
            it('bleibt über eine Stunde mit laufenden Datensätzen online', async () => {
                create();
                for (let i = 0; i < 360; i++) {
                    await world.send('client:sync', world.connected());
                    await world.wait(10);
                    if (i % 3 === 0) {
                        await world.offlineCheck();
                    }
                }
                expect(world.history).to.deep.equal([true]);
            });

            it('wird von der Offline-Prüfung erst nach clientOfflineTimeout auf offline gesetzt', async () => {
                create();
                await world.send('client:sync', world.connected());
                await world.wait(200);
                await world.offlineCheck();
                expect(world.online).to.equal(true);
                await world.wait(1);
                await world.offlineCheck();
                expect(world.online).to.equal(false);
            });

            it('bleibt bei user:sync online', async () => {
                create();
                await world.send('client:sync', world.connected());
                await world.wait(5);
                await world.send('user:sync', { mac: MAC, name: 'Handy', is_guest: isGuest, is_wired: false, last_seen: seconds() });
                expect(world.online).to.equal(true);
            });
        });

        describe('Entprellung der Trennung', () => {
            const DEBOUNCE: [string, Data][] = [
                ['global', { clientRealtimeDisconnectDebounceTime: 60 }],
                ['pro Client', { clientDebouncingList: [{ mac: MAC, debounceTime: 60 }] }],
            ];

            for (const [title, config] of DEBOUNCE) {
                it(`${title}: Geister ändern nichts, nach Ablauf offline und bleibt es`, async () => {
                    await leave(config);
                    await world.wait(41);
                    await world.send('client:sync', world.ghost());
                    expect(world.online, 'während der Entprellung').to.equal(true);

                    await world.wait(18);
                    expect(world.online, 'kurz vor Ablauf').to.equal(true);
                    await world.wait(1);
                    expect(world.online, 'nach Ablauf').to.equal(false);

                    await world.wait(20);
                    await world.send('client:sync', world.ghost());
                    expect(world.history).to.deep.equal([true, false]);
                    expect(disconnectDebounceList).to.deep.equal({});
                });
            }

            it('bleibt durchgehend online, wenn der Client in der Entprellzeit zurückkommt', async () => {
                await leave({ clientRealtimeDisconnectDebounceTime: 60 });
                await world.wait(30);
                await world.send('client:sync', world.ghost());
                await world.wait(10);
                await world.event('Connected');
                await world.wait(100);
                await world.send('client:sync', world.connected());
                expect(world.history).to.deep.equal([true]);
            });

            it('schreibt kein true, wenn ein Geist genau beim Ablauf der Entprellzeit eintrifft', async () => {
                await leave({ clientRealtimeDisconnectDebounceTime: 60, realTimeApiDebounceTime: 0 });
                let injected = false;
                world.beforeOnlineWrite = async (val): Promise<void> => {
                    if (val === false && !injected) {
                        injected = true;
                        await world.instance.updateClients([world.ghost()]);
                    }
                };
                await world.wait(60);
                expect(injected).to.equal(true);
                expect(world.history).to.deep.equal([true, false]);
            });

            it('hält Geister nach einem Neustart im selben Prozess nicht online (Compact Mode)', async () => {
                await leave({ clientRealtimeDisconnectDebounceTime: 60 });
                await world.instance.onUnload((): void => undefined);
                expect(world.timers.every((timer) => timer.cleared)).to.equal(true);

                create({}, { getClientsActive_V2: (): Promise<unknown[]> => Promise.resolve([world.ghost()]) });
                await world.start();
                expect(world.online).to.equal(false);
            });
        });

        describe('Adapterstart', () => {
            const ACTIVE: [string, (w: World) => Data, boolean, number][] = [
                ['verbundener Client', (w): Data => w.connected(), true, 1],
                ['Geist mit frischem last_seen', (w): Data => w.ghost(), false, 0],
                ['Geist mit altem last_seen', (w): Data => w.ghost({ last_seen: seconds(5000) }), false, 0],
                ['LAN-Client', (w): Data => w.wired(), true, 0],
            ];

            for (const [title, record, expected, connected] of ACTIVE) {
                it(`${title} in der Liste der aktiven Clients -> ${expected ? 'online' : 'offline'}`, async () => {
                    create({}, { getClientsActive_V2: (): Promise<unknown[]> => Promise.resolve([record(world)]) });
                    await world.start();
                    expect(world.history).to.deep.equal([expected]);
                    expect(world.instance.cache.isOnline[MAC].val).to.equal(expected);
                    expect(world.connectedClients).to.equal(connected);
                });
            }

            it('WLAN-Client aus der Historie ist offline, auch wenn er gerade erst gegangen ist', async () => {
                create({}, { getClientsHistory_V2: (): Promise<unknown[]> => Promise.resolve([world.ghost({ status: 'offline', eagerly_discovered: undefined, last_seen: seconds(30) })]) });
                await world.start();
                expect(world.online).to.equal(false);
            });

            it('Client aus der Historie wird beim Verbinden online', async () => {
                create({}, { getClientsHistory_V2: (): Promise<unknown[]> => Promise.resolve([world.ghost({ status: 'offline', last_seen: seconds(5000) })]) });
                await world.start();
                await world.wait(30);
                await world.send('client:sync', world.connected());
                await world.event('Connected');
                expect(world.history).to.deep.equal([false, true]);
                expect(world.connectedClients).to.equal(1);
            });

            it('zur Laufzeit neu entdeckter Geist ist offline, ein neuer verbundener Client online', async () => {
                create();
                await world.send('client:sync', world.ghost());
                expect(world.online).to.equal(false);
                expect(world.connectedClients).to.equal(0);

                create();
                await world.send('client:sync', world.connected());
                expect(world.online).to.equal(true);
            });
        });

        describe('LAN-Client', () => {
            it('bleibt ohne AP-Daten online und wird durch die Events geschaltet', async () => {
                create();
                for (let i = 0; i < 20; i++) {
                    await world.send('client:sync', world.wired());
                    await world.wait(20);
                    await world.offlineCheck();
                }
                expect(world.history).to.deep.equal([true]);

                await world.event('Disconnected', 'lan');
                expect(world.online).to.equal(false);
                await world.wait(30);
                await world.event('Connected', 'lan');
                expect(world.online).to.equal(true);
            });

            it('wird nach clientOfflineTimeout ohne Kontakt offline', async () => {
                create();
                await world.send('client:sync', world.wired());
                await world.wait(201);
                await world.offlineCheck();
                expect(world.online).to.equal(false);
            });
        });
    });
}

describe('isOnline-Abläufe: VPN', () => {
    const IP = '198.18.0.50';
    const ID = `clients.vpn.${NETWORK}.${IP.replaceAll('.', '_')}.isOnline`;

    beforeEach(() => {
        installClock();
    });

    afterEach(() => {
        globalThis.Date = RealDate;
    });

    it('folgt weiterhin dem Status des Controllers, ohne AP-Daten zu verlangen', async () => {
        const world = new World(false);
        const vpn = (status: string): Data => ({ type: 'VPN', ip: IP, name: 'Laptop', network_id: NETWORK, network_name: 'VPN', status, is_wired: false, last_seen: seconds() });

        await world.send('vpn-users:sync', vpn('online'));
        expect(world.state(ID)).to.equal(true);
        await world.wait(30);
        await world.send('vpn-users:sync', vpn('offline'));
        expect(world.state(ID)).to.equal(false);
        await world.wait(30);
        await world.send('vpn-users:sync', vpn('online'));
        expect(world.state(ID)).to.equal(true);
        expect(world.errors).to.deep.equal([]);
    });
});
