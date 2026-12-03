import type { NetworkDeviceSupervisor } from './network-types-device.js';

export interface NetworkClient {
    _id?: string
    _is_guest_by_uap?: boolean
    _is_guest_by_ugw?: boolean
    _is_guest_by_usw?: boolean
    _last_reachable_by_gw?: number
    _last_seen_by_uap?: number
    _last_seen_by_ugw?: number
    _last_seen_by_usw?: number
    _uptime_by_uap?: number
    _uptime_by_ugw?: number
    _uptime_by_usw?: number
    anomalies: number
    anon_client_id?: string
    ap_mac?: string                                         // same as last_uplink_mac
    assoc_time: number
    authorized: boolean
    blocked?: boolean
    bssid?: string
    ccq?: number
    channel?: number
    channel_width?: number
    dev_cat?: number
    dev_family?: number
    dev_id?: number
    dev_id_override?: number | string
    dev_vendor?: number
    device_name?: string
    dhcpend_time?: number
    disconnect_timestamp?: number                           // API
    display_name?: string
    essid?: string
    fingerprint?: NetworkClientFingerprint
    fingerprint_engine_version?: string
    fingerprint_override?: boolean
    fingerprint_source?: number
    first_seen: number
    fixed_ap_enabled?: boolean
    fixed_ap_mac?: string
    fixed_ip: string
    fw_version?: string
    gw_mac: string
    gw_vlan?: number
    hostname: string
    hostname_source?: string
    id: string
    idletime?: number
    ip: string
    ipv6_address: string[],
    is_11r?: boolean
    is_allowed_in_visual_programming?: boolean
    is_guest: boolean
    is_mlo: boolean
    is_wired?: boolean
    last_connection_network_id?: string                         // API
    last_connection_network_name?: string                       // API
    last_ip?: string
    last_ipv6?: string[]
    last_radio?: string
    last_seen: number
    last_uplink_mac?: string
    last_uplink_name?: string
    latest_assoc_time: number
    local_dns_record: string
    local_dns_record_enabled: boolean
    mac: string
    mimo?: string
    model_name?: string
    name?: string
    network?: string
    network_id: string                                          // API + WS
    network_name?: string                                       // WS
    noise?: number
    noted: boolean
    nss?: number
    oui: string
    powersave_enabled?: boolean
    qos_policy_applied?: boolean
    radio?: string
    radio_name?: string
    radio_proto?: string
    rate_imbalance?: number
    remote_ip?: string
    rssi?: number
    rx_bytes?: number
    "rx_bytes-r"?: number
    rx_packets: number
    rx_rate: number
    satisfaction?: number
    satisfaction_avg?: NetworkClientSatisfactionAvg
    satisfaction_now?: number
    satisfaction_real?: number
    satisfaction_reason?: number
    score?: number
    signal?: number
    site_id: string
    status?: string                                     // WS - not working, no offline status on change
    sw_port?: number
    tags?: string[]
    tx_bytes: number
    "tx_bytes-r"?: number
    tx_mcs?: number
    tx_mcs_index?: number
    tx_packets: number
    tx_power?: number
    tx_rate?: number
    tx_retries?: number
    tx_retry_burst_count?: number
    type?: string
    unifi_device?: boolean
    unifi_device_info?: NetworkClientUnifiDeviceInfo
    unifi_device_info_from_ucore?: NetworkClientUnifiDeviceUcore
    uplink_mac?: string
    uptime: number
    usage_bytes?: number
    use_fixedip: boolean
    user_group_id_computed?: string
    user_id: string
    usergroup_id: string
    virtual_network_override_enabled: boolean
    virtual_network_override_id: string,
    vpn_interface?: string
    vpn_type?: string
    vlan: number
    wifi_experience_average?: number
    wifi_experience_score?: number
    wifi_tx_attempts?: number
    wifi_tx_dropped?: number
    wifi_tx_retries_percentage?: number
    "wired-rx_bytes"?: number
    "wired-rx_bytes-r"?: number
    "wired-rx_packets"?: number
    "wired-tx_bytes"?: number
    "wired-tx_bytes-r"?: number
    "wired-tx_packets"?: number
    wired_rate_mbps?: number
    wlanconf_id?: string
    product_shortname?: string
    shared_usage_bytes?: number
    support_wol?: boolean
    traffic_shares?: number
    wan_usage_bytes?: number
    device_supervisor?: NetworkDeviceSupervisor
}

export interface NetworkClientSatisfactionAvg {
    count: number
    total: number
}

export interface NetworkClientFingerprint {
    computed_dev_id: number
    computed_engine: number
    dev_cat: number
    dev_family: number
    dev_id: number
    dev_id_override: number
    dev_vendor: number
    has_override: boolean
}

export interface NetworkClientUnifiDeviceInfo {
    icon_filename: string
    icon_resolutions: number[][]
    view_in_application: boolean
}

export interface NetworkClientUnifiDeviceUcore {
    computed_model: string
    device_state: string
    fw_status: string
    fw_version: string
    icon_filename: string
    icon_resolutions: number[][]
    icons: NetworkClientUnifiDeviceUcoreIcon[]
    managed: boolean
    name: string
    product_line: string
    product_model: string
    product_shortname: string
    view_in_application: boolean
}

export interface NetworkClientUnifiDeviceUcoreIcon {
    height: number
    url: string
    width: number
}