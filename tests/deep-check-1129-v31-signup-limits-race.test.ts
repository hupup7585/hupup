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
  sendMessage: async (m: { to: string }) => (await h.tick(), h.texts.push(m.to), { ok: true, status: "sent", sent: true }),
}));

import { signUpForTexts } from "@/app/text-alerts/actions";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const TOO_MANY = "Too many sign-ups right now. Please try again tomorrow or call us.";

describe("V31 /text-alerts sign-up limits under sign-ups at once", () => {
  beforeAll(async () => {
    // load the modules once, so sign-ups at once do not race the modules' own loading
    await import("@/lib/sms");
    await import("@/lib/sms-reenroll");
    await import("@/lib/sms-consent");
  });

  it("40 promotions sign-ups at once from one internet address: at most 20 pass and at most 20 texts go out", async () => {
    const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => signUpForTexts({}, form({ phone: `84555531${String(i).padStart(2, "0")}`, marketing: "on" }))));
    const ok = rs.filter((r) => r.ok);
    expect(ok).toHaveLength(20);
    expect(rs.filter((r) => !r.ok).every((r) => r.error === TOO_MANY)).toBe(true);
    expect(h.texts.length).toBeLessThanOrEqual(20);
    expect(h.texts.length).toBe(20);
    // later the same day: still refused
    expect((await signUpForTexts({}, form({ phone: "8455553199", marketing: "on" }))).error).toBe(TOO_MANY);
  });

  it("10 order-text sign-ups at once for one phone number (from different addresses): at most 6 boxes pass", async () => {
    h.texts.length = 0;
    const rs = await Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        h.ip = `198.51.100.${40 + i}`;
        return signUpForTexts({}, form({ phone: "8455553200", transactional: "on" }));
      }),
    );
    expect(rs.filter((r) => r.ok)).toHaveLength(6);
    expect(h.texts.length).toBe(6);
  });

  it("one ordinary sign-up from a new address and number still goes through", async () => {
    h.ip = "192.0.2.31";
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "8455553300", transactional: "on" }));
    expect(r).toMatchObject({ ok: true, orders: true });
    expect(h.texts).toEqual(["+18455553300"]);
  });
});
