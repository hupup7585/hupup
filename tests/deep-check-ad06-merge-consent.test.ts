import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check AD-06 (Abraham, Dec 2, 2026, 8:40 PM ET): merging duplicate customers and their consent and Terms records.
   keep (default, as before) / show (a read-only copy on the kept record) / refuse (not merged). A STOP always wins. */
const st: Record<string, unknown> = { mergeConsentRecords: "keep" };
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => ({ ...(await orig<Record<string, unknown>>()), getSettings: async () => st }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { mergeConsentChoice, mergeCustomers, mergedLegalRecords } from "@/lib/duplicate-customers";
import { SETTING_DEFAULTS } from "@/lib/settings";

const ins = async (v: Partial<typeof schema.customers.$inferInsert>) => (await db.insert(schema.customers).values(v).returning())[0].id;
let k1 = 0, s1 = 0, k2 = 0, s2 = 0, k3 = 0, s3 = 0;
beforeAll(async () => {
  k1 = await ins({ name: "Keep One", phone: "+18455551001" });
  s1 = await ins({ name: null, phone: "+18455551001", smsOptOut: true });
  k2 = await ins({ name: "Keep Two", phone: "+18455551002" });
  s2 = await ins({ name: null, phone: "+18455551002" });
  k3 = await ins({ name: "Keep Three", phone: "+18455551003" });
  s3 = await ins({ name: null, phone: "+18455551003" });
  for (const c of [s1, s2, s3]) {
    const phone = (await db.select().from(schema.customers).where(eq(schema.customers.id, c)))[0].phone!;
    await db.insert(schema.smsConsents).values({ customerId: c, phone, scope: "transactional", action: c === s1 ? "opt_out" : "opt_in", source: "keyword" });
  }
});

describe("AD-06: merge and consent records", () => {
  it("(a) default keep: merged, the consent record stays on the merged record, the STOP applies to the kept one", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).mergeConsentRecords).toBe("keep");
    expect(await mergeConsentChoice()).toBe("keep");
    const r = await mergeCustomers(k1, [s1], null);
    expect(r.ok).toBe(true);
    expect((await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.customerId, s1))).length).toBe(1);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, k1)))[0].smsOptOut).toBe(true);
    // the consent lookup by phone still finds it
    expect((await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455551001"))).length).toBe(1);
  });
  it("(b) show: merged as before; the kept record's page lists a read-only copy", async () => {
    st.mergeConsentRecords = "show";
    expect((await mergeCustomers(k2, [s2], null)).ok).toBe(true);
    const copy = await mergedLegalRecords([s2]);
    expect(copy).toHaveLength(1);
    expect(copy[0]).toMatchObject({ kind: "Text consent", customerId: s2, phone: "+18455551002" });
    const page = readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8");
    expect(page).toContain('mergeConsentChoice()) === "show"');
    expect(page).toContain("data-legal-copy");
  });
  it("(c) refuse: not merged, the Owner sees why; nothing moved", async () => {
    st.mergeConsentRecords = "refuse";
    const r = await mergeCustomers(k3, [s3], null);
    expect(r.ok).toBe(false);
    expect(r.message).toContain(`customer number ${s3} has a text consent or Terms record`);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, s3)))[0].phone).toBe("+18455551003");
    // a record with no consent or Terms record still merges
    const free = await ins({ name: null, phone: "+18455551003" });
    expect((await mergeCustomers(k3, [free], null)).ok).toBe(true);
    st.mergeConsentRecords = "keep";
  });
});
