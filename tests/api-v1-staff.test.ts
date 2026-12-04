import { beforeAll, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * New plan WF-8 / CA-1 / ED-1 (Abraham's rules, Dec 3, 2026, 1:39 PM ET): the staff contract /api/v1/staff.
 * Acceptance: "With the switch OFF, every /api/v1 call is refused. ON: staff endpoints work with scoped keys, rate
 * limits, audit and an OpenAPI file. Contract only; no app." Each route file is called as Next.js calls it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined, getAll: () => [], has: () => false }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.8", "user-agent": "api-v1 test" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (f: unknown) => f }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<object>()), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO, addDays } from "@/lib/dates";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createStaffKey, hashKey, resetRateLimits, revokeStaffKey, takeCall, RATE_LIMIT_PER_MINUTE } from "@/lib/api-v1";

const MONEY = { subtotalCents: 71234, deliveryFeeCents: 2917, taxCents: 6681, totalCents: 80832, paidCents: 80832, unitPriceCents: 71234 };
const MONEY_FIELD = /"(money|subtotalCents|totalCents|paidCents|deliveryFeeCents|taxCents|balanceDueCents|unitPriceCents|price|itemsCents|amountCents|cardLast4|solaRefNum|stripePaymentId|paymentResult|refundedCents)"\s*:/;
const moneyIn = (text: string) => [...(text.match(MONEY_FIELD) ?? []), ...Object.values(MONEY).map(String).filter((v) => text.includes(v)), ...["7319", "SOLAREF4455"].filter((v) => text.includes(v))];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : n === "route.ts" ? [p] : [];
  });
}
const ROUTES = files("src/app/api/v1/staff");

type Mod = Record<string, (r: Request, c?: unknown) => Promise<Response>>;
const load = async (rel: string) => (await import(/* @vite-ignore */ `../src/app/api/v1/staff/${rel}/route`)) as Mod;

async function call(rel: string, method: string, url: string, key: string | null, params: Record<string, string> = {}, body?: unknown) {
  const mod = await load(rel);
  const headers: Record<string, string> = { "user-agent": "api-v1 test" };
  if (key) headers.authorization = `Bearer ${key}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await mod[method](new Request(`https://hupup.example/api/v1/staff/${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, text: await res.text(), headers: res.headers };
}

const ids = { office: 0, driver: 0, other: 0, customer: 0, product: 0, order: 0, otherOrder: 0 };
const keys = { office: "", officeNoQuotes: "", driver: "", driverOnOffice: "", revoked: "" };
const today = todayISO();

async function setSwitch(on: boolean) {
  await saveSetting("apiV1On" as never, on as never, null, "api v1 test");
  clearSettingsCache();
}

beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-api-v1-staff-contract";
  const [office] = await db.insert(schema.adminUsers).values({ name: "Office Leah", phone: "+18455550801", role: "secretary" }).returning();
  const [driver] = await db.insert(schema.adminUsers).values({ name: "Driver Yossi", phone: "+18455550802", role: "delivery" }).returning();
  const [other] = await db.insert(schema.adminUsers).values({ name: "Driver Other", phone: "+18455550803", role: "delivery" }).returning();
  Object.assign(ids, { office: office.id, driver: driver.id, other: other.id });
  const [cu] = await db.insert(schema.customers).values({ name: "Gold Family", phone: "+18455550899", address: "14 Forest Road, Monroe" }).returning();
  const [cat] = await db.insert(schema.categories).values({ name: "Api Test Bouncers" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Bouncer", priceCents: MONEY.unitPriceCents, quantity: 3, active: true } as never).returning();
  ids.customer = cu.id;
  ids.product = p.id;
  const base = { status: "CONFIRMED" as const, channel: "PHONE" as const, eventDate: today, pickupDate: addDays(today, 1), customerId: cu.id, deliveryAddress: "14 Forest Road, Monroe", ...{ subtotalCents: MONEY.subtotalCents, deliveryFeeCents: MONEY.deliveryFeeCents, taxCents: MONEY.taxCents, totalCents: MONEY.totalCents, paidCents: MONEY.paidCents }, cardLast4: "7319", solaRefNum: "SOLAREF4455", notes: "Gate code 4512. Paid $808.32 by card." };
  const [o] = await db.insert(schema.orders).values({ ...base, deliveryDriverId: driver.id, pickupDriverId: driver.id }).returning();
  const [o2] = await db.insert(schema.orders).values({ ...base, deliveryDriverId: other.id, pickupDriverId: other.id }).returning();
  ids.order = o.id;
  ids.otherOrder = o2.id;
  for (const id of [o.id, o2.id]) await db.insert(schema.orderItems).values({ orderId: id, productId: p.id, qty: 1, unitPriceCents: MONEY.unitPriceCents } as never);
  await db.insert(schema.posQuoteVersions).values({ quoteId: null, version: 1, eventDate: today, customerName: "Gold Family", customerPhone: "+18455550899", form: { date: today, items: { [p.id]: 2 }, name: "Gold Family" }, totalCents: 15000 });
  const mk = async (userId: number, kind: string, scopes: string[]) => {
    const r = await createStaffKey({ userId, label: `${kind} ${scopes.join(",")}`, kind, scopes }, null);
    if (!r.ok) throw new Error(r.message);
    return r.key;
  };
  const all = ["orders:read", "customers:read", "quotes:read", "availability:read", "deliveries:read", "deliveries:write"];
  keys.office = await mk(office.id, "office", all);
  keys.officeNoQuotes = await mk(office.id, "office", ["orders:read"]);
  keys.driver = await mk(driver.id, "delivery", all); // office-only scopes are dropped for a delivery key
  keys.driverOnOffice = await mk(office.id, "delivery", ["orders:read", "deliveries:read"]);
  keys.revoked = await mk(office.id, "office", all);
  const [row] = await db.select().from(schema.staffApiKeys).where(eq(schema.staffApiKeys.keyHash, hashKey(keys.revoked)));
  expect(await revokeStaffKey(row.id, null)).toBe(true);
}, 120_000);

