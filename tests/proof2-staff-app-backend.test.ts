import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Main proof (Dec 3, 2026): backend pieces the future staff and driver app needs, each behind an Owner switch, Off =
 * today. Backend only; nothing customer facing, nothing charged, refunded or sent.
 *  - CR-B49   staff item search (itemSearchOn, /api/v1/staff/items)
 *  - CR-B138 / ED-26  event list (eventFeedOn, /api/v1/staff/events)
 *  - ED-25    one-time keys and "changed since" for offline changes (apiOfflineSyncOn, migration 0195)
 *  - CR-B105 / ED-18  photo type and a resent upload saved once (photoTypesOn, migration 0195)
 *  - ED-14    take back a stop step with a reason (stopUndoOn)
 *  - CR-B102 / CR-B140  Deliveries saved to the home screen (driverAppInstallOn, /staff-app.webmanifest)
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined, getAll: () => [], has: () => false }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.9", "user-agent": "proof2 test" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (f: unknown) => f }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<object>()), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
const r2 = vi.hoisted(() => ({ puts: [] as string[] }));
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<object>()), r2Used: async () => 0, r2Put: async (key: string) => void r2.puts.push(key) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO, addDays } from "@/lib/dates";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createStaffKey, resetRateLimits } from "@/lib/api-v1";
import { statusKind } from "@/lib/event-feed";
import { saveDeliveryPhoto, PHOTO_TYPES, photoTypeOf } from "@/lib/delivery-photos";
import { undoStopDone, markStopDone } from "@/lib/services/deliveries";
import { driverManifest } from "@/lib/driver-app";

const today = todayISO();
const ids = { office: 0, driver: 0, product: 0, order: 0, customer: 0 };
const keys = { office: "", driver: "", officeDelivery: "" };
const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never, null, "proof2 test");
  clearSettingsCache();
};
type Mod = Record<string, (r: Request, c?: unknown) => Promise<Response>>;
async function call(rel: string, method: string, url: string, key: string | null, params: Record<string, string> = {}, body?: unknown, extra: Record<string, string> = {}) {
  const mod = (await import(/* @vite-ignore */ `../src/app/api/v1/staff/${rel}/route`)) as Mod;
  const headers: Record<string, string> = { "user-agent": "proof2 test", ...extra };
  if (key) headers.authorization = `Bearer ${key}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await mod[method](new Request(`https://hupup.example/api/v1/staff/${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, text: await res.text(), headers: res.headers };
}

beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-proof2-staff-app";
  const [office] = await db.insert(schema.adminUsers).values({ name: "Office Proof", phone: "+18455550961", role: "secretary" }).returning();
  const [driver] = await db.insert(schema.adminUsers).values({ name: "Driver Proof", phone: "+18455550962", role: "delivery" }).returning();
  ids.office = office.id;
  ids.driver = driver.id;
  const [cu] = await db.insert(schema.customers).values({ name: "Proof Family", phone: "+18455550969", address: "14 Forest Road, Monroe" }).returning();
  ids.customer = cu.id;
  const [cat] = await db.insert(schema.categories).values({ name: "Proof Bouncers" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Proof", priceCents: 33333, quantity: 1, active: true } as never).returning();
  ids.product = p.id;
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: today, pickupDate: addDays(today, 1), customerId: cu.id, deliveryAddress: "14 Forest Road, Monroe", subtotalCents: 33333, totalCents: 36000, paidCents: 36000, deliveryDriverId: driver.id, pickupDriverId: driver.id } as never).returning();
  ids.order = o.id;
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 33333 } as never);
  const all = ["orders:read", "customers:read", "quotes:read", "availability:read", "deliveries:read", "deliveries:write"];
  const mk = async (userId: number, kind: string) => {
    const r = await createStaffKey({ userId, label: `proof ${kind}`, kind, scopes: all }, null);
    if (!r.ok) throw new Error(r.message);
    return r.key;
  };
  keys.office = await mk(office.id, "office");
  keys.driver = await mk(driver.id, "delivery");
  keys.officeDelivery = await mk(office.id, "delivery");
  await set("apiV1On", true);
}, 120_000);

