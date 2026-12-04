import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDaysISO, kinds, localISO } from "@/lib/jewish-calendar";
import { formatMoney } from "@/lib/money";
import { summaryText } from "@/lib/books-daily-summary";

/**
 * Admin idea #2 (Abraham, Dec 4, 2026): the Owner's daily summary email, one email for the day before with the
 * orders, the money, the calls and the problems. Free (Resend). Owner alert "owner_day_summary" (Messages and
 * triggers, Owner alerts), Off until the Owner turns it on. Options (All Settings):
 *   ownerSummarySections  which parts are in it (orders, money, calls, problems; all four to start)
 *   ownerSummarySkipQuiet true = no email on a day with no orders, no calls and no problems (Off: always sent)
 * Sent by the daily job (once a day on the Hobby plan), never on Shabbos or Yom Tov: the next run sends every day held,
 * in one email (at most the last 7 days). Admin words only (to the Owner).
 */
export const OWNER_DAY_ALERT = "owner_day_summary";
const LOG = "owner.day_summary";
export { SUMMARY_SECTIONS, SECTION_LABEL, parseSections, sectionsRule, type SummarySection } from "@/lib/owner-day-summary-parts";
import { parseSections, type SummarySection } from "@/lib/owner-day-summary-parts";

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).replace(/^Saturday/, "Shabbos");
const dayBounds = (day: string) => {
  const start = new Date(`${day}T00:00:00-05:00`);
  return { from: new Date(start.getTime() - 86_400_000), to: new Date(start.getTime() + 2 * 86_400_000) };
};

export type DayFacts = {
  day: string;
  orders: { made: number; madeCents: number; byChannel: Record<string, number>; cancelled: number };
  money: Awaited<ReturnType<typeof import("@/lib/books-daily-summary").daySummary>> | null;
  calls: { total: number; booked: number; forwarded: number; dropped: number; voicemails: number; unheard: number };
  problems: { count: number; top: { where: string; message: string }[] };
};

export async function dayFacts(day: string, sections: SummarySection[]): Promise<DayFacts> {
  const { from, to } = dayBounds(day);
  const orders = (await db.select({ status: schema.orders.status, channel: schema.orders.channel, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, createdAt: schema.orders.createdAt }).from(schema.orders).where(and(gte(schema.orders.createdAt, from), lt(schema.orders.createdAt, to)))).filter((o) => localISO(o.createdAt) === day);
  const made = orders.filter((o) => !["CANCELLED", "HOLD_EXPIRED"].includes(o.status));
  const byChannel: Record<string, number> = {};
  for (const o of made) byChannel[o.channel] = (byChannel[o.channel] ?? 0) + 1;
  const calls = (await db.select({ outcome: schema.callSessions.outcome, startedAt: schema.callSessions.startedAt }).from(schema.callSessions).where(and(gte(schema.callSessions.startedAt, from), lt(schema.callSessions.startedAt, to)))).filter((c) => localISO(c.startedAt) === day);
  const vms = (await db.select({ createdAt: schema.voicemails.createdAt, heardAt: schema.voicemails.heardAt }).from(schema.voicemails).where(and(gte(schema.voicemails.createdAt, from), lt(schema.voicemails.createdAt, to)))).filter((v) => localISO(v.createdAt) === day);
  const probs = (await db.select({ at: schema.errorLog.at, where: schema.errorLog.where, message: schema.errorLog.message }).from(schema.errorLog).where(and(gte(schema.errorLog.at, from), lt(schema.errorLog.at, to))).orderBy(desc(schema.errorLog.at))).filter((p) => localISO(p.at) === day);
  return {
    day,
    orders: { made: made.length, madeCents: made.reduce((t, o) => t + (o.totalCents ?? o.subtotalCents), 0), byChannel, cancelled: orders.length - made.length },
    money: sections.includes("money") ? await (await import("@/lib/books-daily-summary")).daySummary(day) : null,
    calls: { total: calls.length, booked: calls.filter((c) => c.outcome === "checked_out").length, forwarded: calls.filter((c) => c.outcome === "forwarded").length, dropped: calls.filter((c) => c.outcome === "dropped").length, voicemails: vms.length, unheard: vms.filter((v) => !v.heardAt).length },
    problems: { count: probs.length, top: probs.slice(0, 10).map((p) => ({ where: p.where, message: p.message.slice(0, 160) })) },
  };
}

export const quietDay = (f: DayFacts) => f.orders.made === 0 && f.orders.cancelled === 0 && f.calls.total === 0 && f.calls.voicemails === 0 && f.problems.count === 0;

