import { AsyncLocalStorage } from "node:async_hooks";
import { cutoffMinutesBeforeCandles as cutoffMinutesBeforeCandlesSync } from "@/lib/closing-line";
import { addDaysISO, bookingCutoff, erevCandleLighting, isShabbosOrYomTov, kinds, localISO, type CalendarSettings } from "@/lib/jewish-calendar";
import { effectiveLine, loadHours, scheduleOpenNow } from "@/lib/hours-schedule";
import { getSettings } from "@/lib/settings";
import { calendarNow } from "@/lib/clock";
import { writtenShabbos } from "@/lib/written-shabbos";
import { longestWindowMinutes, refusedShabbesMode, reopenRuleFor } from "@/lib/pay-alternatives";
export { writtenShabbos };

/**
 * Placeholder for the pay page's closed notice (Abraham, Nov 27, 2026: the wording is NOT approved yet; it is on
 * docs/open-decisions-for-abraham.md). Short and neutral on purpose.
 */
export const PAYMENTS_CLOSED_PLACEHOLDER = "Payments are closed at this time.";

/**
 * Payment links do not work on Shabbes and Yom Tov (Abraham, Nov 27, 2026): from the phone's Erev Shabbes / Erev Yom Tov
 * cut-off (Admin "phoneCutoffMinutes", 15 minutes before candle lighting) until the phone reopens after Shabbes / Yom
 * Tov (the same calendar and the same end time the phone uses, no extra hour). Returns the closed notice, or null when
 * payments are open. The pay page shows it instead of the card form, and the pay action refuses payment with it.
 */
export async function paymentsClosedLine(at: Date = calendarNow()): Promise<string | null> {
  const c = await paymentsClosed(at);
  return c ? c.lines.join(" ") : null;
}

/** The pay page heading on every pay page (Abraham, Nov 29, 2026, 12:09 AM ET). */
export const PAY_HEADING = "Thank you for booking with Hup Up Attractions!";

/**
 * The pay page during the Shabbes window (Abraham, Nov 29, 2026, 12:09 AM ET), his exact words; {start} = Shabbes ends
 * (Rabbeinu Tam, 72 minutes, Monroe NY), {end} = one hour later, Eastern time ("5:41 PM"). Editable in Admin (one
 * text: payShabbesNotice). "A good Shabbes!" is its own line.
 */
export const PAY_SHABBES_DEFAULT =
  "Our payments are closed for Shabbos, this link will open again right after Shabbos, on Mutze Shabbos at {start}, and stay open for two hours, until {end}. Please make sure to finish your payment then, and your order will be all set.\nA good Shabbos!";


/**
 * The blessing under the closed notice (Abraham, Nov 30, 2026, 12:39 AM ET): shown like a heading (larger, centered,
 * bold, Title Case), "A Good Shabbos!" for Shabbos and "A Good Yom Tov!" for Yom Tov. A notice whose last line is the
 * blessing ("A good Shabbos!") gives it up to the heading, so it shows once.
 */
export function closedNoticeParts(c: { reason: "Shabbes" | "Yom Tov"; lines: string[] }): { lines: string[]; blessing: string } {
  const blessingRe = /^a good (shabbos|shabbes|yom tov)!?$/i;
  const lines = c.lines.filter((l) => !blessingRe.test(l.trim()));
  return { lines, blessing: c.reason === "Shabbes" ? "A Good Shabbos!" : "A Good Yom Tov!" };
}

const etTime = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

/**
 * Q18 (Abraham, Dec 1, 2026, 10:58 PM ET): how long a payment link stays open after Shabbos / Yom Tov ends, in minutes
 * (Admin "payReopenWindowMinutes"; two hours by default, Abraham, Dec 1, 2026, 11:04 PM ET; 15 to 240).
 */
export function reopenWindowMinutes(st: Record<string, unknown>): number {
  const v = Math.floor(Number(st.payReopenWindowMinutes ?? 120));
  return Number.isFinite(v) && v >= 15 && v <= 240 ? v : 120;
}

/** Y26: the calendar names of the closed days that end at this moment (Shabbes, the Yom Tov names). */
function closedNames(endsAt: Date): string[] {
  return closedRun(new Date(endsAt.getTime() - 3600_000)).days.flatMap((d) => {
    const k = kinds(d);
    return [...k.names, ...k.namesEn];
  });
}