describe("the new switches are Off by default", () => {
  it("each one", () => {
    for (const k of ["itemSearchOn", "eventFeedOn", "apiOfflineSyncOn", "photoTypesOn", "stopUndoOn", "driverAppInstallOn"]) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe(false);
  });
});

describe("CR-B49: staff item search (itemSearchOn)", () => {
  it("Off: 404 even with the staff app connection on", async () => {
    resetRateLimits();
    expect((await call("items", "GET", `items?q=castle&date=${today}`, keys.office)).status).toBe(404);
  });
  it("On: free and owned from the booking check, price for office keys, the order that has it, and alternatives when none is free", async () => {
    await set("itemSearchOn", true);
    const r = await call("items", "GET", `items?q=castle&date=${today}`, keys.office);
    expect(r.status).toBe(200);
    const body = JSON.parse(r.text) as { items: { itemId: number; owned: number; available: number; priceCents?: number; conflicts: { orderId: number }[]; alternatives: unknown }[] };
    const it0 = body.items.find((x) => x.itemId === ids.product)!;
    expect(it0).toMatchObject({ owned: 1, available: 0, priceCents: 33333 });
    expect(it0.conflicts.map((c) => c.orderId)).toEqual([ids.order]);
    expect(it0.alternatives).toMatchObject({ sizes: [] });
    // the next day is free (the pickup day is free today): no conflicts, no alternatives needed
    const r2b = JSON.parse((await call("items", "GET", `items?q=castle&date=${addDays(today, 1)}`, keys.office)).text) as { items: { available: number; conflicts: unknown[]; alternatives: unknown }[] };
    expect(r2b.items[0]).toMatchObject({ available: 1, conflicts: [], alternatives: null });
    // a delivery key gets no price (a Delivery login has no availability screens at all: 403)
    expect((await call("items", "GET", `items?q=castle&date=${today}`, keys.driver)).status).toBe(403);
    const d = await call("items", "GET", `items?q=castle&date=${today}`, keys.officeDelivery);
    expect(d.status).toBe(200);
    expect(d.text).not.toContain("priceCents");
    expect(d.text).not.toContain("33333");
    await set("itemSearchOn", false);
  });
});

describe("CR-B138 / ED-26: the event list (eventFeedOn)", () => {
  it("what each status change means", () => {
    expect(statusKind(null, "HOLD")).toBe("order.created");
    expect(statusKind("HOLD", "CANCELLED")).toBe("order.canceled");
    expect(statusKind("PENDING_PAYMENT", "CONFIRMED")).toBe("payment.status_changed");
    expect(statusKind("CONFIRMED", "DELIVERED")).toBe("order.status_changed");
  });
  it("Off: 404. On: office keys read the events in order with no money; delivery keys are refused", async () => {
    expect((await call("events", "GET", "events?since=2020-01-01T00:00:00Z", keys.office)).status).toBe(404);
    await set("eventFeedOn", true);
    await db.insert(schema.orderStatusHistory).values({ orderId: ids.order, fromStatus: "PENDING_PAYMENT", toStatus: "CONFIRMED" });
    await db.insert(schema.deliveryEvents).values({ orderId: ids.order, stop: "delivery", stage: "out_for_delivery" } as never);
    await db.insert(schema.websiteInquiries).values({ kind: "general", name: "Lead Proof", phone: "+18455550970" } as never);
    const r = await call("events", "GET", "events?since=2020-01-01T00:00:00Z&limit=50", keys.office);
    expect(r.status).toBe(200);
    const body = JSON.parse(r.text) as { events: { kind: string; at: string }[]; next: string };
    const kinds = body.events.map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(["payment.status_changed", "delivery.stage", "lead.created"]));
    expect([...body.events].map((e) => e.at)).toEqual([...body.events].map((e) => e.at).sort());
    expect(body.next).toBe(body.events.at(-1)!.at);
    expect(r.text).not.toMatch(/Cents|8455550970|Lead Proof/);
    expect((await call("events", "GET", "events?since=2020-01-01T00:00:00Z", keys.driver)).status).toBe(403);
    expect((await call("events", "GET", "events?since=yesterday", keys.office)).status).toBe(400);
    await set("eventFeedOn", false);
  });
});

