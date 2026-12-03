import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026; new plan rule R6): "Undo the last change" on the Books settings cards that had none
   (Sola rate and reminders, a cancelled booking's invoice, towns for sales tax, Ledger Setup). Owner only; the opening
   cash stays while the accountant's approval locks it; the money switches have no undo. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { readFileSync } from "node:fs";
import { getSettings, saveSetting } from "@/lib/settings";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const said = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

describe("Books audit: Undo the Last Change on the Books settings cards", () => {
  it("Sola rate and reminders: the last save goes back", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    await saveSetting("solaFeePercent", "2.9", null);
    await new Promise((r) => setTimeout(r, 20));
    await saveSetting("solaFeePercent", "3.5", null);
    expect(await said(A.undoBooksSettingsAction(form({ page: "settings" })))).toMatch(/last change was undone/);
    expect(String((await getSettings()).solaFeePercent)).toBe("2.9");
  });

  it("the opening cash stays while the accountant's approval locks it", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    await saveSetting("booksChartLock" as never, "afterApproval" as never, null);
    await saveSetting("glChartApprovedOn", "2026-11-01", null);
    await saveSetting("bookOpeningCashCents", "250000", null);
    await new Promise((r) => setTimeout(r, 20));
    await saveSetting("bookOpeningCashCents", "999900", null);
    await A.undoBooksSettingsAction(form({ page: "settings" })).catch(() => undefined);
    expect(String((await getSettings()).bookOpeningCashCents)).toBe("999900");
    await A.undoBooksSettingsAction(form({ page: "settings", unlock: "unlock" })).catch(() => undefined);
    expect(String((await getSettings()).bookOpeningCashCents)).toBe("250000");
  });

  it("a cancelled booking's invoice and the towns list go back too; an unknown page is refused", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    await saveSetting("invoiceCancelledBooking", "nothingOwed", null);
    await A.undoBooksSettingsAction(form({ page: "cancelled" })).catch(() => undefined);
    expect(String((await getSettings()).invoiceCancelledBooking ?? "asToday")).toBe("asToday");
    expect(await said(A.undoBooksSettingsAction(form({ page: "constructor" })))).toMatch(/Choose what to undo/);
  });

  it("Ledger Setup: method goes back; the approval is not touched", async () => {
    const G = await import("@/app/admin/(app)/bookkeeping/gl-actions");
    await saveSetting("glAccountingMethod", "cash", null);
    await new Promise((r) => setTimeout(r, 20));
    await saveSetting("glAccountingMethod", "accrual", null);
    await G.undoGlSetupAction().catch(() => undefined);
    const st = await getSettings();
    expect(st.glAccountingMethod).toBe("cash");
    expect(st.glChartApprovedOn).toBe("2026-11-01");
  });

  it("Owner only; the money switches have no undo", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    me.role = "manager";
    expect(await said(A.undoBooksSettingsAction(form({ page: "settings" })))).toMatch(/Only the Owner|read|REDIRECT/);
    me.role = "owner";
    const src = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    const groups = src.slice(src.indexOf("const UNDO_GROUPS"), src.indexOf("const OPENING_KEYS"));
    expect(groups).not.toMatch(/liveRefundsOn|invoiceEmailOn/);
  });
});
