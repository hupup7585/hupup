import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * P-C (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): a photo of the item by text (Admin "phoneTextPhotoTerms",
 * Off; every line a draft). Simulated calls: the offer on the item screens chosen, only for an item with a photo; the
 * key goes to the approved shared number steps; the photo goes as one picture text to the number chosen; a number that
 * replied STOP gets nothing; star goes back to the item. The Terms by text is already built (Terms step, key 1).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApc", fromNumber: "+18455550401", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  waiting: [] as string[],
  sent: [] as { to: string; body: string; opts: { mediaUrls?: string[] } }[],
  stopped: false,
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
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const keys = ["photo_offer", "photo_texted", "photo_text_failed", "msg_item_photo"];
  return { ...real, loadPromptOverrides: async () => Object.fromEntries(keys.filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])) };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<object>()),
  sendSms: async (to: string, body: string, opts: { mediaUrls?: string[] }) => {
    h.sent.push({ to, body, opts });
    return { sent: true };
  },
}));
vi.mock("@/lib/sms-consent", async (orig) => ({ ...(await orig<object>()), numberStopped: async () => h.stopped }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: h.session.fromNumber });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&")).join(" ");
const OFFER = "To get a photo of this item by text, press 3.";
let withPhoto = 0;
let noPhoto = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [cat] = await db.insert(schema.categories).values({ name: "Paddle Boats", sortOrder: 9 } as never).returning();
  withPhoto = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Swan Boat", priceCents: 10000, quantity: 3, active: true, imageUrl: "/images/swan.jpg" } as never).returning())[0].id;
  noPhoto = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Plain Boat", priceCents: 10000, quantity: 3, active: true } as never).returning())[0].id;
});
beforeEach(async () => {
  h.waiting = [];
  h.sent = [];
  h.stopped = false;
  h.session.data = {};
  await saveSetting("phoneTextPhotoTerms" as never, true as never);
  await saveSetting("phonePhotoScreens" as never, "both" as never);
  await saveSetting("phonePhotoKey" as never, "3" as never);
  clearSettingsCache();
});

describe("P-C: a photo of the item by text", () => {
  it("Off by default; every line a draft with no contractions", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneTextPhotoTerms).toBe(false);
    for (const k of ["photo_offer", "photo_texted", "photo_text_failed", "msg_item_photo"] as const) {
      expect(PROMPTS[k].pending).toBe(true);
      expect(PROMPTS[k].text).not.toMatch(/\b\w+'(s|t|re|ll|ve|d|m)\b/i);
    }
  });
  it("on, approved, an item with a photo: the offer, and key 3 goes to the number steps", async () => {
    expect(said(await call("product", {}, `p=${withPhoto}`))).toContain(OFFER);
    expect(redirect(await call("product-choice", { Digits: "3" }, `p=${withPhoto}`))).toBe(`tx-which?p=photo&o=${withPhoto}`);
  });
  it("no offer: switch off, a line waiting, no photo, or the other screen chosen; key 3 is then not valid", async () => {
    expect(said(await call("product", {}, `p=${noPhoto}`))).not.toContain(OFFER);
    h.waiting = ["msg_item_photo"];
    expect(said(await call("product", {}, `p=${withPhoto}`))).not.toContain(OFFER);
    h.waiting = [];
    await saveSetting("phonePhotoScreens" as never, "balloon" as never);
    clearSettingsCache();
    expect(said(await call("product", {}, `p=${withPhoto}`))).not.toContain(OFFER);
    await saveSetting("phoneTextPhotoTerms" as never, false as never);
    clearSettingsCache();
    expect(said(await call("product", {}, `p=${withPhoto}`))).not.toContain(OFFER);
    expect(redirect(await call("product-choice", { Digits: "3" }, `p=${withPhoto}`))).toBe(`product?p=${withPhoto}&again=1`);
  });
  it("another key from Admin (5)", async () => {
    await saveSetting("phonePhotoKey" as never, "5" as never);
    clearSettingsCache();
    expect(said(await call("product", {}, `p=${withPhoto}`))).toContain("To get a photo of this item by text, press 5.");
    expect(redirect(await call("product-choice", { Digits: "5" }, `p=${withPhoto}`))).toBe(`tx-which?p=photo&o=${withPhoto}`);
  });
  it("the calling number: one picture text with the photo, then back to the item", async () => {
    await call("product-choice", { Digits: "3" }, `p=${withPhoto}`);
    const xml = await call("tx-which-choice", { Digits: "1" }, `p=photo&o=${withPhoto}`);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe("+18455550401");
    expect(h.sent[0].body).toBe("Hup Up Attractions: here is the photo of the Swan Boat you asked for. Reply STOP to opt out.");
    expect(h.sent[0].opts.mediaUrls?.[0]).toMatch(/^https?:\/\/.+\/images\/swan\.jpg$/);
    expect(said(xml)).toContain(PROMPTS.photo_texted.text);
    expect(redirect(xml)).toBe(`product?p=${withPhoto}&again=1`);
  });
  it("a typed number: the approved read-back, then the photo to that number", async () => {
    await call("product-choice", { Digits: "3" }, `p=${withPhoto}`);
    expect(redirect(await call("tx-heard", { Digits: "8455550499" }, `p=photo&o=${withPhoto}`))).toBe(`tx-heard-again?p=photo&o=${withPhoto}`);
    await call("tx-confirm", { Digits: "1" }, `p=photo&o=${withPhoto}`);
    expect(h.sent[0].to).toBe("+18455550499");
  });
  it("a number that replied STOP: no text", async () => {
    h.stopped = true;
    await call("product-choice", { Digits: "3" }, `p=${withPhoto}`);
    await call("tx-which-choice", { Digits: "1" }, `p=photo&o=${withPhoto}`);
    expect(h.sent).toHaveLength(0);
  });
  it("the photo text is an allowed one-off text the caller asked for (never after STOP)", async () => {
    const { SYSTEM_EVENTS } = await vi.importActual<typeof import("@/lib/sms")>("@/lib/sms");
    expect((SYSTEM_EVENTS as Record<string, { afterStop: boolean }>).item_photo).toEqual({ afterStop: false });
  });
  it("star on the number step: back to the item", async () => {
    await call("product-choice", { Digits: "3" }, `p=${withPhoto}`);
    expect(redirect(await call("tx-which-choice", { Digits: "*" }, `p=photo&o=${withPhoto}`))).toBe(`product?p=${withPhoto}&again=1`);
  });
});