/**
 * The window that a link refused or held for Shabbos may be in, in milliseconds: the Admin window (today). Y26: with a
 * per-holiday line of more minutes, the longest one, and with nextMorning the time from the closure's end to the morning
 * is covered too, since the window then starts later.
 */
function windowLookbackMs(st: Record<string, unknown>): number {
  const base = longestWindowMinutes(st, reopenWindowMinutes(st));
  const morning = String(st.payReopenMode ?? "window") === "nextMorning" || /next\s*morning/i.test(String(st.payReopenHolidayOverrides ?? ""));
  return (morning ? base + 24 * 60 : base) * 60_000;
}

/**
 * Payments closed now? From the phone's cut-off until Shabbes ends (Rabbeinu Tam; the phone itself opens 2 minutes later)
 * or Yom Tov ends (today's rule, its own notice). For Shabbes: the window the link opens again (Shabbes end to one hour
 * later), in which a link refused for Shabbes still holds its items, then expires unless paid.
 */
type Closed = { reason: "Shabbes" | "Yom Tov"; lines: string[]; reopens: Date | null; until: Date | null };

export async function paymentsClosed(at: Date = calendarNow()): Promise<Closed | null> {
  const now = await closedAt(at);
  if (now) return now;
  // Y26 (Dec 3, 2026): with the next business morning chosen (Off by default), a closure that already ended keeps the link
  // closed until that morning: the closure a few hours back is looked at, and counts only while its reopen is still ahead
  const st = (await getSettings()) as Record<string, unknown>;
  if (String(st.payReopenMode ?? "window") !== "nextMorning" && !/next\s*morning/i.test(String(st.payReopenHolidayOverrides ?? ""))) return null;
  for (const h of [3, 6, 12, 18]) {
    const back = await closedAt(new Date(at.getTime() - h * 3600_000));
    if (back?.reopens && back.reopens.getTime() > at.getTime()) return back;
  }
  return null;
}

