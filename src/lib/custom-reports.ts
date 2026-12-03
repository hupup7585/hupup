import type { Role } from "@/lib/db/schema";
import { REPORTS, type ReportParams } from "@/lib/reports";
import type { Sheet } from "@/lib/xlsx";

/**
 * Item 71 (new plan, Abraham, Dec 2, 2026): reports the Owner makes on the Reports page: start from one of the built-in
 * reports, choose and order its columns, set a status filter, and choose who may download it. Kept in the setting
 * "customReports"; the built-in reports stay as they are (R5). The Owner may always download every report.
 */
/** The reports a custom one can start from, with their columns (a test checks these match the built reports). */
export const REPORT_COLUMNS: Record<string, string[]> = {
  bookings: ["Order", "Status", "Channel", "Event date", "Pickup date", "Customer", "Phone", "Address", "Items", "Subtotal ($)", "Paid ($)", "Notes"],
  payments: ["Order", "Event date", "Status", "Customer", "Phone", "Subtotal ($)", "Total ($)", "Paid ($)", "Refunded ($)", "Balance ($)", "Method", "Sola reference", "Last updated"],
  customers: ["Name", "Phone", "Email", "Address", "Bookings", "Last event date", "Promotional texts", "Replied STOP", "Customer since"],
  deliveries: ["Date", "Type", "Order", "Status", "Time", "Customer", "Phone", "Address", "Items"],
  calls: ["Started", "Ended", "From", "Caller name", "Outcome", "Status", "Order", "Order status"],
};
const isBase = (b: string) => Object.hasOwn(REPORT_COLUMNS, b) && Object.hasOwn(REPORTS, b);

export type CustomReport = { id: string; name: string; base: string; columns: string[]; status: string; roles: Role[]; on: boolean };

const clean = (s: unknown, max = 60) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const ROLES: Role[] = ["owner", "secretary", "delivery"];

export function parseCustomReports(raw: unknown): CustomReport[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: CustomReport[] = [];
  for (const r of v as Record<string, unknown>[]) {
    const id = clean(r?.id, 40);
    const base = clean(r?.base, 40);
    if (!/^r_[a-z0-9_]{1,36}$/.test(id) || !isBase(base) || out.some((x) => x.id === id)) continue;
    // Audit (Dec 3, 2026): Delivery never sees money, so a report is never given to the delivery role (its base reports
    // all carry amounts); the Owner may still share one with the Secretary
    const roles = [...new Set(["owner", ...(Array.isArray(r.roles) ? r.roles.map(String) : [])])].filter((x): x is Role => ROLES.includes(x as Role) && x !== "delivery");
    out.push({ id, name: clean(r.name) || REPORTS[base].title, base, columns: Array.isArray(r.columns) ? [...new Set(r.columns.map((c) => clean(c, 80)))].filter((c) => REPORT_COLUMNS[base].includes(c)) : [], status: clean(r.status, 30), roles, on: r.on !== false });
  }
  return out;
}

export const customReports = (st: Record<string, unknown> | null | undefined) => parseCustomReports(st?.customReports);

/** Check a list from the Reports page. */
export function cleanCustomReports(list: CustomReport[]): { list: CustomReport[]; error?: string } {
  for (const r of list ?? []) {
    if (!clean(r?.name)) return { list: [], error: "Every report needs a name." };
    if (!isBase(String(r?.base))) return { list: [], error: `"${clean(r?.name)}": choose what it starts from.` };
    if (!Array.isArray(r.columns) || !r.columns.length) return { list: [], error: `"${clean(r.name)}": choose at least one column.` };
  }
  if ((list ?? []).length > 50) return { list: [], error: "At most 50 reports." };
  const parsed = parseCustomReports(list);
  // audit Dec 2, 2026: columns the report does not have are dropped, so a report left with none was saved and
  // downloaded as an empty sheet; and a repeated id used to drop the second report without a word
  if (parsed.length !== (list ?? []).length) return { list: [], error: "One report could not be read (a repeated or broken id). Remove it and add it again." };
  const empty = parsed.find((r) => !r.columns.length);
  if (empty) return { list: [], error: `"${empty.name}": choose at least one column.` };
  return { list: parsed };
}

export const newReportId = (name: string, taken: string[]) => {
  const base = `r_${clean(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "report"}`;
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}_${i}`;
  return id;
};

/** Keep only the chosen columns, in the chosen order (a column the base no longer has is left out). */
export function pickColumns(sheet: Sheet, columns: string[]): Sheet {
  const idx = columns.map((c) => sheet.header.indexOf(c)).filter((i) => i >= 0);
  return { name: sheet.name, header: idx.map((i) => sheet.header[i]), rows: sheet.rows.map((row) => idx.map((i) => row[i])) };
}

/** A custom report by its key ("custom-<id>"), if it is on and this role may download it. */
export function customReportFor(key: string, role: Role, st: Record<string, unknown> | null | undefined): { report: { title: string; file: string; build: (p: ReportParams) => Promise<Sheet[]> } } | { error: string; status: number } | null {
  if (!key.startsWith("custom-")) return null;
  const r = customReports(st).find((x) => `custom-${x.id}` === key);
  if (!r || !r.on) return { error: "Unknown report", status: 404 };
  if (role !== "owner" && !r.roles.includes(role)) return { error: "You don't have access to this report", status: 403 };
  const base = REPORTS[r.base];
  return {
    report: {
      title: r.name,
      file: `hupup-${r.id.slice(2).replace(/_/g, "-")}`,
      build: async (p) => {
        const sheets = await base.build({ ...p, status: p.status || r.status || undefined });
        return sheets.length ? [pickColumns(sheets[0], r.columns)] : [];
      },
    },
  };
}
