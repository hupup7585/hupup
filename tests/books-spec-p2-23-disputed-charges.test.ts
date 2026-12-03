import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-23 (Dec 3, 2026): disputed charges kept in Books Records; closing needs a decision and moves no money. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { FIELD_LABEL, RECORD_KINDS, addRecord, decideRecord } from "@/lib/books-records";

const owner = { role: "owner", userId: 1 };

describe("Books Spec P2-23: disputed charges", () => {
  it("every field has a label", () => {
    for (const f of RECORD_KINDS.dispute.fields) expect(FIELD_LABEL[f], f).toBeTruthy();
  });

  it("keeps the details; closing needs the decision and books nothing", async () => {
    const r = await addRecord({ kind: "dispute", title: "Weiss party: slide charge", orderId: 77, amountCents: 15000, details: { disputedItems: "Water slide", reason: "Says it came late", proof: "Driver's text at 10:02", agreement: "Signed on the order", deliveryRecord: "Route sheet Dec 1", photos: "Order photos", ignored: "x" }, userId: null });
    expect(r.details).not.toHaveProperty("ignored");
    expect(r.details.reason).toBe("Says it came late");
    await expect(decideRecord(r.id, "approved", owner)).rejects.toThrow("closed, not approved");
    await expect(decideRecord(r.id, "closed", owner)).rejects.toThrow("Write the decision");
    const entriesBefore = (await db.select().from(schema.bookEntries)).length;
    const done = await decideRecord(r.id, "closed", owner, "Kept the charge: delivered on time");
    expect(done.status).toBe("closed");
    expect(done.details.decisionNote).toBe("Kept the charge: delivered on time");
    expect((await db.select().from(schema.bookEntries)).length).toBe(entriesBefore);
  });

  it("a decision written on the record lets it close without a note", async () => {
    const r = await addRecord({ kind: "dispute", title: "Klein party", details: { reason: "Price", decision: "Credit of $20 offered, Owner to approve" }, userId: null });
    expect((await decideRecord(r.id, "closed", owner)).status).toBe("closed");
  });

  it("the records module makes no refund, credit or entry", () => {
    const src = readFileSync("src/lib/books-records.ts", "utf8");
    expect(src).not.toMatch(/addEntry|refund\(|createDoc|bookEntries\)/);
  });
});
