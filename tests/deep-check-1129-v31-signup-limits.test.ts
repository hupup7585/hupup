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
  sendMessage: async (m: { to: string }) => (await new Promise((r) => setTimeout(r, 5)), h.texts.push(m.to), { ok: true, status: "sent", sent: true }),
}));
vi.mock("@/lib/sms-reenroll", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms-reenroll")>()),
  // the confirmation text takes a moment, as with Twilio
  requestPromoByCustomer: async (phone: string) => (await new Promise((r) => setTimeout(r, 5)), h.texts.push(phone), { sent: true, reason: "sent" }),
}));

import { signUpForTexts } from "@/app/text-alerts/actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const TOO_MANY = "Too many sign-ups right now. Please try again tomorrow or call us.";

describe("V31: sign-up limits hold when many arrive at once", () => {
  it("30 promo sign-ups at the same moment from one address: 20 go through, 20 texts", async () => {
    const r = await Promise.all(Array.from({ length: 30 }, (_, i) => signUpForTexts({}, form({ phone: `84555531${String(i).padStart(2, "0")}`, marketing: "on" }))));
    expect(r.filter((x) => x.ok)).toHaveLength(20);
    expect(r.filter((x) => x.error === TOO_MANY)).toHaveLength(10);
    expect(h.texts).toHaveLength(20);
  });
  it("a finished sign-up no longer counts as pending (one at a time still stops at 20)", async () => {
    h.ip = "198.51.100.32";
    h.texts.length = 0;
    let ok = 0;
    for (let i = 0; i < 22; i++) if ((await signUpForTexts({}, form({ phone: `84555532${String(i).padStart(2, "0")}`, marketing: "on" }))).ok) ok++;
    expect(ok).toBe(20);
  });
});
