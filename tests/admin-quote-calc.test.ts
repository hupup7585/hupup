import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Calculator quote mode (Abraham, Dec 1, 2026, 4:08 PM ET: "And I can just calculate items and custom amounts with
   tax, without sales tax."). */
const who = vi.hoisted(() => ({ role: "owner" as string | null }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => (who.role ? { userId: null, role: who.role, name: "X", sessionId: 1 } : null) }));

import { db, schema } from "@/lib/db";
import { addLine, amountToCents, quoteTotals, setQty, usd, type QuoteLine } from "@/lib/quote-calc";
import { quoteCatalogAction } from "@/app/admin/(app)/quote-calc-actions";

const item = (key: string, cents: number, taxable = true): Omit<QuoteLine, "qty"> => ({ key, name: key, unitCents: cents, taxable });

describe("the quote's totals", () => {
  // 8.125% (Orange County) as in Admin
  const PCT = "8.125";
  it("2 taxable items plus a $50 custom taxable amount", () => {
    let l: QuoteLine[] = [];
    l = addLine(l, item("i:1", 22500)); // $225 bounce house
    l = addLine(l, item("i:2", 9000)); // $90 slide
    l = addLine(l, { ...item("c:1", amountToCents("50")!), custom: true });
    const t = quoteTotals(l, PCT, false);
    expect(t.subtotalCents).toBe(36500);
    expect(t.taxCents).toBe(2966); // 8.125% of $365 = $29.656 → $29.66
    expect(usd(t.totalWithTaxCents)).toBe("$394.66");
    expect(usd(t.totalWithoutTaxCents)).toBe("$365.00");
  });
  it("a non-taxable custom amount adds to the total but not to the tax", () => {
    let l: QuoteLine[] = [addLine([], item("i:1", 10000))[0]];
    l = addLine(l, { ...item("c:1", 2500, false), custom: true });
    const t = quoteTotals(l, PCT, false);
    expect([t.subtotalCents, t.taxableCents, t.taxCents, t.totalWithTaxCents]).toEqual([12500, 10000, 813, 13313]);
  });
  it("tax switched off: no tax; the total without tax only", () => {
    const l = addLine(addLine([], item("i:1", 10000)), { ...item("c:1", 5000), custom: true });
    const t = quoteTotals(l, PCT, true);
    expect([t.taxCents, t.totalWithTaxCents, t.totalWithoutTaxCents, t.taxOff]).toEqual([0, 15000, 15000, true]);
    const ui = readFileSync("src/components/QuoteCalc.tsx", "utf8");
    expect(ui).toContain("{!taxOff && (");
  });
  it("quantity changes: picking the same item again, the +/− buttons, and 0 takes the line off", () => {
    let l = addLine([], item("i:1", 9000), 2);
    l = addLine(l, item("i:1", 9000)); // the same item again: 3
    expect(l).toHaveLength(1);
    expect(quoteTotals(l, "0", false).subtotalCents).toBe(27000);
    l = setQty(l, "i:1", 5);
    expect(quoteTotals(l, "0", false).subtotalCents).toBe(45000);
    expect(setQty(l, "i:1", 0)).toEqual([]);
    // two custom amounts with the same amount stay two lines
    const c = addLine(addLine([], { ...item("c:1", 100), custom: true }), { ...item("c:2", 100), custom: true });
    expect(c).toHaveLength(2);
  });
  it("Clear resets the lines, the boxes and the tax switch", () => {
    const ui = readFileSync("src/components/QuoteCalc.tsx", "utf8");
    const clear = ui.slice(ui.indexOf("const clear = () => {"), ui.indexOf("};", ui.indexOf("const clear = () => {")));
    for (const reset of ["setLines([])", "setPick(\"\")", "setCustom({ name: \"\", amount: \"\", taxable: true })", "setTaxOff(false)"]) expect(clear).toContain(reset);
    expect(quoteTotals([], "8.125", false)).toMatchObject({ subtotalCents: 0, taxCents: 0, totalWithTaxCents: 0 });
  });
  it("the tax sum is exactly an order's (the browser copy agrees with pricing.ts), and the quote code is browser-safe", async () => {
    const { taxOn: orderTax } = await import("@/lib/pricing");
    const { taxOn: quoteTax } = await import("@/lib/quote-calc");
    for (const c of [0, 1, 99, 36500, 12345, 999999]) for (const pct of ["8.125", "8", "0", "7.5"]) expect(quoteTax(c, pct)).toBe(orderTax(c, pct));
    expect(readFileSync("src/lib/quote-calc.ts", "utf8")).not.toMatch(/^import /m);
  });
  it("typed amounts: $ and commas are fine; nothing, 0, letters and 3 decimals are refused", () => {
    expect(amountToCents("$1,250.5")).toBe(125050);
    expect(amountToCents(".75")).toBe(75);
    for (const bad of ["", "0", "abc", "1.234", "-5"]) expect(amountToCents(bad)).toBeNull();
    expect(usd(123456789)).toBe("$1,234,567.89");
  });
});

