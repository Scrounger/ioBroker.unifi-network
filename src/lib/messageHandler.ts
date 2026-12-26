import _ from "lodash";
import type { NetworkApi } from "./api/network-api.js";
import { API_TIMEOUT } from "./api/network-settings.js";
import type { JsonConfigAutocompleteSendTo } from "./myTypes.js";
import * as tree from './tree/index.js';

/** A pending request is shared this long: the first try and the retry of `retrievData`. */
const SHARE_PENDING_TIMEOUT = 2 * API_TIMEOUT;

interface ControllerList {
    request: Promise<JsonConfigAutocompleteSendTo[]>;
    startedAt: number;
    loaded: boolean;
}

/** Lists read from the controller, by name */
const controllerLists = new Map<string, ControllerList>();

let deviceStateList: JsonConfigAutocompleteSendTo[] | undefined = undefined;
let clientStateList: JsonConfigAutocompleteSendTo[] | undefined = undefined;
let wlanStateList: JsonConfigAutocompleteSendTo[] | undefined = undefined;
let lanStateList: JsonConfigAutocompleteSendTo[] | undefined = undefined;
let firewallGroupStateList: JsonConfigAutocompleteSendTo[] | undefined = undefined;

/**
 * Clears all cached lists, so the next request is built again. Only meant for tests.
 */
export function resetListCachesForTests(): void {
    controllerLists.clear();
    deviceStateList = undefined;
    clientStateList = undefined;
    wlanStateList = undefined;
    lanStateList = undefined;
    firewallGroupStateList = undefined;
}

/**
 * Returns a list of the controller sorted by label. The admin sends one message per table row at the same time, so all
 * of them wait for the same request. A list without data is not kept, the next message asks again. The same applies to
 * a request that hangs, e.g. because the controller stops in the middle of its answer.
 *
 * @param key  key of the list in the cache
 * @param load reads the list from the controller, `undefined` if there is no data
 */
function getControllerList(key: string, load: () => Promise<JsonConfigAutocompleteSendTo[] | undefined>): Promise<JsonConfigAutocompleteSendTo[]> {
    const cached = controllerLists.get(key);

    if (cached && (cached.loaded || Date.now() - cached.startedAt < SHARE_PENDING_TIMEOUT)) {
        return cached.request;
    }

    const entry: ControllerList = {
        startedAt: Date.now(),
        loaded: false,
        request: load()
            .then(list => {
                entry.loaded = list !== undefined;

                return _.orderBy(list ?? [], ['label'], ['asc']);
            })
            .finally(() => {
                if (!entry.loaded && controllerLists.get(key) === entry) {
                    controllerLists.delete(key);
                }
            }),
    };

    controllerLists.set(key, entry);

    return entry.request;
}

