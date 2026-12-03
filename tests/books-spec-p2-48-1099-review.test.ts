import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-48, P2-50, P2-51 (Dec 3, 2026): the year-end 1099 review; off to start; needs the accountant's tick. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { addRecord } from "@/lib/books-records";
import { review1099, reviewOn } from "@/lib/books-1099-review";

const pay = (personName: string, cents: number, method: string, entryDate = "2026-05-01") =>
  addEntry({ entryDate, kind: "contractor", personName, amountCents: cents, method, ...(method === "check" ? { checkNo: "1" } : {}) } as never, null);

describe("Books Spec P2-48 to P2-51: 1099 review", () => {
  it("off until set and ticked by the accountant", async () => {
    expect(await reviewOn()).toBe(false);
    await saveSetting("booksReview1099", "on");
    expect(await reviewOn()).toBe(false);
    await saveSetting("booksOptionsAccountantOk", "booksReview1099");
    expect(await reviewOn()).toBe(true);
  });

  it("card payments apart; checks for W-9, vendor marks, corporations and look-alike names", async () => {
    await pay("Moshe Gold", 150000, "cash");
    await pay("Moshe Gold", 80000, "zelle");
    await pay("Yossi Klein", 250000, "card");
    await pay("Acme Tents Inc", 300000, "check");
    await pay("Acme Tents, Inc.", 1000, "cash");
    await pay("Last Year", 99999, "cash", "2025-06-01");
    await addRecord({ kind: "vendor", title: "Acme Tents Inc", details: { w9: "2026-01-05", classification: "Corporation" }, userId: null });
    await addRecord({ kind: "vendor", title: "moshe gold", details: { is1099: "no" }, userId: null });
    const r = await review1099(2026);
    const by = new Map(r.map((x) => [x.name, x]));
    expect(by.has("Last Year")).toBe(false);
    const moshe = by.get("Moshe Gold")!;
    expect(moshe).toMatchObject({ totalCents: 230000, cardCents: 0, reportableCents: 230000, needs1099: true, w9: null });
    expect(moshe.byMethod).toEqual({ cash: 150000, zelle: 80000 });
    expect(moshe.checks).toEqual(["No W-9 date in a vendor record with this name", 'The vendor record says "no 1099"']);
    const yossi = by.get("Yossi Klein")!;
    expect(yossi).toMatchObject({ cardCents: 250000, reportableCents: 0, needs1099: false });
    expect(yossi.checks).toEqual(["Over the amount only with card payments, which the card company reports"]);
    const acme = by.get("Acme Tents Inc")!;
    expect(acme.w9).toBe("2026-01-05");
    expect(acme.checks).toContain("A corporation usually gets no 1099-NEC (ask the accountant)");
    expect(acme.checks).toContain('Maybe the same person as "Acme Tents, Inc."');
    expect(by.get("Acme Tents, Inc.")!.checks).toContain('Maybe the same person as "Acme Tents Inc"');
  });
});

describe("Books Spec P2-53: 1099 filing records", () => {
  it("keeps the filing details; the year must be a year", async () => {
    const { addRecord, FIELD_LABEL, RECORD_KINDS } = await import("@/lib/books-records");
    for (const f of RECORD_KINDS.filing1099.fields) expect(FIELD_LABEL[f], f).toBeTruthy();
    await expect(addRecord({ kind: "filing1099", title: "1099s", details: { taxYear: "26" }, userId: null })).rejects.toThrow("Tax year");
    const r = await addRecord({ kind: "filing1099", title: "2026 1099s", details: { taxYear: "2026", filedBy: "Accountant", confirmation: "ABC123", copiesSent: "2027-01-20" }, userId: null });
    expect(r.details).toMatchObject({ taxYear: "2026", confirmation: "ABC123" });
  });
});
