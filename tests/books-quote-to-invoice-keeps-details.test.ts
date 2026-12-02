import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Books audit (Dec 1, 2026): turning a sent quote into an invoice kept the amounts but dropped each line's date
 * ("Sun, Dec 6, 2026" under the item, Abraham's invoice design, Nov 29) and line kind (the delivery line shown in the
 * totals), and the tax exempt organization number and file (Abraham, Nov 26 / Nov 29: a tax exempt invoice says so,
 * with the exempt organization number). The invoice now keeps all of them, as the quote showed them.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { createDoc, docDetail, issueDoc, quoteToInvoice } from "@/lib/invoices";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T17:00:00Z"));
});
afterAll(() => vi.useRealTimers());

describe("quote to invoice keeps the quote's details", () => {
  it("line dates, line kinds, the exempt number and file", async () => {
    const [file] = await db.insert(schema.bookFiles).values({ name: "exempt.pdf", contentType: "application/pdf", sizeBytes: 3, data: Buffer.from("abc") }).returning();
    const q = await createDoc(
      {
        kind: "quote",
        customerName: "Bais Yaakov",
        issueDate: "2026-11-20",
        lines: [
          { description: "Bounce - Royal Castle", qty: 1, unitCents: 23000, detail: "Sun, Dec 6, 2026", lineKind: "item" },
          { description: "Bounce - Royal Castle", qty: 1, unitCents: 11500, detail: "Mon, Dec 7, 2026 – Second day (50% off)", lineKind: "second_day" },
          { description: "Delivery", qty: 1, unitCents: 1500, lineKind: "delivery" },
        ],
        taxExempt: true,
        exemptCertNo: "EX-12345",
        exemptFileId: file.id,
        issue: true,
      },
      1,
    );
    const inv = await quoteToInvoice(q.id, 1);
    const d = (await docDetail(inv.id))!;
    expect(d.lines.map((l) => [l.description, l.detail, l.lineKind, l.lineCents])).toEqual([
      ["Bounce - Royal Castle", "Sun, Dec 6, 2026", "item", 23000],
      ["Bounce - Royal Castle", "Mon, Dec 7, 2026 – Second day (50% off)", "second_day", 11500],
      ["Delivery", null, "delivery", 1500],
    ]);
    expect(d.doc).toMatchObject({ kind: "invoice", taxExempt: true, exemptCertNo: "EX-12345", exemptFileId: file.id, amountCents: 36000, taxCents: 0 });
    await issueDoc(inv.id, 1);
  });
});
