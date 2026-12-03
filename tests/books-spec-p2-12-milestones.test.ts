import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-12 (Dec 3, 2026): payment milestones on an issued invoice (Admin only, Off to start). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createDoc } from "@/lib/invoices";
import { milestoneReminders, milestoneStates, milestonesFor, parseMilestones, saveMilestones } from "@/lib/books-milestones";

describe("Books Spec P2-12: payment milestones", () => {
  it("parses dates and amounts that add up; rest takes what is left; refuses bad schedules", () => {
    expect(parseMilestones("2027-05-01, 150.00, Deposit\n2027-06-10, rest, Balance", 50000)).toEqual([
      { due: "2027-05-01", cents: 15000, label: "Deposit" },
      { due: "2027-06-10", cents: 35000, label: "Balance" },
    ]);
    expect(() => parseMilestones("2027-05-01, 100\n2027-06-10, 100", 50000)).toThrow(/add up to 200.00; the invoice is 500.00/);
    expect(() => parseMilestones("2027-05-01, 500", 50000)).toThrow(/at least two dates/);
    expect(() => parseMilestones("2027-06-10, 100\n2027-05-01, rest", 50000)).toThrow(/in order/);
    expect(() => parseMilestones("2027-02-30, 100\n2027-05-01, rest", 50000)).toThrow(/Line 1/);
    expect(() => parseMilestones("2027-05-01, 600\n2027-06-01, rest", 50000)).toThrow(/already add up/);
  });

  it("money in fills the dates in order: paid, part, late, due", () => {
    const list = [{ due: "2027-01-01", cents: 100, label: "" }, { due: "2027-02-01", cents: 100, label: "" }, { due: "2027-03-01", cents: 100, label: "" }];
    expect(milestoneStates(list, 150, "2027-02-15").map((m) => [m.state, m.filledCents])).toEqual([["paid", 100], ["late", 50], ["due", 0]]);
    expect(milestoneStates(list, 150, "2027-01-15").map((m) => m.state)).toEqual(["paid", "part", "due"]);
  });

  it("saved on an issued invoice only; a late one is an Overview reminder while the switch is on; empty clears", async () => {
    const inv = await createDoc({ kind: "invoice", customerName: "School A", issueDate: "2027-01-01", lines: [{ description: "Rentals", qty: 1, unitCents: 30000 }], issue: true }, null);
    const draft = await createDoc({ kind: "invoice", customerName: "School B", issueDate: "2027-01-01", lines: [{ description: "Rentals", qty: 1, unitCents: 30000 }] }, null);
    await expect(saveMilestones(draft.id, "2027-01-10, 100\n2027-02-10, rest", null)).rejects.toThrow(/issued invoice/);
    await saveMilestones(inv.id, "2027-01-10, 100.00, Deposit\n2027-02-10, rest", null);
    expect((await milestonesFor(inv.id))!.map((m) => m.cents)).toEqual([10000, 20000]);
    expect(await milestoneReminders("2027-01-20")).toEqual([]); // switch Off: nothing shows
    await saveSetting("booksMilestones", "on");
    expect(await milestoneReminders("2027-01-20")).toEqual([{ due: "2027-01-10", label: `Invoice ${inv.number}: Deposit of 100.00 not paid`, overdue: true }]);
    await db.insert(schema.bookEntries).values({ entryDate: "2027-01-15", kind: "income", category: "Bookings", amountCents: 10000, rentalCents: 10000, method: "cash", invoiceId: inv.id, source: "manual" });
    expect(await milestoneReminders("2027-01-20")).toEqual([]);
    expect(await saveMilestones(inv.id, "", null)).toEqual([]);
    expect(await milestonesFor(inv.id)).toEqual([]);
    expect(await milestoneReminders("2027-03-01")).toEqual([]);
  });

  it("changes nothing in the books and the customer's invoice page does not read it", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/books-milestones.ts", "utf8");
    expect(src).not.toMatch(/insert\(schema\.bookEntries\)|refund(Order|Payment)\(|chargeSavedCard/);
    expect(readFileSync("src/app/invoice/[id]/page.tsx", "utf8")).not.toMatch(/milestone/i);
  });
});

describe("Books Spec P2-12: a schedule that no longer adds up", async () => {
  const { scheduleGap } = await import("@/lib/books-milestones");
  it("shows the gap after the invoice total changes (a late fee)", () => {
    const list = [{ due: "2027-01-01", cents: 100, label: "" }, { due: "2027-02-01", cents: 200, label: "" }];
    expect(scheduleGap(list, 300)).toBe(0);
    expect(scheduleGap(list, 325)).toBe(25);
    expect(scheduleGap([], 999)).toBe(0);
  });
});
