import { describe, expect, it, vi, beforeAll } from "vitest";
import { readFileSync } from "node:fs";

/* Payment link page (Abraham, Sun Nov 29, 2026, 12:09 AM ET): every pay page heading "Thank you for booking with Hup Up
   Attractions!"; during the Shabbes window plain text with no button, {start} = Shabbes end (Rabbeinu Tam, 72 minutes),
   {end} = one hour later, Eastern time; "A good Shabbes!" on its own line. A link refused for Shabbes opens again at
   Shabbes end for exactly one hour, then expires (items released) unless paid. Yom Tov keeps today's rule. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PAY_HEADING, holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { SHABBES_EXTRA_MINUTES, bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { linkExpired } from "@/lib/late-payment";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const et = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

/** Friday's candle lighting and Saturday night's Shabbes end (Rabbeinu Tam) for that week, from the same calendar. */
function week(friday: string) {
  const candles = erevCandleLighting(friday)!;
  const opens = bookingLock(min(candles, 1)).opensAt!;
  return { candles, end: min(opens, -SHABBES_EXTRA_MINUTES) };
}

async function pendingLink(holdUntil: Date, paid = 0) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-01", pickupDate: "2027-03-02", subtotalCents: 15000, totalCents: 15000, paidCents: paid, holdExpiresAt: holdUntil } as never).returning();
  return o;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("the payment link over Shabbes", () => {
  for (const [label, friday] of [["standard time (winter)", "2027-01-15"], ["daylight saving time (summer)", "2027-07-16"]] as const) {
    it(`${label}: during the window, Abraham's words with the times, and "A good Shabbes!" on its own line`, async () => {
      const { candles, end } = week(friday);
      const c = await paymentsClosed(min(candles, -10)); // after the 15-minute cut-off, before candle lighting
      expect(c?.reason).toBe("Shabbes");
      expect(c!.lines).toEqual([
        `Our payments are closed for Shabbos, this link will open again right after Shabbos, on Mutze Shabbos at ${et(end)}, and stay open for two hours, until ${et(min(end, 120))}. Please make sure to finish your payment then, and your order will be all set.`,
        "A good Shabbos!",
      ]);
      expect(c!.reopens!.getTime()).toBe(end.getTime());
      expect(c!.until!.getTime()).toBe(min(end, 120).getTime());
      expect(await paymentsClosed(min(end, -1))).not.toBeNull(); // still Shabbes one minute before
      expect(await paymentsClosed(end)).toBeNull(); // open at Shabbes end (Rabbeinu Tam)
      expect(et(end)).toMatch(/^\d{1,2}:\d{2} PM$/);
    });
  }
  it("the summer and winter end times differ (DST is followed, Eastern time)", () => {
    expect(et(week("2027-01-15").end)).not.toBe(et(week("2027-07-16").end));
    expect(Number(et(week("2027-07-16").end).split(":")[0])).toBeGreaterThanOrEqual(8); // a summer Saturday night
    expect(Number(et(week("2027-01-15").end).split(":")[0])).toBeLessThanOrEqual(6);
  });
  it("a link refused for Shabbes keeps its items until one hour after Shabbes ends: open at the end, 59 minutes after; expired 61 minutes after", async () => {
    const { candles, end } = week("2027-01-15");
    const refusedAt = min(candles, -5);
    const o = await pendingLink(min(refusedAt, 8)); // the link's hold would have run out during Shabbes
    const c = (await paymentsClosed(refusedAt))!;
    await holdRefusedLinkForShabbes([o.id], c.until!, refusedAt);
    const held = await order(o.id);
    expect(held.holdExpiresAt!.getTime()).toBe(min(end, 120).getTime());
    expect(held.status).toBe("PENDING_PAYMENT");
    expect(await paymentsClosed(end)).toBeNull();
    expect(await linkExpired([{ order: held }], end)).toBe(false); // Shabbes end: payable
    expect(await linkExpired([{ order: held }], min(end, 119))).toBe(false); // 59 minutes after: still payable
    expect(await linkExpired([{ order: held }], min(end, 121))).toBe(true); // 61 minutes after: expired, items released
  });
  it("a link whose hold had already run out, a paid order, or one held longer is never changed", async () => {
    const { candles } = week("2027-01-15");
    const at = min(candles, -5);
    const c = (await paymentsClosed(at))!;
    const gone = await pendingLink(min(at, -1));
    const paid = await pendingLink(min(at, 8), 15000);
    const longer = await pendingLink(min(c.until!, 120));
    await holdRefusedLinkForShabbes([gone.id, paid.id, longer.id], c.until!, at);
    expect((await order(gone.id)).holdExpiresAt!.getTime()).toBe(min(at, -1).getTime());
    expect((await order(paid.id)).holdExpiresAt!.getTime()).toBe(min(at, 8).getTime());
    expect((await order(longer.id)).holdExpiresAt!.getTime()).toBe(min(c.until!, 120).getTime());
  });
  it("Yom Tov into Shabbes (Pesach 2027, Thu-Fri Apr 22-23 + Shabbes Apr 24): its own notice; Q21 (Dec 1, 2026): opens right after Shabbos ends, for two hours", async () => {
    // Pesach 2027 starts Wednesday Apr 21 at night (Erev Yom Tov, not a Friday)
    const candles = erevCandleLighting("2027-04-21");
    expect(candles).toBeTruthy();
    const c = await paymentsClosed(min(candles!, 30));
    expect(c?.reason).toBe("Yom Tov");
    expect(c?.lines).toEqual(["Payments are closed at this time."]);
    // only after the last closed day (Shabbos Apr 24) ends, Saturday night: Rabbeinu Tam (the phone opens 2 minutes later)
    expect(c!.reopens!.toLocaleDateString("en-CA", { timeZone: "America/New_York" })).toBe("2027-04-24");
    expect(c!.reopens!.getTime()).toBe(bookingLock(min(candles!, 30)).opensAt!.getTime() - 2 * 60_000);
    expect(c!.until!.getTime() - c!.reopens!.getTime()).toBe(120 * 60_000);
    expect(await paymentsClosed(min(c!.reopens!, -1))).not.toBeNull();
    expect(await paymentsClosed(c!.reopens!)).toBeNull();
  });
  it("Shabbes straight into Yom Tov (Shavuos on Sunday, Sat May 19, 2029): Q21: only after the last day (Monday night), right at its end, for two hours", async () => {
    const candles = erevCandleLighting("2029-05-18")!; // Friday
    const c = await paymentsClosed(min(candles, -10));
    expect(c?.lines).toEqual(["Payments are closed at this time."]); // it ends on Monday night: never "Mutze Shabbos"
    const lockEnd = bookingLock(min(candles, 1)).opensAt!; // Monday night, after Shavuos
    expect(new Date(lockEnd.toLocaleString("en-US", { timeZone: "America/New_York" })).getDay()).toBe(1);
    expect(c!.reopens!.getTime()).toBe(lockEnd.getTime() - 2 * 60_000);
    expect(c!.until!.getTime() - c!.reopens!.getTime()).toBe(120 * 60_000);
    expect(await paymentsClosed(min(c!.reopens!, -1))).not.toBeNull(); // still closed a minute before Yom Tov ends
    expect(await paymentsClosed(c!.reopens!)).toBeNull(); // open right when it ends, not the next morning
    // Saturday night itself is still Yom Tov: closed
    expect(await paymentsClosed(new Date("2029-05-20T02:00:00Z"))).not.toBeNull();
  });
  it("the Owner's words from Admin (payShabbesNotice) are used, with the times filled in", async () => {
    const { saveSetting, clearSettingsCache } = await import("@/lib/settings");
    await saveSetting("payShabbesNotice" as never, "Closed until {start}, open until {end}.\\nGood Shabbes" as never);
    clearSettingsCache?.();
    const { candles, end } = week("2027-01-15");
    expect((await paymentsClosed(min(candles, -10)))!.lines).toEqual([`Closed until ${et(end)}, open until ${et(min(end, 120))}.`, "Good Shabbos"]); // written: Shabbos
    await saveSetting("payShabbesNotice" as never, "" as never);
    clearSettingsCache?.();
  });
  it("every pay page shows the heading as its only H1, and the closed page has no pay button", () => {
    const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(PAY_HEADING).toBe("Thank you for booking with Hup Up Attractions!");
    const h1s = page.match(/<h1[^>]*>[^<]*<\/h1>/g) ?? [];
    expect(h1s.length).toBeGreaterThanOrEqual(4);
    for (const h of h1s) expect(h).toContain("{titleCase(PAY_HEADING)}");
    const closed = page.slice(page.indexOf("data-payments-closed"), page.indexOf("</main>", page.indexOf("data-payments-closed")));
    expect(closed).not.toMatch(/<button|<form/);
  });
});
