import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 03:00 Z7 (Abraham, Nov 30, 2026, 12:31 AM ET): "the sign-up confirmation text goes out only the
 * first time a number ever signs up (kept per number for good)". It was built for JOIN / START only: a website sign-up,
 * NOPROMO, then a website sign-up again sent the website confirmation twice.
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

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const confirmations = (to: string) => h.texts.filter((t) => t.to === to && t.body === WEBSITE_PROMO_SIGNED_UP_SMS).length;

describe("Z7: one sign-up confirmation per number, for good", () => {
  it("website sign-up, NOPROMO, website sign-up again: one confirmation", async () => {
    const phone = "+18455550191";
    expect((await signUpWithCode(form({ phone: "845-555-0191", marketing: "on" }), h.texts)).ok).toBe(true);
    await db.update(schema.customers).set({ marketingOptIn: false }).where(eq(schema.customers.phone, phone)); // NOPROMO
    expect((await signUpWithCode(form({ phone: "845-555-0191", marketing: "on" }), h.texts)).ok).toBe(true);
    expect(confirmations(phone)).toBe(1);
  });

  it("a number that already got the JOIN confirmation gets none from the website", async () => {
    const phone = "+18455550192";
    await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${`sent:seasonal-confirm:${phone}`}, to_jsonb('x'::text), now())`);
    expect((await signUpWithCode(form({ phone: "845-555-0192", marketing: "on" }), h.texts)).ok).toBe(true);
    expect(confirmations(phone)).toBe(0);
  });

  it("a first-time website sign-up still gets it, and JOIN later sees it", async () => {
    const phone = "+18455550193";
    await signUpWithCode(form({ phone: "845-555-0193", marketing: "on" }), h.texts);
    expect(confirmations(phone)).toBe(1);
    const { gotSeasonalJoinConfirm } = await import("@/lib/seasonal-confirm");
    expect(await gotSeasonalJoinConfirm(phone)).toBe(true);
  });
});
