import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeMultitap, titleCase } from "@/lib/ivr/multitap";

/* Keypad typing for spoken answers (Abraham L). */

/** How a caller types (Abraham, Nov 24, 2026): presses per letter, a star between two presses on the same key, 0 once for a space. */
function encode(text: string): string {
  const keys: Record<string, string> = { "2": "abc", "3": "def", "4": "ghi", "5": "jkl", "6": "mno", "7": "pqrs", "8": "tuv", "9": "wxyz" };
  const sym: Record<string, string> = { "1": "1", ".": "11", "-": "111", "_": "1111", "0": "00", " ": "0" };
  let out = "";
  let lastKey = "";
  for (const ch of text) {
    let press = sym[ch];
    if (!press) {
      if (/\d/.test(ch)) press = ch.repeat(keys[ch].length + 1);
      else {
        const k = Object.keys(keys).find((x) => keys[x].includes(ch))!;
        press = k.repeat(keys[k].indexOf(ch) + 1);
      }
    }
    if (press[0] === lastKey) out += "*";
    out += press;
    lastKey = press[0];
  }
  return out;
}
describe("multi-tap decoding", () => {
  it.each([
    ["2", "a"], ["22", "b"], ["222", "c"], ["2222", "2"], ["22222", "a"],
    ["2*22", "ab"], ["22*2", "ba"], ["444", "i"], ["7777", "s"], ["9999", "z"], ["99999", "9"],
    ["2022", "a b"], ["00", "0"], ["1", "1"], ["11", "."], ["111", "-"], ["1111", "_"], ["233**4", "ag"],
  ])("%s -> %s", (keys, text) => expect(decodeMultitap(keys)).toBe(text));
  it("a whole name and an address with numbers (typed exactly as a caller would)", () => {
    expect(encode("yossi friedman")).toBe("9996667777*7777444033377744433*36266");
    expect(titleCase(decodeMultitap(encode("yossi friedman")))).toBe("Yossi Friedman");
    expect(titleCase(decodeMultitap(encode("12 forest road")))).toBe("12 Forest Road");
  });
  it("email parts: key 1 twice is a dot, three times a dash, four times an underscore (the ending is chosen from a menu)", () => {
    for (const e of ["yossi", "k.weiss", "info_hup-up2"]) expect(decodeMultitap(encode(e), "email")).toBe(e);
  });
});