async function closedAt(at: Date): Promise<Closed | null> {
  const st = await getSettings();
  // Closing line (Abraham, Dec 1, 2026, 11:35-11:46 PM ET): the phone's own cut-off moment (src/lib/closing-line.ts)
  const { cutoffMinutesBeforeCandles, closingEnd } = await import("@/lib/closing-line");
  let cut = bookingCutoff(at, st as never, cutoffMinutesBeforeCandles(st as never));
  // Deep check Nov 29 08:58 D21: Abraham, Nov 28, 2026, 11:05 PM ("only from the shkiah till the rabbanu tam"): never
  // open before Rabbeinu Tam, also if the reopen time in Admin is set earlier (tzeis or fewer minutes)
  const { websiteCheckoutWindow } = await import("@/lib/website-checkout-window");
  const win = websiteCheckoutWindow(at, st as never);
  if (!cut.cut && win.closed && win.opensAt) {
    const { reopenExtraMinutes } = await import("@/lib/jewish-calendar");
    const saturday = new Date(win.opensAt.toLocaleString("en-US", { timeZone: "America/New_York" })).getDay() === 6;
    cut = { ...cut, cut: true, reason: win.reason ?? "Shabbes", opensAt: new Date(win.opensAt.getTime() + (saturday ? reopenExtraMinutes(st as never) * 60_000 : 0)) };
  }
  if (!cut.cut) {
    // "next_working_day" (open question built both ways, Dec 2, 2026): after the closed days end, the link stays
    // closed until business hours start on the first open day; "q21" (today) is open again here
    if (st.payLinkReopenRule !== "next_working_day") return null;
    const run = closedRun(at);
    if (!run.days.length) return null;
    const first = firstOpening(run.nextDay, st as never);
    if (!first || at.getTime() >= first.getTime()) return null;
    const window = reopenWindowMinutes(st);
    const words = String(st.payClosedReopenNotice ?? "").trim();
    const lines = words
      ? words.replace(/\\n/g, "\n").replace(/\{day\}/g, reopenDayWords(first)).replace(/\{time\}/g, etTime(first)).split(/\n+/).map((l) => l.trim()).filter(Boolean)
      : [String(st.payClosedNotice ?? "").trim() || PAYMENTS_CLOSED_PLACEHOLDER];
    const reason = run.days.some((x) => kinds(x).kinds.has("yomtov")) ? "Yom Tov" : "Shabbes";
    return { reason, lines: lines.map(writtenShabbos), reopens: first, until: new Date(first.getTime() + window * 60_000) };
  }
  // Q21 (Abraham, Tue Dec 1, 2026, 11:01 PM ET, widened; replaces question 41's next business morning): after every closed
  // run (Shabbos, every closed Yom Tov, Yom Kippur on Shabbos; back to back: only after the last day ends) the link opens
  // again right when it ends (Rabbeinu Tam, Monroe NY 10950: the phone's reopen time without its 2 minutes, never
  // earlier than the website's) for exactly the Admin window (two hours, Abraham, Dec 1, 11:04 PM ET), then expires
  if (cut.opensAt) {
    // Closing line point 6 (Abraham, Dec 1, 2026): the link opens the Admin minutes (1) after the chosen zman
    // (closingLinkZman: Rabbeinu Tam until Abraham decides, or tzeis) and stays open the window (two hours), so it ends
    // at exactly the end time the phone says (the zman + 2 hours 1 minute), the same moment the held order's hold ends
    // Y26 (Dec 3, 2026): the Owner's reopen rule (payReopenMode, per-holiday lines); by default the Admin window, as today
    const rule = reopenRuleFor(st as Record<string, unknown>, closedNames(cut.opensAt));
    const window = rule.minutes ?? reopenWindowMinutes(st);
    const { end: endAt } = closingEnd(cut.opensAt, st as never, window);
    let reopens = new Date(endAt.getTime() - window * 60_000);
    // D21 (Abraham, Nov 28, 2026, 11:05 PM: "only from the shkiah till the rabbanu tam"): unless the Owner chose tzeis
    // for the link (closingLinkZman), never before the website's Rabbeinu Tam opening, also when the calendar's
    // reopen time is set to tzeis
    const { closingZman } = await import("@/lib/closing-line");
    if (closingZman(st as never) === "rabbeinu_tam" && win.closed && win.opensAt) {
      const afterMs = endAt.getTime() - window * 60_000 - closingEnd(cut.opensAt, st as never, 0).zman.getTime();
      reopens = new Date(Math.max(reopens.getTime(), win.opensAt.getTime() + afterMs));
    }
    // Open question built both ways (Abraham's standing rule, Dec 2, 2026): "q21" (the starting value, today) or
    // "next_working_day" = the older rule, the start of business hours on the first open day after the closed run
    const nextWorkingDay = st.payLinkReopenRule === "next_working_day";
    // Y26 nextMorning (payReopenMode, per holiday): the same idea from the Payments decided list; either switch works
    let morning = nextWorkingDay;
    if (nextWorkingDay) {
      const first = firstOpening(closedRun(at).nextDay, st as never);
      if (first) reopens = first;
    } else if (rule.nextMorning) {
      const first = firstOpening(closedRun(new Date(cut.opensAt.getTime() - 3600_000)).nextDay, st as never);
      if (first && first.getTime() > reopens.getTime()) {
        reopens = first;
        morning = true;
      }
    }
    const until = new Date(reopens.getTime() + window * 60_000);
    if (at.getTime() >= reopens.getTime()) return null; // the link is open again
    const etWeekday = (d: Date) => new Date(d.toLocaleString("en-US", { timeZone: "America/New_York" })).getDay();
    // U24 / V36 (open question for Abraham): a Yom Tov whose last day is Shabbos (or Yom Kippur on Shabbos) shows the Yom
    // Tov notice (today's rule, "yomtov") unless the Owner picks Abraham's Shabbos notice with its times ("shabbos")
    const yomTovIntoShabbos = String(st.payYomTovIntoShabbosNotice ?? "yomtov") === "shabbos";
    if (!morning && etWeekday(reopens) === 6 && (cut.reason !== "Yom Tov" || yomTovIntoShabbos)) {
      // Erev Shabbos and Shabbos, ending on Saturday night: Abraham's Shabbos notice (Nov 29, 2026), {start} and {end}
      // filled in (a Yom Tov day before it keeps the Yom Tov notice; its words are not approved yet)
      // Abraham, Dec 1, 2026, 11:05 PM ET: "stay open for two hours" (it said one hour); a notice saved before keeps its
      // own words with only that phrase changed
      const text = (String(st.payShabbesNotice ?? "").trim() || PAY_SHABBES_DEFAULT).replace(/\\n/g, "\n").replace(/stay open for one hour/g, "stay open for two hours");
      const lines = writtenShabbos(text).replace(/\{start\}/g, etTime(reopens)).replace(/\{end\}/g, etTime(until)).split(/\n+/).map((l) => l.trim()).filter(Boolean);
      return { reason: cut.reason ?? "Shabbes", lines, reopens, until };
    }
    // ends on another night (Yom Tov): the Owner's back-to-back words if set ({day}, {time}), else the closed notice
    const words = String(st.payClosedReopenNotice ?? "").trim();
    const lines = words
      ? words.replace(/\\n/g, "\n").replace(/\{day\}/g, reopenDayWords(reopens)).replace(/\{time\}/g, etTime(reopens)).split(/\n+/).map((l) => l.trim()).filter(Boolean)
      : [String(st.payClosedNotice ?? "").trim() || PAYMENTS_CLOSED_PLACEHOLDER];
    return { reason: cut.reason ?? "Yom Tov", lines: lines.map(writtenShabbos), reopens, until };
  }
  // Yom Tov: today's rule (Open decisions 32). Admin plan (Nov 28, 2026): the Owner's published words, else the placeholder
  return { reason: cut.reason ?? "Yom Tov", lines: [writtenShabbos(String(st.payClosedNotice ?? "").trim() || PAYMENTS_CLOSED_PLACEHOLDER)], reopens: null, until: null };
}

