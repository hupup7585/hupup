import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Q23 (Hark for Abraham, Dec 1, 2026, 11:46 PM ET): Edit Order adding items. The customer gets a NEW payment link for the
 * added amount only (the existing link flow, holds and Shabbos rules); no saved card is charged. Built and OFF by default:
 * the Owner-only "Charge saved card for Edit Order additions" (Admin > Settings > Payments > Saved Card Charges), which
 * needs Sola card saving, agreement words on the pay page (not live: waiting for Abraham) and the Owner's OK on each
 * charge with the exact amount.
 */
const h = vi.hoisted(() => ({ role: "owner" as string, userId: null as number | null, texts: [] as { body: string }[], sola: [] as Record<string, unknown>[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireAdmin: async () => ({ userId: h.userId, role: h.role, name: h.role === "owner" ? "Owner" : "Secretary" }),
  requireStaff: async () => ({ userId: null, role: h.role, name: "Owner" }),
  requireOwner: async () => {
    if (h.role !== "owner") throw new Error("owner only");
    return { userId: null, role: "owner", name: "Owner" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async () => ({ sent: true }),
  sendSms: async () => ({ sent: false }),
  sendOrderText: async (x: { body: string }) => (h.texts.push({ body: x.body }), { texted: true, emailed: false, message: "Texted" }),
}));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, markPaid, orderNumber } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { editPrefill } from "@/lib/edit-order";
import { balanceDueCents } from "@/lib/balance-due";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let slide = 0;
let n = 0;
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  const [c] = await db.insert(schema.categories).values({ name: "Q23 Slides", sortOrder: 1 }).returning();
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Q23 Slide", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  globalThis.fetch = (async (_u: string, init: { body: string }) => {
    const b = JSON.parse(init.body);
    h.sola.push(b);
    return new Response(JSON.stringify(b.xToken === "tok_declines" ? { xResult: "D", xError: "Declined" } : { xResult: "A", xRefNum: `SAVED${h.sola.length}` }));
  }) as unknown as typeof fetch;
});
async function paidBooking(day: string) {
  n++;
  const r = await createOrderWithItems({ items: [{ productId: slide, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Q23 Test", phone: `+1845555${String(7100 + n)}`, address: "12 Forest Road, Monroe, NY 10950" } });
  if (!r.ok) throw new Error("setup");
  await ensurePriced(r.orderId);
  const o = await get(r.orderId);
  await markPaid(o.id, o.totalCents!, "sola", `Q23P${n}`);
  return o.id;
}
const input = async (id: number, change: Partial<Parameters<typeof editOrderAction>[1]> = {}) => {
  const p = (await editPrefill(id))!;
  return { date: p.date, items: p.items, ...p.form, thuSun: p.thuSun, ...change };
};

describe("Q23: items added in Edit Order get a NEW payment link for the added amount only", () => {
  it("the link text gives only the added amount; the booking waits for it (keeps its items, no end time); nothing is charged", async () => {
    const id = await paidBooking("2027-09-07");
    const before = await get(id);
    h.texts = [];
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    const after = await get(id);
    const added = balanceDueCents(after);
    expect(added).toBe(after.totalCents! - before.totalCents!);
    expect(r.payLinkSent).toBe(true);
    expect(r.message).toMatch(/New payment link for the added items sent to the customer/);
    expect(h.texts).toHaveLength(1);
    // the existing payment link text, with the added amount only
    expect(h.texts[0].body).toContain(`order #${orderNumber(id)}`);
    expect(h.texts[0].body).toContain(`$${(added / 100).toFixed(2)} due. Pay securely here: `);
    expect([after.status, after.holdExpiresAt, after.paidCents]).toEqual(["PENDING_PAYMENT", null, before.paidCents]);
    expect(h.sola).toHaveLength(0); // no card charged
    expect(r.savedCardLast4).toBeUndefined(); // the saved card option is Off
  });

  it("an edit with nothing added sends no link", async () => {
    const id = await paidBooking("2027-09-14");
    h.texts = [];
    const r = await editOrderAction(id, await input(id, { notes: "Side gate." }));
    expect(r.payLinkSent).toBeUndefined();
    expect(h.texts).toHaveLength(0);
  });
});

describe("Q23: Charge saved card for Edit Order additions (Owner only, OFF by default)", () => {
  it("Off by default, and can't be turned on while the agreement words wait for Abraham", async () => {
    const sc = await import("@/lib/saved-card");
    expect(sc.SAVED_CARD_WORDS_APPROVED).toBe(false);
    expect(await sc.savedCardOn()).toBe(false);
    expect(await sc.setSavedCardOn(true, null)).toEqual({ error: "The agreement words on the pay page are waiting for Abraham's approval, so this can't be turned on yet." });
    // the Admin switch says the same, Owner only
    const { savedCardSwitchAction } = await import("@/app/admin/(app)/owner-settings/saved-card/actions");
    const f = new FormData();
    f.set("on", "1");
    const err = await savedCardSwitchAction(f).catch((e: { url?: string }) => e.url);
    expect(decodeURIComponent(String(err))).toMatch(/waiting for Abraham's approval/);
    h.role = "secretary";
    await expect(savedCardSwitchAction(f)).rejects.toThrow(/owner only/);
    h.role = "owner";
  });

  it("the pay page never shows the save-card box while Off (no new words live)", async () => {
    const src = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(src).toMatch(/saveCardLabel=\{\(await \(await import\("@\/lib\/saved-card"\)\)\.savedCardOffered\(\)\) \?/);
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const PayForm = (await import("@/app/pay/[orderId]/PayForm")).default;
    const consent = { transactionalText: "t", marketingText: "m", smsNumber: "1" };
    expect(renderToStaticMarkup(createElement(PayForm, { orderId: 1, token: "x", consent }))).not.toContain("data-save-card");
    expect(renderToStaticMarkup(createElement(PayForm, { orderId: 1, token: "x", consent, saveCardLabel: "Words" }))).toContain("data-save-card");
  });

  it("Sola's card token is never kept while Off, even with a token in Sola's notice", async () => {
    const sc = await import("@/lib/saved-card");
    const id = await paidBooking("2027-09-21");
    await sc.recordSavedCardAgreement([id], sc.SAVED_CARD_AGREE_PROPOSED, null, null);
    expect(await sc.keepSolaToken([id], "tok_abc", "1111", "Visa")).toBe(false);
    expect(await sc.savedCardFor(id)).toBeNull();
  });

  it("On (words approved in this test only): the token is kept encrypted after the customer's tick; the Owner charges exactly the added amount with Confirm; a different amount or a Secretary is refused", async () => {
    const sc = await import("@/lib/saved-card");
    sc._approveWordsForTest(true);
    expect(await sc.setSavedCardOn(true, null)).toEqual({ ok: true });
    const id = await paidBooking("2027-09-28");
    // no tick: nothing kept
    expect(await sc.keepSolaToken([id], "tok_abc", "1111", "Visa")).toBe(false);
    await sc.recordSavedCardAgreement([id], sc.SAVED_CARD_AGREE_PROPOSED, "1.2.3.4", "test");
    expect(await sc.keepSolaToken([id], "tok_abc", "1111", "Visa")).toBe(true);
    const raw = JSON.stringify((await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, `saved_card:order:${id}`)))[0].value);
    expect(raw).not.toContain("tok_abc");
    expect(await sc.savedCardFor(id)).toEqual({ last4: "1111" });
    // items added: still a new payment link; the Owner also sees the saved card (last 4)
    h.texts = [];
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    expect(r.payLinkSent).toBe(true);
    expect(r.savedCardLast4).toBe("1111");
    h.role = "secretary";
    expect((await editOrderAction(id, await input(id, { notes: "x" }))).savedCardLast4).toBeUndefined();
    const { chargeSavedCardAction } = await import("@/app/admin/(app)/owner-settings/saved-card/actions");
    expect(await chargeSavedCardAction(id, r.chargeCents!)).toMatchObject({ ok: false, message: expect.stringContaining("Money and charges") }); // B-21: no tick, no charge
    // Books deep check B-21: a Secretary the Owner gave "Money and charges" sees the saved card after an edit
    const [sec] = await db.insert(schema.adminUsers).values({ name: "Secretary", role: "secretary", phone: "+18455550977" }).returning();
    await db.insert(schema.userPermissionOverrides).values({ userId: sec.id, permission: "action:charge", allowed: true });
    h.userId = sec.id;
    expect((await editOrderAction(id, await input(id, { notes: "y" }))).savedCardLast4).toBe("1111");
    h.userId = null;
    h.role = "owner";
    // the exact amount only
    expect((await chargeSavedCardAction(id, r.chargeCents! + 1)).ok).toBe(false);
    expect(h.sola).toHaveLength(0);
    const ok = await chargeSavedCardAction(id, r.chargeCents!);
    expect(ok).toEqual({ ok: true, message: `Charged $${(r.chargeCents! / 100).toFixed(2)} to the saved card ending 1111.` });
    expect(h.sola).toHaveLength(1);
    expect(h.sola[0]).toMatchObject({ xCommand: "cc:sale", xToken: "tok_abc", xAmount: (r.chargeCents! / 100).toFixed(2), xInvoice: `HU-${orderNumber(id)}` });
    const after = await get(id);
    expect(balanceDueCents(after)).toBe(0);
    expect(after.status).toBe("CONFIRMED");
    // pressing again: nothing more is due, never a second charge
    expect((await chargeSavedCardAction(id, r.chargeCents!)).ok).toBe(false);
    expect(h.sola).toHaveLength(1);
    await sc.setSavedCardOn(false, null);
    sc._approveWordsForTest(false);
  });
});

describe("PA-04: Edit Order collect choice (default: payment link, today)", () => {
  it("default link; chargeNow and balanceDue send no link and charge nothing; savedCard with no saved card sends the link", async () => {
    const { SETTING_DEFAULTS, saveSetting } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).editOrderAddedCollect).toBe("link");
    const sola = h.sola.length;
    for (const [mode, link, words] of [
      ["chargeNow", false, /charge card now/],
      ["balanceDue", false, /balance shows on the order/],
      ["savedCard", true, /New payment link for the added items/],
    ] as const) {
      await saveSetting("editOrderAddedCollect" as never, mode as never);
      const id = await paidBooking(`2028-03-${String(6 + 7 * ["chargeNow", "balanceDue", "savedCard"].indexOf(mode)).padStart(2, "0")}`);
      h.texts = [];
      const r = await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
      expect(r.payLinkSent).toBe(link);
      expect(h.texts).toHaveLength(link ? 1 : 0);
      expect(r.message).toMatch(words);
      expect(r.chargeCents).toBeGreaterThan(0); // the balance stays due on the order
    }
    expect(h.sola).toHaveLength(sola); // nothing charged by itself
    await saveSetting("editOrderAddedCollect" as never, "link" as never);
  });
});

