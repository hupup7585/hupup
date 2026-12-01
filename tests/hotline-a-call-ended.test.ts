import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 10: the call-ended handler had no error catch, so one failed hold release
   stopped the rest (the other days stayed held for other callers, no call log). Now each release is on its own and
   the status route never throws at Twilio. */
const h = vi.hoisted(() => ({
  released: [] as number[],
  failOn: 0,
  session: { callSid: "CAend", fromNumber: "+18455550194", orderId: null as number | null, data: { dayOrderIds: [101, 102, 103] } as Record<string, unknown>, status: "in_progress", outcome: "carted" },
}));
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
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  cancelHold: async (id: number) => {
    if (id === h.failOn) throw new Error("database hiccup");
    h.released.push(id);
  },
}));
vi.mock("@/lib/http/twilio-request", () => ({ readTwilioRequest: async (req: Request) => ({ ok: true, body: Object.fromEntries(new URLSearchParams(await req.text())) }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleCallStatus } from "@/lib/ivr/flow";

describe("Hotline A item 10: the call-ended handler", () => {
  it("one hold release fails: the other days are still released and the hang-up is still logged", async () => {
    h.released = [];
    h.failOn = 102;
    await handleCallStatus("CAend", "completed");
    expect(h.released).toEqual([101, 103]);
    const log = await db.select().from(schema.callEvents).where(eq(schema.callEvents.callSid, "CAend"));
    expect(log.some((e) => e.kind === "hung_up")).toBe(true);
  });
  it("the status route never answers Twilio with an error when the handling fails", async () => {
    const { POST } = await import("@/app/api/voice/status/route");
    const flow = await import("@/lib/ivr/flow");
    const spy = vi.spyOn(flow, "handleCallStatus").mockRejectedValueOnce(new Error("boom"));
    const res = await POST(new Request("https://hupup.example/api/voice/status", { method: "POST", body: "CallSid=CAend2&CallStatus=completed" }));
    expect(res.status).toBe(204);
    spy.mockRestore();
  });
});
