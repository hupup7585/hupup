import { describe, expect, it, vi } from "vitest";

/* Books ideas list (Abraham, Dec 4, 2026): the ten items, each missing option behind a Books Option that is off to
   start (today's behavior). Items already built are checked here only for the new options. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import * as X from "@/lib/books-dec4";
import { buildBookReport } from "@/lib/books-reports";
import { BOOKS_OPTIONS, BOOKS_OPTION_KEYS } from "@/lib/books-options";
import { planReport } from "@/lib/books-plan-exports";
import { readZip } from "@/lib/zip";

const set = (k: string, v: string) => saveSetting(k as never, v as never);
const NEW = ["booksPnlPercent", "booksReceiptCamera", "booksItemCostCategories", "booksByItemOrder", "booksRptVendors", "booksYearEndPdf", "booksCashByStaff"] as const;
const exp = (v: Partial<typeof schema.bookEntries.$inferInsert> & { entryDate: string; amountCents: number }) => db.insert(schema.bookEntries).values({ kind: "expense", method: "card", ...v }).returning();

describe("Books ideas Dec 4: every new option is in Books Options and off to start", () => {
  it("each key is listed, its first choice is empty (today), and nothing is on", async () => {
    for (const k of NEW) {
      expect(BOOKS_OPTION_KEYS).toContain(k);
      const o = BOOKS_OPTIONS.find((x) => x.key === k)!;
      expect(o.choices![0].value).toBe("");
      expect(o.label).not.toMatch(/^[A-Z ]+$/);
    }
    expect(await X.pnlPercentMode()).toBe("");
    expect(await X.receiptCameraMode()).toBe("");
    expect(await X.itemCostsByCategoryOn()).toBe(false);
    expect(await X.byItemOrder()).toBe("");
    expect(await X.vendorListMode()).toBe("");
    expect(await X.yearEndPdfMode()).toBe("");
    expect(await X.cashByStaffMode()).toBe("");
  });
});

describe("Books #1: P&L percent of income", () => {
  it("off: the P&L as today; net: the net profit percent; all: every expense line too", async () => {
    await db.insert(schema.bookEntries).values({ entryDate: "2028-03-05", kind: "income", amountCents: 40_000, rentalCents: 40_000, method: "cash" });
    await exp({ entryDate: "2028-03-06", amountCents: 10_000, category: "Fuel and vehicle" });
    const off = (await buildBookReport("pnl", "2028-03-01", "2028-03-31"))[0];
    expect(off.header.some((h) => h.includes("% of income"))).toBe(false);
    await set("booksPnlPercent", "net");
    const net = (await buildBookReport("pnl", "2028-03-01", "2028-03-31"))[0];
    expect(net.header.at(-1)).toBe("Net profit (% of income)");
    expect(net.rows[0].at(-1)).toBe("75.0%");
    await set("booksPnlPercent", "all");
    const all = (await buildBookReport("pnl", "2028-03-01", "2028-03-31"))[0];
    expect(all.header).toContain("Fuel and vehicle (% of income)");
    expect(all.header).toContain("Total expenses (% of income)");
    expect(all.rows[0][all.header.indexOf("Fuel and vehicle (% of income)")]).toBe("25.0%");
    await set("booksPnlPercent", "");
  });

  it("no income: the percent is left empty, never divided by zero", () => {
    expect(X.pctOf(500, 0)).toBe("");
    expect(X.pctOf(-500, 1000)).toBe("-50.0%");
  });
});

describe("Books #2: receipt camera", () => {
  it("file picker (today), Add Expense only, or every file field", async () => {
    const { FileInput } = await import("@/app/admin/(app)/bookkeeping/ui");
    const props = async (expense: boolean) => ((await FileInput({ expense })) as { props: Record<string, unknown> }).props;
    expect((await props(true)).capture).toBeUndefined();
    expect((await props(true)).accept).toBe("application/pdf,image/*");
    await set("booksReceiptCamera", "expense");
    expect((await props(true)).capture).toBe("environment");
    expect((await props(false)).capture).toBeUndefined();
    await set("booksReceiptCamera", "all");
    expect((await props(false)).capture).toBe("environment");
    expect((await props(false)).accept).toBe("image/*");
    await set("booksReceiptCamera", "");
  });
});

describe("Books #4 and #5: costs per item by category, and the order of By Item", () => {
  it("off: one Repairs column in income order; on: a column per expense category; the orders sort as chosen", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 30000, quantity: 1, active: true }).returning();
    const [slide] = await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 30000, quantity: 1, active: true }).returning();
    await exp({ entryDate: "2028-04-02", amountCents: 5_000, category: "Repairs", productId: castle.id, party: "Castle" });
    await exp({ entryDate: "2028-04-03", amountCents: 2_000, category: "Cleaning", productId: castle.id, party: "Castle" });
    await exp({ entryDate: "2028-04-04", amountCents: 1_000, category: "Cleaning", productId: slide.id, party: "Slide" });
    const off = (await buildBookReport("by-item", "2028-04-01", "2028-04-30"))[0];
    expect(off.header.filter((h) => h.startsWith("Costs:"))).toEqual([]);
    expect(off.rows.map((r) => r[0])).toEqual(["Castle", "Slide"]);
    await set("booksItemCostCategories", "on");
    const on = (await buildBookReport("by-item", "2028-04-01", "2028-04-30"))[0];
    expect(on.header.filter((h) => h.startsWith("Costs:"))).toEqual(["Costs: Cleaning", "Costs: Repairs"]);
    const castleRow = on.rows.find((r) => r[0] === "Castle")!;
    expect(castleRow[on.header.indexOf("Costs: Repairs")]).toBe(50);
    expect(castleRow[on.header.indexOf("Costs: Cleaning")]).toBe(20);
    expect(castleRow[on.header.indexOf("Repairs")]).toBe(70);
    await set("booksByItemOrder", "cost");
    expect((await buildBookReport("by-item", "2028-04-01", "2028-04-30"))[0].rows.map((r) => r[0])).toEqual(["Castle", "Slide"]);
    await set("booksByItemOrder", "profit");
    expect((await buildBookReport("by-item", "2028-04-01", "2028-04-30"))[0].rows.map((r) => r[0])).toEqual(["Slide", "Castle"]);
    await set("booksByItemOrder", "margin");
    expect((await buildBookReport("by-item", "2028-04-01", "2028-04-30"))[0].header.at(-1)).toBe("Profit (% of income)");
    await set("booksByItemOrder", "");
    await set("booksItemCostCategories", "");
  });

  it("orderItems: profit, margin (no income last) and costs; ties by name", () => {
    const r = (name: string, income: number, repairs: number) => ({ name, incomeCents: income, repairsCents: repairs, costCents: 0, profitCents: income - repairs });
    const rows = [r("A", 1000, 900), r("B", 500, 0), r("C", 0, 100), r("D", 2000, 1000)];
    expect(X.orderItems(rows, "").map((x) => x.name)).toEqual(["A", "B", "C", "D"]);
    expect(X.orderItems(rows, "profit").map((x) => x.name)).toEqual(["D", "B", "A", "C"]);
    expect(X.orderItems(rows, "margin").map((x) => x.name)).toEqual(["B", "D", "A", "C"]);
    expect(X.orderItems(rows, "cost").map((x) => x.name)).toEqual(["D", "A", "C", "B"]);
  });
});

describe("Books #7: vendor list", () => {
  it("off: no download; by vendor and by vendor and category; open bills beside; sales tax and corrections left out", async () => {
    expect(await planReport("vendors", "2028-05-01", "2028-05-31", "2028-05-31")).toBeNull();
    await exp({ entryDate: "2028-05-02", amountCents: 3_000, category: "Supplies", party: "Party City" });
    await exp({ entryDate: "2028-05-09", amountCents: 1_500, category: "Cleaning", party: "party city " });
    await exp({ entryDate: "2028-05-10", amountCents: 9_999, category: "Sales tax payment", party: "NYS DTF" });
    const [bad] = await exp({ entryDate: "2028-05-11", amountCents: 7_000, category: "Supplies", party: "Home Depot" });
    await exp({ entryDate: "2028-05-11", amountCents: -7_000, category: "Supplies", party: "Home Depot", correctsId: bad.id });
    await exp({ entryDate: "2028-05-12", amountCents: 2_000, category: "Repairs", party: "Home Depot" });
    const [bill] = await db.insert(schema.bookBills).values({ vendor: "Home Depot", category: "Repairs", billDate: "2028-05-20", dueDate: "2028-06-20", amountCents: 4_000 }).returning();
    await exp({ entryDate: "2028-05-25", amountCents: 1_000, category: "Repairs", party: "Home Depot", billId: bill.id });
    await set("booksRptVendors", "vendor");
    const v = await X.vendorList("2028-05-01", "2028-05-31", "vendor");
    expect(v.map((r) => [r.vendor, r.purchases, r.totalCents, r.openBillsCents])).toEqual([
      ["Party City", 2, 4_500, 0],
      ["Home Depot", 2, 3_000, 3_000],
    ]);
    expect(v[0].category).toBe("Cleaning, Supplies");
    expect(v[0].first).toBe("2028-05-02");
    expect(v[0].last).toBe("2028-05-09");
    const sheets = (await planReport("vendors", "2028-05-01", "2028-05-31", "2028-05-31"))!;
    expect(sheets[0].rows.at(-1)!.slice(0, 4)).toEqual(["Total", "", 4, 75]);
    await set("booksRptVendors", "category");
    const byCat = await X.vendorList("2028-05-01", "2028-05-31", "category");
    expect(byCat.map((r) => `${r.vendor}/${r.category}`)).toEqual(["Home Depot/Repairs", "Party City/Supplies", "Party City/Cleaning"]) // a tie in total: by name;
    await set("booksRptVendors", "");
  });
});

describe("Books #8: year-end PDF", () => {
  it("Excel only (today); a summary PDF; or a PDF beside every report", async () => {
    const { buildYearEndPackage } = await import("@/lib/books-year-end");
    const names = async () => readZip((await buildYearEndPackage(2029)).zip).map((x) => x.name);
    expect((await names()).some((n) => n.endsWith(".pdf"))).toBe(false);
    await set("booksYearEndPdf", "summary");
    const s = await names();
    expect(s.filter((n) => n.endsWith(".pdf"))).toEqual(["12 Year summary 2029.pdf"]);
    const pdf = readZip((await buildYearEndPackage(2029)).zip).find((x) => x.name === "12 Year summary 2029.pdf")!;
    expect(Buffer.from(pdf.data).toString("latin1")).toContain("Profit and loss");
    await set("booksYearEndPdf", "all");
    const a = await names();
    expect(a).toContain("01 Profit and loss by month 2029.pdf");
    expect(a).toContain("09 Ledger 2029.pdf");
    expect(a.filter((n) => n.endsWith(".pdf")).length).toBe(a.filter((n) => n.endsWith(".xlsx")).length);
    await set("booksYearEndPdf", "");
  });

  it("sheet lines: header names beside values, long lines wrapped", () => {
    const lines = X.sheetLines({ name: "Test", header: ["Item", "Amount"], rows: [["Castle", 12.5], ["x".repeat(100), 1]] }, 40);
    expect(lines).toContain("Castle  |  Amount: 12.50");
    expect(lines.filter((l) => l.startsWith("    ")).length).toBeGreaterThan(0);
    expect(X.sheetLines({ name: "Empty", header: ["A"], rows: [] })).toContain("(nothing in these dates)");
  });
});

describe("Books #10: cash by staff", () => {
  it("the cash each person entered that day, refunds taken off; automatic entries say where they came from", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Yossi", role: "secretary", phone: "+18455550123", active: true } as never).returning();
    await db.insert(schema.bookEntries).values({ entryDate: "2028-06-01", kind: "income", amountCents: 10_000, method: "cash", createdBy: u.id });
    await db.insert(schema.bookEntries).values({ entryDate: "2028-06-01", kind: "income", amountCents: 5_000, method: "cash", createdBy: u.id });
    await db.insert(schema.bookEntries).values({ entryDate: "2028-06-01", kind: "refund", amountCents: 2_000, method: "cash", createdBy: u.id });
    await db.insert(schema.bookEntries).values({ entryDate: "2028-06-01", kind: "income", amountCents: 3_000, method: "cash" });
    await db.insert(schema.bookEntries).values({ entryDate: "2028-06-01", kind: "income", amountCents: 9_000, method: "check", createdBy: u.id });
    const c = await X.cashByStaff("2028-06-01", "day");
    expect(c.rows).toEqual([
      { person: "Yossi", payments: 3, cents: 13_000 },
      { person: "Automatic", payments: 1, cents: 3_000 },
    ]);
    expect(c.totalCents).toBe(16_000);
    expect(c.basis).toBe("Cash received that day");
    // until deposited, without deposit tracking: the same as the day
    expect((await X.cashByStaff("2028-06-01", "open")).basis).toBe("Cash received that day");
  });

  it("until deposited, with tracking on: the cash not deposited yet up to the day", async () => {
    await set("booksTrackDeposits", "2028-06-01");
    const c = await X.cashByStaff("2028-06-02", "open");
    expect(c.basis).toBe("Cash received and not deposited yet");
    expect(c.rows.find((r) => r.person === "Yossi")!.cents).toBe(15_000);
    await set("booksTrackDeposits", "");
  });
});
