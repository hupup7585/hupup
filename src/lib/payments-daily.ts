import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments deep check (Dec 2, 2026) items 19, 20, 22 and 24: Owner-only checks on payments, each behind its own Admin
 * switch, all Off by default (today: none of them runs). Nothing here charges, voids, refunds, records a payment or
 * messages a customer.
 *  19. pciReminderMonth (empty = off): a yearly email in that month to do the card-security self-check (PCI SAQ-A), with
 *      the note kept in Admin (pciSaqNote), and a monthly warning while call recording is on with card payment by phone.
 *  20. solaHealthCheck: every 15 minutes in business hours (never on Shabbos or Yom Tov), one small Sola report call; 3
 *      failures in a row email the Owner once and mark Sola down (red tile); the next success clears it and says so.
 *      solaDownAutoLinkOnly: while Sola is marked down, card by phone is not offered (the payment link instead).
 *  22. dailySolaReconcile: each morning after dailySolaReconcileTime (Eastern), an email comparing yesterday's approved
 *      Sola sales with the payments recorded here, every difference listed.
 *  24. dailyPaymentsExport: each night a CSV of yesterday's card tries, refunds, book entries and Sola notices to our
 *      free Cloudflare storage, kept 30 days.
 * The state (last runs, Sola failures) is one small row; each daily email is claimed in one statement, so two servers
 * running at once send it once.
 */
export const STATE_KEY = "paymentsDailyState";
export const HEALTH_EVERY_MS = 15 * 60_000;
export const HEALTH_FAILS_TO_ALERT = 3;
export const EXPORT_KEEP_DAYS = 30;
export const HEALTH_HOURS = { from: 8, to: 22 }; // business hours, Eastern
/**
 * Payments deep audit (Dec 4, 2026): the health check's hours and how often it runs are editable in All Settings
 * (solaHealthFromHour 8, solaHealthToHour 22, solaHealthEveryMinutes 15: today's values when blank or out of range).
 */
export function healthWindow(s: Record<string, unknown>): { from: number; to: number; everyMs: number } {
  const int = (v: unknown, lo: number, hi: number) => {
    const t = String(v ?? "").trim();
    const n = Number(t);
    return /^\d{1,3}$/.test(t) && n >= lo && n <= hi ? n : null;
  };
  let from = int(s.solaHealthFromHour, 0, 23) ?? HEALTH_HOURS.from;
  let to = int(s.solaHealthToHour, 1, 24) ?? HEALTH_HOURS.to;
  if (to <= from) [from, to] = [HEALTH_HOURS.from, HEALTH_HOURS.to];
  const every = int(s.solaHealthEveryMinutes, 5, 120) ?? HEALTH_EVERY_MS / 60_000;
  return { from, to, everyMs: every * 60_000 };
}
type State = { healthLastAt?: string; healthFails?: number; healthDownSince?: string | null; pciYear?: string; pciRecMonth?: string; reconcileDate?: string; exportDate?: string };
type Deps = { now?: Date; fetcher?: typeof fetch; r2?: { ready: () => boolean; put: (k: string, d: Uint8Array, t: string) => Promise<void>; del: (k: string) => Promise<void> } };

const on = (v: unknown) => v === true || v === "true";
/** Eastern date (YYYY-MM-DD) and minutes after midnight. */
export function eastern(now: Date): { date: string; minutes: number; month: number; year: string } {
  const s = now.toLocaleString("sv-SE", { timeZone: "America/New_York" });
  const [date, time] = s.split(" ");
  const [h, m] = time.split(":").map(Number);
  return { date, minutes: h * 60 + m, month: Number(date.slice(5, 7)), year: date.slice(0, 4) };
}
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** The real moment of midnight Eastern at the start of `iso`. */
export function easternMidnight(iso: string): Date {
  // 5:00 UTC is always the same Eastern date: midnight (winter) or 1 AM (summer)
  const guess = new Date(`${iso}T05:00:00Z`);
  return new Date(guess.getTime() - eastern(guess).minutes * 60_000);
}
const hhmm = (v: unknown, def: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim());
  const h = m ? Number(m[1]) : NaN;
  const mi = m ? Number(m[2]) : NaN;
  if (!m || h > 23 || mi > 59) return hhmm(def, "08:00");
  return h * 60 + mi;
};

