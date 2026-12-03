/** BK-02: how to tell the customer of a changed delivery time (kept apart so the order page can load it). */
export const CHANGED_TIME_MODES = { none: "No Message", text: "Text", email: "Email", task: "Staff Task: Call Customer" } as const;
export type ChangedTimeMode = keyof typeof CHANGED_TIME_MODES;