/** Every route and method, with a real path for each. */
const EVERY: [string, string, string, Record<string, string>, unknown?][] = [];
beforeAll(() => {
  EVERY.push(
    ["orders", "GET", `orders?date=${today}`, {}],
    ["orders/[id]", "GET", `orders/${ids.order}`, { id: String(ids.order) }],
    ["availability", "GET", `availability?itemId=${ids.product}&date=${today}`, {}],
    ["deliveries", "GET", `deliveries?date=${today}`, {}],
    ["deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.order}/delivery`, { orderId: String(ids.order), stop: "delivery" }, { stage: "problem", note: "test" }],
    ["quotes", "GET", `quotes?date=${today}`, {}],
    ["quotes/[id]", "GET", `quotes/1`, { id: "1" }],
    ["customers/[id]", "GET", `customers/${ids.customer}`, { id: String(ids.customer) }],
    // Main proof CR-B49 and CR-B138 / ED-26 (each also behind its own switch, itemSearchOn and eventFeedOn)
    ["items", "GET", `items?q=castle&date=${today}`, {}],
    ["events", "GET", `events?since=2026-01-01T00:00:00Z`, {}],
  );
});

describe("WF-8 /api/v1/staff: the switch", () => {
  it("apiV1On is Off by default and every route file is covered here", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).apiV1On).toBe(false);
    expect(ROUTES.map((f) => f.replace(/^src\/app\/api\/v1\/staff\//, "").replace(/\/route\.ts$/, "")).sort()).toEqual(EVERY.map((e) => e[0]).sort());
  });

  it("OFF: every route answers 404, with a good key, a bad key or none, and nothing is written", async () => {
    await setSwitch(false);
    resetRateLimits();
    const before = (await db.select().from(schema.auditLog)).length;
    for (const [rel, method, url, params, body] of EVERY)
      for (const key of [keys.office, keys.driver, "hupstaff_wrong", null]) {
        const r = await call(rel, method, url, key, params, body);
        expect(r.status, `${method} ${url}`).toBe(404);
        expect(r.text).toContain("not available");
      }
    expect((await db.select().from(schema.auditLog)).length).toBe(before);
  });
});

describe("WF-8 /api/v1/staff: keys and scopes (switch ON)", () => {
  beforeAll(async () => {
    await setSwitch(true);
    resetRateLimits();
  });

  it("no key, an unknown key and a revoked key: 401 on every route", async () => {
    for (const [rel, method, url, params, body] of EVERY)
      for (const key of [null, "hupstaff_not-a-real-key", keys.revoked]) expect((await call(rel, method, url, key, params, body)).status, `${method} ${url}`).toBe(401);
  });

  it("making and revoking a key are in the Activity log (never the key itself)", async () => {
    const made = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "api_v1.key_created"));
    const revoked = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "api_v1.key_revoked"));
    expect(made.length).toBeGreaterThanOrEqual(5);
    expect(revoked.length).toBe(1);
    const all = JSON.stringify([...made, ...revoked]);
    for (const k of Object.values(keys)) expect(all).not.toContain(k);
  });

  it("the stop steps on Deliveries write their audit row in delivery-stop-steps.ts (O26 sweep lists them)", () => {
    const steps = readFileSync("src/lib/delivery-stop-steps.ts", "utf8");
    expect(steps.match(/insert\(schema\.auditLog\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(readFileSync("src/lib/api-v1.ts", "utf8").match(/insert\(schema\.auditLog\)/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("a key is kept only as a hash: the key itself is in no column", async () => {
    const rows = await db.select().from(schema.staffApiKeys);
    const all = JSON.stringify(rows);
    for (const k of Object.values(keys)) expect(all).not.toContain(k);
    expect(rows.find((r) => r.keyHash === hashKey(keys.office))).toBeTruthy();
  });

  it("a key of an inactive staff member stops working", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Gone", phone: "+18455550804", role: "secretary" }).returning();
    const r = await createStaffKey({ userId: u.id, label: "gone", kind: "office", scopes: ["orders:read"] }, null);
    if (!r.ok) throw new Error(r.message);
    expect((await call("orders", "GET", `orders?date=${today}`, r.key)).status).toBe(200);
    await db.update(schema.adminUsers).set({ active: false }).where(eq(schema.adminUsers.id, u.id));
    expect((await call("orders", "GET", `orders?date=${today}`, r.key)).status).toBe(401);
  });

  it("wrong scope: 403 (a scope not on the key, and office-only scopes on a delivery key)", async () => {
    expect((await call("quotes", "GET", `quotes?date=${today}`, keys.officeNoQuotes)).status).toBe(403);
    expect((await call("customers/[id]", "GET", `customers/${ids.customer}`, keys.officeNoQuotes, { id: String(ids.customer) })).status).toBe(403);
    expect((await call("customers/[id]", "GET", `customers/${ids.customer}`, keys.driver, { id: String(ids.customer) })).status).toBe(403);
    expect((await call("quotes", "GET", `quotes?date=${today}`, keys.driver)).status).toBe(403);
    // the key has availability:read, but a Delivery login's role has no Calendar, New Booking, Orders or Units tick
    expect((await call("availability", "GET", `availability?itemId=${ids.product}&date=${today}`, keys.driver)).status).toBe(403);
  });

  it("the same Admin screen tick: an office person whose Orders tick the Owner took away gets 403", async () => {
    await db.insert(schema.userPermissionOverrides).values({ userId: ids.office, permission: "/admin/customers", allowed: false } as never);
    try {
      expect((await call("customers/[id]", "GET", `customers/${ids.customer}`, keys.office, { id: String(ids.customer) })).status).toBe(403);
    } finally {
      await db.delete(schema.userPermissionOverrides).where(and(eq(schema.userPermissionOverrides.userId, ids.office), eq(schema.userPermissionOverrides.permission, "/admin/customers")));
    }
    expect((await call("customers/[id]", "GET", `customers/${ids.customer}`, keys.office, { id: String(ids.customer) })).status).toBe(200);
  });

  it("an office key works on every read route and gets the money, the same price as New Booking", async () => {
    const o = await call("orders/[id]", "GET", `orders/${ids.order}`, keys.office, { id: String(ids.order) });
    expect(o.status).toBe(200);
    const order = JSON.parse(o.text).order;
    expect(order.money.totalCents).toBe(MONEY.totalCents);
    expect(order.customer.name).toBe("Gold Family");
    expect(o.text).not.toContain("7319"); // card digits and payment references go to nobody
    expect(o.text).not.toContain("SOLAREF4455");
    const list = JSON.parse((await call("orders", "GET", `orders?date=${today}`, keys.office)).text);
    expect(list.orders.map((x: { id: number }) => x.id)).toEqual(expect.arrayContaining([ids.order, ids.otherOrder]));
    const av = await call("availability", "GET", `availability?itemId=${ids.product}&date=${today}`, keys.office);
    expect(av.status).toBe(200);
    const a = JSON.parse(av.text);
    const { checkBookable, pickupDateFor } = await import("@/lib/availability");
    const { getSettings } = await import("@/lib/settings");
    expect(a.available).toBe(await checkBookable(ids.product, 3, today, db, pickupDateFor(today, await getSettings())));
    expect(a.available).toBe(1); // 3 owned, 2 booked today
    const { quoteBooking } = await import("@/lib/order-pricing");
    expect(a.price.itemsCents).toBe((await quoteBooking({ items: [{ productId: ids.product, qty: 1 }], eventDate: today, thuSun: false, phone: null, address: null })).itemsCents);
    const d = JSON.parse((await call("deliveries", "GET", `deliveries?date=${today}`, keys.office)).text);
    expect(d.stops.length).toBe(2); // both deliveries today
    const q = JSON.parse((await call("quotes", "GET", `quotes?date=${today}`, keys.office)).text);
    expect(q.quotes[0].items).toEqual([{ productId: ids.product, qty: 2 }]);
    const c = JSON.parse((await call("customers/[id]", "GET", `customers/${ids.customer}`, keys.office, { id: String(ids.customer) })).text);
    expect(c.customer.orders.length).toBe(2);
  });

  it("a delivery key gets no money fields, and a Delivery login only its own stops and orders", async () => {
    const d = await call("deliveries", "GET", `deliveries?date=${today}`, keys.driver);
    expect(d.status).toBe(200);
    const stops = JSON.parse(d.text).stops as { orderId: number; notes: string | null }[];
    expect(stops.map((s) => s.orderId)).toEqual([ids.order]);
    expect(stops[0].notes).toContain("Gate code 4512");
    expect(moneyIn(d.text)).toEqual([]);
    expect(d.text).not.toContain("$808.32");
    // as in Admin: a Delivery login has no Orders screen, so orders:read on its key is refused (its stops come above)
    const o = await call("orders/[id]", "GET", `orders/${ids.order}`, keys.driver, { id: String(ids.order) });
    expect(o.status).toBe(403);
    expect(moneyIn(o.text)).toEqual([]);
    expect((await call("orders", "GET", `orders?date=${today}`, keys.driver)).status).toBe(403);
  });

  it("an office person's delivery key gets no money either (all stops, as Admin shows them)", async () => {
    const d = await call("deliveries", "GET", `deliveries?date=${today}`, keys.driverOnOffice);
    expect(JSON.parse(d.text).stops.length).toBe(2);
    expect(moneyIn(d.text)).toEqual([]);
    const o = await call("orders/[id]", "GET", `orders/${ids.otherOrder}`, keys.driverOnOffice, { id: String(ids.otherOrder) });
    expect(o.status).toBe(200);
    expect(moneyIn(o.text)).toEqual([]);
  });
});

describe("WF-8 /api/v1/staff: rate limit", () => {
  it("60 calls a minute per key, then 429 with Retry-After; another key is not affected; the next minute works again", async () => {
    await setSwitch(true);
    resetRateLimits();
    const t0 = 1_000_000;
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) expect(takeCall(9999, t0 + i).ok).toBe(true);
    const over = takeCall(9999, t0 + 100);
    expect(over.ok).toBe(false);
    expect(takeCall(9998, t0 + 100).ok).toBe(true);
    expect(takeCall(9999, t0 + 60_001).ok).toBe(true);
    // through a real route: use up the office key's minute, then the route answers 429
    resetRateLimits();
    const [row] = await db.select().from(schema.staffApiKeys).where(eq(schema.staffApiKeys.keyHash, hashKey(keys.officeNoQuotes)));
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) takeCall(row.id);
    const r = await call("orders", "GET", `orders?date=${today}`, keys.officeNoQuotes);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await call("orders", "GET", `orders?date=${today}`, keys.office)).status).toBe(200);
    resetRateLimits();
  });
});