/**
 * The Shabbes / Yom Tov days around this moment (from Erev, the days that follow): back to back when both a Shabbes and a
 * Yom Tov day are in it; `nextDay` is the first day after it (a weekday, or the first day of Chol Hamoed).
 */
export function closedRun(at: Date): { days: string[]; backToBack: boolean; nextDay: string } {
  const today = localISO(at);
  // today in the run; else the run that just ended yesterday (the morning after, until the link opens); else Erev
  let d = isShabbosOrYomTov(today) ? today : isShabbosOrYomTov(addDaysISO(today, -1)) ? addDaysISO(today, -1) : addDaysISO(today, 1);
  // the run's first day (on its second day, the Shabbes or Yom Tov before it counts too)
  while (isShabbosOrYomTov(addDaysISO(d, -1)) && isShabbosOrYomTov(d)) d = addDaysISO(d, -1);
  const days: string[] = [];
  while (isShabbosOrYomTov(d) && days.length < 10) {
    days.push(d);
    d = addDaysISO(d, 1);
  }
  const back = days.some((x) => kinds(x).kinds.has("shabbos")) && days.some((x) => kinds(x).kinds.has("yomtov"));
  return { days, backToBack: back, nextDay: d };
}

/**
 * The start of business hours (customer service's hours in Admin, its Chol Hamoed rule and own dates included) on the
 * first day from `iso` it is open (at most a week ahead); null when none is found.
 */
export function firstOpening(iso: string, s: CalendarSettings & Record<string, unknown>): Date | null {
  const cs = effectiveLine(loadHours(s as never), "cs").schedule;
  for (let day = iso, n = 0; n < 7; n++, day = addDaysISO(day, 1)) {
    if (isShabbosOrYomTov(day)) continue;
    // from 3:00 AM UTC of that date (before midnight Eastern) in 5-minute steps, Eastern time of that date only
    const start = Date.parse(`${day}T03:00:00Z`);
    for (let t = start; t < start + 26 * 3600_000; t += 5 * 60_000) {
      const at = new Date(t);
      if (localISO(at) !== day) continue;
      if (scheduleOpenNow(cs, at, s)) return at;
    }
  }
  return null;
}

/** "Tuesday, April 13th" (Eastern), the way the phone says a day. */
function reopenDayWords(d: Date): string {
  const wd = d.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" });
  const mo = d.toLocaleDateString("en-US", { month: "long", timeZone: "America/New_York" });
  const day = Number(d.toLocaleDateString("en-US", { day: "numeric", timeZone: "America/New_York" }));
  const suf = day % 100 >= 11 && day % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][day % 10] ?? "th";
  return `${wd}, ${mo} ${day}${suf}`;
}

