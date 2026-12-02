import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 60 (Dec 2026): a step that puts an item on hold ("add") can finish just after the caller
   hung up, when the hang-up step has already released the call's holds: the new hold stayed until it ran out and kept
   the item from other customers. Simulated call: the hang-up step runs, then the late "add" finishes. */
const h = vi.hoisted(() => ({ session: { callSid: "CA60h", fromNumber: "+18455550160", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA60h" }, callSid: "CA60h", from: "+18455550160" });
let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce", spokenName: "bounce", sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 1, sortOrder: 1, active: true }).returning();
  pid = p.id;
});

describe("item 60: a hold made just after the hang-up is released", () => {
  it("the caller hangs up while 'add' is running: the late hold is released, the item is free again", async () => {
    // the hang-up step ran first (nothing held yet), then the "add" step finishes
    await handleCallStatus("CA60h", "completed");
    expect(h.session.status).toBe("completed");
    await call("add", `p=${pid}&d=2026-12-16&q=1`);
    const rows = await db.select().from(schema.orders);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((o) => o.status === "HOLD")).toEqual([]);
  });
});