export async function readState(): Promise<State> {
  const [r] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, STATE_KEY)).limit(1);
  const v = r?.value as unknown;
  if (v && typeof v === "object") return v as State;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as State;
    } catch {
      return {};
    }
  }
  return {};
}
async function ensureRow() {
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${STATE_KEY}, '{}'::jsonb, now()) ON CONFLICT (key) DO NOTHING`);
}
/** Sets one field to `value` only if it holds something else now: true = this run won it (send the email). */
export async function claimField(field: keyof State, value: string): Promise<boolean> {
  await ensureRow();
  const r = await db.execute(sql`UPDATE app_settings SET value = jsonb_set(value, ${`{${field}}`}::text[], to_jsonb(${value}::text)), updated_at = now()
    WHERE key = ${STATE_KEY} AND COALESCE(value->>${field}, '') <> ${value} RETURNING key`);
  return r.rows.length > 0;
}
async function setFields(patch: Partial<State>) {
  await ensureRow();
  await db.execute(sql`UPDATE app_settings SET value = value || ${JSON.stringify(patch)}::jsonb, updated_at = now() WHERE key = ${STATE_KEY}`);
}
/** Item 20: the down mark is also kept as the setting solaHealthDown, read with the other settings by the phone line. */
async function markDown(down: boolean) {
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES ('solaHealthDown', ${JSON.stringify(down)}::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  (await import("@/lib/settings")).clearSettingsCache();
}
async function ownerEmail(subject: string, body: string, alert = false) {
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return;
  if (alert) await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("job_failed", to, subject, body).catch(() => null);
  else await (await import("@/lib/notify")).sendEmail(to, subject, body).catch(() => null);
}

/** Item 19. */
export async function runPciChecks(s: Record<string, unknown>, now: Date): Promise<string[]> {
  const month = Number(s.pciReminderMonth);
  if (!Number.isInteger(month) || month < 1 || month > 12) return [];
  const out: string[] = [];
  const e = eastern(now);
  if (e.month === month && (await claimField("pciYear", e.year))) {
    const note = String(s.pciSaqNote ?? "").trim();
    await ownerEmail(
      "Hup Up Attractions: yearly card security self-check (PCI SAQ-A)",
      `This is the yearly reminder to fill out the card security self-check (PCI SAQ-A) with Sola, our card processor.\n\nHow cards are taken today: callers key their card to Sola PhonePay (never to us), the Stripe backup keypad runs in its own payment account, and the payment link is Sola's own page. Call recording is paused before any card entry. Only the last 4 digits, the card type and Sola's reference are kept.\n\nLast note in Admin: ${note || "(none yet)"}\n\nAfter it is done, write the date and who did it in Admin > Settings > Payments (PCI self-check note).`,
    );
    out.push("pci-reminder");
  }
  if (on(s.callRecording) && on(s.solaPhonePayOn) && (await claimField("pciRecMonth", e.date.slice(0, 7)))) {
    await ownerEmail(
      "Hup Up Attractions: call recording is on while card payment by phone is on",
      "Call recording is on, and callers can pay by card on the phone. Recording is paused before every card entry and a card step is refused when the pause fails, so no card number is recorded. This is a monthly reminder to keep it that way: if recordings are not needed, turn call recording off in Admin.",
      true,
    );
    out.push("pci-recording");
  }
  return out;
}

/** Item 20: is Sola marked down right now (3 failed checks in a row, not yet cleared)? */
export async function solaMarkedDown(): Promise<boolean> {
  return Boolean((await readState().catch(() => ({}) as State)).healthDownSince);
}

export async function runSolaHealthCheck(s: Record<string, unknown>, deps: Deps = {}): Promise<string | null> {
  const now = deps.now ?? new Date();
  if (!on(s.solaHealthCheck)) {
    // Review fix (Dec 3, 2026): the check turned off while Sola was marked down: the mark is cleared, so card payment
    // by phone is never left off with nothing left to clear it (and no tile on System Status to show why)
    const st0 = await readState().catch(() => ({}) as State);
    if (st0.healthDownSince || s.solaHealthDown === true) {
      await setFields({ healthFails: 0, healthDownSince: null });
      await markDown(false);
      return "cleared";
    }
    return null;
  }
  const e = eastern(now);
  const hw = healthWindow(s);
  // Review fix (Dec 3, 2026): while Sola is marked down, the recovery check also runs outside 8 AM to 10 PM, so a mark
  // set late at night does not keep card payment by phone off until the morning (never on Shabbos or Yom Tov)
  const downNow = Boolean((await readState().catch(() => ({}) as State)).healthDownSince);
  if (!downNow && (e.minutes < hw.from * 60 || e.minutes >= hw.to * 60)) return null;
  if (await (await import("@/lib/payments-closed")).paymentsClosed(now).catch(() => null)) return null;
  const st = await readState();
  if (st.healthLastAt && now.getTime() - Date.parse(st.healthLastAt) < hw.everyMs - 30_000) return null;
  // claim this slot (15 minutes unless changed; two servers at once: one check)
  const slot = new Date(Math.floor(now.getTime() / hw.everyMs) * hw.everyMs).toISOString();
  if (!(await claimField("healthLastAt", slot))) return null;
  let ok = true;
  let why = "";
  try {
    const { solaApprovedBetween } = await import("@/lib/sola-phonepay");
    await solaApprovedBetween(new Date(now.getTime() - 5 * 60_000), now, deps.fetcher ?? fetch, process.env, 5_000);
  } catch (err) {
    ok = false;
    why = err instanceof Error ? err.message : String(err);
  }
  const fresh = await readState();
  if (ok) {
    await setFields({ healthFails: 0, healthDownSince: null });
    if (fresh.healthDownSince) {
      await markDown(false);
      await ownerEmail("Hup Up Attractions: Sola answers again", `Sola's report answered again at ${now.toLocaleString("en-US", { timeZone: "America/New_York" })}. It was marked down since ${new Date(fresh.healthDownSince).toLocaleString("en-US", { timeZone: "America/New_York" })}.${on(s.solaDownAutoLinkOnly) ? " Card payment by phone is offered again." : ""}`, true);
      return "back";
    }
    return "ok";
  }
  const fails = (fresh.healthFails ?? 0) + 1;
  await setFields({ healthFails: fails });
  if (fails >= HEALTH_FAILS_TO_ALERT && !fresh.healthDownSince) {
    await setFields({ healthDownSince: now.toISOString() });
    await markDown(true);
    await ownerEmail(
      "Hup Up Attractions: Sola is not answering",
      `Sola's report did not answer ${fails} times in a row (every 15 minutes). Last error: ${why}\n\n${on(s.solaDownAutoLinkOnly) ? "Card payment by phone is turned off until Sola answers again; callers get the payment link instead." : "Card payment by phone stays on (Admin: Sola down: payment link only is off)."} You get one more email when Sola answers again.`,
      true,
    );
    return "down";
  }
  return "fail";
}

