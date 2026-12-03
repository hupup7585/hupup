import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * U24 / V36 (open question for Abraham, item 4 of the Payments long list, Dec 2, 2026): when Yom Tov runs into Shabbos
 * (Shavuos, Fri May 22 + Sat May 23, 2026), which closed notice the payment link shows. Built both ways behind an Admin
 * choice (payYomTovIntoShabbosNotice): "yomtov" (the default, today's rule: the Yom Tov notice) or "shabbos" (Abraham's
 * Shabbos notice with the reopen times). The reopen time and window are the same either way. A plain Shabbos never changes.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { PAYMENTS_CLOSED_PLACEHOLDER, paymentsClosed } from "@/lib/payments-closed";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes);

const friday = new Date("2026-05-22T16:00:00Z"); // Shavuos, the first day (Yom Tov), noon in New York
const shabbos = new Date("2026-05-23T16:00:00Z"); // its second day, Shabbos
const plainShabbos = new Date("2026-12-05T17:00:00Z"); // Shabbos Dec 5, 2026, no Yom Tov

describe("U24: the notice when Yom Tov ends on Shabbos (Admin choice)", () => {
  it("the default is yomtov: today's Yom Tov notice on the Yom Tov day, the reopen time the same", async () => {
    const c = await paymentsClosed(friday);
    expect(c!.reason).toBe("Yom Tov");
    expect(c!.lines).toEqual([PAYMENTS_CLOSED_PLACEHOLDER]);
    expect(c!.reopens).not.toBeNull();
  });

  it("shabbos: Abraham's Shabbos notice with the reopen and closing times, on the Yom Tov day too; the same window", async () => {
    const before = await paymentsClosed(friday);
    await saveSetting("payYomTovIntoShabbosNotice" as never, "shabbos" as never);
    try {
      const c = await paymentsClosed(friday);
      expect(c!.lines[0]).toMatch(/^Our payments are closed for Shabbos, this link will open again right after Shabbos, on Mutze Shabbos at \d{1,2}:\d{2} PM, and stay open for two hours, until \d{1,2}:\d{2} PM\./);
      expect(c!.reopens!.getTime()).toBe(before!.reopens!.getTime());
      expect(c!.until!.getTime()).toBe(before!.until!.getTime());
      expect((await paymentsClosed(shabbos))!.lines[0]).toContain("Our payments are closed for Shabbos");
    } finally {
      await saveSetting("payYomTovIntoShabbosNotice" as never, "yomtov" as never);
    }
  });

  it("a plain Shabbos shows the Shabbos notice with either choice", async () => {
    for (const v of ["yomtov", "shabbos"]) {
      await saveSetting("payYomTovIntoShabbosNotice" as never, v as never);
      expect((await paymentsClosed(plainShabbos))!.lines[0], v).toContain("Our payments are closed for Shabbos");
    }
    await saveSetting("payYomTovIntoShabbosNotice" as never, "yomtov" as never);
  });
});
