import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 2026), address and name items 48-52: whole simulated calls. In-memory database; the map
   lookup is a stand-in. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAhotA", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  quote: { ok: true, zone: "Local", feeCents: 1000, kind: "local" } as Record<string, unknown>,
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
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => h.quote }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { closestStreet } from "@/lib/street-search";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhotA", ...body }, callSid: "CAhotA", from: "+18455550199" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const { reserveItem } = await import("@/lib/orders");
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 6500, quantity: 3, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-07", channel: "PHONE", status: "HOLD" });
  if (r.ok) h.session.orderId = r.orderId;
  // Chester (10918): the zip's street list from the directory, with no Main Street on it
  const row = (street: string) => ({ lastName: "Test", house: "1", street, town: "Chester", zip: "10918" });
  await db.insert(schema.directoryEntries).values([row("KING ST"), row("FOREST RD"), row("GARFIELD RD")]);
});
beforeEach(() => {
  h.session.data = { name: "Sara Klein", house: "12", zip: "10918" };
  h.quote = { ok: true, zone: "Local", feeCents: 1000, kind: "local" };
  delete process.env.VERCEL_ENV;
});

describe("item 49: 8 families on one number, keys 10 and 11 work", () => {
  const PH = "+18455550888";
  beforeAll(async () => {
    const { db, schema } = await import("@/lib/db");
    for (let i = 1; i <= 8; i++) await db.insert(schema.directoryEntries).values({ lastName: `Fam${i}`, house: String(i), street: "FOREST RD", town: "Chester", zip: "10918", phone: PH });
  });
  it("the menu offers 'press 9' and 'press 10'; 1 waits for a second key; 1 then 0 = type the address", async () => {
    h.session.data = { ...h.session.data, dirPhone: PH, name: "Sara Klein" };
    const menu = said(await call("addr-found")).join(" ");
    expect(menu).toContain("press 10");
    const first = await call("addr-found-choice", { Digits: "1" }, "m=many&n=8");
    expect(first).toMatch(/<Gather [^>]*timeout="2"/);
    expect(first).toContain("k=1");
    expect(redirect(await call("addr-found-choice", { Digits: "0" }, "m=many&n=8&k=1"))).toBe("addr-house"); // key 10: the address by hand
  });
  it("1 and no second key: the first family; 9 (look up another number) acts at once", async () => {
    h.session.data = { ...h.session.data, dirPhone: PH };
    expect(redirect(await call("addr-found-choice", {}, "m=many&n=8&k=1"))).toBe("addr-check?dir=1");
    expect(h.session.data.house).toBe("1");
    expect(redirect(await call("addr-found-choice", { Digits: "9" }, "m=many&n=8"))).toBe("addr-phone");
  });
});

describe("item 51: the Terms step offers a person before the call ends", () => {
  it("first time: the Terms line only; after a wrong key or silence: the approved key 0 customer service line too", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(said(await call("terms")).join(" ")).not.toContain(PROMPTS.book_r3a.text);
    const wrong = await call("terms-answer", { Digits: "7" });
    expect(redirect(wrong)).toBe("terms?n=1");
    expect(said(await call("terms", {}, "n=1")).join(" ")).toContain(PROMPTS.book_r3a.text);
  });
  it("0 goes to customer service (the cart stays), never the goodbye", async () => {
    const xml = await call("terms-answer", { Digits: "0" }, "n=1");
    expect(xml).not.toContain("<Hangup/>");
    expect(redirect(xml)).toMatch(/^(ring\?k=4|cs-closed)$/);
  });
});

describe("item 52: out of the delivery area, a limit and a person", () => {
  it("the step offers customer service with the approved key 0 line; 0 goes to customer service", async () => {
    const xml = said(await call("addr-outside")).join(" ");
    expect(xml).toContain("We are sorry, we do not deliver to this area.");
    expect(xml).toContain("For information or questions, press 0 for customer service.");
    expect(redirect(await call("addr-outside-choice", { Digits: "0" }))).toMatch(/^(ring\?k=4|cs-closed)$/);
  });
  it("the third out-of-area address goes to customer service, never the same step again and again", async () => {
    h.session.data = { name: "Sara Klein", house: "12", street: "King Street", zip: "10918", town: "Chester" };
    h.quote = { ok: false, reason: "outside" };
    expect(redirect(await call("addr-check"))).toBe("addr-outside");
    expect(redirect(await call("addr-check"))).toBe("addr-outside");
    expect(redirect(await call("addr-check"))).toMatch(/^(ring\?k=4|cs-closed)$/);
  });
  it("wrong keys are limited: the third goes to customer service", async () => {
    expect(redirect(await call("addr-outside-choice", { Digits: "7" }))).toBe("addr-outside?r=1");
    expect(redirect(await call("addr-outside-choice", { Digits: "7" }, "r=1"))).toBe("addr-outside?r=2");
    expect(redirect(await call("addr-outside-choice", { Digits: "7" }, "r=2"))).toMatch(/^(ring\?k=4|cs-closed)$/);
  });
});

describe("item 48: the voice street search never forces a different street", () => {
  it("'Main Street' in Chester (not on the list) is read back as Main Street, never King Street", async () => {
    expect(closestStreet("main street", ["King Street", "Forest Road", "Garfield Road"])).toBeNull();
    expect(redirect(await call("heard", { SpeechResult: "main street" }, "f=street"))).toBe("addr-street-rb?m=v");
    expect(String(h.session.data.heard)).toMatch(/^main street$/i);
    expect(said(await call("addr-street-rb", {}, "m=v")).join(" ")).not.toContain("King");
  });
  it("a close street is still found ('king street', 'garfeld rode')", async () => {
    await call("heard", { SpeechResult: "king street" }, "f=street");
    expect(h.session.data.heard).toBe("King Street");
    expect(closestStreet("garfeld rode", ["King Street", "Forest Road", "Garfield Road"])).toBe("Garfield Road");
  });
});
