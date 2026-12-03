import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-31, P2-34 (Dec 3, 2026): filing proof and amended returns beside the original; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addAmendedReturn, addFilingProof, filingExtras, taxDetailsOn } from "@/lib/books-tax-amend";

describe("Books Spec P2-31, P2-34", () => {
  it("off to start", async () => {
    expect(await taxDetailsOn()).toBe(false);
    await saveSetting("booksTaxFilingDetails", "on");
    expect(await taxDetailsOn()).toBe(true);
  });
  it("only for a filed period; the original filing is never changed", async () => {
    await expect(addFilingProof({ period: "Sep-Nov 2026", preparedBy: "A", reviewedBy: "", fileId: null, userId: null })).rejects.toThrow(/not marked filed/);
    await db.insert(schema.bookTaxFilings).values({ periodLabel: "Sep-Nov 2026", periodFrom: "2026-09-01", periodTo: "2026-11-30", filedOn: "2026-12-10", amountCents: 5000 });
    const before = JSON.stringify(await db.select().from(schema.bookTaxFilings));
    await expect(addFilingProof({ period: "Sep-Nov 2026", preparedBy: " ", reviewedBy: "", fileId: null, userId: null })).rejects.toThrow(/prepared/);
    await addFilingProof({ period: "Sep-Nov 2026", preparedBy: "Owner", reviewedBy: "Accountant", fileId: null, userId: null });
    await expect(addAmendedReturn({ period: "Sep-Nov 2026", filedOn: "2026-12-01", reason: "x", confirmation: "", changeCents: 0, fileId: null, userId: null })).rejects.toThrow(/on or after/);
    await expect(addAmendedReturn({ period: "Sep-Nov 2026", filedOn: "2027-01-05", reason: " ", confirmation: "", changeCents: 0, fileId: null, userId: null })).rejects.toThrow(/why/);
    await addAmendedReturn({ period: "Sep-Nov 2026", filedOn: "2027-01-05", reason: "Missed a booking", confirmation: "AM-1", changeCents: 800, fileId: null, userId: null });
    await addAmendedReturn({ period: "Sep-Nov 2026", filedOn: "2027-02-05", reason: "Refund", confirmation: "AM-2", changeCents: -300, fileId: null, userId: null });
    const x = await filingExtras("Sep-Nov 2026");
    expect(x.proofs[0].details).toEqual({ preparedBy: "Owner", reviewedBy: "Accountant" });
    expect(x.amended.map((r) => r.details.confirmation)).toEqual(["AM-1", "AM-2"]);
    expect(x.amended[0].details.originalAmountCents).toBe("5000");
    expect(JSON.stringify(await db.select().from(schema.bookTaxFilings))).toBe(before);
    expect(await db.select().from(schema.bookEntries)).toEqual([]);
  });
});