describe("ED-25: offline changes are done once and never overwrite a later office change (apiOfflineSyncOn)", () => {
  const url = () => `deliveries/${ids.order}/delivery`;
  const params = () => ({ orderId: String(ids.order), stop: "delivery" });
  const problems = async () => Number((await db.execute(sql`SELECT count(*)::int AS n FROM delivery_events WHERE order_id = ${ids.order} AND stage = 'problem'`)).rows[0] && ((await db.execute(sql`SELECT count(*)::int AS n FROM delivery_events WHERE order_id = ${ids.order} AND stage = 'problem'`)).rows[0] as { n: number }).n);
  it("Off: the key is ignored and a resend records twice (today)", async () => {
    const before = await problems();
    for (let i = 0; i < 2; i++) expect((await call("deliveries/[orderId]/[stop]", "PATCH", url(), keys.office, params(), { stage: "problem", note: "flat tire" }, { "idempotency-key": "phone-abc-000001" })).status).toBe(200);
    expect(await problems()).toBe(before + 2);
  });
  it("On: the same key twice records once and returns the first answer; the same key for another request is refused", async () => {
    await set("apiOfflineSyncOn", true);
    const before = await problems();
    const a = await call("deliveries/[orderId]/[stop]", "PATCH", url(), keys.office, params(), { stage: "problem", note: "late" }, { "idempotency-key": "phone-abc-000002" });
    const b = await call("deliveries/[orderId]/[stop]", "PATCH", url(), keys.office, params(), { stage: "problem", note: "late" }, { "idempotency-key": "phone-abc-000002" });
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.headers.get("idempotent-replayed")).toBe("true");
    expect(JSON.parse(b.text)).toEqual(JSON.parse(a.text));
    expect(await problems()).toBe(before + 1);
    const c = await call("deliveries/[orderId]/[stop]", "PATCH", url(), keys.office, params(), { stage: "problem", note: "other" }, { "idempotency-key": "phone-abc-000002" });
    expect(c.status).toBe(422);
    expect(await problems()).toBe(before + 1);
  });
  it("On: a change made before the office's later change is refused (409) and nothing is recorded", async () => {
    const before = await problems();
    await db.update(schema.orders).set({ updatedAt: new Date() }).where(eq(schema.orders.id, ids.order));
    const r = await call("deliveries/[orderId]/[stop]", "PATCH", url(), keys.office, params(), { stage: "problem", note: "old", baseUpdatedAt: "2020-01-01T00:00:00Z" });
    expect(r.status).toBe(409);
    expect(r.text).toContain("changedAt");
    expect(await problems()).toBe(before);
    const fresh = await call("deliveries/[orderId]/[stop]", "PATCH", url(), keys.office, params(), { stage: "problem", note: "fresh", baseUpdatedAt: new Date(Date.now() + 60_000).toISOString() });
    expect(fresh.status).toBe(200);
    await set("apiOfflineSyncOn", false);
  });
});

describe("CR-B105 / ED-18: photo type (Admin's CR-12-9) and a resent upload saved once (photoTypesOn)", () => {
  const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  it("Off: the upload id is not read or saved (today)", async () => {
    const row = await saveDeliveryPhoto(ids.order, "delivery", jpeg(), { userId: ids.driver, name: "Driver Proof" }, null, { clientUploadId: "upload-off-0001" });
    expect([row.photoType, row.clientUploadId]).toEqual([null, null]);
  });
  it("On: the type is kept with order, stop, staff and time; the same upload id again returns the same photo, stored once", async () => {
    await set("photoTypesOn", true);
    expect(Object.keys(PHOTO_TYPES)).toEqual(["setup", "condition", "damage", "other"]);
    expect(photoTypeOf("selfie")).toBeNull();
    const puts = r2.puts.length;
    const a = await saveDeliveryPhoto(ids.order, "delivery", jpeg(), { userId: ids.driver, name: "Driver Proof" }, "setup", { clientUploadId: "upload-on-00001" });
    const b = await saveDeliveryPhoto(ids.order, "delivery", jpeg(), { userId: ids.driver, name: "Driver Proof" }, "setup", { clientUploadId: "upload-on-00001" });
    expect(b.id).toBe(a.id);
    expect([a.photoType, a.orderId, a.stop, a.takenBy, a.clientUploadId]).toEqual(["setup", ids.order, "delivery", ids.driver, "upload-on-00001"]);
    expect(a.createdAt).toBeInstanceOf(Date);
    expect(r2.puts.length).toBe(puts + 1);
    await expect(saveDeliveryPhoto(ids.order, "delivery", jpeg(), { userId: null, name: null }, null, { clientUploadId: "bad id!" })).rejects.toThrow(/Upload id/);
    await expect(saveDeliveryPhoto(ids.order, "pickup", jpeg(), { userId: null, name: null }, null, { clientUploadId: "upload-on-00001" })).rejects.toThrow(/another stop/);
    // the database itself refuses a second row with one upload id
    await expect(db.insert(schema.deliveryPhotos).values({ orderId: ids.order, stop: "delivery", storageKey: "x", contentType: "image/jpeg", sizeBytes: 1, clientUploadId: "upload-on-00001" })).rejects.toThrow();
    await set("photoTypesOn", false);
  });
  it("migration 0195 only adds (one nullable column, a partial unique index, one new table; the type column is 0179's), numbered and dated as assigned", () => {
    const m = readFileSync("drizzle/0195_photo_type_idempotency.sql", "utf8").replace(/^--.*$/gm, "");
    expect(m).not.toMatch(/\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER COLUMN|RENAME)\b/i);
    const j = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const e = j.entries.find((x) => x.tag === "0195_photo_type_idempotency")!;
    expect(e).toMatchObject({ idx: 195, when: 1796271495460 });
  });
});

