import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 29 14:58 V31 (website session): the /text-alerts sign-up limits (20 a day from one internet address,
 * 6 boxes a day for one phone number) were counted before anything was saved, so many sign-ups sent at the same moment
 * all passed and each could send a text. Now each sign-up is counted and claimed under a lock before any consent record
 * or text. In-memory database; every text the site would send is caught (with a short wait, as a real send has).
 */
const h = vi.hoisted(() => ({ texts: [] as string[], ip: "203.0.113.31", tick: () => new Promise((r) => setTimeout(r, 5)) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": h.ip, "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  // the phone check's code texts are not counted here (tests/signup-phone-check.test.ts counts them)
  sendMessage: async (m: { to: string; body?: string }) => (await h.tick(), /Your code is/.test(m.body ?? "") || h.texts.push(m.to), { ok: true, status: "sent" }),
}));

import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const TOO_MANY = "Too many sign-ups right now. Please try again tomorrow or call us.";
const TOO_MANY_CODES = "Too many codes were sent to this number. Please try again in an hour.";

describe("V31 /text-alerts sign-up limits under sign-ups at once", () => {
  beforeAll(async () => {
    // load the modules once, so sign-ups at once do not race the modules' own loading
    await import("@/lib/sms");
    await import("@/lib/sms-reenroll");
    await import("@/lib/sms-consent");
  });

  // Phone check (Abraham, Nov 30, 2026, 10:14 PM ET): codes are limited first (10 an hour per address, 3 an hour per
  // number), under the same kind of lock; the day limits (20 per address, 6 boxes per number) still hold over the day.
  it("40 promotions sign-ups at once from one internet address: 10 codes an hour, at most 20 sign-ups a day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T15:00:00Z"));
    try {
      const batch = (n: number, from: number) => Promise.all(Array.from({ length: n }, (_, i) => signUpWithCode(form({ phone: `84555${String(31000 + from + i)}`, marketing: "on" }), h.texts)));
      const rs = await batch(40, 0);
      expect(rs.filter((r) => r.ok)).toHaveLength(10);
      expect(rs.filter((r) => !r.ok).every((r) => r.error === TOO_MANY_CODES)).toBe(true);
      expect(h.texts.length).toBe(10);
      vi.setSystemTime(new Date("2026-12-01T16:01:00Z"));
      const second = await batch(15, 40);
      expect(second.filter((r) => r.ok)).toHaveLength(10);
      vi.setSystemTime(new Date("2026-12-01T17:02:00Z"));
      const third = await batch(15, 60);
      expect(third.filter((r) => r.ok)).toHaveLength(0); // the day's 20 are used
      expect(third.some((r) => r.error === TOO_MANY)).toBe(true);
      expect(h.texts.length).toBe(20);
    } finally {
      vi.useRealTimers();
    }
  });

  it("10 order-text sign-ups at once for one phone number (from different addresses): one code at a time, at most 6 boxes a day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T15:00:00Z"));
    try {
      const batch = () =>
        Promise.all(
          Array.from({ length: 10 }, (_, i) => {
            h.ip = `198.51.100.${40 + i}`;
            return signUpWithCode(form({ phone: "8455553200", transactional: "on" }), h.texts);
          }),
        );
      let ok = 0;
      // only the newest code for a number works, so sign-ups at once for one number pass one at a time
      for (let hour = 0; hour < 8; hour++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 1, 8 + hour, hour)));
        const rs = await batch();
        expect(rs.filter((r) => r.ok).length).toBeLessThanOrEqual(1);
        ok += rs.filter((r) => r.ok).length;
      }
      expect(ok).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("one ordinary sign-up from a new address and number still goes through", async () => {
    h.ip = "192.0.2.31";
    h.texts.length = 0;
    const r = await signUpWithCode(form({ phone: "8455553300", transactional: "on" }), h.texts);
    expect(r).toMatchObject({ ok: true, orders: true });
    expect(h.texts).toEqual(["+18455553300"]);
  });
});
