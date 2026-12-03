import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-5-13..16 / WF-12-2 (Dec 3, 2026), migration 0160: staff equipment details on Catalog items, by the
 * Owner's field names per category; shown in Catalog and on the driver's stop, never to customers. Switch Off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }), requireStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { detailFieldsRule, detailsLine, fieldsFor } from "@/lib/equipment-details";
import { saveProductAction } from "@/app/admin/(app)/catalog/actions";

let cat = 0;
let item = 0;
const save = async (extra: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ id: String(item), name: "Castle Ed", price: "200.00", quantity: "1", categoryId: String(cat), active: "on", detailsBox: "1", ...extra })) f.set(k, v);
  try {
    await saveProductAction(f);
  } catch {
    /* redirect */
  }
};
const details = async () => (await db.select().from(schema.products).where(eq(schema.products.id, item)))[0].details;

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Jumping Balloons Ed" }).returning())[0].id;
  item = (await db.insert(schema.products).values({ categoryId: cat, name: "Castle Ed", priceCents: 20000, quantity: 1 }).returning())[0].id;
});

describe("WF-5-13..16 equipment details", () => {
  it("Off by default; the names come per category (part of the name matches)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).equipmentDetailsOn).toBe(false);
    const raw = (SETTING_DEFAULTS as Record<string, unknown>).equipmentDetailFields;
    expect(fieldsFor("Jumping Balloons", raw)).toContain("Blower");
    expect(fieldsFor("Laser Tag", raw)).toContain("Vests");
    expect(fieldsFor("Inflatable Maze", raw)).toContain("Footprint");
    expect(fieldsFor("Paddle Boats", raw)).toContain("Launch Location");
    expect(fieldsFor("Tables", raw)).toEqual([]);
    expect(detailFieldsRule("Tables Chairs")).toMatch(/One category a line/);
    expect(detailFieldsRule("Tables: <b>")).toMatch(/Plain words/);
    expect(detailsLine({ Blower: "1.5 HP", Capacity: "8" }, ["Capacity", "Blower", "Surface"])).toBe("Capacity: 8 · Blower: 1.5 HP");
  });
  it("saved from the Edit form only while the switch is on; logged; other names kept", async () => {
    await save({ "detail:Capacity": "8 children" });
    expect(await details()).toEqual({});
    await saveSetting("equipmentDetailsOn" as never, true as never);
    try {
      await db.update(schema.products).set({ details: { Old: "kept" } }).where(eq(schema.products.id, item));
      await save({ "detail:Capacity": " 8   children ", "detail:Blower": "1.5 HP", "detail:Nope": "x" });
      expect(await details()).toEqual({ Old: "kept", Capacity: "8 children", Blower: "1.5 HP" });
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "catalog.details_changed"));
      expect(log.length).toBe(1);
    } finally {
      await saveSetting("equipmentDetailsOn" as never, false as never);
    }
  });
  it("Catalog and the driver's stop show them only while the switch is on; never on public pages", () => {
    expect(readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8")).toContain("data-equipment-details");
    const stop = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(stop).toContain("{detailsOn && its.map(");
    // WF-26 (Dec 3, 2026): public pages reach equipment details only through the public filter (ticked details, two
    // switches, tests/wf26-equipment-details-public.test.ts), never the staff module itself
    for (const f of ["src/app/rentals/[item]/page.tsx", "src/app/page.tsx"]) expect(readFileSync(f, "utf8").replace(/@\/lib\/equipment-details-public/g, "")).not.toContain("equipment-details");
  });
});
