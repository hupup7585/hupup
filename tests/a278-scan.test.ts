import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin scanning: A278-A289, CR-B104, ED-15, A849. scanOn Off by default.
   Scans are records only: a unit's status, the order and money never change. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as S from "@/lib/scan";

const sec = { userId: 2, role: "secretary" };
const drv = { userId: 3, role: "delivery" };
let castle = 0, slide = 0, orderId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Scan Cat", active: true }).returning();
  [castle, slide] = (await db.insert(schema.products).values([{ categoryId: c.id, name: "Scan Castle", priceCents: 1, quantity: 2, active: true }, { categoryId: c.id, name: "Scan Slide", priceCents: 1, quantity: 1, active: true }]).returning()).map((p) => p.id);
  await db.insert(schema.equipmentUnits).values([{ productId: castle, code: "CASTLE-01" }, { productId: castle, code: "CASTLE-02" }, { productId: slide, code: "SLIDE-01" }]);
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 1, totalCents: 1 } as never).returning();
  orderId = o.id;
  await db.insert(schema.orderItems).values({ orderId, productId: castle, qty: 2, unitPriceCents: 1 } as never);
});

describe("scanning", () => {
  it("Off by default", () => expect(S.scanOn(SETTING_DEFAULTS as Record<string, unknown>)).toBe(false));
  it("A278 a label is a QR code that opens the Scan page for the unit", async () => {
    const svg = await S.labelSvg("CASTLE-01", "https://example.test/");
    expect(svg).toContain("<svg");
  });
  it("A280 pre-printed barcodes match units; unknown codes are named; drivers cannot match", async () => {
    await expect(S.importBarcodes("CASTLE-01, 0012345", drv)).rejects.toBeInstanceOf(S.ScanError);
    await expect(S.importBarcodes("CASTLE-01, <x>", sec)).rejects.toBeInstanceOf(S.ScanError);
    expect(await S.importBarcodes("CASTLE-02, 0099887766\nNOPE-9, 123456", sec)).toEqual({ saved: 1, unknown: ["NOPE-9"] });
    expect((await S.unitByCode("0099887766"))?.code).toBe("CASTLE-02");
    expect((await S.unitByCode("CASTLE-01"))?.code).toBe("CASTLE-01");
  });
  it("A281 A282 A285 load scans: ok, already scanned, not on the order, unknown; the checklist (ED-15)", async () => {
    expect((await S.scan("CASTLE-01", "out", orderId, drv)).state).toBe("ok");
    expect((await S.scan("CASTLE-01", "out", orderId, drv)).state).toBe("again");
    expect((await S.scan("SLIDE-01", "out", orderId, drv)).state).toBe("wrong");
    expect((await S.scan("ZZZ", "out", orderId, drv)).state).toBe("wrong");
    let c = await S.checklist(orderId, "out");
    expect(c.rows.map((r) => [r.name, r.need, r.have, r.missing])).toEqual([["Scan Castle", 2, 1, 1]]);
    const r = await S.scan("0099887766", "out", orderId, drv);
    expect(r.state).toBe("ok");
    c = await S.checklist(orderId, "out");
    expect(c.complete).toBe(true);
    // A284 undo: the scan is kept, marked removed, and no longer counts
    await S.undoScan(r.scanId!, drv);
    expect((await S.checklist(orderId, "out")).complete).toBe(false);
    await expect(S.undoScan(r.scanId!, drv)).rejects.toBeInstanceOf(S.ScanError);
    expect((await S.scansFor(orderId, true)).some((x) => x.id === r.scanId && x.status === "removed")).toBe(true);
  });
  it("A283 count by hand needs a reason; A288 look up; A289 set aside; nothing changes a unit or the order", async () => {
    await expect(S.manualCount(orderId, castle, 1, "in", "", sec)).rejects.toBeInstanceOf(S.ScanError);
    await expect(S.manualCount(orderId, slide, 1, "in", "No label", sec)).rejects.toBeInstanceOf(S.ScanError);
    await S.manualCount(orderId, castle, 2, "in", "Labels washed off", sec);
    expect((await S.checklist(orderId, "in")).complete).toBe(true);
    const v = await S.scan("SLIDE-01", "view", null, drv);
    expect([v.state, v.scanId, v.productName]).toEqual(["ok", null, "Scan Slide"]);
    expect((await S.scan("SLIDE-01", "aside", orderId, sec)).state).toBe("ok");
    await expect(S.scan("SLIDE-01", "out", null, sec)).rejects.toBeInstanceOf(S.ScanError);
    const units = await db.select().from(schema.equipmentUnits);
    expect(units.every((u) => u.status === "available")).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    expect(o.status).toBe("CONFIRMED");
    // A286 history per unit
    expect((await S.scansForUnit(units.find((u) => u.code === "SLIDE-01")!.id)).length).toBeGreaterThanOrEqual(2);
  });
  it("wired behind the switch", () => {
    expect(readFileSync("src/app/admin/(app)/scan/page.tsx", "utf8")).toContain("if (!S.scanOn(");
    expect(readFileSync("src/app/admin/(app)/scan/labels/page.tsx", "utf8")).toContain("if (!S.scanOn(");
    expect(readFileSync("src/app/admin/(app)/scan/actions.ts", "utf8")).toContain("lib.scanOn(");
  });
});