/**
 * A link refused for Shabbes (Abraham, Nov 29, 2026): its items stay held until one hour after Shabbes ends, so the
 * link works again from Shabbes end for exactly one hour; then the hold ends and the link expires unless paid. Only
 * a hold still running is kept (items already released are never taken back without a check).
 */
export async function holdRefusedLinkForShabbes(orderIds: number[], until: Date, now = new Date(), from: "payPage" | "other" = "other") {
  if (!orderIds.length) return;
  // Y28 (Dec 3, 2026): with "cancel" a link refused on the pay page holds nothing and is not brought back after Shabbos
  // (its hold ends as usual and the order is released); "payAfter" (the default) is today's rule
  if (from === "payPage" && refusedShabbesMode((await getSettings()) as Record<string, unknown>) === "cancel") return;
  const { db, schema } = await import("@/lib/db");
  const { and, eq, gt, inArray, lt, sql } = await import("drizzle-orm");
  await db
    .update(schema.orders)
    // the one-time "4 more minutes once you open it" counts as used: Abraham's hour ends exactly at {end} (board finding)
    .set({ holdExpiresAt: until, linkOpenedAt: now, updatedAt: now })
    .where(and(inArray(schema.orders.id, orderIds), eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0), gt(schema.orders.holdExpiresAt, now), lt(schema.orders.holdExpiresAt, until)));
  // Decision D16 (Abraham, Nov 29, 2026, 3:03 PM): the refusal is remembered for each order (once per Shabbes), so a
  // link whose hold had already ended (a Friday booking) can still be paid in that same hour, if its items are free
  const seen = await db
    .select({ id: schema.auditLog.entityId })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, SHABBES_REFUSED), inArray(schema.auditLog.entityId, orderIds.map(String)), sql`${schema.auditLog.after}->>'until' = ${until.toISOString()}`));
  const fresh = orderIds.filter((id) => !seen.some((r) => r.id === String(id)));
  if (fresh.length) await db.insert(schema.auditLog).values(fresh.map((id) => ({ action: SHABBES_REFUSED, entityType: "order", entityId: String(id), after: { until: until.toISOString() } })));
}

const SHABBES_REFUSED = "pay.link_refused_shabbes";

/**
 * Deep check Nov 30 (06:15 merge, item 13 with item 25): while a link refused for Shabbes / Yom Tov is in its hour after
 * reopening, that hour's end ({end} in Abraham's words "for one hour, until {end}"). The payment-link timer (start paying,
 * add minutes, a decline) never holds past it. Null when no such hour covers now.
 */
export async function refusedWindowEnd(orderIds: number[], now = new Date()): Promise<Date | null> {
  if (!orderIds.length) return null;
  const { db, schema } = await import("@/lib/db");
  const { and, eq, inArray } = await import("drizzle-orm");
  const rows = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, SHABBES_REFUSED), inArray(schema.auditLog.entityId, orderIds.map(String))));
  let end: Date | null = null;
  const win = windowLookbackMs((await getSettings()) as Record<string, unknown>); // Q18: the Admin window (Y26: the longest)
  for (const r of rows) {
    const u = new Date(String((r.after as { until?: string } | null)?.until ?? ""));
    if (Number.isNaN(u.getTime()) || now >= u || now.getTime() < u.getTime() - win) continue;
    if (!end || u < end) end = u;
  }
  return end;
}

/**
 * Decision D16 (Abraham, Nov 29, 2026, 3:03 PM): in the one hour after Shabbes ends, a link refused for Shabbes may be
 * paid like every other Shabbes link (same reopen rule, same words), also a Friday booking whose hold had already
 * ended: each such day is brought back only while its items are still free (claimIfStillFree, locked, the whole order
 * checked), and held to the end of that hour. Items taken meanwhile: nothing changes and the existing "expired / items
 * were booked" handling shows. Never for a day staff cancelled, nor outside the hour. Returns the days brought back.
 */
