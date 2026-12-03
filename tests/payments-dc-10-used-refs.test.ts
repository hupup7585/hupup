import { describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 10: usedSolaRefs looks up only the references just read from Sola's report;
   the answer for those references is the same as reading everything. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { usedSolaRefs } from "@/lib/sola-phonepay";

describe("usedSolaRefs with a list", () => {
  it("same answer as the whole tables for the references asked; an empty list reads nothing", async () => {
    await db.insert(schema.phonepayAttempts).values([
      { orderId: null, callSid: "CAu1", amountCents: 100, startedAt: new Date(), tryNumber: 1, solaRef: "R1" },
      { orderId: null, callSid: "CAu2", amountCents: 100, startedAt: new Date(), tryNumber: 1, solaRef: "R2" },
    ]);
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "WEB", eventDate: "2027-12-10", pickupDate: "2027-12-11", subtotalCents: 100, totalCents: 100, paidCents: 100, solaRefNum: "R3" });
    const all = await usedSolaRefs();
    const asked = ["R1", "R3", "R9"];
    const some = await usedSolaRefs(asked);
    expect([...some].sort()).toEqual(asked.filter((r) => all.has(r)).sort());
    expect([...some].sort()).toEqual(["R1", "R3"]);
    expect(await usedSolaRefs([])).toEqual(new Set());
  });
});
