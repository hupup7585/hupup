import { beforeAll, describe, expect, it, vi } from "vitest";
import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import crypto from "node:crypto";

/*
 * Key 1 booking (Abraham, Nov 8, 2026): date first, then items; "For the same day, press 1. For another day, press 2.";
 * several days on one call; one charge for all of them. Runs on an in-memory database; nothing is sent for real.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmd", fromNumber: "+18455550177", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sms: [] as { to: string; body: string }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true })); // each line follows the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string) => (h.sms.push({ to, body }), { sent: true }),
  sendEmail: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
}));

import { handleVoice, handleCallStatus } from "@/lib/ivr/flow";
import { db, schema } from "@/lib/db";
import { getPaymentGroup } from "@/lib/orders";
import { invoiceFor } from "@/lib/sola";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";
import { eq, inArray } from "drizzle-orm";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550177" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));

let productId = 0;
let catId = 0;
const DAY1 = "2026-12-01";
const DAY2 = "2026-12-08";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 }).returning();
  productId = p.id;
  catId = cat.id;
});

describe("key 1: date first, several days, one charge", () => {
  it("item first, then the date (Abraham, Nov 9); the chosen day is kept for more items", async () => {
    expect(redirect(await call("menu-choice", { Digits: "1" }))).toBe("book");
    expect(said(await call("book"))[0]).toBe("To receive our catalog by text or email, press 8.");
    expect(redirect(await call("category-choice", { Digits: "1" }, `c=${catId}`))).toBe(`date?p=${productId}`);
    expect(said(await call("date", {}, `p=${productId}`))[0]).toMatch(/^Using your keypad, please enter your event date: two digits for the month/);
    expect(redirect(await call("date-confirm", { Digits: "1" }, `d=${DAY1}`))).toBe("cats"); // the categories for that day (Hark's audit H1, Nov 24, 2026)
    expect(h.session.data.day).toBe(DAY1);
    expect(redirect(await call("category", {}, `c=${catId}`))).toBe(`balloons?c=${catId}`); // jumping balloons: box 153 (Nov 19, 2026)
  });

  it("after a jumping balloon (Abraham, Nov 17): the item added line, ocean balls, then keep shopping (1) or the cart (0); 2 still books another day", async () => {
    expect(redirect(await call("product-choice", { Digits: "2" }, `p=${productId}`))).toBe(`qty?p=${productId}&d=${DAY1}`);
    const addXml = await call("add", {}, `p=${productId}&d=${DAY1}&q=1`);
    // Ocean balls v2 (Nov 25, 2026, 14:08): box 25 with "To add ocean balls, press 9." after the added line
    expect(said(addXml)).toEqual([]);
    expect(redirect(addXml)).toBe(`added-menu?o=${DAY1}`);
    expect(said(await call("added-menu", {}, `o=${DAY1}`)).slice(0, 3)).toEqual(["Successfully added to your cart: 1 Castle.", DELIVERY_SOMEONE_HOME /* item 26 */, "To add ocean balls, press 9."]);
    expect(said(await call("ocean", {}, `d=${DAY1}`))).toEqual(["To add 200 balls for 10 dollars, press 1.", "To add 500 balls for 15 dollars, press 2.", "To add 700 balls for 20 dollars, press 3.", "To go back, press star."]);
    expect(said(await call("added-menu", {}, "n=1"))[0]).toBe("To keep shopping, for same day, press 1. For another day, press 2."); // the added line is not said twice (Batch 3 item 4)
    expect(redirect(await call("after-add", { Digits: "1" }))).toBe("cats"); // same day: the categories menu (box 12a)
    expect(redirect(await call("after-add", { Digits: "0" }))).toBe("cart");
    expect(redirect(await call("after-add", { Digits: "2" }))).toBe("date?a=1");
    // another day: a new held order for that day
    expect(redirect(await call("date-confirm", { Digits: "1" }, `d=${DAY2}&a=1`))).toBe("cats");
    expect(h.session.orderId).toBeNull();
    await call("add", {}, `p=${productId}&d=${DAY2}&q=2`);
    // back to the first day: more items join that day's order
    await call("date-confirm", { Digits: "1" }, `d=${DAY1}`);
    await call("add", {}, `p=${productId}&d=${DAY1}&q=1`);
    const held = await db.select().from(schema.orders).where(eq(schema.orders.status, "HOLD"));
    expect(held.map((o) => o.eventDate).sort()).toEqual([DAY1, DAY2]);
    expect((h.session.data.dayOrderIds as number[]).length).toBe(2);
  });

  it("the cart reads every day, then one rental total", async () => {
    const lines = said(await call("cart"));
    expect(lines[0]).toBe("Here is your cart.");
    expect(lines).toContain("For Tuesday, December first, 2 Castles.");
    expect(lines).toContain("For Tuesday, December eighth, 2 Castles.");
    expect(lines).toContain("Your rental total is 800 dollars, plus delivery and sales tax.");
  });

  it("checkout: one payment link for all days; the pay page and Sola charge the combined total; one payment confirms every day", async () => {
    Object.assign(h.session.data, { name: "Sample Caller", address: "12 Forest Road Kiryas Joel", phone: "+18455550177", smsConsent: "existing", termsAccepted: true });
    const xml = await call("finalize");
    expect(said(xml).join(" ")).toMatch(/Your total is/);
    const pending = await db.select().from(schema.orders).where(eq(schema.orders.status, "PENDING_PAYMENT"));
    expect(pending).toHaveLength(2);
    const primary = pending.find((o) => o.eventDate === DAY1)!;
    expect(pending.every((o) => o.paymentGroupId === primary.id)).toBe(true);
    const group = await getPaymentGroup(primary.id);
    const sum = pending.reduce((n, o) => n + (o.totalCents ?? 0), 0);
    expect(group!.due).toBe(sum);
    // box 141: the link by text, to the caller's number; one text with both days and one link
    expect(xml).toContain(`/api/voice/paylink?o=${primary.id}`);
    await call("tx-which-choice", { Digits: "1" }, `p=pay&o=${primary.id}`);
    const text = h.sms.find((m) => m.body.includes("order #"))!;
    expect(text.body).toContain("Tuesday, December 1");
    expect(text.body).toContain("Tuesday, December 8");
    expect(text.body.match(/\/pay\/\d+\?t=/g)).toHaveLength(1);
    // one Sola payment for the combined total confirms both days
    process.env.SOLA_WEBHOOK_PIN = "pin";
    const fields = { xResult: "A", xInvoice: invoiceFor(primary.id), xAuthAmount: (sum / 100).toFixed(2), xRefNum: "REFMD" };
    const lowered = Object.entries(fields).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : 1));
    const sig = crypto.createHash("md5").update(lowered.map(([, v]) => v).join("") + "pin").digest("hex");
    const res = await solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(fields).toString(), headers: { "ck-signature": sig } }));
    expect(res.status).toBe(200);
    const after = await db.select().from(schema.orders).where(inArray(schema.orders.id, pending.map((o) => o.id)));
    expect(after.every((o) => o.status === "CONFIRMED")).toBe(true);
    expect(after.reduce((n, o) => n + o.paidCents, 0)).toBe(sum);
    expect(h.sms.some((m) => m.body.includes("You are all set for Tuesday, December 1 and Tuesday, December 8!"))).toBe(true);
  });

  it("extra check HT3: a day whose hold was released before the link is sent is not in the text (items, dates and total)", async () => {
    Object.assign(h.session, { callSid: "CAmdHT3", orderId: null, data: {} });
    await call("date-confirm", { Digits: "1" }, `d=2026-12-15`);
    await call("add", {}, `p=${productId}&d=2026-12-15&q=1`);
    await call("date-confirm", { Digits: "1" }, `d=2026-12-22`);
    await call("add", {}, `p=${productId}&d=2026-12-22&q=1`);
    Object.assign(h.session.data, { name: "Sample Caller", address: "12 Forest Road Kiryas Joel", phone: "+18455550177", smsConsent: "existing", termsAccepted: true });
    await call("finalize");
    const ids = h.session.data.dayOrderIds as number[];
    const days = await db.select().from(schema.orders).where(inArray(schema.orders.id, ids));
    const first = days.find((o) => o.eventDate === "2026-12-15")!;
    const second = days.find((o) => o.eventDate === "2026-12-22")!;
    // the release job ended the second day's hold while the caller was typing (nothing paid)
    await db.update(schema.orders).set({ status: "CANCELLED", holdExpiresAt: null }).where(eq(schema.orders.id, second.id));
    h.sms.length = 0;
    await call("tx-which-choice", { Digits: "1" }, `p=pay&o=${first.paymentGroupId ?? first.id}`);
    const text = h.sms.find((m) => m.body.includes("order #"))!;
    expect(text.body).toContain("Tuesday, December 15");
    expect(text.body).not.toContain("Tuesday, December 22");
    const total = ((first.totalCents ?? 0) / 100).toFixed(2);
    expect(text.body).toContain(total);
  });
  it("hanging up releases every held day on the call", async () => {
    Object.assign(h.session, { callSid: "CAmd2", orderId: null, data: {} });
    await call("date-confirm", { Digits: "1" }, `d=${DAY1}`);
    await call("add", {}, `p=${productId}&d=${DAY1}&q=1`);
    await call("date-confirm", { Digits: "1" }, `d=${DAY2}`);
    await call("add", {}, `p=${productId}&d=${DAY2}&q=1`);
    const ids = h.session.data.dayOrderIds as number[];
    expect(ids).toHaveLength(2);
    await handleCallStatus("CAmd2", "completed");
    const rows = await db.select().from(schema.orders).where(inArray(schema.orders.id, ids));
    expect(rows.every((o) => o.status === "CANCELLED")).toBe(true);
  });
});
