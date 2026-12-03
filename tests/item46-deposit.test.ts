import { describe, expect, it, vi } from "vitest";

/* Item 46 (new plan, Abraham, Dec 2, 2026): a deposit (amount or percent) confirms the order; the rest is due by a chosen
   day. Off to start (orders are paid as today, R5); payments read it once Claude connects it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { balanceDueDate, depositFor, depositRule } from "@/lib/deposit-rules";
import { saveDepositAction, undoDepositAction } from "@/app/admin/(app)/owner-settings/deposit/actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("Item 46: deposit", () => {
  it("is off to start: no deposit, orders paid as today", async () => {
    expect(depositRule(await st()).on).toBe(false);
    expect(depositFor(20000, await st())).toBeNull();
  });

  it("works out a percent or an amount, never more than the total", () => {
    expect(depositFor(20001, { depositOn: "yes", depositKind: "percent", depositValue: "25" })).toBe(5000);
    expect(depositFor(3000, { depositOn: "yes", depositKind: "amount", depositValue: "5000" })).toBe(3000);
    expect(depositFor(9000, { depositOn: "yes", depositKind: "amount", depositValue: "5000" })).toBe(5000);
    expect(balanceDueDate("2027-01-10", { depositBalanceDaysBefore: "3" })).toBe("2027-01-07");
    expect(balanceDueDate("2027-01-10", {})).toBe("2027-01-10");
  });

  it("is saved by the Owner with checks, logged, and undone", async () => {
    expect((await saveDepositAction({ on: true, kind: "percent", value: "150", days: "0" })).ok).toBe(false);
    expect((await saveDepositAction({ on: true, kind: "amount", value: "-5", days: "0" })).ok).toBe(false);
    expect((await saveDepositAction({ on: true, kind: "amount", value: "500000", days: "0" })).ok).toBe(false); // above the $100,000 the rule allows
    expect((await saveDepositAction({ on: true, kind: "percent", value: "30", days: "99" })).ok).toBe(false);
    // Books request B-20 (Dec 3, 2026): turning it on needs the approved deposit words for customers first
    const refused = await saveDepositAction({ on: true, kind: "amount", value: "49.99", days: "2" });
    expect(refused).toEqual({ ok: false, message: expect.stringMatching(/deposit words for customers are not approved/) });
    expect(depositRule(await st()).on).toBe(false);
    await (await import("@/lib/settings")).saveSetting("depositWords" as never, "Deposit {deposit} now; {balance} by {date}." as never, null, "test");
    expect((await saveDepositAction({ on: true, kind: "amount", value: "49.99", days: "2" })).ok).toBe(true);
    expect(depositRule(await st())).toEqual({ on: true, kind: "amount", value: 4999, balanceDaysBefore: 2 });
    expect((await undoDepositAction()).ok).toBe(true); // one undo puts back the whole save
    expect(depositRule(await st())).toEqual({ on: false, kind: "percent", value: 50, balanceDaysBefore: 0 });
  });
});
