import { describe, expect, it, vi } from "vitest";

/* Question (a) for Abraham (Dec 3, 2026), built Off: "Money Guard Also Covers the Admin-Key Sola Void Tool". Off (today):
   the tool voids as before, even with the Money Guard on. On, with the Money Guard on: it stops before Sola is asked,
   logs why, and nothing is voided. On with the guard off: as today. Sola is mocked; nothing real is voided. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, guard: false, voids: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/money-approval", async (orig) => ({ ...(await orig<typeof import("@/lib/money-approval")>()), moneyGuardOn: async () => h.guard }));
vi.mock("@/lib/sola-phonepay", async (orig) => ({ ...(await orig<typeof import("@/lib/sola-phonepay")>()), solaVoid: async (ref: string) => (h.voids.push(ref), { ok: true, error: null }) }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { POST } from "@/app/api/admin/sola/void/route";

const KEY = "k".repeat(30);
process.env.SOLA_BRIDGE_API_KEY = KEY;
const voidRef = (ref: string) => POST(new Request("https://x/api/admin/sola/void", { method: "POST", headers: { "x-admin-api-key": KEY, "content-type": "application/json" }, body: JSON.stringify({ ref }) }));

describe("admin-key Sola void tool and the Money Guard", () => {
  it("Off to start, editable in Admin", () => {
    expect(SETTING_DEFAULTS.bridgeVoidUnderGuard).toBe(false);
    expect(configDef("bridgeVoidUnderGuard")).toMatchObject({ mode: "edit", type: "bool", group: "Payments" });
  });

  it("Off (today): voids even with the Money Guard on", async () => {
    h.s = {};
    h.guard = true;
    h.voids = [];
    expect((await voidRef("70001")).status).not.toBe(403);
    expect(h.voids).toEqual(["70001"]);
  });

  it("On with the guard off: voids as today", async () => {
    h.s = { bridgeVoidUnderGuard: true };
    h.guard = false;
    h.voids = [];
    await voidRef("70002");
    expect(h.voids).toEqual(["70002"]);
  });

  it("On with the guard on: stopped before Sola, logged, nothing voided", async () => {
    h.s = { bridgeVoidUnderGuard: true };
    h.guard = true;
    h.voids = [];
    const r = await voidRef("70003");
    expect(r.status).toBe(403);
    expect((await r.json()).voided).toBe(false);
    expect(h.voids).toEqual([]);
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "money.guard_stopped"), eq(schema.auditLog.entityId, "70003")));
    expect(log).toHaveLength(1);
  });
});