export const messageHandler = {
    device: {
        async list(message: ioBroker.Message, adapter: ioBroker.Adapter, ufn: NetworkApi | undefined): Promise<void> {
            const deviceList = await getControllerList('deviceList', async () => {
                const data = (await ufn?.getDevices_V2())?.network_devices;

                if (!data) {
                    return undefined;
                }

                const list: JsonConfigAutocompleteSendTo[] = [];

                for (const device of data) {
                    list.push({
                        label: `${device.name} (${device.mac})`,
                        value: device.mac,
                    });
                }

                return list;
            });

            if (message.callback) {
                adapter.sendTo(message.from, message.command, deviceList, message.callback);
            }
        },
        stateList(message: ioBroker.Message, adapter: ioBroker.myAdapter, ufn: NetworkApi | undefined): void {
            if (deviceStateList === undefined) {
                const states = tree.device.getStateIDs();

                deviceStateList = [];

                if (states) {
                    for (let i = 0; i <= states.length - 1; i++) {

                        if (states[i + 1] && states[i] === adapter.myIob?.getIdWithoutLastPart(states[i + 1])) {
                            deviceStateList.push({
                                label: `[Channel]\t ${states[i]}`,
                                value: states[i],
                            });
                        } else {
                            deviceStateList.push({
                                label: `[State]\t\t ${states[i]}`,
                                value: states[i],
                            });
                        }
                    }
                }

                deviceStateList = _.orderBy(deviceStateList, ['value'], ['asc']);
            }

            if (message.callback) {
                adapter.sendTo(message.from, message.command, deviceStateList, message.callback);
            }
        }
    },
    client: {
        async list(message: ioBroker.Message, adapter: ioBroker.Adapter, ufn: NetworkApi | undefined): Promise<void> {
            const clientList = await getControllerList('clientList', async () => {
                const data = await ufn?.getClients();

                if (!data) {
                    return undefined;
                }

                const list: JsonConfigAutocompleteSendTo[] = [];

                for (const client of data) {
                    const name = client.unifi_device_info_from_ucore?.name || client.display_name || client.name || client.hostname;

                    list.push({
                        label: `${name} (${client.mac})`,
                        value: client.mac,
                    });
                }

                return list;
            });

            if (message.callback) {
                adapter.sendTo(message.from, message.command, clientList, message.callback);
            }
        },
        stateList(message: ioBroker.Message, adapter: ioBroker.myAdapter, ufn: NetworkApi | undefined): void {
            if (clientStateList === undefined) {
                const states = tree.client.getStateIDs();

                clientStateList = [];

                if (states) {
                    for (let i = 0; i <= states.length - 1; i++) {

                        if (states[i + 1] && states[i] === adapter.myIob?.getIdWithoutLastPart(states[i + 1])) {
                            clientStateList.push({
                                label: `[Channel]\t ${states[i]}`,
                                value: states[i],
                            });
                        } else {
                            clientStateList.push({
                                label: `[State]\t\t ${states[i]}`,
                                value: states[i],
                            });
                        }
                    }
                }

                clientStateList = _.orderBy(clientStateList, ['value'], ['asc']);
            }

            if (message.callback) {
                adapter.sendTo(message.from, message.command, clientStateList, message.callback);
            }
        }
    },
    wlan: {
        async list(message: ioBroker.Message, adapter: ioBroker.Adapter, ufn: NetworkApi | undefined): Promise<void> {
            const wlanList = await getControllerList('wlanList', async () => {
                const data = await ufn?.getWlanConfig_V2();

                if (!data) {
                    return undefined;
                }

                const list: JsonConfigAutocompleteSendTo[] = [];

                for (const wlan of data) {
                    list.push({
                        label: wlan.configuration.name,
                        value: wlan.configuration._id as string
                    });
                }

                return list;
            });

            if (message.callback) {
                adapter.sendTo(message.from, message.command, wlanList, message.callback);
            }
        },
        stateList(message: ioBroker.Message, adapter: ioBroker.myAdapter, ufn: NetworkApi | undefined): void {
            if (wlanStateList === undefined) {
                const states = tree.wlan.getStateIDs();

                wlanStateList = [];

                if (states) {
                    for (let i = 0; i <= states.length - 1; i++) {

                        if (states[i + 1] && states[i] === adapter.myIob?.getIdWithoutLastPart(states[i + 1])) {
                            wlanStateList.push({
                                label: `[Channel]\t ${states[i]}`,
                                value: states[i],
                            });
                        } else {
                            wlanStateList.push({
                                label: `[State]\t\t ${states[i]}`,
                                value: states[i],
                            });
                        }
                    }
                }

                wlanStateList = _.orderBy(wlanStateList, ['value'], ['asc']);
            }

            if (message.callback) {
                adapter.sendTo(message.from, message.command, wlanStateList, message.callback);
            }
        }
    },
    lan: {
        async list(message: ioBroker.Message, adapter: ioBroker.Adapter, ufn: NetworkApi | undefined): Promise<void> {
            const lanList = await getControllerList('lanList', async () => {
                const data = await ufn?.getLanConfig_V2();

                if (!data) {
                    return undefined;
                }

                const list: JsonConfigAutocompleteSendTo[] = [];

                for (const lan of data) {
                    list.push({
                        label: `${lan.configuration.name}${lan.configuration.vlan ? ` (VLAN: ${lan.configuration.vlan})` : ''}`,
                        value: lan.configuration._id as string
                    });
                }

                return list;
            });

            if (message.callback) {
                adapter.sendTo(message.from, message.command, lanList, message.callback);
            }
        },
        stateList(message: ioBroker.Message, adapter: ioBroker.myAdapter, ufn: NetworkApi | undefined): void {
            if (lanStateList === undefined) {
                const states = tree.lan.getStateIDs();

                lanStateList = [];

                if (states) {
                    for (let i = 0; i <= states.length - 1; i++) {

                        if (states[i + 1] && states[i] === adapter.myIob?.getIdWithoutLastPart(states[i + 1])) {
                            lanStateList.push({
                                label: `[Channel]\t ${states[i]}`,
                                value: states[i],
                            });
                        } else {
                            lanStateList.push({
                                label: `[State]\t\t ${states[i]}`,
                                value: states[i],
                            });
                        }
                    }
                }

                lanStateList = _.orderBy(lanStateList, ['value'], ['asc']);
            }

            if (message.callback) {
                adapter.sendTo(message.from, message.command, lanStateList, message.callback);
            }
        }
    },
    firewall: {
        group: {
            async list(message: ioBroker.Message, adapter: ioBroker.Adapter, ufn: NetworkApi | undefined): Promise<void> {
                const firewallGroupList = await getControllerList('firewallGroupList', async () => {
                    const data = await ufn?.getFirewallGroup();

                    if (!data) {
                        return undefined;
                    }

                    const list: JsonConfigAutocompleteSendTo[] = [];

                    for (const firewallGroup of data) {
                        list.push({
                            label: `${firewallGroup.name}`,
                            value: firewallGroup._id
                        });
                    }

                    return list;
                });

                if (message.callback) {
                    adapter.sendTo(message.from, message.command, firewallGroupList, message.callback);
                }
            },
            stateList(message: ioBroker.Message, adapter: ioBroker.myAdapter, ufn: NetworkApi | undefined): void {
                if (firewallGroupStateList === undefined) {
                    const states = tree.firewall.group.getStateIDs();

                    firewallGroupStateList = [];

                    if (states) {
                        for (let i = 0; i <= states.length - 1; i++) {

                            if (states[i + 1] && states[i] === adapter.myIob?.getIdWithoutLastPart(states[i + 1])) {
                                firewallGroupStateList.push({
                                    label: `[Channel]\t ${states[i]}`,
                                    value: states[i],
                                });
                            } else {
                                firewallGroupStateList.push({
                                    label: `[State]\t\t ${states[i]}`,
                                    value: states[i],
                                });
                            }
                        }
                    }

                    firewallGroupStateList = _.orderBy(firewallGroupStateList, ['value'], ['asc']);
                }

                if (message.callback) {
                    adapter.sendTo(message.from, message.command, firewallGroupStateList, message.callback);
                }
            }
        }
    }
}