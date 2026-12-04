import { and, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Recording Studio item 37: a hang-up report per recording, from the call log the phone line already keeps (no new
 * cost, nothing new recorded). A call that hung up on a screen counts against every line that screen plays. Calls that
 * ended after booking are not hang-ups. The phone line logs the screen, not the exact second, so a hang-up is "while
 * this screen's lines were playing or waiting for a key".
 */
export type HangupRow = { key: string; screens: string[]; reached: number; hungUp: number; rate: number };

export function hangupRows(events: { callSid: string; kind: string; step: string | null; detail: Record<string, unknown> }[], screens: Record<string, { lines: readonly string[] }>): HangupRow[] {
  const reached = new Map<string, Set<string>>();
  const hung = new Map<string, number>();
  for (const e of events) {
    if (e.kind === "step" && e.step && screens[e.step]) {
      if (!reached.has(e.step)) reached.set(e.step, new Set());
      reached.get(e.step)!.add(e.callSid);
    }
    if (e.kind === "hung_up" && !e.detail.booked) {
      const s = typeof e.detail.lastStep === "string" ? e.detail.lastStep : null;
      if (s && screens[s]) hung.set(s, (hung.get(s) ?? 0) + 1);
    }
  }
  const byKey = new Map<string, HangupRow>();
  for (const [screen, info] of Object.entries(screens)) {
    const r = reached.get(screen)?.size ?? 0;
    const h = hung.get(screen) ?? 0;
    if (!r && !h) continue;
    for (const key of info.lines) {
      const row = byKey.get(key) ?? { key, screens: [], reached: 0, hungUp: 0, rate: 0 };
      row.screens.push(screen);
      row.reached += r;
      row.hungUp += h;
      byKey.set(key, row);
    }
  }
  return [...byKey.values()]
    .map((r) => ({ ...r, rate: r.reached ? Math.round((r.hungUp / r.reached) * 1000) / 10 : 0 }))
    .sort((a, b) => b.hungUp - a.hungUp || b.rate - a.rate || a.key.localeCompare(b.key));
}

export const HANGUP_DAYS = [7, 30, 90] as const;

export async function hangupReport(days = 30, now = new Date()): Promise<HangupRow[]> {
  const since = new Date(now.getTime() - Math.max(1, Math.min(365, days)) * 86_400_000);
  const rows = await db
    .select({ callSid: schema.callEvents.callSid, kind: schema.callEvents.kind, step: schema.callEvents.step, detail: schema.callEvents.detail })
    .from(schema.callEvents)
    .where(and(inArray(schema.callEvents.kind, ["step", "hung_up"]), gte(schema.callEvents.at, since)));
  const { SCREENS } = await import("@/lib/ivr/screens");
  return hangupRows(rows, SCREENS);
}
