import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Board item 26 (Abraham, Nov 30, 2026, 10:38 PM ET, his exact words, final): "Please make sure someone is home to
 * receive it." plays right after the delivery date is read back, on every delivery booking (slot delivery_someone_home,
 * the computer voice until recorded), never on an order with no delivery address. Simulated calls after a card payment.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAB26", fromNumber: "+18455550926", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "checked_out", startedAt: new Date() },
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
import { PROMPTS } from "@/lib/ivr/prompts";

const LINE = "Please make sure someone is home to receive it.";
const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAB26" }, callSid: "CAB26", from: "+18455550926" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
let delivery = 0;
let noAddress = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.customers).values({ name: "Weiss, Rivka", phone: "+18455550926" }).returning();
  const base = { status: "CONFIRMED" as const, channel: "PHONE" as const, customerId: c.id, eventDate: "2027-02-08", pickupDate: "2027-02-09", subtotalCents: 20000, totalCents: 21625, paidCents: 21625 };
  delivery = (await db.insert(schema.orders).values({ ...base, deliveryAddress: "12 Forest Road, Monroe, NY 10950" }).returning())[0].id;
  noAddress = (await db.insert(schema.orders).values({ ...base, deliveryAddress: null }).returning())[0].id;
});

describe("Board item 26: delivery_someone_home after a phone booking is paid", () => {
  it("the slot has Abraham's exact words and the Admin explanation", () => {
    expect(PROMPTS.delivery_someone_home.text).toBe(LINE);
    expect(PROMPTS.delivery_someone_home.label).toBe("Reminds the customer that someone must be home when we deliver. Plays on delivery bookings only.");
  });
  it("a delivery booking: once, right after the delivery date", async () => {
    const lines = said(await call("pay-approved", `o=${delivery}`));
    const at = lines.findIndex((l) => l.startsWith("We will deliver on"));
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toBe(LINE);
    expect(lines.filter((l) => l === LINE)).toHaveLength(1);
  });
  it("star replays lines 1 and 2: the line comes again with the date, still once per play", async () => {
    const lines = said(await call("pay-approved", `o=${delivery}`));
    expect(lines.filter((l) => l === LINE)).toHaveLength(1);
  });
  it("an order with no delivery address: never", async () => {
    const lines = said(await call("pay-approved", `o=${noAddress}`));
    expect(lines.some((l) => l.startsWith("We will deliver on"))).toBe(true);
    expect(lines).not.toContain(LINE);
  });
});
