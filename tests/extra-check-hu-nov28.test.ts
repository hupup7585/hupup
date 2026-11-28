import { beforeAll, describe, expect, it, vi } from "vitest";

/* Extra check HU (Nov 28, 2026): phone booking steps. Simulated calls on an in-memory database. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAhu", fromNumber: "+18455550299", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhu", ...body }, callSid: "CAhu", from: "+18455550299" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const gatherAction = (xml: string) => xml.match(/<Gather [^>]*action="([^"]+)"/)?.[1].replace(/&amp;/g, "&") ?? "";

let cartId = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 3, active: true }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2026-12-14", pickupDate: "2026-12-15", holdExpiresAt: new Date(Date.now() + 600_000), callSid: "CAhu" }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  cartId = o.id;
});

describe("HU1: a caller silent at the name question is not kept on the line forever", () => {
  it("nothing said for the silence time, items in the cart: the disconnect check, back to the same question on a key", async () => {
    h.session.orderId = cartId;
    h.session.data = { dayOrderIds: [cartId], lastKeyAt: Date.now() - 60 * 60_000 };
    const x = await call("heard", { SpeechResult: "", Digits: "" }, "f=name&n=1");
    expect(said(x)).toContain(PROMPTS.disconnect_check.text);
    expect(x).toContain("<Hangup/>");
    const a = new URL(gatherAction(x));
    expect(a.pathname).toMatch(/disconnect-key$/);
    expect(a.searchParams.get("to")).toBe("ask");
    expect(a.searchParams.get("q")).toBe("f=name");
  });
  it("nothing typed on the keypad for the silence time: the same check, back to typing", async () => {
    h.session.data = { dayOrderIds: [cartId], lastKeyAt: Date.now() - 60 * 60_000 };
    const x = await call("typed", { Digits: "" }, "f=name");
    expect(said(x)).toContain(PROMPTS.disconnect_check.text);
    const a = new URL(gatherAction(x));
    expect(a.searchParams.get("to")).toBe("type");
  });
  it("a caller who just spoke or pressed keys is asked again as before (no check)", async () => {
    h.session.data = { dayOrderIds: [cartId], lastKeyAt: Date.now() - 5_000 };
    const x = await call("heard", { SpeechResult: "", Digits: "" }, "f=name&n=1");
    expect(said(x)).not.toContain(PROMPTS.disconnect_check.text);
    expect(redirect(x)).toMatch(/^ask\?f=name/);
    const y = await call("typed", { Digits: "" }, "f=name");
    expect(said(y)).not.toContain(PROMPTS.disconnect_check.text);
    expect(redirect(y)).toMatch(/^type\?f=name/);
  });
});

describe("HU3: a number with STOP on another customer record never ends the call with the technical-error line", () => {
  it("box 49 key 1: the STOP line, no sign-up, and checkout carries on", async () => {
    const phone = "+18455550377";
    await db.insert(schema.customers).values([{ name: "Old record", phone, smsOptOut: true }, { name: "New record", phone }]);
    h.session.data = { dayOrderIds: [cartId], phone, lastKeyAt: Date.now() };
    const x = await call("sms-consent-answer", { Digits: "1" });
    expect(said(x)).toContain(PROMPTS.consent_stopped.text);
    expect(said(x).join(" ")).not.toContain(PROMPTS.tech_error.text.slice(0, 20));
    expect(x).not.toContain("<Hangup/>");
    expect(h.session.data.smsConsent).toBe("stopped");
    const optIns = (await db.select().from(schema.smsConsents)).filter((r) => r.phone === phone && r.action === "opt_in");
    expect(optIns).toHaveLength(0);
  });
  it("box 49 itself: the STOP line before the question when any record with the number replied STOP", async () => {
    const phone = "+18455550378";
    await db.insert(schema.customers).values([{ name: "A", phone }, { name: "B", phone, smsOptOut: true }]);
    h.session.data = { dayOrderIds: [cartId], phone, lastKeyAt: Date.now() };
    const x = await call("sms-consent");
    expect(said(x)).toContain(PROMPTS.consent_stopped.text);
    expect(said(x)).not.toContain(PROMPTS.consent_transactional.text);
  });
});
