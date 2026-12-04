import { and, desc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { kinds, localISO } from "@/lib/jewish-calendar";

/**
 * Q17 (built, Abraham's choice): Books Options "Email the Owner's Alerts". Empty (today): the alerts are only shown on
 * Bookkeeping, Overview. "daily": the daily job also emails the Owner's Admin email the alerts not in an earlier email, once a day, never on Shabbos or Yom Tov (a missed day is in the next email). Nothing is
 * sent when there is nothing new or when no Alert Amount is set. To the Owner only; no customer wording.
 */
const LOG = "books.alerts_email";

export async function sendAlertsEmail(
  now = new Date(),
): Promise<{ sent: number; off?: true; held?: true }> {
  if (
    (await (
      await import("@/lib/books-options")
    ).booksOptionNow("booksAlertsEmail")) !== "daily"
  )
    return { sent: 0, off: true };
  const today = localISO(now);
  const k = kinds(today).kinds;
  // Books audit (Dec 4, 2026): also held from candle lighting (a run on a Friday evening or a Yom Tov eve)
  if (k.has("shabbos") || k.has("yomtov") || (await import("@/lib/jewish-calendar")).bookingLock(now).locked) return { sent: 0, held: true };
  const [done] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(
      and(eq(schema.auditLog.action, LOG), eq(schema.auditLog.entityId, today)),
    )
    .limit(1);
  if (done) return { sent: 0 };
  const alerts = await (await import("@/lib/books-alerts")).booksAlerts(today);
  if (!alerts) return { sent: 0, off: true };
  // new: not in an earlier email (each email keeps the alerts it carried); the alerts look back their own days
  const keyOf = (a: {
    kind: string;
    date: string;
    label: string;
    cents: number | null;
  }) => `${a.kind}|${a.date}|${a.label}|${a.cents ?? ""}`;
  const earlier = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.action, LOG),
        gte(
          schema.auditLog.createdAt,
          new Date(now.getTime() - 100 * 86_400_000),
        ),
      ),
    )
    .orderBy(desc(schema.auditLog.id));
  const sentKeys = new Set(
    earlier.flatMap((r) => (r.after as { keys?: string[] } | null)?.keys ?? []),
  );
  const fresh = alerts.filter((a) => !sentKeys.has(keyOf(a)));
  const since = fresh.map((a) => a.date).sort()[0] ?? today;
  if (!fresh.length) return { sent: 0 };
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return { sent: 0 };
  const money = (c: number | null) =>
    c == null ? "" : ` (${(c / 100).toFixed(2)})`;
  const body = [
    `Books alerts since ${since}:`,
    "",
    ...fresh.map(
      (a) =>
        `- ${a.date}: ${a.label}${money(a.cents)}\n  ${config.baseUrl()}${a.href}`,
    ),
    "",
    "Shown, not acted on: nothing was paid, refunded or changed.",
    "Stop these emails in Bookkeeping, Settings, Books Options, Email the Owner's Alerts.",
  ].join("\n");
  const r = await (
    await import("@/lib/notify")
  ).sendEmail(
    to,
    `Hup Up Attractions: ${fresh.length} Books ${fresh.length === 1 ? "alert" : "alerts"}`,
    body,
  );
  if (!r.sent) return { sent: 0 }; // tried again on the next daily run
  await db
    .insert(schema.auditLog)
    .values({
      action: LOG,
      entityType: "books",
      entityId: today,
      after: { alerts: fresh.length, since, keys: fresh.map(keyOf) },
    });
  return { sent: fresh.length };
}
