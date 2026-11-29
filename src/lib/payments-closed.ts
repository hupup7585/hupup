import { bookingCutoff } from "@/lib/jewish-calendar";
import { getSettings } from "@/lib/settings";
import { calendarNow } from "@/lib/clock";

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
  "Our payments are closed for Shabbes, this link will open again right after Shabbes, on Saturday night at {start}, and stay open for one hour, until {end}. Please make sure to finish your payment then, and your order will be all set.\nA good Shabbes!";

const etTime = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

/**
 * Payments closed now? From the phone's cut-off until Shabbes ends (Rabbeinu Tam; the phone itself opens 2 minutes later)
 * or Yom Tov ends (today's rule, its own notice). For Shabbes: the window the link opens again (Shabbes end to one hour
 * later), in which a link refused for Shabbes still holds its items, then expires unless paid.
 */
export async function paymentsClosed(at: Date = calendarNow()): Promise<{ reason: "Shabbes" | "Yom Tov"; lines: string[]; reopens: Date | null; until: Date | null } | null> {
  const st = await getSettings();
  let cut = bookingCutoff(at, st as never, Number(st.phoneCutoffMinutes ?? 15));
  // Deep check Nov 29 08:58 D21: Abraham, Nov 28, 2026, 11:05 PM ("only from the shkiah till the rabbanu tam"): never
  // open before Rabbeinu Tam, also if the reopen time in Admin is set earlier (tzeis or fewer minutes)
  const { websiteCheckoutWindow } = await import("@/lib/website-checkout-window");
  const win = websiteCheckoutWindow(at, st as never);
  if (!cut.cut && win.closed && win.opensAt) {
    const { SHABBES_EXTRA_MINUTES } = await import("@/lib/jewish-calendar");
    const saturday = new Date(win.opensAt.toLocaleString("en-US", { timeZone: "America/New_York" })).getDay() === 6;
    cut = { ...cut, cut: true, reason: win.reason ?? "Shabbes", opensAt: new Date(win.opensAt.getTime() + (saturday ? SHABBES_EXTRA_MINUTES * 60_000 : 0)) };
  }
  if (!cut.cut) return null;
  // Deep check (Hark, Nov 29, 1:55 AM): Abraham's words are for Shabbes ending Saturday night. When the closed run ends
  // on another night (Shabbes straight into Yom Tov: Shavuos on Sunday, Erev Pesach on Shabbes), the Yom Tov rule
  // applies, and the 2 minutes (added only after a Saturday night) are never taken off
  const etWeekday = (d: Date) => new Date(d.toLocaleString("en-US", { timeZone: "America/New_York" })).getDay();
  if (cut.reason === "Shabbes" && cut.opensAt && etWeekday(cut.opensAt) === 6) {
    const { SHABBES_EXTRA_MINUTES } = await import("@/lib/jewish-calendar");
    const reopens = new Date(Math.max(cut.opensAt.getTime() - SHABBES_EXTRA_MINUTES * 60_000, win.closed && win.opensAt ? win.opensAt.getTime() : 0)); // Rabbeinu Tam (D21: never earlier)
    if (at.getTime() >= reopens.getTime()) return null; // the link is open again from Shabbes end
    const until = new Date(reopens.getTime() + 60 * 60_000);
    const text = (String(st.payShabbesNotice ?? "").trim() || PAY_SHABBES_DEFAULT).replace(/\\n/g, "\n"); // "\\n" typed in Admin = a new line
    const lines = text.replace(/\{start\}/g, etTime(reopens)).replace(/\{end\}/g, etTime(until)).split(/\n+/).map((l) => l.trim()).filter(Boolean);
    return { reason: "Shabbes", lines, reopens, until };
  }
  // Yom Tov: today's rule (Open decisions 32). Admin plan (Nov 28, 2026): the Owner's published words, else the placeholder
  return { reason: cut.reason ?? "Yom Tov", lines: [String(st.payClosedNotice ?? "").trim() || PAYMENTS_CLOSED_PLACEHOLDER], reopens: null, until: null };
}

/**
 * A link refused for Shabbes (Abraham, Nov 29, 2026): its items stay held until one hour after Shabbes ends, so the
 * link works again from Shabbes end for exactly one hour; then the hold ends and the link expires unless paid. Only
 * a hold still running is kept (items already released are never taken back without a check).
 */
export async function holdRefusedLinkForShabbes(orderIds: number[], until: Date, now = new Date()) {
  if (!orderIds.length) return;
  const { db, schema } = await import("@/lib/db");
  const { and, eq, gt, inArray, lt } = await import("drizzle-orm");
  await db
    .update(schema.orders)
    // the one-time "4 more minutes once you open it" counts as used: Abraham's hour ends exactly at {end} (board finding)
    .set({ holdExpiresAt: until, linkOpenedAt: now, updatedAt: now })
    .where(and(inArray(schema.orders.id, orderIds), eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0), gt(schema.orders.holdExpiresAt, now), lt(schema.orders.holdExpiresAt, until)));
}
