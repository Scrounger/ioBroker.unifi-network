import { expect } from 'chai';
import * as tree from '../../../../src/lib/tree/index.js';
import { createTreeContext, getDefinition } from '../../../../tools/treeTestHelpers.js';

/** One writable state that has a value to restore. Buttons are not included. */
interface WritableState {
    module: { get(): Record<string, unknown> };
    /** Path of the definition, see `getDefinition`. */
    path: string;
    id: string;
    val: unknown;
}

/** Data that fulfils the preconditions of all write functions. */
const DEVICE = {
    _id: 'id-1',
    user_id: 'user-1',
    mac: 'aa:bb:cc:dd:ee:01',
    name: 'Test',
    state: 1,
    port_overrides: [{ port_idx: 1 }],
    radio_table: [{ name: 'wifi0', tx_power_mode: 'auto' }],
};

const STATES: WritableState[] = [
    { module: tree.client, path: 'blocked', id: 'clients.users.c1.blocked', val: true },
    { module: tree.client, path: 'name', id: 'clients.users.c1.name', val: 'Neu' },
    { module: tree.device, path: 'disabled', id: 'devices.d1.disabled', val: true },
    { module: tree.device, path: 'led_override', id: 'devices.d1.led_override', val: 'on' },
    { module: tree.device, path: 'port_table.array.enable', id: 'devices.d1.ports.port_01.enable', val: true },
    { module: tree.device, path: 'port_table.array.poe_enable', id: 'devices.d1.ports.port_01.poe_enable', val: true },
    { module: tree.device, path: 'radio_table.array.tx_power_mode', id: 'devices.d1.radio.0.tx_power_mode', val: 'low' },
    { module: tree.wlan, path: 'enabled', id: 'wlan.w1.enabled', val: true },
    { module: tree.lan, path: 'enabled', id: 'lan.l1.enabled', val: true },
    { module: tree.lan, path: 'internet_access_enabled', id: 'lan.l1.internet_enabled', val: true },
    { module: tree.firewall.group, path: 'name', id: 'firewall.groups.g1.name', val: 'Neu' },
    { module: tree.firewall.group, path: 'group_members', id: 'firewall.groups.g1.group_members', val: '["10.0.0.1"]' },
];

/**
 * Collects the paths of all writable states with a write function, without buttons.
 *
 * @param definitions tree definitions of one level
 * @param prefix path of the level
 */
function writablePaths(definitions: Record<string, any>, prefix = ''): string[] {
    return Object.entries(definitions).flatMap(([key, def]): string[] => {
        const path = `${prefix}${key}`;
        if (def.object || def.array) {
            const type = def.object ? 'object' : 'array';
            return writablePaths(def[type], `${path}.${type}.`);
        }
        return def.writeVal && def.role !== 'button' ? [path] : [];
    });
}

describe('Rückmeldung der Schreibfunktionen', () => {
    it('prüft alle steuerbaren States', () => {
        for (const module of [tree.client, tree.device, tree.wlan, tree.lan, tree.firewall.group]) {
            const tested = STATES.filter(entry => entry.module === module).map(entry => entry.path);
            expect(tested).to.have.members(writablePaths(module.get()));
        }
    });

    for (const { module, path, id, val } of STATES) {
        it(`${id}: meldet angenommene und abgelehnte Befehle`, async () => {
            for (const commandRejected of [false, true]) {
                const ctx = createTreeContext({}, { commandRejected });

                const accepted = await getDefinition(module, path).writeVal(val, id, DEVICE, ctx.stub.adapter);

                expect(ctx.sent).to.have.length(1);
                expect(accepted).to.equal(!commandRejected);
            }
        });
    }

    it('meldet Befehle als abgelehnt, die der Adapter selbst nicht ausführt', async () => {
        const cases: { path: string; id: string; val: unknown; device: Record<string, unknown> }[] = [
            { path: 'port_table.array.enable', id: 'devices.d1.ports.port_01.enable', val: true, device: { ...DEVICE, port_overrides: [] } },
            { path: 'port_table.array.poe_enable', id: 'devices.d1.ports.port_01.poe_enable', val: true, device: { ...DEVICE, port_overrides: [{ port_idx: 1, portconf_id: 'p1' }] } },
            { path: 'radio_table.array.tx_power_mode', id: 'devices.d1.radio.0.tx_power_mode', val: 'low', device: { ...DEVICE, state: 0 } },
        ];

        for (const { path, id, val, device } of cases) {
            const ctx = createTreeContext();

            expect(await getDefinition(tree.device, path).writeVal(val, id, device, ctx.stub.adapter), id).to.equal(false);
            expect(ctx.sent).to.have.length(0);
        }
    });
});
