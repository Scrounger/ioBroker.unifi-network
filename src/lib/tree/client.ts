import dayjs from 'dayjs';
import { ApiEndpoints } from '../api/network-api.js';
import type { NetworkClientFingerprint } from '../api/network-types-client.js';
import * as myHelper from '../helper.js';
import type { myTreeDefinition } from '../myIob.js';
import type { myNetworkClient } from '../myTypes.js';

export namespace client {
    let keys: string[] | undefined = undefined;

    export const idChannel = 'clients';
    export const nameChannel = 'client devices';

    export const idChannelUsers = `${idChannel}.users`;
    export const nameChannelUsers = 'users';

    export const idChannelGuests = `${idChannel}.guests`;
    export const nameChannelGuests = 'guests';

    export const idChannelVpn = `${idChannel}.vpn`;
    export const nameChannelVpn = 'vpn clients';

    export function get(): { [key: string]: myTreeDefinition<any, myNetworkClient, ioBroker.myAdapter> } {
        return {
            // authorized: {                                //-- > just kicks the client, use case ???
            //     iobType: 'boolean',
            //     name: 'client is authorized',
            //     read: true,
            //     write: true,
            //     conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
            //         // only wired and wireless clients
            //         return objDevice.is_guest;
            //     },
            //     async writeVal(val: boolean, id: string, device: myNetworkClient, adapter: ioBroker.myAdapter): Promise<void> {
            //         const logPrefix = `[tree.client.authorized]`;

            //         const result = await adapter.ufn.sendData(`${adapter.ufn.getApiEndpoint(ApiEndpoints.clientCommand)}`, { cmd: val ? 'authorize-guest' : 'unauthorize-guest', mac: device.mac.toLowerCase() });

            //         await adapter.ufn.checkCommandSuccessful(result, logPrefix, `${val ? 'authorize guest' : 'unauthorize guest'} - '${device.name}' (mac: ${device.mac})`);
            //     },
            // },
            blocked: {
                iobType: 'boolean',
                name: 'client is blocked',
                read: true,
                write: true,
                async writeVal(val: boolean, id: string, device: myNetworkClient, adapter: ioBroker.myAdapter): Promise<void> {
                    const logPrefix = `[tree.client.blocked]`;

                    const result = await adapter.ufn?.sendData(`${adapter.ufn.getApiEndpoint(ApiEndpoints.clientCommand)}`, { cmd: val ? 'block-sta' : 'unblock-sta', mac: device.mac.toLowerCase() });

                    await adapter.ufn?.checkCommandSuccessful(result, logPrefix, `${val ? 'block' : 'unblock'} - '${device.name}' (mac: ${device.mac})`);
                },
            },
            channel: {
                iobType: 'number',
                name: 'channel'
            },
            channel_name: {
                id: 'channel_frequency',
                iobType: 'string',
                name: 'channel name',
                valFromProperty: 'radio_name',
                readVal(val: string, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    return myHelper.radio_nameToFrequency(val, adapter);
                }
            },
            essid: {
                iobType: 'string',
                name: 'WLAN SSID'
            },
            first_seen: {
                iobType: 'number',
                name: 'first seen'
            },
            hostname: {
                iobType: 'string',
                name: 'hostname'
            },
            imageUrl: {
                iobType: 'string',
                name: 'image url',
                expert: true,
                subscribeMe: true,
                valFromProperty: 'fingerprint',
                required: true,
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return adapter.config.clientImageDownload && (objDevice?.type === undefined || objDevice?.type !== "VPN");
                },
                async readVal(val: NetworkClientFingerprint, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): Promise<ioBroker.StateValue> {
                    let url = null;

                    if (device.fingerprint && adapter.config.clientImageDownload) {
                        if (device.unifi_device_info && device.unifi_device_info.icon_filename) {
                            url = `https://static.ui.com/fingerprint/ui/icons/${device.unifi_device_info.icon_filename}_257x257.png?q=100`
                        } else if (Object.hasOwn(device.fingerprint, 'computed_engine')) {
                            if (Object.hasOwn(device.fingerprint, 'dev_id_override')) {
                                url = `https://static.ui.com/fingerprint/${device.fingerprint.computed_engine}/${device.fingerprint.dev_id_override}_257x257.png?q=100`
                            } else if (Object.hasOwn(device.fingerprint, 'dev_id')) {
                                url = `https://static.ui.com/fingerprint/${device.fingerprint.computed_engine}/${device.fingerprint.dev_id}_257x257.png?q=100`
                            }
                        }

                        if (url) {
                            await adapter.checkImageDownload(id, url);
                        }
                    }
                    return url;
                }
            },
            image: {
                id: 'image',
                iobType: 'string',
                name: 'base64 image',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.type === undefined || objDevice?.type !== "VPN";
                }
            },
            // is_guest: {
            //     iobType: 'boolean',
            //     name: 'is guest'
            // },
            is_wired: {
                iobType: 'boolean',
                name: 'is wired'
            },
            ip: {
                iobType: 'string',
                name: 'ip address',
                required: true
            },
            ipv6_address: {
                id: 'ipv6',
                iobType: 'string',
                name: 'IPv6 address',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.ipv6_address && objDevice?.ipv6_address.length > 0;
                },
                readVal(val: any, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    return JSON.stringify(val);
                },
            },
            isOnline: {
                id: 'isOnline',
                iobType: 'boolean',
                name: 'Is client online',
                valFromProperty: 'last_seen',
                subscribeMe: true,
                required: true,
                updateTs: true,
                readVal(val: number, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    const diff = dayjs().diff(val * 1000, 'second');
                    if (device.type !== 'VPN') {
                        // The controller re-emits disconnected WLAN clients as eagerly discovered records:
                        // last_seen is refreshed, but ap_mac and essid are missing. Such records must not
                        // overwrite the event-driven isOnline state with true. Keep the cached state instead.
                        const isWireless = device.is_wired === false || device.type === 'WIRELESS';
                        if (isWireless && !device.ap_mac && !device.essid) {
                            return adapter.cache?.isOnline?.[device.mac]?.val === true;
                        }
                        return diff <= adapter.config.clientOfflineTimeout;
                    } else {
                        if (device.status) {
                            return device.status === 'online';
                        }
                        return diff <= adapter.config.vpnOfflineTimeout;
                    }
                }
            },
            last_ipv6: {
                iobType: 'string',
                name: 'last IPv6 address',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.last_ipv6 && objDevice?.last_ipv6.length > 0 || false;
                },
                readVal(val: any, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    return JSON.stringify(val);
                },
            },
            last_seen: {
                iobType: 'number',
                name: 'last seen',
                required: true
            },
            last_uplink_mac: {
                id: 'uplink_mac',
                iobType: 'string',
                name: 'mac address of the connected access point or switch',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.type === undefined || objDevice?.type !== "VPN";
                }
            },
            last_uplink_name: {
                id: 'uplink_name',
                iobType: 'string',
                name: 'name of the connected access point or switch',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.type === undefined || objDevice?.type !== "VPN";
                }
            },
            sw_port: {
                id: 'uplink_port',
                iobType: 'number',
                name: 'port of the connected switch',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired clients
                    return (objDevice?.is_wired && objDevice?.type === undefined) || objDevice?.type === "WIRED";
                }
            },
            mac: {
                iobType: 'string',
                name: 'mac address',
                required: true
            },
            model_name: {
                id: 'model',
                iobType: 'string',
                name: 'model name',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.type === undefined || objDevice?.type !== "VPN";
                },
            },
            name: {
                iobType: 'string',
                name: 'device name',
                read: true,
                write: true,
                async writeVal(val: string, id: string, device: myNetworkClient, adapter: ioBroker.myAdapter): Promise<void> {
                    const logPrefix = `[tree.client.name]`;

                    const result = await adapter.ufn?.sendData(`${adapter.ufn.getApiEndpoint(ApiEndpoints.clients)}/${device.user_id.trim()}`, { name: val }, 'PUT');

                    await adapter.ufn?.checkCommandSuccessful(result, logPrefix, `set name - '${device.name}' (mac: ${device.mac}, new name: ${val})`);
                }
            },
            network_id: {
                iobType: 'string',
                name: 'network id'
            },
            network_members_group_ids: {
                //ToDo: writeable and best case selectable groups
                id: 'network_members_group',
                iobType: 'string',
                name: 'network member groups',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.type !== "VPN";
                },
                readVal(val: any, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    return JSON.stringify(val);
                },
            },
            network_name: {
                iobType: 'string',
                name: 'network name'
            },
            radio: {
                iobType: 'string',
                name: 'radio',
                valFromProperty: 'radio_proto'
            },
            radio_name: {
                id: 'radio_name',
                iobType: 'string',
                name: 'radio name',
                valFromProperty: 'radio_proto',
                readVal(val: string, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    if (val) {
                        if (val === 'ax') {
                            return 'WiFi 6'
                        }
                        if (val === 'ac') {
                            return 'WiFi 5'
                        }
                        if (val === 'ng') {
                            return 'WiFi 4'
                        }
                        if (val === 'n') {
                            return 'WiFi 4'
                        }
                        if (val === 'g') {
                            return 'WiFi 3'
                        }
                        if (val === 'b') {
                            return 'WiFi 2'
                        }
                        if (val === 'a') {
                            return 'WiFi 1'
                        }
                    }

                    return 'tbd'
                }
            },
            reconnect: {
                id: 'reconnect',
                iobType: 'boolean',
                name: 'reconnect client',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wireless clients
                    return (!objDevice?.is_wired && objDevice?.type === undefined) || objDevice?.type === 'WIRELESS';
                },
                read: false,
                write: true,
                role: 'button',
                async writeVal(val: boolean, id: string, device: myNetworkClient, adapter: ioBroker.myAdapter): Promise<void> {
                    const logPrefix = `[tree.client.reconnect]`;

                    const result = await adapter.ufn?.sendData(`${adapter.ufn.getApiEndpoint(ApiEndpoints.clientCommand)}`, { cmd: 'kick-sta', mac: device.mac.toLowerCase() });

                    await adapter.ufn?.checkCommandSuccessful(result, logPrefix, `reconnect - '${device.name}' (mac: ${device.mac})`, id);
                },
            },
            remote_ip: {
                iobType: 'string',
                name: 'remote ip',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wireless clients
                    return objDevice?.type === 'VPN';
                },
            },
            // remove: {
            //     id: 'remove',
            //     iobType: 'boolean',
            //     name: 'remove client from controller',
            //     read: false,
            //     write: true,
            //     role: 'button'
            // },
            rx_bytes: {
                iobType: 'number',
                name: 'RX Bytes',
                unit(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): string {
                    if (objDevice?.type === 'VPN') {
                        return 'MB';
                    } else {
                        return 'GB';
                    }
                },
                readVal(val: number, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    if (device?.type === 'VPN') {
                        return Math.round(val / 1000 / 1000 * 1000) / 1000;
                    } else {
                        return Math.round(val / 1000 / 1000 / 1000 * 1000) / 1000;
                    }
                }
            },
            rx_rate: {
                iobType: 'number',
                name: 'Rx Rate',
                unit: 'mbps',
                readVal(val: number, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    return Math.round(val / 1000);
                }
            },
            signal: {
                iobType: 'number',
                name: 'signal',
                unit: 'dBm'
            },
            tx_bytes: {
                iobType: 'number',
                name: 'TX Bytes',
                unit(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): string {
                    if (objDevice?.type === 'VPN') {
                        return 'MB';
                    } else {
                        return 'GB';
                    }
                },
                readVal(val: number, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    if (device?.type === 'VPN') {
                        return Math.round(val / 1000 / 1000 * 1000) / 1000;
                    } else {
                        return Math.round(val / 1000 / 1000 / 1000 * 1000) / 1000;
                    }
                }
            },
            tx_rate: {
                iobType: 'number',
                name: 'Tx Rate',
                unit: 'mbps',
                readVal(val: number, adapter: ioBroker.myAdapter, device: myNetworkClient, channel: myNetworkClient, id: string): ioBroker.StateValue {
                    return Math.round(val / 1000);
                }
            },
            type: {
                iobType: 'string',
                name: 'client type',
                states: {
                    "WIRED": 'LAN',
                    "WIRELESS": 'WLAN',
                    "VPN": 'VPN'
                }
            },
            uptime: {
                iobType: 'number',
                name: 'uptime',
                unit: 's',
                required: true,
            },
            vlan: {
                id: 'network_vlan',
                iobType: 'number',
                name: 'VLAN number',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired and wireless clients
                    return objDevice?.type === undefined || objDevice?.type !== "VPN";
                },
            },
            wired_rate_mbps: {
                id: 'speed',
                iobType: 'number',
                name: 'wired speed',
                unit: 'mbps',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wired clients
                    return (objDevice?.is_wired && objDevice?.type === undefined) || objDevice?.type === "WIRED";
                },
            },
            wifi_experience_average: {
                id: 'wlan_experience',
                iobType: 'number',
                name: 'experience',
                unit: '%',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wireless clients
                    return (!objDevice?.is_wired && objDevice?.type === undefined) || objDevice?.type === 'WIRELESS'
                },
            },
            wifi_tx_retries_percentage: {
                id: 'wlan_tx_retries',
                iobType: 'number',
                name: 'TX Retries',
                unit: '%',
                conditionToCreateState(objDevice: myNetworkClient, objChannel: myNetworkClient, adapter: ioBroker.myAdapter): boolean {
                    // only wireless clients
                    return (!objDevice?.is_wired && objDevice?.type === undefined) || objDevice?.type === 'WIRELESS';
                },
            },
        }
    }

    export function getKeys(): string[] {
        if (keys === undefined) {
            keys = myHelper.getAllKeysOfTreeDefinition(get());
            // manual add keys here:
            keys.push(...['fingerprint.computed_engine', 'fingerprint.dev_id_override', 'fingerprint.dev_id', 'fingerprint.has_override']);
        }

        return keys
    }

    export function getStateIDs(): string[] {
        return myHelper.getAllIdsOfTreeDefinition(get());
    }
}