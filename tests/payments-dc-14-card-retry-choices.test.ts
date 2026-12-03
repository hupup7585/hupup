import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Payments deep check (Dec 2, 2026) item 14: two Admin selectors for the card retry on the phone.
 * cardRetryNoKey (no key twice after the retry line): end (default, today) / paylink / operator.
 * afterLastTry (every try of the call used): end (default, today) / paylink. A pay link is never offered when the last
 * try could not be confirmed (a charge may have gone through).
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { specFor } from "@/lib/config-registry";

const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const says = (xml: string, key: keyof typeof PROMPTS) => xml.includes(PROMPTS[key].text.replace(/&/g, "&amp;").slice(0, 40));
let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.com";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 5, active: true }).returning())[0].id;
});
let day = 1;
async function payingCaller(sid: string) {
  const date = `2027-06-${String(day++).padStart(2, "0")}`;
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: date, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.orders).set({ totalCents: 12000 }).where(eq(schema.orders.id, r.orderId));
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: "+18455550188", orderId: r.orderId, data: {}, status: "in_progress" } as never).catch(() => undefined);
  return r.orderId;
}
const call = (sid: string, action: string, q: string) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid }, callSid: sid, from: "+18455550188" });
const set = (k: string, v: string) => saveSetting(k as never, v as never);

describe("Payments deep check item 14: card retry selectors", () => {
  it("both default to end (today) and are editable choices in Admin > Payments", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.cardRetryNoKey, d.afterLastTry]).toEqual(["end", "end"]);
    expect(specFor("cardRetryNoKey")).toMatchObject({ mode: "edit", group: "Payments", choices: ["end", "paylink", "operator"] });
    expect(specFor("afterLastTry")).toMatchObject({ mode: "edit", group: "Payments", choices: ["end", "paylink"] });
  });

  it("default: after the last try and after no key twice, the call ends as today", async () => {
    await set("cardRetryNoKey", "end");
    await set("afterLastTry", "end");
    const o = await payingCaller("CAdc14-a");
    const six = await call("CAdc14-a", "phonepay-retry", `o=${o}&n=6`);
    expect([says(six, "phonepay_failed"), six.includes("<Hangup")]).toEqual([true, true]);
    const o2 = await payingCaller("CAdc14-b");
    const twice = await call("CAdc14-b", "phonepay-retry", `o=${o2}&n=2&r=2`);
    expect([says(twice, "phonepay_failed"), twice.includes("<Hangup")]).toEqual([true, true]);
  });

  it("afterLastTry paylink: the payment link menu, the order stays Payment pending; never when the last try was unclear", async () => {
    await set("afterLastTry", "paylink");
    h.emails.length = 0;
    const o = await payingCaller("CAdc14-c");
    const six = await call("CAdc14-c", "phonepay-retry", `o=${o}&n=6`);
    expect(six.includes("<Hangup")).toBe(false);
    expect(redirect(six)).toBe(`paylink?o=${o}`);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.status).toBe("PENDING_PAYMENT");
    expect(h.emails.some((e) => e.text.includes("offered the payment link"))).toBe(true);
    const o2 = await payingCaller("CAdc14-d");
    const unclear = await call("CAdc14-d", "phonepay-retry", `o=${o2}&n=6&u=1`);
    expect([says(unclear, "phonepay_failed"), unclear.includes("<Hangup")]).toEqual([true, true]);
    await set("afterLastTry", "end");
  });

  it("cardRetryNoKey paylink and operator", async () => {
    await set("cardRetryNoKey", "paylink");
    const o = await payingCaller("CAdc14-e");
    expect(redirect(await call("CAdc14-e", "phonepay-retry", `o=${o}&n=2&r=2`))).toBe(`paylink?o=${o}`);
    // a try that could not be confirmed: never the pay link (the call ends as today)
    const unclear = await call("CAdc14-e", "phonepay-retry", `o=${o}&n=2&r=2&u=1`);
    expect(unclear.includes("<Hangup")).toBe(true);
    await set("cardRetryNoKey", "operator");
    const o2 = await payingCaller("CAdc14-f");
    expect(redirect(await call("CAdc14-f", "phonepay-retry", `o=${o2}&n=2&r=2`))).toBe("ring?k=0");
    await set("cardRetryNoKey", "end");
  });
});
