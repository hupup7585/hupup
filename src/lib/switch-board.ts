import type { ConfigDef } from "@/lib/config-registry";
import type { AlertDef, AlertRoute } from "@/lib/owner-alert-routes";
import type { CodeSwitchDef } from "@/lib/code-switches";

/**
 * Admin ideas #14 and #15 (Abraham, Dec 4, 2026): the switch board. Every On/Off switch of Admin in one list with
 * its status now and where to change it: the settings (All Settings and their own pages), the Owner alerts and the
 * switches that were in the code. Read only: nothing is changed from this list; each row links to the page that
 * changes it (with its own checks and safety phrase).
 */
export type SwitchSource = "setting" | "alert" | "code";
export type SwitchRow = { source: SwitchSource; key: string; label: string; group: string; on: boolean; startOn: boolean; changed: boolean; paid: boolean; href: string };
export const SOURCE_LABEL: Record<SwitchSource, string> = { setting: "Setting", alert: "Owner Alert", code: "Code Switch" };

const truthy = (v: unknown) => v === true || v === "true";

export function switchBoardRows(
  defs: ConfigDef[],
  settings: Record<string, unknown>,
  alerts: { list: AlertDef[]; routeOf: (id: string) => AlertRoute },
  code: { list: readonly CodeSwitchDef[]; value: (id: string, today: boolean | string) => boolean | string },
  paid: Record<string, string>,
): SwitchRow[] {
  const rows: SwitchRow[] = [];
  for (const d of defs) {
    if (d.type !== "bool") continue;
    const on = truthy(settings[d.key] ?? d.default);
    const startOn = truthy(d.default);
    const href = d.mode === "page" && d.page ? d.page : `/admin/config?q=${encodeURIComponent(d.key)}`;
    rows.push({ source: "setting", key: d.key, label: d.label, group: d.group, on, startOn, changed: on !== startOn, paid: d.key in paid, href });
  }
  for (const a of alerts.list) {
    const on = alerts.routeOf(a.id).on;
    const startOn = !a.defaultOff;
    rows.push({ source: "alert", key: a.id, label: a.label, group: "Owner Alerts", on, startOn, changed: on !== startOn, paid: false, href: "/admin/message-triggers?tab=alerts" });
  }
  for (const c of code.list) {
    const v = code.value(c.id, c.today);
    const isOn = (x: boolean | string) => (typeof x === "boolean" ? x : x !== "off");
    rows.push({ source: "code", key: c.id, label: c.label, group: "Code Switches", on: isOn(v), startOn: isOn(c.today), changed: v !== c.today, paid: false, href: `/admin/config?q=${encodeURIComponent(c.id)}` });
  }
  return rows.sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
}

export type SwitchFilter = { q?: string; state?: "" | "on" | "off" | "changed" | "paid"; group?: string; source?: "" | SwitchSource };

export function filterSwitchRows(rows: SwitchRow[], f: SwitchFilter): SwitchRow[] {
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (f.source && r.source !== f.source) return false;
    if (f.group && r.group !== f.group) return false;
    if (f.state === "on" && !r.on) return false;
    if (f.state === "off" && r.on) return false;
    if (f.state === "changed" && !r.changed) return false;
    if (f.state === "paid" && !r.paid) return false;
    const hay = `${r.label} ${r.key} ${r.group}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function switchCounts(rows: SwitchRow[]) {
  return { all: rows.length, on: rows.filter((r) => r.on).length, off: rows.filter((r) => !r.on).length, changed: rows.filter((r) => r.changed).length, paidOn: rows.filter((r) => r.paid && r.on).length };
}
