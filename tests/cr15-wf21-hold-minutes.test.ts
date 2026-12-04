import { afterEach, describe, expect, it, vi } from "vitest";

/* CR-15 (hold minutes as Admin settings, today's numbers as defaults) and WF-21 (uniformTenMinutePaymentHold, Off to
   start: every hold created by a payment step lasts exactly 10 minutes; the phone cart is not a payment step). The hold
   minutes were already Admin settings before this item (phoneLinkHoldMinutes, adminLinkHoldMinutes since Nov 25, 2026;
   the phone cart's timerCartHoldMinutes since Dec 2, 2026), read at call time; these tests pin them. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "ok" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, deleteSetting, linkHoldMinutes, saveSetting, websiteHoldMinutes } from "@/lib/settings";
import { phoneHoldMinutes } from "@/lib/orders";
import { keepHoldWhileActive } from "@/lib/late-payment";
import { websiteLinkHold } from "@/lib/pay-alternatives";
import { sendPayLinkAction } from "@/app/admin/(app)/orders/actions";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { titleCase } from "@/lib/title-case";

process.env.AUTH_SECRET = "test-secret";
process.env.PUBLIC_BASE_URL = "https://hupup.example";

const MIN = 60_000;
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null, "cr15-wf21 test");
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let n = 0;
async function waitingOrder() {
  n += 1;
  const [c] = await db.insert(schema.categories).values({ name: `Bounce H${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle H${n}`, priceCents: 20000, quantity: 5 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Leah", phone: `+184555590${String(n).padStart(2, "0")}` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2027-08-11", pickupDate: "2027-08-12", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 5 * MIN) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
/** Send an Admin payment link and give back the hold's length in minutes (to the second). */
async function adminLinkHold(id: number): Promise<number> {
  const before = Date.now();
  const r = await sendPayLinkAction(id);
  expect(r.ok, r.message).toBe(true);
  const after = Date.now();
  const end = (await get(id)).holdExpiresAt!.getTime();
  expect(end).toBeGreaterThanOrEqual(before);
  // the length within the second the action took
  const lo = (end - after) / MIN;
  const hi = (end - before) / MIN;
  return Math.abs(Math.round(lo) - lo) < Math.abs(Math.round(hi) - hi) ? Math.round(lo) : Math.round(hi);
}

afterEach(async () => {
  for (const k of ["adminLinkHoldMinutes", "phoneLinkHoldMinutes", "uniformTenMinutePaymentHold", "websiteHoldMode", "websiteLinkHoldMinutes"]) await deleteSetting(k);
});

describe("CR-15: hold minutes are Admin settings, today's numbers by default", () => {
  it("defaults: phone cart 15, phone link 10, Admin link 25, the switch Off", async () => {
    expect(SETTING_DEFAULTS.phoneLinkHoldMinutes).toBe("10");
    expect(SETTING_DEFAULTS.adminLinkHoldMinutes).toBe("25");
    expect((SETTING_DEFAULTS as Record<string, unknown>).uniformTenMinutePaymentHold).toBe(false);
    expect(await phoneHoldMinutes()).toBe(15);
    expect(await linkHoldMinutes("phone")).toBe(10);
    expect(await linkHoldMinutes("admin")).toBe(25);
    expect(await websiteHoldMinutes()).toBe(10);
    expect(websiteLinkHold({})).toBeNull();
  });

  it("an Admin link holds 25 minutes; opening it adds nothing (the one-time 4 minutes were replaced Nov 30, 2026)", async () => {
    const id = await waitingOrder();
    expect(await adminLinkHold(id)).toBe(25);
    const end = (await get(id)).holdExpiresAt!.getTime();
    await keepHoldWhileActive([id]);
    const o = await get(id);
    expect(o.linkOpenedAt).toBeTruthy();
    expect(o.holdExpiresAt!.getTime()).toBe(end);
  });

  it("Admin link 25 to 20: the next Admin link holds 20; the link already sent and the phone link do not change", async () => {
    const first = await waitingOrder();
    expect(await adminLinkHold(first)).toBe(25);
    const firstEnd = (await get(first)).holdExpiresAt!.getTime();
    await set("adminLinkHoldMinutes", "20");
    expect(await linkHoldMinutes("admin")).toBe(20);
    expect(await linkHoldMinutes("phone")).toBe(10);
    expect(await phoneHoldMinutes()).toBe(15);
    expect((await get(first)).holdExpiresAt!.getTime()).toBe(firstEnd);
    const next = await waitingOrder();
    expect(await adminLinkHold(next)).toBe(20);
  });

  it("a bad value falls back to the default (below the lowest of 2 minutes is 2, Abraham Dec 1, 2026)", async () => {
    for (const bad of ["abc", "", "500", "-", "1e9"]) {
      await set("adminLinkHoldMinutes", bad);
      expect(await linkHoldMinutes("admin"), bad).toBe(25);
      await set("phoneLinkHoldMinutes", bad);
      expect(await linkHoldMinutes("phone"), bad).toBe(10);
    }
    await set("adminLinkHoldMinutes", "0");
    expect(await linkHoldMinutes("admin")).toBe(2);
    expect(configDef("adminLinkHoldMinutes")).toMatchObject({ type: "int", min: 2, max: 240 });
    expect(configDef("phoneLinkHoldMinutes")).toMatchObject({ type: "int", min: 2, max: 240 });
  });
});

