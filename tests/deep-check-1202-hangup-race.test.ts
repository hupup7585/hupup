import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 1 (H): the hang-up handling wrote "completed" only at its very end, so a cart-add step
   that finished while it was still running (during its card checks) kept its new hold, and the item stayed taken until
   the hold ran out. Now "ending" is written first; the late step releases its own hold. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAr1", fromNumber: "+18455550161", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  during: null as null | (() => Promise<unknown>),
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/ivr/session")>()),
  ensureSession: async () => h.session,
  getSession: async () => ({ ...h.session, data: { ...h.session.data } }), // a copy, as read from the database
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/sola-phonepay", async (orig) => ({
  ...(await orig<typeof import("@/lib/sola-phonepay")>()),
  // the slow card check of the hang-up handling: the caller's last step finishes right now
  checkOpenPhoneTries: async () => (h.during ? await h.during() : null, []),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAr1" }, callSid: "CAr1", from: "+18455550161" });
let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce", spokenName: "bounce", sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 1, sortOrder: 1, active: true }).returning();
  pid = p.id;
});
const held = async () => (await db.select().from(schema.orders)).filter((o) => o.status === "HOLD");

describe("deep check Dec 2 item 1: hang-up race", () => {
  it("an add step that finishes while the hang-up handling runs releases its hold; the item is free again", async () => {
    h.during = () => call("add", `p=${pid}&d=2026-12-16&q=1`);
    await handleCallStatus("CAr1", "completed");
    h.during = null;
    expect((await db.select().from(schema.orders)).length).toBeGreaterThan(0);
    expect(await held()).toEqual([]);
    expect(h.session.status).toBe("completed");
  });
  it("a normal hang-up still releases the cart", async () => {
    h.session = { ...h.session, callSid: "CAr1", status: "in_progress", data: {}, orderId: null };
    await call("add", `p=${pid}&d=2026-12-17&q=1`);
    expect((await held()).length).toBe(1);
    await handleCallStatus("CAr1", "completed");
    expect(await held()).toEqual([]);
  });
  it("a cart the closing line saved stays held (and a late step does not release it)", async () => {
    h.session = { ...h.session, status: "in_progress", data: {}, orderId: null };
    await call("add", `p=${pid}&d=2026-12-18&q=1`);
    const [o] = await held();
    h.session.data = { ...h.session.data, shabbesSaved: new Date(Date.now() + 3600_000).toISOString(), closingLine: { reason: "Shabbes", until: new Date(Date.now() + 3600_000).toISOString(), ids: [o.id] } };
    await handleCallStatus("CAr1", "completed");
    expect((await held()).map((x) => x.id)).toEqual([o.id]);
  });
});