describe("WF-8 /api/v1/staff: PATCH a stop's step", () => {
  it("writes the Deliveries screen's change, its own audit row and an api_v1 audit row", async () => {
    await setSwitch(true);
    resetRateLimits();
    const r = await call("deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.order}/delivery`, keys.driver, { orderId: String(ids.order), stop: "delivery" }, { stage: "out_for_delivery" });
    expect(r.status, r.text).toBe(200);
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(ids.order)));
    const api = audit.find((a) => a.action === "api_v1.delivery_stage");
    expect(api?.userId).toBe(ids.driver);
    expect(api?.after).toMatchObject({ stop: "delivery", stage: "out_for_delivery", ok: true, via: "api_v1" });
    expect(JSON.stringify(api)).not.toContain(keys.driver);
    expect(audit.some((a) => a.action === "delivery.out_for_delivery" && a.userId === ids.driver)).toBe(true);
    const ev = await db.select().from(schema.deliveryEvents).where(eq(schema.deliveryEvents.orderId, ids.order));
    expect(ev.some((e) => e.stage === "out_for_delivery")).toBe(true);
  });

  it("marks Delivered through the same logic (status changes once)", async () => {
    const r = await call("deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.order}/delivery`, keys.driver, { orderId: String(ids.order), stop: "delivery" }, { stage: "delivered" });
    expect(r.status, r.text).toBe(200);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, ids.order)))[0].status).toBe("DELIVERED");
    const again = await call("deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.order}/delivery`, keys.driver, { orderId: String(ids.order), stop: "delivery" }, { stage: "delivered" });
    expect(again.status).toBe(409);
  });

  it("respects permissions: a driver can't touch another driver's stop (refused and logged), a key without deliveries:write gets 403", async () => {
    const before = (await db.select().from(schema.orders).where(eq(schema.orders.id, ids.otherOrder)))[0].status;
    const r = await call("deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.otherOrder}/delivery`, keys.driver, { orderId: String(ids.otherOrder), stop: "delivery" }, { stage: "delivered" });
    expect(r.status).toBe(409);
    expect(JSON.parse(r.text).error).toBe("This stop isn't assigned to you.");
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, ids.otherOrder)))[0].status).toBe(before);
    const logged = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(ids.otherOrder)), eq(schema.auditLog.action, "api_v1.delivery_stage")));
    expect(logged.at(-1)?.after).toMatchObject({ ok: false });
    expect((await call("deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.otherOrder}/delivery`, keys.driverOnOffice, { orderId: String(ids.otherOrder), stop: "delivery" }, { stage: "delivered" })).status).toBe(403);
    expect((await call("deliveries/[orderId]/[stop]", "PATCH", `deliveries/${ids.order}/delivery`, keys.driver, { orderId: String(ids.order), stop: "delivery" }, { stage: "charge" })).status).toBe(400);
  });
});

