import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan WF-36 (Website-First p7 §6, plan item 18): "Staff open an order and see each step with its rule and amount."
 * priceTrace() only reads the stored numbers; a stored total that is not the sum of the steps shows a Difference step.
 * Switch priceTraceOn, Off = the section is not on the order page; a Delivery login never gets it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { priceTrace, priceTraceOn, priceTraceVisible, type PriceStep } from "@/lib/price-trace";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
let castle = 0;
let slide = 0;
let n = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Trace Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Trace Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Trace Slide", priceCents: 12345, quantity: 5, active: true }).returning())[0].id;
});

async function booking(status: "CONFIRMED" | "PENDING_PAYMENT" = "PENDING_PAYMENT") {
  n++;
  const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }, { productId: slide, qty: 2 }], eventDate: `2027-07-${String(10 + n).padStart(2, "0")}`, channel: "POS", status, customer: { name: "Trace Customer", phone: `+1845555${String(8000 + n)}`, address: ADDRESS } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  return r.orderId;
}
const charges = (s: PriceStep[]) => s.filter((x) => x.kind === "charge");
const stored = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("WF-36 Why This Price", () => {
  it("the switch is Off by default and listed in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).priceTraceOn).toBe(false);
    expect(configDef("priceTraceOn")).toBeTruthy();
  });

  it("2 items, delivery and tax: the steps add up to the stored total, each with its rule", async () => {
    const id = await booking();
    const o = await stored(id);
    const before = JSON.stringify(o);
    const steps = (await priceTrace(id))!;
    expect(o.totalCents).not.toBeNull();
    expect(o.deliveryFeeCents).toBeGreaterThan(0);
    expect(o.taxCents).toBeGreaterThan(0);
    const lines = steps.filter((s) => s.step.startsWith("Line:"));
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.amountCents).sort((a, b) => a - b)).toEqual([20000, 24690]);
    expect(lines.find((l) => l.amountCents === 24690)!.rule).toContain("2 × $123.45");
    const delivery = steps.find((s) => s.step === "Delivery")!;
    expect(delivery.amountCents).toBe(o.deliveryFeeCents);
    expect(delivery.rule).toContain("Monroe");
    const tax = steps.find((s) => s.step === "Sales Tax")!;
    expect(tax.amountCents).toBe(o.taxCents);
    expect(tax.rule).toContain(`${o.taxPercent}%`);
    expect(tax.rule).toMatch(/rounded (per day|once per booking)/);
    const sum = charges(steps).reduce((t, s) => t + s.amountCents, 0);
    expect(sum).toBe(o.totalCents);
    expect(charges(steps).at(-1)!.runningCents).toBe(o.totalCents);
    expect(steps.find((s) => s.step === "Total")!.amountCents).toBe(o.totalCents);
    expect(steps.find((s) => s.step === "Balance")!.amountCents).toBe(o.totalCents! - o.paidCents);
    expect(steps.some((s) => s.kind === "difference")).toBe(false);
    // read only: nothing on the order changed
    expect(JSON.stringify(await stored(id))).toBe(before);
  });

  it("a frozen-price order reports the price kept on the line, not today's catalog price", async () => {
    await saveSetting("lockLinePricesWhenConfirmed" as never, true as never);
    try {
      const id = await booking("CONFIRMED");
      await db.update(schema.products).set({ priceCents: 25000 }).where(eq(schema.products.id, castle));
      const steps = (await priceTrace(id))!;
      const line = steps.find((s) => s.step.startsWith("Line:") && s.step.includes("Trace Castle"))!;
      expect(line.amountCents).toBe(20000);
      expect(line.rule).toContain("$200.00");
      expect(line.rule).toContain("frozen price");
      expect(line.rule).toContain("catalog price now $250.00");
      expect(charges(steps).reduce((t, s) => t + s.amountCents, 0)).toBe((await stored(id)).totalCents);
    } finally {
      await db.update(schema.products).set({ priceCents: 20000 }).where(eq(schema.products.id, castle));
      await saveSetting("lockLinePricesWhenConfirmed" as never, false as never);
    }
  });

  it("a stored total that is not the sum of the steps shows a Difference step (and is not fixed)", async () => {
    const id = await booking();
    const o = await stored(id);
    await db.update(schema.orders).set({ totalCents: o.totalCents! + 137 }).where(eq(schema.orders.id, id));
    const steps = (await priceTrace(id))!;
    const last = steps.at(-1)!;
    expect(last.step).toBe("Difference");
    expect(last.kind).toBe("difference");
    expect(last.amountCents).toBe(137);
    expect((await stored(id)).totalCents).toBe(o.totalCents! + 137);
  });

  it("switch Off: the section is not shown; roles without price access never get it", () => {
    expect(priceTraceOn({})).toBe(false);
    expect(priceTraceVisible("owner", { priceTraceOn: false })).toBe(false);
    expect(priceTraceVisible("owner", { priceTraceOn: true })).toBe(true);
    expect(priceTraceVisible("secretary", { priceTraceOn: true })).toBe(true);
    expect(priceTraceVisible("delivery", { priceTraceOn: true })).toBe(false);
    expect(priceTraceVisible(null, { priceTraceOn: true })).toBe(false);
    // the order page draws the section only behind that check
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    const at = page.indexOf("data-price-trace");
    const gate = page.lastIndexOf("pt.priceTraceVisible(staff.role", at);
    expect(at).toBeGreaterThan(0);
    expect(gate).toBeGreaterThan(0);
    expect(page.slice(gate, at)).toContain("return null");
    expect(page.slice(at, at + 300)).toMatch(/<summary[^>]*>Why This Price/);
  });

  it("an unknown order has no trace", async () => {
    expect(await priceTrace(999999)).toBeNull();
  });
});
