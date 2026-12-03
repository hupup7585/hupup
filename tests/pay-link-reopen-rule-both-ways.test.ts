import { describe, expect, it, vi, beforeAll } from "vitest";

/*
 * Open question built both ways (Abraham's standing rule, Dec 2, 2026, 8:20 PM ET; Phone Line's long list item 10):
 * when a payment link refused for Shabbos or Yom Tov opens again. "q21" (the starting value) = right after the last
 * closed day ends, as today; "next_working_day" = when customer service hours start on the first open day after the
 * closed days. No new words: that rule shows the Owner's reopen words or the plain closed notice.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { bookingLock } from "@/lib/jewish-calendar";
import { paymentsClosed, PAYMENTS_CLOSED_PLACEHOLDER } from "@/lib/payments-closed";
import { configDefs } from "@/lib/config-registry";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes);

const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const runEnd = (at: string) => new Date(bookingLock(new Date(at)).opensAt!.getTime() - 2 * 60_000);

describe("Payment link reopen rule: both answers built", () => {
  it("starts as today (q21) and is a choice the Owner can change", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payLinkReopenRule).toBe("q21");
    const d = configDefs().find((x) => x.key === "payLinkReopenRule")!;
    expect(d.mode).toBe("edit");
    expect(d.type).toBe("choice");
  });

  it("q21: Shabbos (Sat Jan 16, 2027) reopens Saturday night right after it ends", async () => {
    await saveSetting("payLinkReopenRule" as never, "q21" as never);
    const c = await paymentsClosed(new Date("2027-01-16T17:00:00Z"));
    expect(c).not.toBeNull();
    expect(c!.reopens!.getTime()).toBe(runEnd("2027-01-16T17:00:00Z").getTime());
    expect(day(c!.reopens!)).toBe("2027-01-16");
  });

  it("next_working_day: the same Shabbos reopens Sunday morning at business hours, with no new words", async () => {
    await saveSetting("payLinkReopenRule" as never, "next_working_day" as never);
    const c = await paymentsClosed(new Date("2027-01-16T17:00:00Z"));
    expect(c).not.toBeNull();
    expect(day(c!.reopens!)).toBe("2027-01-17");
    const hour = Number(c!.reopens!.toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }));
    expect(hour).toBeGreaterThanOrEqual(6);
    expect(c!.lines).toEqual([PAYMENTS_CLOSED_PLACEHOLDER]);
    expect(await paymentsClosed(new Date("2027-01-17T03:00:00Z"))).not.toBeNull(); // Saturday 10 PM: still closed
    expect(await paymentsClosed(c!.reopens!)).toBeNull(); // open at business hours
    await saveSetting("payLinkReopenRule" as never, "q21" as never);
  });
});
