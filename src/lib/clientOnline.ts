/**
 * Rules for the online state of clients, guests and VPN clients.
 *
 * Connect and disconnect events set `isOnline` directly (eventHandler.ts), because the controller names the state there.
 * In all other cases the state is derived from the client data with the functions below.
 *
 * This file must not import the tree definitions or eventHandler.ts, both of them use it.
 */
import dayjs from 'dayjs';
import type { myNetworkClient } from './myTypes.js';

/** Client fields that decide about the online state. */
type OnlineRelevantClient = Pick<myNetworkClient, 'mac' | 'type' | 'status' | 'is_wired' | 'ap_mac' | 'essid'>;

/** Settings that decide about the online state. */
type OnlineConfig = Pick<ioBroker.AdapterConfig, 'clientOfflineTimeout' | 'vpnOfflineTimeout'>;

/**
 * Pending client disconnects per MAC address. While an entry exists, the offline state is delayed by the debounce time.
 */
export const disconnectDebounceList: { [mac: string]: { lc: number, timeout: ioBroker.Timeout | null | undefined } } = {};

/**
 * Checks whether the last contact is longer ago than the offline timeout. An invalid `lastSeen` counts as expired.
 *
 * @param lastSeen last contact (unix timestamp in seconds)
 * @param offlineTimeout offline timeout in seconds
 */
export function isLastSeenExpired(lastSeen: number, offlineTimeout: number): boolean {
    return !(dayjs().diff(lastSeen * 1000, 'second') <= offlineTimeout);
}

/**
 * Checks whether a client is a WLAN client without a connection to an access point.
 *
 * The controller re-sends WLAN clients that already left (`eagerly_discovered`). Such a record has the status `online` and
 * a fresh `last_seen`, only `ap_mac` and `essid` are missing. `last_uplink_mac` still names the previous access point.
 * LAN clients never have an access point, so only clients that are explicitly not wired are checked.
 *
 * @param client complete client data, not only the changed properties
 */
export function isWirelessWithoutAccessPoint(client: OnlineRelevantClient): boolean {
    return client.type !== 'VPN' && client.is_wired === false && !client.ap_mac && !client.essid;
}

/**
 * Derives the online state from the data of a client.
 *
 * @param client complete client data, not only the changed properties
 * @param lastSeen last contact (unix timestamp in seconds)
 * @param config adapter config with the offline timeouts
 */
export function isClientOnline(client: OnlineRelevantClient, lastSeen: number, config: OnlineConfig): boolean {
    if (client.type === 'VPN') {
        return client.status ? client.status === 'online' : !isLastSeenExpired(lastSeen, config.vpnOfflineTimeout);
    }

    if (isWirelessWithoutAccessPoint(client)) {
        // a pending disconnect keeps the client online until its debounce time expires
        return disconnectDebounceList[client.mac] !== undefined;
    }

    return !isLastSeenExpired(lastSeen, config.clientOfflineTimeout);
}