/** Item 22. */
export async function runSolaReconcile(s: Record<string, unknown>, deps: Deps = {}): Promise<{ day: string; sola: number; recorded: number; missing: { ref: string; cents: number; at: Date; invoice: string | null }[]; notInSola: { orderId: number; ref: string; cents: number }[] } | null> {
  if (!on(s.dailySolaReconcile)) return null;
  const now = deps.now ?? new Date();
  const e = eastern(now);
  if (e.minutes < hhmm(s.dailySolaReconcileTime, "08:00")) return null;
  if (!(await claimField("reconcileDate", e.date))) return null;
  const day = addDays(e.date, -1);
  const from = easternMidnight(day);
  const to = easternMidnight(e.date);
  const { solaApprovedBetween, isSaleTxn } = await import("@/lib/sola-phonepay");
  let txns;
  try {
    txns = (await solaApprovedBetween(from, new Date(to.getTime() - 1000), deps.fetcher ?? fetch, process.env, 15_000)).filter((t) => t.approved && isSaleTxn(t) && t.refNum);
  } catch (err) {
    await setFields({ reconcileDate: "" }); // try again on the next run
    throw err;
  }
  const { refsSeen } = await import("@/lib/sola-confirm");
  const { usedSolaRefs } = await import("@/lib/sola-phonepay");
  const refs = txns.map((t) => t.refNum);
  const seen = new Set([...(await refsSeen(refs)), ...(await usedSolaRefs(refs))]);
  const missing = txns.filter((t) => !seen.has(t.refNum)).map((t) => ({ ref: t.refNum, cents: t.amountCents, at: t.at, invoice: t.invoice }));
  const inSola = new Set(refs);
  const recordedRows = await db
    .select({ id: schema.orders.id, ref: schema.orders.solaRefNum, paid: schema.orders.paidCents })
    .from(schema.orders)
    .where(and(isNotNull(schema.orders.solaRefNum), gte(schema.orders.paymentResultAt, from), lt(schema.orders.paymentResultAt, to)));
  const notInSola = recordedRows.filter((r) => r.ref && !inSola.has(r.ref)).map((r) => ({ orderId: r.id, ref: r.ref as string, cents: r.paid ?? 0 }));
  const sola = txns.reduce((a, t) => a + t.amountCents, 0);
  const recorded = txns.filter((t) => seen.has(t.refNum)).reduce((a, t) => a + t.amountCents, 0);
  const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
  const { orderNumber } = await import("@/lib/order-number");
  const lines = [
    `Sola approved sales on ${day}: ${txns.length}, ${usd(sola)}.`,
    `Recorded here (an order, the books or a phone try): ${usd(recorded)}.`,
    "",
    missing.length ? `In Sola but not recorded here (${missing.length}):\n${missing.map((m) => `- ${m.ref}: ${usd(m.cents)} at ${m.at.toLocaleString("en-US", { timeZone: "America/New_York" })}${m.invoice ? `, invoice ${m.invoice}` : ""}`).join("\n")}` : "Every Sola sale is recorded here.",
    "",
    notInSola.length ? `Recorded here that day but not in Sola's approved report (${notInSola.length}):\n${notInSola.map((m) => `- order #${orderNumber(m.orderId)}: reference ${m.ref}, ${usd(m.cents)}`).join("\n")}` : "Every payment recorded here that day is in Sola's report.",
    "",
    "Nothing was changed. Check each difference in Sola and in Admin.",
  ];
  await ownerEmail(`Hup Up Attractions: daily money check for ${day}${missing.length || notInSola.length ? ` (${missing.length + notInSola.length} to check)` : " (all matched)"}`, lines.join("\n"));
  return { day, sola, recorded, missing, notInSola };
}

