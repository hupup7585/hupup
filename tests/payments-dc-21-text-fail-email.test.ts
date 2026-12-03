import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Payments deep check (Dec 2, 2026) item 21: payLinkTextFailEmail (Off by default). When the payment link text fails
 * on the phone line and the customer has an email on file, the link goes there by itself and the caller hears the
 * approved "payment link sent" line (box 146). Off: as today (the caller is asked for an email).
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[], texts: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => (h.texts++, { sent: false }),
  sendMessage: async () => ({ sent: false }),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

const says = (xml: string, key: keyof typeof PROMPTS) => xml.includes(PROMPTS[key].text.replace(/&/g, "&amp;").replace(/'/g, "&apos;").slice(0, 30));
let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-pay-links-0123456789";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 5, active: true }).returning())[0].id;
});
let day = 1;
async function caller(sid: string, email: string | null) {
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-08-${String(day++).padStart(2, "0")}`, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  const [cu] = await db.insert(schema.customers).values({ phone: `+1845555${String(1000 + day).slice(-4)}`, name: "Test", email } as never).returning();
  await db.update(schema.orders).set({ customerId: cu.id, totalCents: 12000 }).where(eq(schema.orders.id, r.orderId));
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: "+18455550177", orderId: r.orderId, data: { txPhone: "+18455550177" }, status: "in_progress" } as never);
  return r.orderId;
}
const answer = (sid: string, o: number) => handleVoice({ action: "pay-consent-answer", query: new URLSearchParams(`o=${o}`), body: { CallSid: sid, Digits: "1" }, callSid: sid, from: "+18455550177" });

describe("Payments deep check item 21: payment link by email when the text fails", () => {
  it("Off by default: the caller is asked for an email, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payLinkTextFailEmail).toBe(false);
    const o = await caller("CAtf-off", "on.file@example.com");
    h.emails.length = 0;
    const xml = await answer("CAtf-off", o);
    expect(says(xml, "catalog_text_not_yet")).toBe(true);
    expect(h.emails.filter((e) => e.to === "on.file@example.com")).toHaveLength(0);
  });

  it("On, with an email on file: sent there once, the approved sent line", async () => {
    await saveSetting("payLinkTextFailEmail" as never, true as never);
    const o = await caller("CAtf-on", "on.file2@example.com");
    h.emails.length = 0;
    const xml = await answer("CAtf-on", o);
    expect(says(xml, "pay_link_sent")).toBe(true);
    expect(says(xml, "catalog_text_not_yet")).toBe(false);
    expect(h.emails.filter((e) => e.to === "on.file2@example.com")).toHaveLength(1);
  });

  it("On, no email on file: as today", async () => {
    const o = await caller("CAtf-none", null);
    const xml = await answer("CAtf-none", o);
    expect(says(xml, "catalog_text_not_yet")).toBe(true);
    await saveSetting("payLinkTextFailEmail" as never, false as never);
  });
});