describe("WF-21: uniformTenMinutePaymentHold", () => {
  it("is in All Settings with a Title Case label and an explanation", () => {
    const d = configDef("uniformTenMinutePaymentHold");
    expect(d).toMatchObject({ type: "bool", group: "Payments", mode: "edit" });
    expect(d!.label).toBe(titleCase(d!.label));
    expect((CONFIG_EXPLANATIONS as Record<string, { what?: string }>).uniformTenMinutePaymentHold?.what).toBeTruthy();
  });

  it("On: an Admin link holds exactly 10 minutes and opening it adds nothing", async () => {
    await set("uniformTenMinutePaymentHold", true);
    const id = await waitingOrder();
    expect(await adminLinkHold(id)).toBe(10);
    const end = (await get(id)).holdExpiresAt!.getTime();
    await keepHoldWhileActive([id]);
    expect((await get(id)).holdExpiresAt!.getTime()).toBe(end);
  });

  it("On: every payment-step hold is 10 whatever its own setting says; the phone cart is unchanged", async () => {
    await set("adminLinkHoldMinutes", "40");
    await set("phoneLinkHoldMinutes", "15");
    await set("websiteHoldMode", "admin");
    await set("websiteLinkHoldMinutes", "30");
    await set("uniformTenMinutePaymentHold", true);
    expect(await linkHoldMinutes("admin")).toBe(10);
    expect(await linkHoldMinutes("phone")).toBe(10);
    expect(await websiteHoldMinutes()).toBe(10);
    expect(websiteLinkHold({ uniformTenMinutePaymentHold: true, websiteLinkHoldMinutes: "30" })).toBe(10);
    expect(await phoneHoldMinutes()).toBe(15);
  });

  it("Off: exactly today (Admin link 25, phone 10, website as its settings)", async () => {
    await set("uniformTenMinutePaymentHold", false);
    const id = await waitingOrder();
    expect(await adminLinkHold(id)).toBe(25);
    expect(await linkHoldMinutes("phone")).toBe(10);
    expect(await phoneHoldMinutes()).toBe(15);
    expect(websiteLinkHold({ uniformTenMinutePaymentHold: false, websiteLinkHoldMinutes: "30" })).toBe(30);
    await set("websiteHoldMode", "admin");
    expect(await websiteHoldMinutes()).toBe(25);
  });
});

// Abraham's Dec 3, 2026 phone batch changed the starting value; this file checks the behavior before it
import { beforeAll as batchBefore } from "vitest";
batchBefore(async () => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("cartHoldP30" as never, false as never); // P30 (Dec 3, 2026): this test checks the behavior before it
});
