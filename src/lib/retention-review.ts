import { and, count, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * O28 (Phase 1): how much old data there is, to help decide how long to keep it. A count only: nothing is deleted,
 * changed or listed by name. Shown in System Status while retentionReviewYears is above 0 (0 = off, the default).
 * Open question for Abraham: should old texts, calls or voicemails be erased after some years (today: kept)?
 */
export type RetentionRow = { label: string; older: number };

export async function retentionReview(years: number, now = new Date()): Promise<RetentionRow[]> {
  if (!(years > 0)) return [];
  const before = new Date(now.getTime() - years * 365.25 * 86_400_000);
  const n = async (q: Promise<{ c: number }[]>) => Number((await q)[0]?.c ?? 0);
  return [
    { label: "Text messages (in and out)", older: await n(db.select({ c: count() }).from(schema.messages).where(lt(schema.messages.createdAt, before))) },
    { label: "Phone calls", older: await n(db.select({ c: count() }).from(schema.callSessions).where(lt(schema.callSessions.startedAt, before))) },
    { label: "Call steps (what was pressed)", older: await n(db.select({ c: count() }).from(schema.callEvents).where(lt(schema.callEvents.at, before))) },
    { label: "Voicemails not deleted", older: await n(db.select({ c: count() }).from(schema.voicemails).where(and(lt(schema.voicemails.createdAt, before), isNull(schema.voicemails.deletedAt)))) },
  ];
}
