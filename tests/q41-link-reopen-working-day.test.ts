import { describe, expect, it, vi } from "vitest";

/*
 * Claude question 41 (Abraham, Nov 30, 2026, 10:26 PM ET, final, his words): when Yom Tov and Shabbes are back to
 * back, a payment link reopens on "the next Jewish working day, or the first day of Chol Hamoed", at the start of that
 * day's business hours from Admin (customer service's hours), never one hour after nightfall. The pay page's hold runs
 * to then (plus the hour, the same as after Shabbes). A plain Shabbes keeps Abraham's Shabbes words and its one hour.
 * Monroe NY dates: Shavuos 5786 (Fri May 22 + Shabbes May 23, 2026), Rosh Hashana 5787 (Shabbes Sep 12 + Sunday
 * Sep 13, 2026), Sukkos 5787 (Shabbes Sep 26 + Sunday Sep 27, 2026, then Chol Hamoed from Monday Sep 28).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { closedRun, firstOpening, holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { effectiveLine, loadHours, scheduleOpenNow } from "@/lib/hours-schedule";

const et = (d: Date | null | undefined) => d?.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The first moment customer service is open on that date (what Admin's hours say), worked out on its own. */
async function csOpens(iso: string) {
  const s = await getSettings();
  const cs = effectiveLine(loadHours(s as never), "cs").schedule;
  for (let t = Date.parse(`${iso}T03:00:00Z`); t < Date.parse(`${iso}T03:00:00Z`) + 26 * 3600_000; t += 5 * 60_000) {
    const at = new Date(t);
    if (at.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) === iso && scheduleOpenNow(cs, at, s as never)) return at;
  }
  return null;
}

describe("Q41: a link closed by Shabbes and Yom Tov back to back reopens on the next working day", () => {
  it("Yom Tov into Shabbes (Shavuos, Fri May 22 + Sat May 23, 2026): closed all through Saturday night, opens Sunday at customer service's first hour", async () => {
    const sunday = await csOpens("2026-05-24");
    expect(sunday).not.toBeNull();
    for (const at of ["2026-05-22T16:00:00Z", "2026-05-23T16:00:00Z", "2026-05-24T02:30:00Z" /* Saturday 10:30 PM: Shabbes long over */, "2026-05-24T11:00:00Z"]) {
      const c = await paymentsClosed(new Date(at));
      expect(c, at).not.toBeNull();
      expect(et(c!.reopens), at).toBe(et(sunday));
      expect(c!.until!.getTime() - c!.reopens!.getTime()).toBe(60 * 60_000);
    }
    expect(await paymentsClosed(new Date(sunday!.getTime() + 60_000))).toBeNull(); // open from then
    expect(closedRun(new Date("2026-05-23T16:00:00Z"))).toMatchObject({ backToBack: true, nextDay: "2026-05-24" });
  });

  it("Shabbes into 2-day Yom Tov (Rosh Hashana, Sat Sep 12 + Sun Sep 13, 2026): no reopen Saturday or Sunday night; the next working day", async () => {
    const r = closedRun(new Date("2026-09-13T18:00:00Z"));
    expect(r).toMatchObject({ days: ["2026-09-12", "2026-09-13"], backToBack: true, nextDay: "2026-09-14" });
    const s = await getSettings();
    const opens = firstOpening("2026-09-14", s as never);
    expect(opens).not.toBeNull();
    expect(opens!.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) >= "2026-09-14").toBe(true);
    for (const at of ["2026-09-12T15:00:00Z", "2026-09-13T01:30:00Z" /* Saturday 9:30 PM */, "2026-09-13T23:59:00Z" /* Sunday night */]) {
      const c = await paymentsClosed(new Date(at));
      expect(c, at).not.toBeNull();
      expect(et(c!.reopens), at).toBe(et(opens));
    }
  });

  it("Yom Tov into Chol Hamoed (Sukkos, Sat Sep 26 + Sun Sep 27, 2026): opens on the first day of Chol Hamoed, Monday Sep 28", async () => {
    const monday = await csOpens("2026-09-28");
    expect(closedRun(new Date("2026-09-27T16:00:00Z"))).toMatchObject({ backToBack: true, nextDay: "2026-09-28" });
    const c = await paymentsClosed(new Date("2026-09-27T23:59:00Z")); // Sunday 7:59 PM, after Yom Tov
    expect(c).not.toBeNull();
    if (monday) {
      expect(et(c!.reopens)).toBe(et(monday));
      expect(await paymentsClosed(new Date(monday.getTime() + 60_000))).toBeNull();
    } else expect(c!.reopens!.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) > "2026-09-28").toBe(true); // Chol Hamoed closed in Admin: the next open day
  });

  it("a plain Shabbes keeps Abraham's Shabbes words and its one hour after Shabbes (Sat Dec 5, 2026)", async () => {
    const c = await paymentsClosed(new Date("2026-12-05T15:00:00Z"));
    expect(c!.reason).toBe("Shabbes");
    expect(c!.lines[0]).toContain("this link will open again right after Shabbos");
    expect(closedRun(new Date("2026-12-05T15:00:00Z")).backToBack).toBe(false);
  });

  it("words: the approved notice until Abraham approves the day-and-time words; then {day} and {time} fill in", async () => {
    const at = new Date("2026-05-23T16:00:00Z");
    expect((await paymentsClosed(at))!.lines).toEqual(["Payments are closed at this time."]);
    await saveSetting("payClosedReopenNotice" as never, "Open again {day}, from {time}." as never, null, "test");
    const c = await paymentsClosed(at);
    expect(c!.lines[0]).toMatch(/^Open again Sunday, May 24th, from \d{1,2}:\d{2} [AP]M\.$/);
    await saveSetting("payClosedReopenNotice" as never, "" as never, null, "test");
  });

  it("the hold of a link opened during the closed days runs until the reopen hour is over", async () => {
    const at = new Date("2026-05-23T16:00:00Z");
    const c = await paymentsClosed(at);
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-05-26", pickupDate: "2026-05-27", holdExpiresAt: new Date(at.getTime() + 5 * 60_000) }).returning();
    await holdRefusedLinkForShabbes([o.id], c!.until!, at);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.holdExpiresAt!.getTime()).toBe(c!.until!.getTime());
  });
});
