import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026): every new Books helper refuses an id from the browser that is not a whole database id
   (a crafted "1e30", -1 or 1.5) with a plain message, before the database is asked. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import * as V from "@/lib/books-vendors";
import * as C from "@/lib/books-service-costs";
import * as D from "@/lib/books-documents";
import * as P from "@/lib/books-staff-pay";

const owner = { role: "owner", userId: null };
const bad = [1e30, -1, 1.5, Number.NaN];

describe("new Books helpers check ids first", () => {
  it("each refuses a crafted id with a plain message", async () => {
    for (const k of ["booksVendorContracts", "booksVendorEmails", "booksUsageAlerts", "booksTimeClock"]) await saveSetting(k as never, "on" as never);
    await saveSetting("booksDocCustomFields" as never, "Permit number: 12345" as never);
    for (const id of bad) {
      await expect(V.endContract(id, null)).rejects.toThrow(/Contract not found/);
      await expect(V.retireTemplate(id, null)).rejects.toThrow(/Template not found/);
      await expect(V.saveTemplate({ id, name: "A", subject: "B", body: "C" }, null)).rejects.toThrow(/Template not found/);
      await expect(C.saveMeter({ serviceId: id, unit: "texts", limit: 1, baseCents: 0, perOrderCents: 0, freeOrders: 0, billedFor: "both", privacy: "" }, owner)).rejects.toThrow(/Service not found/);
      await expect(C.recordUsage({ serviceId: id, month: "2026-12", used: 1, userId: null })).rejects.toThrow(/Service not found/);
      await expect(D.saveDocFields(id, "Hall: Main", null)).rejects.toThrow(/Document not found/);
      await expect(P.clock(id, "in", null)).rejects.toThrow(/Staff member not found/);
      await expect(P.fixShift(id, { clockIn: "2026-12-03T14:00:00Z", clockOut: "2026-12-03T15:00:00Z", reason: "x" }, owner)).rejects.toThrow(/Shift not found/);
    }
  });
});
