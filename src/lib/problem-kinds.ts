import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan CR-2-9 + EA-12 (Complete spec p.3, Employee App spec p.4-5; approved by Abraham Dec 3, 2026, 1:39 PM ET):
 * when a driver reports a problem they pick what kind it is. "Not ready for pickup" is listed for the office (no charge
 * is ever added by itself; staff decide). An injury report is the Owner's only: the Secretary's list shows only that
 * one was made. Behind problemTypesOn (All Settings, Delivery, Off = as today: free text only).
 * The kind is kept at the start of the problem note ("Not ready for pickup: ...").
 */
export const PROBLEM_KINDS = { not_ready: "Not ready for pickup", damage: "Item damaged", access: "Cannot get in or no one home", injury: "Injury", other: "Other" } as const;
export type ProblemKind = keyof typeof PROBLEM_KINDS;
export const problemTypesOn = (st: Record<string, unknown> | null | undefined) => st?.problemTypesOn === true;
export const problemKindOf = (v: unknown): ProblemKind | null => (typeof v === "string" && Object.hasOwn(PROBLEM_KINDS, v) ? (v as ProblemKind) : null);
export const withKind = (kind: ProblemKind, note: string) => `${PROBLEM_KINDS[kind]}: ${note}`;
export function kindOfNote(note: string | null | undefined): ProblemKind | null {
  const n = note ?? "";
  for (const [k, label] of Object.entries(PROBLEM_KINDS)) if (n.startsWith(`${label}: `)) return k as ProblemKind;
  return null;
}

export type OpenProblem = { orderId: number; stop: string; at: Date; kind: ProblemKind | null; note: string | null; by: number | null };

/** Problems reported in the last `days` days whose stop has not moved on since (latest event is still the problem). */
export async function openProblems(role: string, now = new Date(), days = 7): Promise<OpenProblem[]> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const recent = await db.select().from(schema.deliveryEvents).where(and(eq(schema.deliveryEvents.stage, "problem"), gte(schema.deliveryEvents.at, since))).orderBy(desc(schema.deliveryEvents.at));
  if (!recent.length) return [];
  const ids = [...new Set(recent.map((r) => r.orderId))];
  const all = await db.select().from(schema.deliveryEvents).where(inArray(schema.deliveryEvents.orderId, ids)).orderBy(desc(schema.deliveryEvents.at), desc(schema.deliveryEvents.id));
  const latest = new Map<string, (typeof all)[number]>();
  for (const e of all) if (!latest.has(`${e.orderId}-${e.stop}`)) latest.set(`${e.orderId}-${e.stop}`, e);
  const out: OpenProblem[] = [];
  for (const e of latest.values()) {
    if (e.stage !== "problem" || e.at < since) continue;
    const kind = kindOfNote(e.note);
    // EA-12: an injury report's words are the Owner's only
    const note = kind === "injury" && role !== "owner" ? null : e.note;
    out.push({ orderId: e.orderId, stop: e.stop, at: e.at, kind, note, by: e.userId });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}
