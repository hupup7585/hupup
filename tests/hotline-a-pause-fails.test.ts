import { afterAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 12: on the card-by-phone line, a call recording that could not be paused
   ended the call (its line is a draft, so nothing was said). Card tones are still never recorded: no card entry, the
   payment link menu instead, as the keypad path does. Simulated call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CApause", fromNumber: "+18455550196", orderId: null as number | null, data: { recording: true } as Record<string, unknown>, status: "in_progress", outcome: "carted" },
}));
vi.mock("@/lib/call-recording", () => ({
  pauseRecording: async () => {
    throw new Error("Twilio could not pause the recording");
  },
  resumeRecording: async () => undefined,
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2027-01-13T17:00:00Z")); // a Wednesday at noon (Eastern)
const PINNED = process.env.HUP_CALENDAR_NOW;
process.env.HUP_CALENDAR_NOW = "2027-01-13T17:00:00.000Z";
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = PINNED;
});

describe("Hotline A item 12: the recording cannot be paused before a card try", () => {
  it("no card entry and no hang-up: the payment link menu instead; no card try started", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const [c] = await db.insert(schema.categories).values({ name: "Balloons", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3, active: true }).returning();
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: new Date(Date.now() + 600_000) })
      .returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    const xml = await handleVoice({ action: "phonepay-go", query: new URLSearchParams(`o=${o.id}&c=1`), body: { CallSid: "CApause" }, callSid: "CApause", from: "+18455550196" });
    expect(xml).not.toContain("<Hangup/>");
    expect(xml).not.toContain("<Dial");
    expect(xml).toContain(`/api/voice/paylink?o=${o.id}`);
    expect(await db.select().from(schema.phonepayAttempts)).toHaveLength(0);
  });
});
