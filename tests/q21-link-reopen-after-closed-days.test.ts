import { describe, expect, it, vi, beforeAll } from "vitest";

/*
 * Q21 (Abraham, Tue Dec 1, 2026, 11:01 PM ET, widened; replaces question 41's "next working day at business hours"):
 * after every closed day (Shabbos and every closed Yom Tov, Yom Kippur on Shabbos too) a paused payment link opens again
 * right after it ends (Rabbeinu Tam, Monroe NY 10950) for exactly the Admin window, then expires. Back to back (Yom Tov
 * then Shabbos, two days of Yom Tov): only after the last one ends. The items stay held until the window ends (Q18).
 * 11:04 PM ET: the window is two hours, editable in Admin. Dates: Shavuos 5786 (Fri May 22 + Shabbos May 23, 2026),
 * Rosh Hashana 5787 (Shabbos Sep 12 + Sunday Sep 13, 2026), Yom Kippur 5789 on Shabbos (Sat Sep 30, 2028).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { bookingLock } from "@/lib/jewish-calendar";
import { holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const et = (d: Date | null | undefined) => d?.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
/** The end of the closed run (Rabbeinu Tam): the phone's reopen time without its 2 minutes. */
const runEnd = (at: string) => new Date(bookingLock(new Date(at)).opensAt!.getTime() - 2 * 60_000);

describe("Q21: a paused link reopens right after the last closed day ends, for two hours", () => {
  it("Yom Tov into Shabbos (Shavuos, Fri May 22 + Sat May 23, 2026): reopens Saturday night at Rabbeinu Tam, not Sunday morning", async () => {
    const end = runEnd("2026-05-22T16:00:00Z");
    expect(day(end)).toBe("2026-05-23");
    for (const at of ["2026-05-22T16:00:00Z", "2026-05-23T16:00:00Z"]) {
      const c = await paymentsClosed(new Date(at));
      expect(c, at).not.toBeNull();
      expect(et(c!.reopens), at).toBe(et(end));
      expect(c!.until!.getTime() - c!.reopens!.getTime()).toBe(120 * 60_000);
    }
    expect(await paymentsClosed(new Date(end.getTime() - 60_000))).not.toBeNull();
    expect(await paymentsClosed(end)).toBeNull(); // open right when it ends
  });

  it("Shabbos into 2-day Yom Tov (Rosh Hashana, Sat Sep 12 + Sun Sep 13, 2026): no reopen Saturday night; Sunday night right after it ends", async () => {
    const end = runEnd("2026-09-12T15:00:00Z");
    expect(day(end)).toBe("2026-09-13");
    for (const at of ["2026-09-12T15:00:00Z", "2026-09-13T01:30:00Z" /* Saturday 9:30 PM: still Yom Tov */, "2026-09-13T18:00:00Z"]) {
      const c = await paymentsClosed(new Date(at));
      expect(c, at).not.toBeNull();
      expect(et(c!.reopens), at).toBe(et(end));
    }
    expect(await paymentsClosed(end)).toBeNull();
  });

  it("Yom Kippur on Shabbos (Sat Sep 30, 2028): reopens Saturday night at Rabbeinu Tam for two hours", async () => {
    const end = runEnd("2028-09-30T15:00:00Z");
    expect(day(end)).toBe("2028-09-30");
    const c = await paymentsClosed(new Date("2028-09-30T15:00:00Z"));
    expect(c).not.toBeNull();
    expect(et(c!.reopens)).toBe(et(end));
    expect(c!.until!.getTime() - end.getTime()).toBe(120 * 60_000);
    expect(await paymentsClosed(end)).toBeNull();
  });

  it("a plain Shabbos (Sat Dec 5, 2026): Abraham's Shabbos words with \"two hours\" (approved 11:05 PM ET)", async () => {
    const c = await paymentsClosed(new Date("2026-12-05T15:00:00Z"));
    expect(c!.reason).toBe("Shabbes");
    expect(c!.lines[0]).toContain("this link will open again right after Shabbos");
    expect(c!.lines[0]).toContain(`stay open for two hours, until ${c!.until!.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}`);
    expect(c!.until!.getTime() - c!.reopens!.getTime()).toBe(120 * 60_000);
  });

  it("the window is editable in Admin (payReopenWindowMinutes): 90 minutes moves the end; a notice saved with \"one hour\" reads \"two hours\"", async () => {
    await saveSetting("payReopenWindowMinutes" as never, "90" as never, null, "test");
    const c = await paymentsClosed(new Date("2026-12-05T15:00:00Z"));
    expect(c!.until!.getTime() - c!.reopens!.getTime()).toBe(90 * 60_000);
    await saveSetting("payReopenWindowMinutes" as never, "120" as never, null, "test");
    await saveSetting("payShabbesNotice" as never, "Closed for Shabbes, open at {start} and stay open for one hour, until {end}." as never, null, "test");
    expect((await paymentsClosed(new Date("2026-12-05T15:00:00Z")))!.lines[0]).toMatch(/^Closed for Shabbos, open at .* and stay open for two hours, until .*\.$/);
    await saveSetting("payShabbesNotice" as never, "" as never, null, "test");
  });

  it("words on a Yom Tov night: the approved notice until Abraham approves the day-and-time words; then {day} and {time} fill in", async () => {
    const at = new Date("2026-09-13T18:00:00Z"); // Rosh Hashana, second day (Sunday)
    expect((await paymentsClosed(at))!.lines).toEqual(["Payments are closed at this time."]);
    await saveSetting("payClosedReopenNotice" as never, "Open again {day}, from {time}." as never, null, "test");
    expect((await paymentsClosed(at))!.lines[0]).toMatch(/^Open again Sunday, September 13th, from \d{1,2}:\d{2} PM\.$/);
    await saveSetting("payClosedReopenNotice" as never, "" as never, null, "test");
  });

  it("the hold of a link opened during the closed days runs until the two hours are over", async () => {
    const at = new Date("2026-05-23T16:00:00Z");
    const c = await paymentsClosed(at);
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-05-26", pickupDate: "2026-05-27", holdExpiresAt: new Date(at.getTime() + 5 * 60_000) }).returning();
    await holdRefusedLinkForShabbes([o.id], c!.until!, at);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.holdExpiresAt!.getTime()).toBe(c!.until!.getTime());
  });
});