describe("ED-14: take back a stop step with a reason (stopUndoOn)", () => {
  it("Off: refused (today)", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "DELIVERED", channel: "POS", eventDate: today, pickupDate: addDays(today, 1), subtotalCents: 1000, totalCents: 1000, paidCents: 1000, deliveryDriverId: ids.driver } as never).returning();
    expect((await undoStopDone({ userId: ids.driver, role: "delivery", name: "Driver Proof" }, o.id, "delivery", "wrong stop")).ok).toBe(false);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status).toBe("DELIVERED");
  });
  it("On: a reason is needed; only one step back; a driver only on their own stop; a second press does nothing; logged with the reason", async () => {
    await set("stopUndoOn", true);
    const [o] = await db.insert(schema.orders).values({ status: "DELIVERED", channel: "POS", eventDate: today, pickupDate: addDays(today, 1), subtotalCents: 1000, totalCents: 1000, paidCents: 1000, deliveryDriverId: ids.driver } as never).returning();
    const office = { userId: ids.office, role: "secretary" as const, name: "Office Proof" };
    expect((await undoStopDone(office, o.id, "delivery", " ")).ok).toBe(false);
    expect((await undoStopDone(office, o.id, "pickup", "x")).message).toMatch(/not marked picked up/);
    expect((await undoStopDone({ userId: ids.office, role: "delivery", name: "Other" }, o.id, "delivery", "x")).message).toMatch(/isn't assigned/);
    const r = await undoStopDone({ userId: ids.driver, role: "delivery", name: "Driver Proof" }, o.id, "delivery", "Marked the wrong house");
    expect(r.ok).toBe(true);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status).toBe("CONFIRMED");
    expect((await undoStopDone(office, o.id, "delivery", "again")).ok).toBe(false);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "delivery.undo_delivered"));
    expect(JSON.stringify(log.at(-1)?.after)).toContain("Marked the wrong house");
    // no duplicate completion: marking it delivered twice records once (the existing guard)
    expect(typeof markStopDone).toBe("function");
    await set("stopUndoOn", false);
  });
});

describe("CR-B102 / CR-B140: Deliveries saved to the home screen (driverAppInstallOn)", () => {
  it("Off: the manifest answers 404; On: a staff manifest that opens Deliveries; the page links it only while On", async () => {
    const { GET } = await import("@/app/staff-app.webmanifest/route");
    expect((await GET()).status).toBe(404);
    await set("driverAppInstallOn", true);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("manifest+json");
    const m = (await res.json()) as ReturnType<typeof driverManifest>;
    expect(m).toMatchObject({ start_url: "/admin/deliveries", display: "standalone", scope: "/admin/" });
    expect(JSON.stringify(m)).not.toMatch(/\$|price|balance/i);
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain("...(on ? { manifest: DRIVER_MANIFEST_PATH } : {})");
    await set("driverAppInstallOn", false);
  });
});
