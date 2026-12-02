import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Abraham, Tue Dec 1, 2026, 4:47 PM ET: a number the caller types for order texts never joins promotions (its owner
   never agreed). It still gets the order texts. Only the number calling, after the caller agrees, joins promotions.
   Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CApromoB", fromNumber: "+18455550201", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "ordered" },
  sent: [] as { to: string; body: string }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push({ to: p.to, body: p.body }), { sid: `SM${h.sent.length}`, status: "queued" }) } }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

let A = "+18455550201"; // the number calling
let B = "+18455550301"; // the number typed for order texts
let n = 0;
const call = (action: string, body: Record<string, string> = {}, q = "", from: string | null = A) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CApromoB", ...body }, callSid: "CApromoB", from });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const consents = async (phone: string, scope: string) => (await db.select().from(schema.smsConsents)).filter((r) => r.phone === phone && r.scope === scope);
const customer = async (phone: string) => (await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0];

let orderId = 0;
beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
beforeEach(async () => {
  n++;
  A = `+1845555${String(2000 + n)}`;
  B = `+1845555${String(3000 + n)}`;
  h.session.fromNumber = A;
  h.sent.length = 0;
  const [c] = await db.insert(schema.categories).values({ name: `Balloons ${n}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 2, active: true }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: 20000, totalCents: 20000, paidCents: 20000, paymentStatus: "paid" } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  orderId = o.id;
  h.session.data = { placedOrderId: o.id };
});

describe("Abraham, Dec 1, 2026, 4:47 PM ET: only the number calling joins promotions", () => {
  it("call from A, B typed for the order texts, the caller agrees to promotions: A joins, B does not, B still gets the order text", async () => {
    // Box 148: the confirmation and order updates go to B, typed in and confirmed
    h.session.data = { ...h.session.data, catPhone: B };
    await call("tx-confirm", { Digits: "1" }, `p=conf&o=${orderId}`);
    const texts = (await db.select().from(schema.messages)).filter((m) => m.toNumber === B && m.direction === "out");
    expect(texts.map((m) => m.event)).toContain("confirmation_resend"); // B gets the order text
    expect((await consents(B, "transactional")).map((r) => r.action)).toContain("opt_in");
    // Line 8: the caller presses 1 to join the seasonal offers
    const xml = await call("promo-consent-answer", { Digits: "1" });
    expect(said(xml)).toEqual([PROMPTS.promo_joined.text]);
    expect(redirect(xml)).toBe("goodbye");
    expect((await consents(A, "marketing")).map((r) => r.action)).toEqual(["opt_in"]);
    expect((await customer(A)).marketingOptIn).toBe(true);
    expect(await consents(B, "marketing")).toHaveLength(0);
    expect((await customer(B))?.marketingOptIn ?? false).toBe(false);
  });

  it("promotions on their own: pressing 1 never asks for another number; 2 on the number step (an old link) ends the step, nothing typed is signed up", async () => {
    expect(redirect(await call("promo-consent-answer", { Digits: "1" }))).toBe("goodbye"); // joined A, never tx-which
    const two = await call("tx-which-choice", { Digits: "2" }, "p=promo");
    expect(redirect(two)).toBe("goodbye");
    expect(redirect(two)).not.toMatch(/^tx-enter/);
  });

  it("a number typed on the promo number steps (an old link) is never signed up; the call goes on to the goodbye", async () => {
    h.session.data = { ...h.session.data, catPhone: B };
    const xml = await call("tx-confirm", { Digits: "1" }, "p=promo");
    expect(redirect(xml)).toBe("goodbye");
    expect(said(xml)).not.toContain(PROMPTS.promo_joined.text);
    expect(await consents(B, "marketing")).toHaveLength(0);
    expect(await consents(A, "marketing")).toHaveLength(0);
  });

  it("a hidden caller ID: pressing 1 signs nobody up (no number to type in)", async () => {
    h.session.fromNumber = "+266696687";
    const before = (await db.select().from(schema.smsConsents)).filter((r) => r.scope === "marketing").length;
    const xml = await call("promo-consent-answer", { Digits: "1" }, "", "+266696687");
    expect(redirect(xml)).toBe("goodbye");
    expect((await db.select().from(schema.smsConsents)).filter((r) => r.scope === "marketing")).toHaveLength(before);
  });
});
