import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Payments item 51 (Dec 2, 2026): a fee on Settings, Added Fees, marked "Added by Staff on an Order", can be added to an
   order from its Add Service list with its name, amount and taxed choice. In-memory database only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { addFeeServiceAction } from "@/app/admin/(app)/orders/[id]/services-actions";
import { listServices } from "@/lib/order-services";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T21:00:00Z"));
});
afterAll(() => vi.useRealTimers());

let orderId = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const p = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 20, active: true }).returning())[0].id;
  const r = await createBookingAction({ name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0188", address: "4 Garfield Road, Kiryas Joel, NY 10950", date: "2026-12-16", items: { [p]: 1 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
  orderId = Number((r as { orderId?: number }).orderId ?? 0);
  await saveSetting("addedFees" as never, JSON.stringify([
    { id: "late", name: "Late pickup", on: true, amountCents: 2500, when: "manual", taxed: false },
    { id: "every", name: "Fuel", on: true, amountCents: 500, when: "every_order", taxed: true },
    { id: "off", name: "Old fee", on: false, amountCents: 100, when: "manual", taxed: true },
  ]) as never, null, "test");
});

describe("Added Fees quick-add on the order's Add Service", () => {
  it("adds a staff fee with its name, amount and taxed choice", async () => {
    expect(orderId).toBeGreaterThan(0);
    const r = await addFeeServiceAction(orderId, "late");
    expect(r.ok).toBe(true);
    const line = (await listServices(orderId)).find((s) => s.name === "Late pickup");
    expect(line?.amountCents).toBe(2500);
    expect(line?.taxable).toBe(false);
  });
  it("refuses a fee that is off, not for staff, unknown, or a crafted order id", async () => {
    expect((await addFeeServiceAction(orderId, "off")).ok).toBe(false);
    expect((await addFeeServiceAction(orderId, "every")).ok).toBe(false);
    expect((await addFeeServiceAction(orderId, "nope")).ok).toBe(false);
    expect((await addFeeServiceAction(2147483648, "late")).ok).toBe(false);
  });
  it("the order page lists only the staff fees that are on", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('.filter((f) => f.on && f.when === "manual")');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/ServicesPanel.tsx", "utf8")).toContain("data-fee-option");
  });
});
