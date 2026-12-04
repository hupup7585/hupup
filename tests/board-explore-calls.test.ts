import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * More whole simulated calls (Admin session, Nov 29, 2026, phone only): the steps no other whole call reaches (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
 * played the way Twilio plays it (tests/helpers/call-driver.ts): every Redirect followed, every menu answered with the
 * scripted key (null = no key), every Dial and Record answered. A call must never crash (tech_error), never dead-end
 * (a step with no way on), never loop, and must end with a hang-up or with the caller still on a menu.
 * The clock is an ordinary open weekday: Tuesday, January 12, 2027, 12:00 PM New York time.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { mkdirSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const OUT = process.env.PHONE_CALLS_OUT; // optional: write every transcript there (for review)
let n = 0;
const run = async (name: string, keys: (string | null)[], extra: Partial<Parameters<typeof simulateCall>[0]> = {}): Promise<CallResult> => {
  // each step takes a few seconds of the caller's time (the no-key and silence rules count real seconds)
  const t0 = Date.now();
  const r = await simulateCall({ sid: `CAfull${++n}`, from: `+184555${String(60000 + n).padStart(5, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); }, ...extra });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  if (OUT) writeFileSync(`${OUT}/${String(n).padStart(3, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}.txt`, `${r.ended}\n${r.problems.join("\n")}\n${transcript(r)}\n`);
  return r;
};
const ok = (r: CallResult) => {
  expect(r.problems, transcript(r)).toEqual([]);
  expect(["hangup", "script_done"], transcript(r)).toContain(r.ended);
};
const visited = (r: CallResult) => r.steps.map((s) => s.action);
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");

// up to the cart with one item: book (1), category, item, date, confirm
const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
// checkout: name, house, zip, street, no unit, address correct, no instructions, text updates, terms
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  if (OUT) mkdirSync(OUT, { recursive: true });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z"; // the business calendar follows the call's clock
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});


describe("steps no other whole call reached: no crash, no dead end, no loop", () => {
  it("catalog by email", async () => { const r = await run("x-cat-email", ["8", "2", "say:yossi at gmail dot com", null, null, null, null]); ok(r); expect(visited(r)).toContain("catalog-part"); });
  it("different zip", async () => { const r = await run("x-zip", [...SOFT_HOP, "0", "1", "say:Yossi Friedman", "1", "12", "7", "10977", null, null, null]); ok(r); expect(visited(r)).toContain("addr-zip-enter"); });
  it("unit", async () => { const r = await run("x-unit", [...SOFT_HOP, "0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "1", "4", "#", null, null, null]); ok(r); expect(heard(r)).toMatch(/Forest Road unit four/); });
  it("cs closed at night", async () => {
    vi.setSystemTime(new Date("2027-01-13T08:00:00Z")); process.env.HUP_CALENDAR_NOW = "2027-01-13T08:00:00Z";
    const r = await run("x-cs-closed", ["3", null, "1", null, null]);
    ok(r);
    expect(heard(r)).toContain("Your message has been sent");
    vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  });
  it("remove with quantity", async () => { const r = await run("x-remove-qty", ["1", "3", null, "1", "0301", "1", "1", "0", "3", "1", "1", null, null]); ok(r); expect(heard(r)).toContain("Successfully removed from your cart: 1 Paddle Boat"); });

  it("item taken, each key then 1", async () => {
    const byName = Object.fromEntries((await db.select().from(schema.products)).map((p) => [p.name, p]));
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11" }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: byName["Sunlight Spot"].id, qty: 1, unitPriceCents: 17500 });
    for (const k of ["1", "2", "3"]) {
      const r = await run(`x-taken-${k}`, ["1", "1", "2", "1", "0310", "1", k, "1", "1", null, null]);
      ok(r);
      expect(visited(r).some((x: string) => x === "taken-choice" || x === "it2-choice")).toBe(true); // it2: item taken menu v2 (on by default, Dec 3, 2026)
    }
  });

  it("after an approved card payment: each key on the next menus", async () => {
    process.env.SOLA_PHONEPAY_PIN = "1234";
    process.env.SOLA_API_KEY = "test";
    const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
    vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
      if (body.xCommand === "cc:void") return new Response(JSON.stringify({ xResult: "A" }));
      const [a] = (await db.select().from(schema.phonepayAttempts)).sort((x, y) => y.id - x.id);
      const rows = a && body.xCommand !== "Report:Declined" ? [{ xRefNum: `SOLA${a.id}`, xAmount: (a.amountCents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 5000)), xInvoice: a.callerPhone ?? "" }] : [];
      return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
    }) as unknown as typeof fetch);
    const CHECK = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
    let date = 20;
    for (const after of [["1", "1", null, null], ["2", null, null], ["1", "2", "8455550199", "1", null, null], [null, null, null]]) {
      const r = await run(`x-approved-${after.join("")}`, [...SOFT_HOP.slice(0, 5), `03${date++}`, "1", ...CHECK, null, ...after]);
      ok(r);
      expect(heard(r)).toContain("Your payment was approved");
      expect(r.ended === "hangup" || r.ended === "script_done").toBe(true);
    }
    vi.unstubAllGlobals();
    delete process.env.SOLA_PHONEPAY_PIN;
  });
});
