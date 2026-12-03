import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* PH-16 (Dec 2, 2026): which checkout steps may change order. Setup from checkout-steps-admin. Default "fixed" (today).
   */
const h = vi.hoisted(() => ({
  session: { callSid: "CA925", fromNumber: "+18455550925", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted", startedAt: new Date() },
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
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Local", feeCents: 3000 }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { readFileSync } from "node:fs";
import { getSettings } from "@/lib/settings";
import { checkoutSteps } from "@/lib/checkout-steps";
import { reserveItem } from "@/lib/orders";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA925", ...body }, callSid: "CA925", from: "+18455550925" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const P: Record<string, number> = {};
let day = 10;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const cat = async (name: string, digit: number) => (await db.insert(schema.categories).values({ name, ivrDigit: digit, sortOrder: digit, active: true }).returning())[0].id;
  const balloons = await cat("Jumping Balloons", 1);
  const laser = await cat("Laser Tag and Inflatable Mazes", 2);
  const paddle = await cat("Paddle Boats", 3);
  const prod = async (key: string, categoryId: number, name: string, priceCents: number) => (P[key] = (await db.insert(schema.products).values({ categoryId, name, priceCents, quantity: 5, active: true }).returning())[0].id);
  await prod("castle", balloons, "Castle Bouncer", 12000);
  await prod("slide", balloons, "Mega Slide", 12000);
  await prod("laser", laser, "Laser Tag Arena", 30000);
  await prod("boat", paddle, "Paddle Boat", 6000);
  await prod("package", paddle, "Paddle Boat with Pool", 9000);
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = { name: "Sara Klein", address: "12 Forest Road, Monroe, NY 10950", house: "12", street: "Forest Road", zip: "10950", town: "Monroe", phone: "+18455550925", smsConsent: "no", termsAccepted: true };
});

async function cart(keys: string[]) {
  const date = `2026-12-${String(day++).padStart(2, "0")}`;
  let orderId: number | null = null;
  for (const k of keys) {
    const r = await reserveItem({ orderId, productId: P[k], qty: 1, eventDate: date, channel: "PHONE", status: "HOLD", callSid: "CA925" });
    if (!r.ok) throw new Error(`no hold for ${k}`);
    orderId = r.orderId;
  }
  h.session.orderId = orderId;
  return orderId!;
}

import { saveSetting } from "@/lib/settings";
import { checkoutOrder } from "@/lib/checkout-steps";
import { configDef, validateConfig } from "@/lib/config-registry";
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const rule = (v: string) => { const r = validateConfig(configDef("checkoutStepOrder")!, v); return r.ok ? null : r.error; };
const valid = (xml: string) => expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?><Response>.*<\/Response>$/s);

beforeEach(async () => {
  await set("checkoutOrderMode", "fixed");
  await set("checkoutStepOrder", "directions, sms, terms");
  await set("phoneCheckoutSmsFirst", false);
});

describe("PH-16: checkout step order", () => {
  it("fixed (default): today's order, whatever the list says", async () => {
    expect((await getSettings() as Record<string, unknown>).checkoutOrderMode).toBe("fixed");
    await set("checkoutStepOrder", "terms, sms, directions");
    await cart(["laser"]);
    expect(redirect(await call("addr-price"))).toBe("directions");
    expect(redirect(await call("directions-choice", {}))).toBe("sms-consent");
    expect(redirect(await call("sms-consent-answer", {}, "none=1"))).toBe("finalize");
    await set("phoneCheckoutSmsFirst", true);
    expect(checkoutOrder((await getSettings()) as Record<string, unknown>)).toEqual(["sms", "directions"]);
  });
  it("movable: Box 49 then Box 34 from the list; star follows it; the Terms stay in the total step", async () => {
    await set("checkoutOrderMode", "movable");
    await set("checkoutStepOrder", "sms, terms, directions");
    expect(checkoutOrder((await getSettings()) as Record<string, unknown>)).toEqual(["sms", "directions"]);
    await cart(["laser"]);
    for (const [a, b, q] of [["addr-price", {}, ""], ["sms-consent-answer", {}, "none=1"], ["directions-choice", {}, ""]] as const) valid(await call(a, b, q));
    expect(redirect(await call("addr-price"))).toBe("sms-consent");
    expect(redirect(await call("sms-consent-answer", {}, "none=1"))).toBe("directions");
    expect(redirect(await call("directions-choice", {}))).toBe("finalize");
    expect(redirect(await call("sms-consent-answer", { Digits: "*" }))).toBe("addr-readback");
    expect(redirect(await call("directions-choice", { Digits: "*" }))).toBe("sms-consent?n=1"); // Box 49 was answered (no): star goes back to it
    h.session.data.smsConsent = undefined;
    expect(redirect(await call("directions-choice", { Digits: "*" }))).toBe("addr-readback"); // not answered on this call: the address
  });
  it("full: the Terms first, then Box 34 and Box 49; total and payment after", async () => {
    await set("checkoutOrderMode", "full");
    await set("checkoutStepOrder", "terms, directions, sms");
    h.session.data.termsAccepted = false;
    await cart(["laser"]);
    expect(redirect(await call("addr-price"))).toBe("terms");
    const t = await call("terms-answer", { Digits: "#" });
    valid(t);
    expect(redirect(t)).toBe("directions");
    expect(h.session.data.termsAccepted).toBe(true);
    expect(redirect(await call("directions-choice", {}))).toBe("sms-consent");
    expect(redirect(await call("sms-consent-answer", {}, "none=1"))).toBe("finalize");
    // once accepted, the Terms are not asked again
    expect(redirect(await call("addr-price"))).toBe("directions");
  });
  it("full: the Terms last, star goes back to the step before", async () => {
    await set("checkoutOrderMode", "full");
    await set("checkoutStepOrder", "directions, sms, terms");
    h.session.data.termsAccepted = false;
    await cart(["laser"]);
    expect(redirect(await call("sms-consent-answer", {}, "none=1"))).toBe("terms");
    expect(redirect(await call("terms-answer", { Digits: "*" }))).toBe("sms-consent?n=1");
    expect(redirect(await call("terms-answer", { Digits: "#" }))).toBe("finalize");
  });
  it("locked steps refuse to move", () => {
    for (const v of ["name, directions", "address, sms", "directions, total", "payment", "sms, goodbye", "receipt"]) expect(rule(v)).toMatch(/cannot move/);
    expect(rule("directions, sms, sms")).toBe("Each step once.");
    expect(rule("sms, terms, directions")).toBeNull();
  });
  it("the total is always read before payment: every order ends in the total step", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toContain("  return toFinalize(vr, ctx);\n}");
    for (const mode of ["fixed", "movable", "full"]) {
      const o = checkoutOrder({ checkoutOrderMode: mode, checkoutStepOrder: "terms, sms, directions" });
      expect(o).not.toContain("total");
      expect(o.filter((x) => x === "directions" || x === "sms").length).toBe(2);
    }
  });
});
