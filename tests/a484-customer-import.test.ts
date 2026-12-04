import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin A484: import customers, behind customerImportOn (Off).
   Nobody is messaged, consent is never set, a saved phone is skipped and not changed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as L from "@/lib/customer-import";

describe("A484 import customers", () => {
  it("is Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).customerImportOn).toBe(false);
    expect(L.customerImportOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
  });

  it("reads tab or comma rows, skips a heading, and names mistakes", () => {
    const r = L.parseCustomerRows("Name\tPhone\tEmail\tAddress\nSara Klein\t845-555-0101\tsara@example.com\t5 Main St\tMonroe\nBad\t12\t\t");
    expect(r[0]).toMatchObject({ line: 2, name: "Sara Klein", phone: "+18455550101", email: "sara@example.com", address: "5 Main St, Monroe", error: null });
    expect(r[1].error).toMatch(/not a phone number/);
    expect(L.parseCustomerRows("Joe,8455550102,joe@nowhere")[0].error).toMatch(/not an email/);
    expect(L.parseCustomerRows(",,x@y.com")[0].error).toMatch(/name or a phone/);
  });

  it("adds new customers, skips saved and repeated phones, sets no consent, and logs", async () => {
    const [old] = await db.insert(schema.customers).values({ name: "Old Name", phone: "+18455550200" }).returning();
    const r = await L.importCustomers("Ann,8455550201,,1 Elm\nOld Changed,(845) 555-0200\nAnn Again,845 555 0201\nNo Phone Person", 1);
    expect(r.added).toHaveLength(2);
    expect(r.skipped).toEqual([{ line: 2, reason: "phone already a customer" }, { line: 3, reason: "phone twice in the rows" }]);
    const [kept] = await db.select().from(schema.customers).where(eq(schema.customers.id, old.id));
    expect(kept.name).toBe("Old Name");
    const made = await db.select().from(schema.customers).where(eq(schema.customers.id, r.added[0]));
    expect(made[0]).toMatchObject({ name: "Ann", phone: "+18455550201", address: "1 Elm", marketingOptIn: false, smsOptOut: false });
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "customer.import"));
    expect(log).toHaveLength(1);
  });

  it("adds nothing when one row has a mistake", async () => {
    const before = (await db.select().from(schema.customers)).length;
    await expect(L.importCustomers("Good,8455550301\nBad,99", 1)).rejects.toThrow(/Line 2: .*Nothing was added/);
    expect((await db.select().from(schema.customers)).length).toBe(before);
  });

  it("the page and action need a staff login and the switch, and never send messages", () => {
    const page = readFileSync("src/app/admin/(app)/customers/import/page.tsx", "utf8");
    const act = readFileSync("src/app/admin/(app)/customers/import/actions.ts", "utf8");
    expect(page).toContain('requireStaff(["owner", "secretary"])');
    expect(page).toContain("notFound()");
    expect(act).toContain('requireStaff(["owner", "secretary"])');
    expect(act).toContain("customerImportOn");
    expect(readFileSync("src/lib/customer-import.ts", "utf8")).not.toMatch(/sendSms|sendEmail|twilio/i);
  });
});
