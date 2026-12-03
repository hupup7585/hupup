import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan F12 (Rental spec 10.3, Dec 3, 2026): the site questions (surface, power) before the total; off, draft words. Simulated calls, test data only. */
const h = vi.hoisted(() => ({ ov: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.ov }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { ensureSession } from "@/lib/ivr/session";

const call = (sid: string, action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550177" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let pid = 0;
let day = 0;
async function cart(sid: string) {
  await ensureSession(sid, "+18455550177");
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-03-${String(++day).padStart(2, "0")}`, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 3_600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId], smsConsent: "no" } }).where(eq(schema.callSessions.callSid, sid));
  return r.orderId;
}
const notes = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].notes;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 40, active: true }).returning())[0].id;
});

describe("site questions before the total", () => {
  it("off by default; and on, but with the words still in draft: the total follows as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneSiteQuestions).toBe(false);
    expect(PROMPTS.site_surface.pending).toBe(true);
    await cart("CAsite1");
    expect(redirect(await call("CAsite1", "sms-consent-answer"))).toBe("finalize");
    await saveSetting("phoneSiteQuestions", true, null, "test");
    await cart("CAsite2");
    expect(redirect(await call("CAsite2", "sms-consent-answer"))).toBe("finalize");
  });
  it("on with approved words: asked once, answers on the order notes, then the total", async () => {
    h.ov = { site_surface: { approvedAt: "2027-01-01" }, site_power: { approvedAt: "2027-01-01" } };
    const id = await cart("CAsite3");
    const after = redirect(await call("CAsite3", "sms-consent-answer"));
    expect(after).toBe("site-surface");
    expect(said(await call("CAsite3", "site-surface"))).toContain(PROMPTS.site_surface.text);
    expect(redirect(await call("CAsite3", "site-surface-choice", { Digits: "1" }))).toBe("site-power");
    expect(said(await call("CAsite3", "site-power"))).toContain(PROMPTS.site_power.text);
    expect(redirect(await call("CAsite3", "site-power-choice", { Digits: "2" }))).toBe("finalize");
    expect(await notes(id)).toBe("Site (phone): surface grass; power nearby no.");
    expect(redirect(await call("CAsite3", "sms-consent-answer"))).toBe("finalize"); // once a call
  });
  it("no key: skipped; the answer given so far is saved", async () => {
    const id = await cart("CAsite4");
    await call("CAsite4", "site-surface");
    expect(redirect(await call("CAsite4", "site-surface-choice", { Digits: "3" }))).toBe("site-power");
    expect(redirect(await call("CAsite4", "site-done"))).toBe("finalize");
    expect(await notes(id)).toBe("Site (phone): surface indoors; power nearby no answer.");
    // audit: the same step again (a retried webhook) keeps one site line, never two
    await call("CAsite4", "site-done");
    expect(await notes(id)).toBe("Site (phone): surface indoors; power nearby no answer.");
  });
});

describe("new plan F6: staff call back before a payment link (off; draft line)", () => {
  it("payment link by default; the staff call-back step alerts once, says the line and ends the call", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phonePayLinkMode).toBe("send");
    expect(PROMPTS.paylink_staff_call.pending).toBe(true);
    h.ov = { ...h.ov, paylink_staff_call: { approvedAt: "2027-01-01" } };
    const id = await cart("CApls1");
    const xml = await call("CApls1", "paylink-staff", {}, `o=${id}`);
    expect(said(xml)).toContain(PROMPTS.paylink_staff_call.text);
    expect(redirect(xml)).toBe("goodbye");
    await call("CApls1", "paylink-staff", {}, `o=${id}`);
    const alerts = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)));
    expect(alerts.filter((a) => a.action === "ops.alert")).toHaveLength(1);
  });  it("audit: a hidden or blocked number gets the payment link as today (nobody could call it back)", async () => {
    const { staffCallBackFirst } = await import("@/lib/ivr/flow");
    expect(staffCallBackFirst("staff_confirm", true, "+18455550123")).toBe(true);
    expect(staffCallBackFirst("staff_confirm", true, "anonymous")).toBe(false);
    expect(staffCallBackFirst("staff_confirm", true, "")).toBe(false);
    expect(staffCallBackFirst("staff_confirm", true, null)).toBe(false);
    expect(staffCallBackFirst("staff_confirm", false, "+18455550123")).toBe(false); // line not approved yet
    expect(staffCallBackFirst("send", true, "+18455550123")).toBe(false);
  });
});