const CHANNEL: Record<string, string> = { WEB: "website", IVR: "phone", PHONE: "phone", POS: "Admin", ADMIN: "Admin" };

export function factsText(f: DayFacts, sections: SummarySection[], orderNumber: (id: number) => string): string {
  const lines = [longDate(f.day)];
  if (sections.includes("orders")) {
    const ch = Object.entries(f.orders.byChannel).map(([k, n]) => `${n} ${CHANNEL[k] ?? k.toLowerCase()}`).join(", ");
    lines.push("", "Orders:", `  New bookings: ${f.orders.made} (${formatMoney(f.orders.madeCents)})${ch ? `: ${ch}` : ""}`, `  Cancelled or expired holds made that day: ${f.orders.cancelled}`);
  }
  if (sections.includes("money") && f.money) {
    lines.push("", "Money:", ...summaryText(f.money, orderNumber).split("\n").slice(2).map((l) => (l ? `  ${l}` : l)));
  }
  if (sections.includes("calls")) {
    const c = f.calls;
    lines.push("", "Calls:", `  Calls to the hotline: ${c.total}`, `  Booked on the call: ${c.booked}`, `  Sent to a person: ${c.forwarded}`, `  Hung up before booking: ${c.dropped}`, `  Voicemails: ${c.voicemails} (${c.unheard} not heard yet)`);
  }
  if (sections.includes("problems")) {
    lines.push("", `Problems: ${f.problems.count}`);
    for (const p of f.problems.top) lines.push(`  ${p.where}: ${p.message}`);
    if (f.problems.count > f.problems.top.length) lines.push(`  and ${f.problems.count - f.problems.top.length} more in System Status.`);
  }
  return lines.join("\n");
}

/** Called by the daily job. Returns what it did. */
export async function sendOwnerDaySummary(now = new Date(), deps: { send?: (to: string, subject: string, body: string) => Promise<{ sent: boolean }> } = {}): Promise<{ sent: string[]; held?: string; off?: true; skipped?: string[] }> {
  const { loadAlerts, routeOf, ownerAlertEmail } = await import("@/lib/owner-alert-routes");
  if (!routeOf(await loadAlerts(), OWNER_DAY_ALERT).on) return { sent: [], off: true };
  const today = localISO(now);
  const k = kinds(today).kinds;
  if (k.has("shabbos") || k.has("yomtov")) return { sent: [], held: today };
  const yesterday = addDaysISO(today, -1);
  const [last] = await db.select({ day: schema.auditLog.entityId }).from(schema.auditLog).where(eq(schema.auditLog.action, LOG)).orderBy(desc(schema.auditLog.entityId)).limit(1);
  let from = last?.day ? addDaysISO(last.day, 1) : yesterday;
  if (from < addDaysISO(today, -7)) from = addDaysISO(today, -7);
  const days: string[] = [];
  for (let d = from; d <= yesterday; d = addDaysISO(d, 1)) days.push(d);
  if (!days.length) return { sent: [] };
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const sections = parseSections(st.ownerSummarySections);
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return { sent: [] };
  const { orderNumber } = await import("@/lib/order-number");
  const facts = [];
  for (const d of days) facts.push(await dayFacts(d, sections));
  const skipped = st.ownerSummarySkipQuiet === true ? facts.filter(quietDay).map((f) => f.day) : [];
  const keep = facts.filter((f) => !skipped.includes(f.day));
  let sent: string[] = [];
  if (keep.length) {
    const subject = keep.length === 1 ? `Hup Up Attractions: daily summary for ${longDate(keep[0].day)}` : `Hup Up Attractions: daily summary for ${longDate(keep[0].day)} to ${longDate(keep[keep.length - 1].day)}`;
    const body = `${keep.map((f) => factsText(f, sections, orderNumber)).join("\n\n----------\n\n")}\n\n${config.baseUrl()}/admin`;
    const r = deps.send ? await deps.send(to, subject, body) : await ownerAlertEmail(OWNER_DAY_ALERT as never, to, subject, body);
    if (!r.sent) return { sent: [] };
    sent = keep.map((f) => f.day);
  }
  await db.insert(schema.auditLog).values(days.map((d) => ({ action: LOG, entityType: "owner_summary", entityId: d, after: { sent: sent.includes(d), skippedQuiet: skipped.includes(d) } })));
  return { sent, ...(skipped.length ? { skipped } : {}) };
}
