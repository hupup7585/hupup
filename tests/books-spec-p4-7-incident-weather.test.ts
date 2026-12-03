import { describe, expect, it, vi } from "vitest";

/* Books Spec P4-7, P4-8 (Dec 3, 2026): damage and weather records; no money moves from a record. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { FIELD_LABEL, RECORD_KINDS, addRecord, decideRecord } from "@/lib/books-records";

describe("Books Spec P4-7, P4-8: damage and weather records", () => {
  it("every field has a label", () => {
    for (const k of ["incident", "weather", "repair"] as const) for (const f of RECORD_KINDS[k].fields) expect(FIELD_LABEL[f], f).toBeTruthy();
  });

  it("kept and closed with a note; no entry, refund or charge", async () => {
    const before = (await db.select().from(schema.bookEntries)).length;
    const a = await addRecord({ kind: "incident", title: "Torn slide", orderId: 12, details: { item: "Water slide", incident: "Seam torn at pickup", damageCost: "350.00", whoPays: "Owner to decide" }, userId: null });
    const w = await addRecord({ kind: "weather", title: "Rain Sunday", orderId: 13, details: { forecast: "Storms all day", weatherDecision: "Moved to next Sunday", moneyNote: "Deposit kept for the new date" }, userId: null });
    expect(a.status).toBe("open");
    expect(w.details.weatherDecision).toBe("Moved to next Sunday");
    await decideRecord(w.id, "closed", { role: "owner", userId: 1 }, "Done");
    expect((await db.select().from(schema.bookEntries)).length).toBe(before);
  });
});
