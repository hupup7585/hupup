import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A836 (Complete Rental Appendix A p51, "Import data from another system: bring in
 * customers, items, orders"). Orders: the Paper Order Import (CR-17). Customers and items: dataImportOn, Off to start.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => (sent.n++, { sent: true }), sendEmail: async () => (sent.n++, { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { dataImportOn, runDataImport } from "@/lib/data-import";

const owner = { userId: null, role: "owner" };
let existing = 0;
beforeAll(async () => {
  await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true });
  existing = (await db.insert(schema.customers).values({ name: "Old Name", phone: "+18455550501", email: "old@example.com" }).returning())[0].id;
});

const customers = ["Sara Klein | 845-555-0601 | sara@example.com | 12 Forest Road, Monroe NY 10950", "Leah Weiss | 845-555-0602", "Changed Name | 845-555-0501 | new@example.com", "Bad Phone | 12", "Sara Again | (845) 555-0601"].join("\n");
const items = ["Jumping Balloons | Rainbow Castle | 189.99 | 2", "Jumping Balloons | rainbow castle | 150 | 1", "No Such Category | Thing | 10 | 1", "Jumping Balloons | Big Slide | ten | 1"].join("\n");

describe("A836: import customers and items from another system (dataImportOn, Off = today)", () => {
  it("is an Admin switch, Off to start; refused while Off and for anyone but the Owner", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).dataImportOn).toBe(false);
    expect(configDef("dataImportOn")).toBeTruthy();
    expect(dataImportOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(await runDataImport("customers", customers, owner, true)).toMatchObject({ ok: false, message: expect.stringMatching(/switched off/) });
    await saveSetting("dataImportOn" as never, true as never);
    expect(await runDataImport("customers", customers, { userId: 2, role: "secretary" }, true)).toMatchObject({ ok: false, message: "Only the Owner can import data." });
    await saveSetting("dataImportOn" as never, false as never);
  });

  it("On, customers: the dry run saves nothing; Confirm adds the new ones, skips a known phone without changing it, reports bad lines; nothing sent", async () => {
    await saveSetting("dataImportOn" as never, true as never);
    try {
      const before = (await db.select().from(schema.customers)).length;
      const dry = await runDataImport("customers", customers, owner, false);
      expect(dry.ok && dry.lines.map((l) => l.verdict)).toEqual(["add", "add", "skip", "bad", "skip"]);
      expect((await db.select().from(schema.customers)).length).toBe(before);
      const r = await runDataImport("customers", customers, owner, true);
      expect(r.ok && r.lines.map((l) => l.verdict)).toEqual(["added", "added", "skip", "bad", "skip"]);
      expect((await db.select().from(schema.customers)).length).toBe(before + 2);
      const [sara] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550601"));
      expect(sara).toMatchObject({ name: "Sara Klein", email: "sara@example.com", address: "12 Forest Road, Monroe NY 10950" });
      const [old] = await db.select().from(schema.customers).where(eq(schema.customers.id, existing));
      expect(old).toMatchObject({ name: "Old Name", email: "old@example.com" });
      expect(sent.n).toBe(0);
      expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "data_import.customers"))).length).toBe(1);
    } finally {
      await saveSetting("dataImportOn" as never, false as never);
    }
  });

  it("On, items: new items are added turned off (no customer sees them); a name already in the category is skipped; bad lines say why", async () => {
    await saveSetting("dataImportOn" as never, true as never);
    try {
      const r = await runDataImport("items", items, owner, true);
      expect(r.ok && r.lines.map((l) => l.verdict)).toEqual(["added", "skip", "bad", "bad"]);
      const [p] = await db.select().from(schema.products).where(eq(schema.products.name, "Rainbow Castle"));
      expect(p).toMatchObject({ priceCents: 18999, quantity: 2, active: false });
      const again = await runDataImport("items", "Jumping Balloons | Rainbow Castle | 189.99 | 2", owner, false);
      expect(again.ok && again.lines[0].verdict).toBe("skip");
    } finally {
      await saveSetting("dataImportOn" as never, false as never);
    }
  });

  it("the page is Owner only and not there while the switch is Off", () => {
    const page = readFileSync("src/app/admin/(app)/owner-settings/data-import/page.tsx", "utf8");
    expect(page).toContain("await requireOwner(DATA_IMPORT_PATH)");
    expect(page).toContain("notFound()");
  });
});