describe("today's Admin prices, the services' tax choice, staff only, nothing saved", () => {
  beforeAll(async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Qc Category" } as never).returning();
    await db.insert(schema.products).values([
      { categoryId: cat.id, name: "Qc Castle", priceCents: 22500, quantity: 1, active: true },
      { categoryId: cat.id, name: "Qc Old Slide", priceCents: 5000, quantity: 1, active: false },
    ]);
    await db.insert(schema.serviceCatalog).values([
      { name: "Setup", priceCents: 4000, taxable: false, active: true },
      { name: "Qc Off Service", priceCents: 1000, taxable: true, active: false },
    ] as never);
  });
  it("active items at their price, active services with their taxable choice (Setup included), the Admin tax rate", async () => {
    who.role = "owner";
    const c = (await quoteCatalogAction())!;
    expect(c.items.find((i) => i.name === "Qc Castle")?.priceCents).toBe(22500);
    expect(c.items.some((i) => i.name === "Qc Old Slide")).toBe(false);
    expect(c.services.find((s) => s.name === "Setup")).toMatchObject({ priceCents: 4000, taxable: false });
    expect(c.services.some((s) => s.name === "Qc Off Service")).toBe(false);
    expect(c.taxPercent).toMatch(/^\d/);
  });
  it("the Secretary gets the prices; Delivery and a signed-out visitor get nothing", async () => {
    who.role = "secretary";
    expect(await quoteCatalogAction()).not.toBeNull();
    who.role = "delivery";
    expect(await quoteCatalogAction()).toBeNull();
    who.role = null;
    expect(await quoteCatalogAction()).toBeNull();
  });
  it("it only reads: no insert, update or delete, and the panel has no order or payment calls", () => {
    const action = readFileSync("src/app/admin/(app)/quote-calc-actions.ts", "utf8");
    expect(action).not.toMatch(/\.(insert|update|delete)\(/);
    const ui = readFileSync("src/components/QuoteCalc.tsx", "utf8");
    // decided item A19 (Off): Email Quote is the only other call, in its own file (it writes only the Activity line)
    expect(ui.match(/\w+Action\(/g)).toEqual(["quoteCatalogAction(", "quoteSendAction("]);
    expect(readFileSync("src/app/admin/(app)/quote-send-actions.ts", "utf8").match(/\.(insert|update|delete)\(/g)).toEqual([".insert("]);
  });
  it("the Quote tab is next to the plain calculator for the Owner and the Secretary (not on the Delivery screen)", () => {
    const calc = readFileSync("src/components/Calculator.tsx", "utf8");
    expect(calc).toContain('mode === "quote" ? <QuoteCalc />');
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('quote={role !== "delivery"}');
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("<CalculatorButton bar />");
  });
});