const h = vi.hoisted(() => ({ session: { callSid: "CAty", fromNumber: "+18455550166", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" } }));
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
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
import { handleVoice } from "@/lib/ivr/flow";
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAty", ...body }, callSid: "CAty", from: "+18455550166" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));

describe("typing in the call", () => {
  beforeEach(() => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    h.session.data = {};
  });
  it("name, address and email: say it, or press 9 to type (Abraham, Nov 24, 2026); star goes back", async () => {
    const xml = await call("heard", { Digits: "9" }, "f=name");
    expect(redirect(xml)).toBe("type?f=name");
    expect(redirect(await call("heard", { Digits: "9" }, "f=address"))).toBe("type?f=address");
    expect(redirect(await call("heard", { Digits: "9" }, "f=email"))).toBe("type?f=email");
    expect(redirect(await call("heard", { Digits: "*" }, "f=name"))).toBe("cart");
    expect(redirect(await call("heard", { Digits: "#" }, "f=email"))).toBe("phone"); // # still skips the email
  });
  it("typing plays the instructions, collects keys until #, then reads back what was typed", async () => {
    const t = await call("type", {}, "f=name");
    expect(t).toMatch(/<Gather [^>]*finishOnKey="#"/);
    expect(said(t)[0]).toMatch(/^Press 2 once for A, twice for B, three times for C, and so on for all keys\./); // Abraham, Nov 24, 2026
    const back = await call("typed", { Digits: encode("yossi friedman") }, "f=name");
    expect(said(back)).toContain("You typed: Yossi Friedman.");
    expect(said(back)).toContain("If that is correct, press 1. To try again, press 2."); // the shared Confirm ending (Nov 23, 2026)
    expect(h.session.data.heard).toBe("Yossi Friedman");
    expect(said(await call("type", {}, "f=email"))[0]).toMatch(/^Press 2 once for A/); // type_instructions for every typing step (Nov 24, 2026)
  });
  it("nothing usable typed (only pound): try again (instructions not repeated)", async () => {
    const xml = await call("typed", { Digits: "", FinishedOnKey: "#" }, "f=address");
    expect(redirect(xml)).toBe("type?f=address&again=1");
  });
  it("extra check P2: no key at all on a typing screen follows the no-key rule (never typing forever); star still goes back", async () => {
    expect(redirect(await call("typed", {}, "f=name"))).toMatch(/^idle\?/);
    expect(redirect(await call("typed", {}, "f=name"))).toContain("to=type");
    expect(redirect(await call("addr-street-typed", {}))).toMatch(/^idle\?/);
    expect(redirect(await call("addr-street-typed", { Digits: "", FinishedOnKey: "#" }))).toBe("addr-street-keys?again=1");
    expect(redirect(await call("typed", { Digits: "*" }, "f=name"))).toBe("ask?f=name");
    expect(redirect(await call("addr-street-typed", { Digits: "*" }))).toBe("addr-street");
  });
  it("phone pass 3: still silent after the Admin silence time (3 minutes): the idle step (disconnect check with items in the cart); before that, did not catch that", async () => {
    h.session.data = { lastKeyAt: Date.now() - 60_000 };
    expect(redirect(await call("heard", {}, "f=name"))).toBe("ask?f=name&n=1"); // 1 minute: did not catch that, as decided
    h.session.data = { lastKeyAt: Date.now() - 4 * 60_000 };
    const x = redirect(await call("heard", {}, "f=name&n=2"))!;
    expect(x).toMatch(/^idle\?to=ask&q=f%3Dname&nk=\d+$/);
    // the whole path with items in the cart: idle -> the disconnect check -> a key -> the same question again
    const { db, schema } = await import("@/lib/db");
    const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-06-07", pickupDate: "2027-06-08", callSid: "CAty", holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    const [cat] = await db.insert(schema.categories).values({ name: "Slides", sortOrder: 1, active: true }).returning();
    const [pr] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Slide", priceCents: 10000, quantity: 1, active: true }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: pr.id, qty: 1, unitPriceCents: 10000 });
    h.session.data = { lastKeyAt: Date.now() - 4 * 60_000, dayOrderIds: [o.id] };
    (h.session as { orderId: number | null }).orderId = o.id;
    const check = await call("idle", {}, x.split("?")[1]);
    expect(check).toMatch(/<Gather [^>]*disconnect-key/);
    expect(redirect(await call("disconnect-key", { Digits: "1" }, "to=ask&q=f%3Dname"))).toBe("ask?f=name");
    // with an empty cart the same silence ends the call with the decided line
    h.session.data = { lastKeyAt: Date.now() - 4 * 60_000 };
    (h.session as { orderId: number | null }).orderId = null;
    expect(await call("idle", {}, x.split("?")[1])).toContain("<Hangup/>");
    (h.session as { orderId: number | null }).orderId = null;
  });
  it("extra check P1: silence after the tone (Twilio skips the action for an empty recording) goes the empty-answer way, never a hang-up", async () => {
    const { readFileSync } = await import("node:fs");
    const ask = readFileSync("src/lib/ivr/flow.ts", "utf8").split("  async ask(ctx, vr) {")[1].split("\n  },\n")[0];
    expect(ask).toMatch(/vr\.record\(\{[^\n]*\}\);\n(\s*\/\/[^\n]*\n)*\s*return back\(vr, "heard", \{ f, n, empty: 1 \}\);/);
    // that step: the did-not-catch retry, as for any empty answer
    expect(redirect(await call("heard", {}, "f=name&empty=1"))).toBe("ask?f=name&n=1");
  });
});
