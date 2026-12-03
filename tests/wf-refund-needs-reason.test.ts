import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Website-First Master Developer Specification (Dec 3, 2026): "Any refund requires a staff action, reason, confirmation
 * screen, and permission." Refund Anytime already asks for a reason. The refund question after Edit Order (items taken
 * off) did not; the Admin switch refundReasonRequired (Off = today) makes Confirm ask for it first.
 */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, refunds: [] as unknown[], logged: [] as unknown[] }));
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/auth", () => ({ requireOwner: async () => ({ userId: 7, role: "owner" }), requireAdmin: async () => ({ userId: 7, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/refunds", () => ({
  RefundError: class extends Error {},
  refundOrder: async (...a: unknown[]) => (h.refunds.push(a), { amountCents: 1500 }),
}));
vi.mock("@/lib/db", () => {
  const insert = () => ({ values: async (v: unknown) => void h.logged.push(v) });
  const select = () => ({ from: () => ({ where: async () => [{ status: "CONFIRMED" }] }) });
  return { db: { insert, select }, schema: { orders: { status: "status", id: "id" }, orderStatusHistory: {}, auditLog: {} } };
});

import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { refundAction } from "@/app/admin/(app)/orders/[id]/stripe-actions";

beforeEach(() => {
  h.s = {};
  h.refunds = [];
  h.logged = [];
});

describe("Website-First: a refund needs a reason (Admin switch, Off)", () => {
  it("Off by default, editable in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).refundReasonRequired).toBe(false);
    expect(configDef("refundReasonRequired")).toMatchObject({ mode: "edit", type: "bool", group: "Payments" });
  });

  it("Off: Confirm refunds right away with no reason (today)", async () => {
    const r = await refundAction(1, "part", "15.00");
    expect(r.ok).toBe(true);
    expect(h.refunds).toHaveLength(1);
    expect(h.logged).toHaveLength(0);
  });

  it("On, no reason: nothing is refunded and the panel is told to ask for it", async () => {
    h.s = { refundReasonRequired: true };
    const r = await refundAction(1, "part", "15.00", undefined, "   ");
    expect(r).toMatchObject({ ok: false, needReason: true });
    expect(h.refunds).toHaveLength(0);
  });

  it("On, with a reason: refunded, and the reason is saved in Status History and the audit log", async () => {
    h.s = { refundReasonRequired: true };
    const r = await refundAction(1, "part", "15.00", undefined, "Took off one item");
    expect(r.ok).toBe(true);
    expect(h.refunds).toHaveLength(1);
    expect(JSON.stringify(h.logged)).toContain("Refunded $15.00: Took off one item");
    expect(JSON.stringify(h.logged)).toContain("order.refund_reason");
  });
});
