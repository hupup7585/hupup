import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Books Spec (Abraham, Dec 3, 2026), Phase 0: the paid services register (D18, the Owner authorization page part 2,
 * acceptance test 21). Off to start; the five services the spec names are listed, none approved; Owner only; approving
 * records the price seen and turns nothing on; a changed price needs the Owner's yes again; trial and renewal reminders.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as P from "@/lib/paid-services";
import { saveSetting } from "@/lib/settings";
import { BOOKS_OPTIONS } from "@/lib/books-options";
import { reminders } from "@/lib/books";

const owner = { role: "owner", userId: 1 };

describe("Books Spec Phase 0: paid services register", () => {
  it("Off to start; the option lists Not Shown first", async () => {
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksPaidServices")!;
    expect(o.choices!.map((c) => c.value)).toEqual(["", "shown"]);
    expect(await P.paidServicesShown()).toBe(false);
  });

  it("the migration lists the five services the spec names, none approved", async () => {
    const list = await P.listPaidServices();
    expect(list.map((s) => s.name)).toEqual(["Plaid", "QuickBooks Online", "ACH through a new provider", "Paid receipt OCR", "IRS IRIS"]);
    expect(list.every((s) => s.status === "listed")).toBe(true);
    expect(list.find((s) => s.name === "ACH through a new provider")!.price).toContain("0.8% capped at $5.00");
    expect(readFileSync("drizzle/0132_paid_services.sql", "utf8")).toContain("WHERE NOT EXISTS");
  });

  it("Owner only: anyone else is refused", async () => {
    await expect(P.savePaidService(null, { name: "X" }, { role: "secretary", userId: 2 })).rejects.toThrow("Only the Owner");
    await expect(P.decidePaidService(1, "approved", { role: "bookkeeper", userId: 2 })).rejects.toThrow("Only the Owner");
  });

  it("approve records the price seen; a changed price needs the Owner's yes again", async () => {
    const s = await P.savePaidService(null, { name: "Test Feed", price: "$10 a month", monthlyCents: 1000, annualCents: 12000 }, owner);
    const a = await P.decidePaidService(s.id, "approved", owner);
    expect(a).toMatchObject({ status: "approved", decidedBy: 1 });
    expect(a.priceSeen).toBe("$10 a month; about $10.00 a month; about $120.00 a year");
    const same = await P.savePaidService(s.id, { usage: "2 accounts" }, owner);
    expect(same.status).toBe("approved");
    const changed = await P.savePaidService(s.id, { price: "$15 a month", monthlyCents: 1500 }, owner);
    expect(changed).toMatchObject({ status: "listed", priceSeen: null });
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(s.id)));
    expect(audit.map((x) => x.action)).toEqual(expect.arrayContaining(["books.paid_service_added", "books.paid_service_approved", "books.paid_service_changed"]));
  });

  it("checks amounts and dates", async () => {
    await expect(P.savePaidService(null, { name: "Y", monthlyCents: -1 }, owner)).rejects.toThrow("amount");
    await expect(P.savePaidService(null, { name: "Y", trialEnds: "soon" }, owner)).rejects.toThrow("date");
    await expect(P.savePaidService(null, { name: "" }, owner)).rejects.toThrow("name");
  });

  it("reminders: a trial ending and a renewal within 14 days, only while shown", async () => {
    const s = await P.savePaidService(null, { name: "Trial Co", trialEnds: "2027-01-10", renewsOn: "2027-03-01" }, owner);
    expect(await P.serviceReminders("2027-01-01")).toEqual([]);
    await saveSetting("booksPaidServices", "shown");
    const r = await P.serviceReminders("2027-01-01");
    expect(r).toEqual([{ due: "2027-01-10", label: "Trial Co: free trial ends; it stays off unless the Owner approves", overdue: false }]);
    expect((await reminders(30, "2027-01-01")).some((x) => x.kind === "service" && x.label.startsWith("Trial Co"))).toBe(true);
    await P.decidePaidService(s.id, "declined", owner);
    expect(await P.serviceReminders("2027-01-01")).toEqual([]);
  });

  it("nothing in the register calls out or turns a service on (no fetch, no settings written)", () => {
    const src = readFileSync("src/lib/paid-services.ts", "utf8");
    expect(src).not.toMatch(/fetch\(|saveSetting|sendEmail|sendSms/);
  });
});