describe("WF-8 /api/v1/staff: nothing can charge, refund, void or delete (code check)", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const SOURCES = [...ROUTES, "src/lib/api-v1.ts", "src/lib/api-v1-views.ts", "src/lib/delivery-stop-steps.ts"];

  it("routes answer only GET, and PATCH for a stop step", async () => {
    for (const f of ROUTES) {
      const methods = [...readFileSync(f, "utf8").matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
      expect(methods, f).toEqual(f.includes("deliveries/[orderId]/[stop]") ? ["PATCH"] : ["GET"]);
    }
  });

  it("no route or helper calls a payment, refund, void or delete", () => {
    for (const f of SOURCES) {
      const code = strip(readFileSync(f, "utf8"));
      expect(code, f).not.toMatch(/\b(db|tx)\.delete\b|\.delete\(schema\.|DELETE FROM|TRUNCATE|DROP /i);
      expect(code, f).not.toMatch(/@\/lib\/(sola|stripe|payments?|refunds?|charge|saved-card|void|twilio-pay)[^"]*"/i);
      expect(code, f).not.toMatch(/\b(chargeCard|chargeSaved|refundOrder|refundPayment|voidCharge|voidTransaction|markPaid|recordPayment|createPaymentLink|sendPaymentLink)\b/);
    }
  });

  it("the key page and its buttons are the Owner's alone, and the OpenAPI file lists every route", () => {
    for (const f of ["src/app/admin/(app)/owner-settings/staff-app-keys/page.tsx", "src/app/admin/(app)/owner-settings/staff-app-keys/actions.ts"]) expect(readFileSync(f, "utf8"), f).toContain('if (me.role !== "owner") redirect("/admin");');
    const yaml = readFileSync("docs/api-v1-openapi.yaml", "utf8");
    for (const p of ["/orders:", "/orders/{id}:", "/availability:", "/deliveries:", "/deliveries/{orderId}/{stop}:", "/quotes:", "/quotes/{id}:", "/customers/{id}:", "/items:", "/events:"]) expect(yaml).toContain(`  ${p}`);
    expect(readFileSync("docs/api-surface.md", "utf8")).toContain("## 7a. Staff Contract for Future Apps (`/api/v1/staff`)");
  });
});
