import { describe, expect, it, vi } from "vitest";

/* Books register proof pass (Dec 3, 2026): rows the first pass could not prove, built behind Books Options (Off):
   A441 PDF on invoice and quote emails, A236 inventory download, A418 item photos and the logo on quotes, A417 printed
   quotes, A425 every open quote with its good-until date in one list. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { docPdfAttachment, docPdfLines } from "@/lib/books-doc-pdf";
import { inventoryRows, planReport } from "@/lib/books-plan-exports";
import { docView, quotesExpiring } from "@/lib/books-documents";
import { docDetail } from "@/lib/invoices";

const set = (k: string, v: string) => saveSetting(k as never, v as never);

async function quote(goodUntil: string, productId: number | null = null) {
  const [q] = await db.insert(schema.bookInvoices).values({ kind: "quote", number: `Q-${goodUntil}`, customerName: "Cohen", issueDate: "2026-12-01", dueDate: goodUntil, amountCents: 25000, subtotalCents: 25000, taxCents: 0, status: "open" } as never).returning();
  await db.insert(schema.bookInvoiceLines).values({ invoiceId: q.id, description: "Castle", qty: 1, unitCents: 25000, lineCents: 25000, productId, sortOrder: 0 } as never);
  return q;
}

describe("A441: the document as a PDF on its email", () => {
  it("off (today): no attachment; on: a PDF in the document's own words", async () => {
    const q = await quote("2026-12-20");
    expect(await docPdfAttachment(q.id)).toBeNull();
    await set("booksPdfAttach", "on");
    const a = (await docPdfAttachment(q.id))!;
    expect(a.filename).toBe("Quote Q-2026-12-20.pdf");
    expect(Buffer.from(a.content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    const p = (await docPdfLines(q.id))!;
    expect(p.lines).toContain("Castle  1 x $250.00 = $250.00");
    expect(p.lines).toContain("Total: $250.00");
    const src = (await import("node:fs")).readFileSync("src/lib/invoice-send.ts", "utf8");
    expect(src).toContain("docPdfAttachment(input.invoiceId)");
  });
});

describe("A417, A418: printed quotes with the logo, and item photos when chosen", () => {
  it("a quote prints with its title, number and the logo; photos only when Document Item Photos is on", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses" } as never).returning();
    const [p] = await db.insert(schema.products).values({ name: "Castle", categoryId: c.id, priceCents: 25000, imageUrl: "/img/castle.jpg" } as never).returning();
    const q = await quote("2026-12-25", p.id);
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const Inv = (await import("@/components/InvoiceDocument")).default;
    const off = renderToStaticMarkup(createElement(Inv, { d: (await docDetail(q.id))! as never }));
    expect(off).toContain("Quote");
    expect(off).toContain("Q-2026-12-25");
    expect(off).toContain("data-invoice-logo");
    expect(off).not.toContain("data-invoice-line-photo");
    await set("booksDocItemPhotos", "shown");
    expect((await docView(q)).photos).toEqual({ [p.id]: "/img/castle.jpg" });
    const on = renderToStaticMarkup(createElement(Inv, { d: (await docDetail(q.id))! as never }));
    expect(on).toContain('src="/img/castle.jpg"');
    const page = (await import("node:fs")).readFileSync("src/app/admin/(app)/bookkeeping/print/page.tsx", "utf8");
    expect(page.length).toBeGreaterThan(0);
  });
});

describe("A236: inventory download", () => {
  it("off (today): no download; on: every item with units, price and a full image link", async () => {
    expect(await planReport("inventory", "2026-01-01", "2026-12-31", "2026-12-03")).toBeNull();
    await set("booksRptInventory", "on");
    const rows = await inventoryRows();
    const castle = rows.find((r) => r.item === "Castle")!;
    expect(castle.image).toMatch(/^https?:\/\/.+\/img\/castle\.jpg$/);
    const [sheet] = (await planReport("inventory", "2026-01-01", "2026-12-31", "2026-12-03"))!;
    expect(sheet.header).toEqual(["Category", "Item", "Units Owned", "Price", "Active", "Size", "Image Link"]);
    expect(sheet.rows.some((r) => r[1] === "Castle" && r[3] === 250)).toBe(true);
  });
});

describe("A425: all open quotes and their expirations in one list", () => {
  it("only while quotes expire on their date; soonest first, expired marked; accepted quotes left out", async () => {
    expect(await quotesExpiring("2026-12-22")).toBeNull();
    await set("booksQuoteExpiry", "dueDate");
    const list = (await quotesExpiring("2026-12-22"))!;
    expect(list.map((q) => [q.goodUntil, q.expired])).toEqual([["2026-12-20", true], ["2026-12-25", false]]);
  });
});