export async function reopenRefusedShabbesLink(orderIds: number[], now = new Date()): Promise<number[]> {
  if (!orderIds.length) return [];
  const { db, schema } = await import("@/lib/db");
  const { and, eq, inArray } = await import("drizzle-orm");
  const refused = await db
    .select({ id: schema.auditLog.entityId, after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, SHABBES_REFUSED), inArray(schema.auditLog.entityId, orderIds.map(String))));
  const untilOf = new Map<number, Date>();
  const win = windowLookbackMs((await getSettings()) as Record<string, unknown>); // Q18: the Admin window (Y26: the longest)
  for (const r of refused) {
    const u = new Date(String((r.after as { until?: string } | null)?.until ?? ""));
    // only inside that hour: from Shabbes end (until minus the window) to its end
    if (!Number.isNaN(u.getTime()) && now < u && now.getTime() >= u.getTime() - win) untilOf.set(Number(r.id), u);
  }
  if (!untilOf.size) return [];
  const { claimIfStillFree, holdEnded } = await import("@/lib/late-payment");
  const { cancelledByStaff } = await import("@/lib/orders");
  const rows = await db.select().from(schema.orders).where(inArray(schema.orders.id, [...untilOf.keys()]));
  const back: number[] = [];
  for (const o of rows) {
    if (o.paidCents > 0 || !holdEnded(o, now) || (await cancelledByStaff(o.id))) continue;
    if (!(await claimIfStillFree(o.id, now))) continue;
    await db.update(schema.orders).set({ holdExpiresAt: untilOf.get(o.id)!, linkOpenedAt: now, updatedAt: now }).where(eq(schema.orders.id, o.id));
    back.push(o.id);
  }
  // Deep check Nov 30 21:00 E1: a day brought back moves the booking's one delivery charge to its first live day
  if (back.length) await (await import("@/lib/order-pricing")).repriceGroupWaiting(back);
  return back;
}

/** The last Erev Shabbos / Erev Yom Tov cut-off (candle lighting minus the phone's cut-off minutes) at or before `at`. */
function lastCutoffStart(at: Date, st: CalendarSettings & Record<string, unknown>): Date | null {
  const m = cutoffMinutesBeforeCandlesSync(st);
  for (let i = 0; i <= 4; i++) {
    const candles = erevCandleLighting(addDaysISO(localISO(at), -i), st);
    if (candles && candles.getTime() - m * 60_000 <= at.getTime()) return new Date(candles.getTime() - m * 60_000);
  }
  return null;
}

// Long list A audit (Dec 3, 2026): "already inside" is kept per request (AsyncLocalStorage), not in one module flag; the
// flag made a second request running at the same time skip the Shabbos hold and release a link order it should keep
const stretching = new AsyncLocalStorage<true>();

/**
 * Q18, option b (Abraham, Tue Dec 1, 2026, 10:58 PM ET): a payment link sent before the Shabbos (or Yom Tov) cut-off and
 * not paid when the cut-off arrives is never cancelled and its order is never released: its items stay held through
 * Shabbos, and the hold lasts until the link stops working, at the end of the window after Shabbos ends (Rabbeinu Tam
 * plus the Admin window, two hours). The link shows the approved closed notice meanwhile, and works again in that window,
 * the same as a link refused for Shabbos (the same record, so the pay page, the extras and the reopen hour all apply).
 *
 * It runs before anything could take the items or end the order: every stock check (getUsage), the hold release job and
 * the pay page. A hold that ran out after the cut-off (nobody checked in between) is brought back only while its items
 * are still free. Returns the orders held. Nothing is done outside the closed time and its window.
 */
export async function holdSentLinksOverShabbes(at: Date = calendarNow()): Promise<number[]> {
  if (stretching.getStore()) return []; // the stock check below (claimIfStillFree) must not start this again
  return stretching.run(true, () => stretchHolds(at));
}

