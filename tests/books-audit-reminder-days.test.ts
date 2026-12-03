import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026; new plan rule R2): the policy and permit reminder days and the alert look-back days are
   fields in Books Options; empty keeps today's numbers (30 and 7). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { addRecord, recordReminders, renewRemindDays } from "@/lib/books-records";
import { alertDays, booksAlerts } from "@/lib/books-alerts";
import { BOOKS_OPTIONS } from "@/lib/books-options";

describe("Books audit: reminder and alert days are editable", () => {
  it("policy and permit reminders: empty is 30 days; the Owner's number moves the reminder", async () => {
    expect(await renewRemindDays()).toBe(30);
    await saveSetting("booksRecords", "on");
    await addRecord({ kind: "permit", title: "Van registration", details: {}, endsOn: "2027-02-20", userId: null });
    expect(await recordReminders("2026-12-03", "2026-12-17")).toEqual([]); // 30 days before is Jan 21
    await saveSetting("booksRenewRemindDays", "90");
    expect(await renewRemindDays()).toBe(90);
    const rem = await recordReminders("2026-12-03", "2026-12-17");
    expect(rem.map((r) => r.due)).toEqual(["2026-12-03"]); // 90 days before is Nov 22, already past: shown today
    await saveSetting("booksRenewRemindDays", "abc"); // a bad value keeps today's number
    expect(await renewRemindDays()).toBe(30);
  });

  it("alerts: empty looks back 7 days; the Owner's number widens it", async () => {
    expect(await alertDays()).toBe(7);
    await saveSetting("booksAlertsOver", "1000");
    await addEntry({ entryDate: "2026-11-20", kind: "expense", category: "Equipment", party: "Tent Co", amountCents: 250000, method: "cash" } as never, null);
    expect((await booksAlerts("2026-12-03"))!.filter((a) => a.kind === "expense")).toEqual([]);
    await saveSetting("booksAlertsDays", "30");
    expect((await booksAlerts("2026-12-03"))!.filter((a) => a.kind === "expense").map((a) => a.label)).toEqual(["Large expense: Tent Co"]);
  });

  it("both fields are in Books Options and check their range", () => {
    for (const [key, max] of [["booksRenewRemindDays", 180], ["booksAlertsDays", 90]] as const) {
      const o = BOOKS_OPTIONS.find((x) => x.key === key)!;
      expect(o.text!.check!("")).toBeNull();
      expect(o.text!.check!(String(max))).toBeNull();
      expect(o.text!.check!(String(max + 1))).toMatch(/whole number/);
      expect(o.text!.check!("0")).toMatch(/whole number/);
    }
  });
});
