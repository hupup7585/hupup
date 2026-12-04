import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin: A317/A522 team notes, A318/A319/A477 files, A324 checklist,
   A331 lost, A314 coordinator. Each behind its own switch, all Off; nothing changes money or the order status. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as X from "@/lib/order-extras";

const who = { userId: 1 };
const mkOrder = async (customerId: number | null = null) =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 10000, totalCents: 10000, customerId } as never).returning())[0];

describe("order extras", () => {
  it("all Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["orderThreadOn", "recordFilesOn", "orderChecklistOn", "orderLostOn", "orderCoordinatorOn"]) expect(d[k], k).toBe(false);
    expect(X.anyExtrasOn(d)).toBe(false);
  });
  it("team notes: in order, logged, empty refused", async () => {
    const o = await mkOrder();
    await expect(X.addThreadNote(o.id, "  ", who)).rejects.toBeInstanceOf(X.ExtrasError);
    await X.addThreadNote(o.id, "Gate code 1234", who);
    await X.addThreadNote(o.id, "Customer called back", who);
    expect((await X.threadFor(o.id)).map((n) => n.body)).toEqual(["Gate code 1234", "Customer called back"]);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.thread_note"))).length).toBeGreaterThanOrEqual(2);
  });
  it("checklist with colors and ticks; lost with a reason leaves status and money alone; coordinator lists the project", async () => {
    const o = await mkOrder();
    await X.addCheck(o.id, "Call about the outlet", "red", who);
    await X.addCheck(o.id, "Bring extra stakes", "nonsense", who);
    await X.toggleCheck(o.id, 0, who);
    expect((await X.extrasOf(o.id)).checklist).toEqual([{ text: "Call about the outlet", color: "red", done: true }, { text: "Bring extra stakes", color: "gray", done: false }]);
    await expect(X.toggleCheck(o.id, 9, who)).rejects.toBeInstanceOf(X.ExtrasError);
    await expect(X.setLost(o.id, true, "", who)).rejects.toThrow(/reason/);
    await X.setLost(o.id, true, "Booked elsewhere", who);
    expect((await X.extrasOf(o.id)).lostReason).toBe("Booked elsewhere");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect([after.status, after.totalCents, after.paidCents]).toEqual(["CONFIRMED", 10000, o.paidCents]);
    await X.setLost(o.id, false, "", who);
    expect((await X.extrasOf(o.id)).lostAt).toBeNull();
    const [u] = await db.insert(schema.adminUsers).values({ name: "Coord", phone: "+18455550499", role: "secretary", active: true } as never).returning();
    const o2 = await mkOrder();
    await X.setCoordinator(o.id, u.id, "Camp summer", who);
    await X.setCoordinator(o2.id, u.id, "Camp summer", who);
    expect((await X.ordersInProject("Camp summer")).sort()).toEqual([o.id, o2.id].sort());
    await expect(X.setCoordinator(o.id, 99999, "x", who)).rejects.toBeInstanceOf(X.ExtrasError);
  });
  it("files: type and size checked, free-limit stop, customer files shown on every order, text file added without copying, removed not deleted", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "F", phone: "+18455550401" }).returning();
    const o = await mkOrder(c.id);
    const puts: string[] = [];
    const put: X.Put = async (k) => { puts.push(k); };
    const used = async () => 0;
    const pdf = { name: "map.pdf", type: "application/pdf", data: new Uint8Array([1, 2, 3]) };
    await expect(X.addRecordFile({ type: "order", id: o.id }, { ...pdf, type: "application/x-msdownload" }, who, { put, used })).rejects.toThrow(/Only/);
    await expect(X.addRecordFile({ type: "order", id: o.id }, pdf, who, { put, used: async () => 9 * 1024 ** 3 })).rejects.toThrow(/free limit/);
    const f1 = await X.addRecordFile({ type: "order", id: o.id }, pdf, who, { put, used });
    await X.addRecordFile({ type: "customer", id: c.id }, { ...pdf, name: "tax form.pdf" }, who, { put, used, reuse: true });
    await X.addRecordFile({ type: "customer", id: c.id }, { ...pdf, name: "private.pdf" }, who, { put, used });
    expect((await X.filesForOrder(o.id, c.id)).map((f) => f.name).sort()).toEqual(["map.pdf", "tax form.pdf"]);
    const [mf] = await db.insert(schema.messageFiles).values({ direction: "in", contactPhone: "+18455550401", customerId: c.id, storageKey: "mms/abc", contentType: "image/jpeg", sizeBytes: 500, fileName: "photo.jpg" } as never).returning();
    expect((await X.textFilesFor(o.id, c.id)).map((m) => m.id)).toEqual([mf.id]);
    const a = await X.attachTextFile(o.id, mf.id, who);
    expect(await X.attachTextFile(o.id, mf.id, who)).toBe(a); // once only
    expect(await X.textFilesFor(o.id, c.id)).toEqual([]);
    await X.removeRecordFile(f1, who);
    expect((await X.filesForOrder(o.id, c.id)).map((f) => f.name)).not.toContain("map.pdf");
    expect((await db.select().from(schema.recordFiles).where(eq(schema.recordFiles.id, f1))).length).toBe(1);
    expect(puts.length).toBe(3);
  });
  it("the pages and the download use the switches; the free-limit count includes these files", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/OrderExtrasBox.tsx", "utf8")).toMatch(/if \(!X\.anyExtrasOn\(st\)\) return null/);
    expect(readFileSync("src/app/api/admin/record-files/[id]/route.ts", "utf8")).toMatch(/recordFilesOn\(st\)\) return new Response\("Not found", \{ status: 404 \}\)/);
    expect(readFileSync("src/lib/r2.ts", "utf8")).toMatch(/schema\.recordFiles\.sizeBytes/);
  });
});
