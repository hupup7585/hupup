import { describe, expect, it, vi } from "vitest";

/* Deep check 14:58 V31 (Nov 29, 2026): the /text-alerts sign-up limits (20 a day per internet address, 6 boxes a day
   per number) were counted before anything was saved, so many sign-ups sent at the same moment all passed the count
   (each sends a text, which costs money). Now the count and a "pending" row are taken under a lock. In-memory DB. */
const h = vi.hoisted(() => ({ ip: "198.51.100.31", texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": h.ip, "user-agent": "UA" }) }));
// Decision 17 (Nov 29, 2026, 10:53 PM ET): a website promotions sign-up sends its confirmation text straight away (no
// YES request), so the texts are counted where they are sent
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  // the phone check's code texts are not counted here (tests/signup-phone-check.test.ts counts them)
  sendMessage: async (m: { to: string; body?: string }) => (await new Promise((r) => setTimeout(r, 5)), /Your code is/.test(m.body ?? "") || h.texts.push(m.to), { ok: true, status: "sent" }),
}));
vi.mock("@/lib/sms-reenroll", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms-reenroll")>()),
  // the confirmation text takes a moment, as with Twilio
  requestPromoByCustomer: async (phone: string) => (await new Promise((r) => setTimeout(r, 5)), h.texts.push(phone), { sent: true, reason: "sent" }),
}));

import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const TOO_MANY = "Too many sign-ups right now. Please try again tomorrow or call us.";
const TOO_MANY_CODES = "Too many codes were sent to this number. Please try again in an hour.";

// Phone check (Abraham, Nov 30, 2026, 10:14 PM ET): at most 10 codes an hour from one address come first; the day limit
// of 20 sign-ups per address still holds when the hours pass.
describe("V31: sign-up limits hold when many arrive at once", () => {
  it("30 promo sign-ups at the same moment from one address: 10 codes, so 10 go through, 10 texts", async () => {
    const r = await Promise.all(Array.from({ length: 30 }, (_, i) => signUpWithCode(form({ phone: `84555531${String(i).padStart(2, "0")}`, marketing: "on" }), h.texts)));
    expect(r.filter((x) => x.ok)).toHaveLength(10);
    expect(r.filter((x) => x.error === TOO_MANY_CODES)).toHaveLength(20);
    expect(h.texts).toHaveLength(10);
  });
  it("a finished sign-up no longer counts as pending (one at a time, hour by hour, still stops at 20 a day)", async () => {
    h.ip = "198.51.100.32";
    h.texts.length = 0;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let ok = 0;
      let last: { error?: string } = {};
      for (let i = 0; i < 22; i++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 1, 12 + Math.floor(i / 10), i)));
        const r = await signUpWithCode(form({ phone: `84555532${String(i).padStart(2, "0")}`, marketing: "on" }), h.texts);
        if (r.ok) ok++;
        else last = r;
      }
      expect(ok).toBe(20);
      expect(last.error).toBe(TOO_MANY);
    } finally {
      vi.useRealTimers();
    }
  });
});
