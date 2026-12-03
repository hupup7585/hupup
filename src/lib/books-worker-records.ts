import { and, eq, gte, isNotNull, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec P2-55 (Abraham, Dec 3, 2026): worker records for the Owner: each active staff member's hourly rate, hours
 * logged in the year (Task Manager time), their value at the rate, what was paid to them in the year (Bookkeeping,
 * People, by the same name), the last payment and how it was paid. Books Options, "Worker Records": "" (today) not
 * shown; "on": Bookkeeping, People shows it to the Owner only. A view: logged time never becomes pay by itself; the
 * Owner decides what to pay and records it as today.
 */
export async function workerRecordsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksWorkerRecords")) === "on";
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export type WorkerRow = { userId: number; name: string; rateCents: number | null; minutes: number; loggedValueCents: number; paidCents: number; lastPaid: string | null; methods: string[] };

export async function workerRecords(year: number): Promise<WorkerRow[]> {
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
  const rates = new Map((await db.select().from(schema.staffRates)).map((r) => [r.userId, r.hourlyCents]));
  const from = new Date(`${year}-01-01T05:00:00Z`);
  const to = new Date(`${year + 1}-01-01T05:00:00Z`);
  const logs = await db
    .select({ userId: schema.timeLogs.userId, minutes: schema.timeLogs.minutes, rate: schema.timeLogs.rateCents })
    .from(schema.timeLogs)
    .where(and(isNotNull(schema.timeLogs.minutes), gte(schema.timeLogs.startedAt, from), lt(schema.timeLogs.startedAt, to)));
  const { entriesBetween } = await import("@/lib/books-reports");
  const pays = (await entriesBetween(`${year}-01-01`, `${year}-12-31`)).filter((e) => e.kind === "contractor");
  return staff
    .map((s) => {
      const mine = logs.filter((l) => l.userId === s.id);
      const paid = pays.filter((e) => norm(e.personName || e.party || "") === norm(s.name));
      return {
        userId: s.id,
        name: s.name,
        rateCents: rates.get(s.id) ?? null,
        minutes: mine.reduce((t, l) => t + (l.minutes ?? 0), 0),
        // each log keeps the rate it was logged at
        loggedValueCents: mine.reduce((t, l) => t + Math.round(((l.minutes ?? 0) * l.rate) / 60), 0),
        paidCents: paid.reduce((t, e) => t + e.amountCents, 0),
        lastPaid: paid.map((e) => e.entryDate).sort().at(-1) ?? null,
        methods: [...new Set(paid.map((e) => e.method ?? "other"))],
      };
    })
    .filter((r) => r.minutes || r.paidCents || r.rateCents !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}
