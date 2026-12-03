export interface Firewall {
    hourly: Array<FirewallGroup>;
}

export interface FirewallGroup {
    group_members: string[]
    name: string
    site_id: string
    _id: string
    group_type: string
    short_id?: number
}