async function stretchHolds(at: Date): Promise<number[]> {
  {
    const closed = (await paymentsClosed(at)) ?? null;
    const st = (await getSettings()) as CalendarSettings & Record<string, unknown>;
    // in the window after Shabbos ends the payments are open again: the window is the one that just ended
    const win = windowLookbackMs(st);
    const before = closed ?? (await paymentsClosed(new Date(at.getTime() - win)));
    const until = before?.until ?? null;
    if (!until || at.getTime() >= until.getTime()) return [];
    const start = lastCutoffStart(at, st);
    if (!start || start.getTime() >= until.getTime()) return [];
    const { db, schema } = await import("@/lib/db");
    const { and, eq, gt, inArray, lt, sql } = await import("drizzle-orm");
    // links sent (by the phone or by staff), unpaid, whose hold was still running when the cut-off came
    const rows = await db
      .select({ id: schema.orders.id, holdExpiresAt: schema.orders.holdExpiresAt })
      .from(schema.orders)
      .where(and(eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0), inArray(schema.orders.linkHoldKind, ["phone", "admin"]), gt(schema.orders.holdExpiresAt, start), lt(schema.orders.holdExpiresAt, until)));
    if (!rows.length) return [];
    const { claimIfStillFree } = await import("@/lib/late-payment");
    const { cancelledByStaff } = await import("@/lib/orders");
    const held: number[] = [];
    for (const o of rows) {
      if (await cancelledByStaff(o.id)) continue;
      // ran out after the cut-off: only while its items are still free (never taken back from someone else)
      if (o.holdExpiresAt! <= at && !(await claimIfStillFree(o.id, at))) continue;
      const moved = await db
        .update(schema.orders)
        .set({ holdExpiresAt: until, updatedAt: at })
        .where(and(eq(schema.orders.id, o.id), eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0), lt(schema.orders.holdExpiresAt, until)))
        .returning({ id: schema.orders.id });
      if (!moved.length) continue;
      held.push(o.id);
      const seen = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, SHABBES_REFUSED), eq(schema.auditLog.entityId, String(o.id)), sql`${schema.auditLog.after}->>'until' = ${until.toISOString()}`)).limit(1);
      if (!seen.length) await db.insert(schema.auditLog).values({ action: SHABBES_REFUSED, entityType: "order", entityId: String(o.id), after: { until: until.toISOString(), why: "Sent before the Shabbos cut-off and not paid: held through Shabbos (Q18)" } });
      await db.insert(schema.auditLog).values({ action: "order.hold_extended", entityType: "order", entityId: String(o.id), after: { why: `Payment link sent before the ${before!.reason === "Shabbes" ? "Shabbos" : "Yom Tov"} cut-off: the items stay held until the link stops working after ${before!.reason === "Shabbes" ? "Shabbos" : "Yom Tov"}`, from: o.holdExpiresAt!.toISOString(), until: until.toISOString() } });
    }
    return held;
  }
}

/**
 * Payments open question PA-01 (Dec 2, 2026): how many minutes before the Shabbos / Yom Tov cut-off the payment link
 * stops taking payments. payLinkCutoffMode: "atCutoff" (the default, today: 0), "phoneMinutes" (the phone card stop,
 * phoneCardStopMinutes), "ownMinutes" (payLinkCloseBeforeCutoffMinutes, 0 to 60).
 */
export function payLinkLeadMinutes(st: Record<string, unknown>): number {
  const mode = String(st.payLinkCutoffMode ?? "atCutoff");
  const raw = mode === "phoneMinutes" ? st.phoneCardStopMinutes ?? 10 : mode === "ownMinutes" ? st.payLinkCloseBeforeCutoffMinutes ?? 0 : 0;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 60 ? n : 0;
}

/** The payment link's own closed check: closed now, or within the lead minutes chosen in Admin (PA-01). */
export async function payLinkClosed(at: Date = calendarNow()): ReturnType<typeof paymentsClosed> {
  const now = await paymentsClosed(at);
  if (now) return now;
  const lead = payLinkLeadMinutes((await getSettings()) as unknown as Record<string, unknown>);
  return lead ? paymentsClosed(new Date(at.getTime() + lead * 60_000)) : null;
}

/**
 * Q19 (Abraham, Tue Dec 1, 2026, 11:05 PM ET): no new card payment starts on the phone in the last minutes before the
 * Shabbos / Yom Tov cut-off (Admin "phoneCardStopMinutes", 10 by default; 0 = off). A caller who reaches payment then
 * keeps the order held and gets the payment link, which pauses over Shabbos and reopens after it (Q18 / Q21).
 */
export async function cardPayStopsSoon(at: Date = calendarNow()): Promise<boolean> {
  const st = await getSettings();
  const w0 = Number((st as Record<string, unknown>).phoneCardStopMinutes ?? 10);
  const w = Number.isInteger(w0) && w0 >= 0 && w0 <= 60 ? w0 : 10;
  if (!w) return false;
  const m = cutoffMinutesBeforeCandlesSync(st as never);
  return !bookingCutoff(at, st as never, m).cut && bookingCutoff(new Date(at.getTime() + w * 60_000), st as never, m).cut;
}