/** Item 24. */
const csvCell = (v: unknown) => {
  const t = v instanceof Date ? v.toISOString() : v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  return [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}
export const exportKey = (day: string, table: string) => `payments-export/${day}/${table}.csv`;

export async function runPaymentsExport(s: Record<string, unknown>, deps: Deps = {}): Promise<{ day: string; files: string[]; removed: string[] } | null> {
  if (!on(s.dailyPaymentsExport)) return null;
  const r2 = deps.r2 ?? (await (async () => {
    const m = await import("@/lib/r2");
    return { ready: () => m.r2Ready(), put: m.r2Put, del: m.r2Delete };
  })());
  if (!r2.ready()) return null;
  const now = deps.now ?? new Date();
  const e = eastern(now);
  if (e.minutes < 2 * 60) return null; // after 2 AM Eastern, so yesterday is complete
  if (!(await claimField("exportDate", e.date))) return null;
  const day = addDays(e.date, -1);
  const from = easternMidnight(day);
  const to = easternMidnight(e.date);
  const tables: [string, Record<string, unknown>[]][] = [
    ["phonepay_attempts", await db.select().from(schema.phonepayAttempts).where(and(gte(schema.phonepayAttempts.startedAt, from), lt(schema.phonepayAttempts.startedAt, to)))],
    ["order_refunds", await db.select().from(schema.orderRefunds).where(and(gte(schema.orderRefunds.createdAt, from), lt(schema.orderRefunds.createdAt, to)))],
    ["book_entries", await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.entryDate, day))],
    ["sola_notices", await db.select().from(schema.auditLog).where(and(inArray(schema.auditLog.action, ["sola.webhook"]), gte(schema.auditLog.createdAt, from), lt(schema.auditLog.createdAt, to)))],
  ];
  const files: string[] = [];
  try {
    for (const [name, rows] of tables) {
      const key = exportKey(day, name);
      await r2.put(key, new TextEncoder().encode(toCsv(rows) || "no rows\n"), "text/csv");
      files.push(key);
    }
  } catch (err) {
    await setFields({ exportDate: "" }); // try again on the next run
    throw err;
  }
  // kept 30 days: the files of the day that just turned 31 days old (and a week before it, for days a run was missed)
  const removed: string[] = [];
  for (let back = EXPORT_KEEP_DAYS + 1; back <= EXPORT_KEEP_DAYS + 7; back++)
    for (const [name] of tables) {
      const key = exportKey(addDays(e.date, -back), name);
      await r2.del(key).then(() => removed.push(key)).catch(() => undefined);
    }
  return { day, files, removed };
}

/** Runs whatever is switched on and due; arms the free timer for the next look. */
export async function runPaymentsDaily(deps: Deps = {}): Promise<Record<string, unknown>> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const now = deps.now ?? new Date();
  const out: Record<string, unknown> = {};
  out.pci = await runPciChecks(s, now);
  out.health = await runSolaHealthCheck(s, deps);
  out.reconcile = (await runSolaReconcile(s, deps).catch((err) => ({ error: String(err) }))) ?? null;
  out.export = (await runPaymentsExport(s, deps).catch((err) => ({ error: String(err) }))) ?? null;
  // Ideas #4 (cardHoldOn, Off): card holds due for release by the Owner's rule (nothing charged)
  if (on(s.cardHoldOn)) out.cardHolds = await (await import("@/lib/card-hold")).releaseDueHolds(s, now, deps.fetcher ?? fetch).catch((err) => ({ error: String(err) }));
  const anyDaily = on(s.dailySolaReconcile) || on(s.dailyPaymentsExport) || on(s.cardHoldOn) || Boolean(String(s.pciReminderMonth ?? ""));
  const next = on(s.solaHealthCheck) ? new Date(now.getTime() + healthWindow(s).everyMs) : anyDaily ? new Date(now.getTime() + 3600_000) : null;
  // the small timer file on free storage: set while a check is on; removed once all are off (so the database can sleep)
  try {
    const w = await import("@/lib/wake-flags");
    if (next || (await w.wakeAt("payments-daily"))) await w.armWake("payments-daily", next);
  } catch {
    // the 3-hourly run is the safety net
  }
  return out;
}
