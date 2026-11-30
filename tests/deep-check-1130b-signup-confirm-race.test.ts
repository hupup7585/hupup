import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30, 11:58 AM ET, B24: the website sign-up confirmation took no claim, so a website sign-up and a JOIN
 * at the same moment both passed "already got it" and both sent a confirmation. It now takes the same per-number
 * claim as JOIN, so one text goes out.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.19", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string; event?: string }) => (h.texts.push({ to: m.to, body: m.body, event: m.event }), { sent: true, ok: true, status: "sent" }),
}));

import { signUpForTexts } from "@/app/text-alerts/actions";
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("B24: website sign-up and JOIN at the same moment", () => {
  it("one confirmation text in all", async () => {
    const { sendSeasonalJoinConfirm } = await import("@/lib/seasonal-confirm");
    const phone = "+18455550241";
    await Promise.all([signUpForTexts({}, form({ phone: "845-555-0241", marketing: "on" })), sendSeasonalJoinConfirm(phone), sendSeasonalJoinConfirm(phone)]);
    expect(h.texts.filter((t) => t.to === phone && (t.body === WEBSITE_PROMO_SIGNED_UP_SMS || /joined|signed up/i.test(t.body))).length).toBe(1);
  });
});
