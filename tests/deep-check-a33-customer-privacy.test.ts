import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-33 (Abraham, Dec 2, 2026, 8:40 PM ET): customer data request. Download everything (Owner); erase personal
   details (Owner, switch on, typed confirmation) keeping orders, money and the consent history. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { customerSheets, erasePersonalDetails, privacyEraseOn } from "@/lib/customer-privacy";

let cid = 0, oid = 0;
const owner = { userId: null, role: "owner" };
const on = { privacyEraseOn: true };
beforeAll(async () => {
  cid = (await db.insert(schema.customers).values({ name: "Private Person", phone: "+18455556001", email: "p@example.com", address: "9 Quiet Ln", notes: "gate code" }).returning())[0].id;
  oid = (await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: cid, eventDate: "2027-01-10", pickupDate: "2027-01-11", deliveryAddress: "9 Quiet Ln", textPhone: "+18455556001", totalCents: 15000, paidCents: 15000 }).returning())[0].id;
  await db.insert(schema.smsConsents).values({ customerId: cid, phone: "+18455556001", scope: "transactional", action: "opt_in", source: "keyword" });
  await db.insert(schema.customerContacts).values({ customerId: cid, kind: "phone", value: "+18455556002", label: "Office" }); // new plan WF-4.2-3
});

describe("A-33: customer data request", () => {
  it("download: the record, orders, texts, consents, terms and invoices, one sheet each", async () => {
    const sheets = (await customerSheets(cid))!;
    expect(sheets.map((s) => s.name)).toEqual(["Customer", "Orders", "Texts", "Text Consents", "Terms Records", "Invoices", "Other Contacts"]);
    expect(sheets[0].rows[0]).toContain("Private Person");
    expect(sheets[1].rows).toHaveLength(1);
    expect(sheets[3].rows).toHaveLength(1);
    expect(await customerSheets(999999)).toBeNull();
  });
  it("erase is off by default, Owner only, and needs the typed words", async () => {
    expect(privacyEraseOn(SETTING_DEFAULTS as Record<string, unknown>)).toBe(false);
    expect((await erasePersonalDetails(cid, `erase ${cid}`, owner, SETTING_DEFAULTS as Record<string, unknown>)).ok).toBe(false);
    expect((await erasePersonalDetails(cid, `erase ${cid}`, { userId: 5, role: "secretary" }, on)).ok).toBe(false);
    expect((await erasePersonalDetails(cid, "yes", owner, on)).message).toContain(`erase ${cid}`);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, cid)))[0].name).toBe("Private Person");
  });
  it("erase: personal details cleared; orders, money and the consent history kept", async () => {
    const r = await erasePersonalDetails(cid, `Erase ${cid}`, owner, on);
    expect(r.ok, r.message).toBe(true);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, cid));
    expect(c.name).toMatch(/^Erased \d{4}-\d{2}-\d{2}$/);
    expect([c.phone, c.email, c.address, c.notes]).toEqual([null, null, null, null]);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, oid));
    expect([o.textPhone, o.deliveryAddress, o.totalCents, o.paidCents, o.status]).toEqual([null, null, 15000, 15000, "PICKED_UP"]);
    expect((await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.customerId, cid))).length).toBe(1);
    const [k] = await db.select().from(schema.customerContacts).where(eq(schema.customerContacts.customerId, cid));
    expect([k.value, k.label, k.removedAt !== null]).toEqual(["Erased", null, true]);
    const [log] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "customer.erased"));
    expect(JSON.stringify(log.after)).not.toContain("Private Person");
  });
  it("the page shows the box to the Owner only; the download route is Owner only", () => {
    expect(readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8")).toContain('{staff.role === "owner" && (\n        <details className="card mt-3 p-3 text-sm" data-customer-privacy>');
    expect(readFileSync("src/app/api/admin/customers/[id]/export/route.ts", "utf8")).toContain('if (s.role !== "owner") return new Response("Not allowed", { status: 403 });');
  });
});
