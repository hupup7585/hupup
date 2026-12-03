import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-20 (Dec 3, 2026): chargeback cases (deadline, proof checklist, day sent); off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { addChargeback, setChargebackStatus } from "@/lib/books-chargebacks";
import { caseReminders, casesFor, casesOn, saveCase } from "@/lib/books-chargeback-cases";
import { reminders } from "@/lib/books";

describe("Books Spec P2-20: chargeback cases", () => {
  it("off to start: no reminders", async () => {
    expect(await casesOn()).toBe(false);
    const cb = await addChargeback({ provider: "sola", amountCents: 30000, disputeDate: "2026-12-01", reason: "Not received" }, null);
    await saveCase({ chargebackId: cb.id, deadline: "2026-12-05", have: [] }, null);
    expect(await caseReminders("2026-12-03")).toEqual([]);
  });

  it("on: reminds within 7 days until the proof is sent; checks dates; one case per chargeback", async () => {
    await saveSetting("booksChargebackCases", "on");
    const cb = await addChargeback({ provider: "sola", amountCents: 20000, disputeDate: "2026-12-01" }, null);
    await expect(saveCase({ chargebackId: cb.id, deadline: "12/08", have: [] }, null)).rejects.toThrow("deadline");
    await expect(saveCase({ chargebackId: cb.id, submittedOn: "2026-11-01", have: [] }, null)).rejects.toThrow("before the chargeback");
    await expect(saveCase({ chargebackId: cb.id, have: [], note: "card 4111111111111111" }, null)).rejects.toThrow();
    await saveCase({ chargebackId: cb.id, deadline: "2026-12-08", have: ["agreement", "photos", "bogus"] }, null);
    const k = (await casesFor([cb.id])).get(cb.id)!;
    expect(k.have).toEqual(["agreement", "photos"]);
    const r = (await caseReminders("2026-12-03")).find((x) => x.label.startsWith(`Chargeback ${cb.id}:`))!;
    expect(r).toMatchObject({ due: "2026-12-08", overdue: false, cents: 20000 });
    expect(r.label).toContain("4 of 6 proofs not ticked");
    expect((await reminders(30, "2026-12-03")).some((x) => x.label.startsWith(`Chargeback ${cb.id}:`))).toBe(true);
    expect(await caseReminders("2026-11-28")).toHaveLength(1); // only the first chargeback's case (deadline Dec 5)
    await saveCase({ chargebackId: cb.id, deadline: "2026-12-08", submittedOn: "2026-12-03", have: ["agreement", "photos", "delivery"] }, null);
    expect((await caseReminders("2026-12-03")).some((x) => x.label.startsWith(`Chargeback ${cb.id}:`))).toBe(false);
    expect((await casesFor([cb.id])).size).toBe(1);
  });

  it("a closed chargeback's case cannot change", async () => {
    const cb = await addChargeback({ provider: "sola", amountCents: 5000, disputeDate: "2026-12-01" }, null);
    await setChargebackStatus(cb.id, "won", null);
    await expect(saveCase({ chargebackId: cb.id, have: [] }, null)).rejects.toThrow("closed");
  });
  it("reminder days set in Books Options (empty = 7)", async () => {
    const cb = await addChargeback({ provider: "sola", amountCents: 7000, disputeDate: "2026-12-01" }, null);
    await saveCase({ chargebackId: cb.id, deadline: "2026-12-20", have: [] }, null);
    const mine = async () => (await caseReminders("2026-12-03")).some((x) => x.label.startsWith(`Chargeback ${cb.id}:`));
    expect(await mine()).toBe(false); // 17 days away, 7 by default
    await saveSetting("booksChargebackRemindDays", "20");
    expect(await mine()).toBe(true);
    await saveSetting("booksChargebackRemindDays", "");
    expect(await mine()).toBe(false);
  });
});
