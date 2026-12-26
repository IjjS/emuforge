// The columns of a cluster's details, wide enough that a value stays on the line of its copy control.

/** Settings, whose longest copied value is the ID of a subnet or a security group. */
export const SETTING_COLUMNS = { columns: 3, minColumnWidth: 280 } as const;

/** What identifies a cluster or its registration, which holds UUIDs. */
export const IDENTITY_COLUMNS = { columns: 3, minColumnWidth: 340 } as const;
