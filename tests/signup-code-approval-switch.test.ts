import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * The sign-up code check waits for Abraham's OK on its words (Hark, Dec 2, 2026: new customer wording goes live only
 * after his yes). Until SIGNUP_CODE_WORDS_APPROVED is true the live site keeps today's one-step sign-up: no code text, the
 * consent saved as "checked", today's done lines, and no promotion held back for a missing code. The preview runs the
 * code check so he can review it.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.120", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpForTexts } from "@/app/text-alerts/actions";
import { SIGNUP_CODE_WORDS_APPROVED } from "@/lib/signup-code-copy";
import { signupCodeActive, unprovenWebPromo } from "@/lib/signup-code";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("the code check's approval switch", () => {
  it("not approved yet: off on the live site, on for the preview and tests", () => {
    expect(SIGNUP_CODE_WORDS_APPROVED).toBe(false);
    expect(signupCodeActive({ VERCEL_ENV: "production" })).toBe(false);
    expect(signupCodeActive({ VERCEL_ENV: "preview" })).toBe(true);
    expect(signupCodeActive({})).toBe(true);
  });

  it("live site, not approved: today's one-step sign-up (no code text, consent 'checked', signed up at once)", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.TWILIO_MESSAGING_SERVICE_SID = "MG-test"; // sign-ups are active on the live site
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "845-555-2801", marketing: "on" }));
    expect(r).toMatchObject({ ok: true, promo: true, verified: false });
    expect(r.codeSent).toBeUndefined();
    expect(h.texts.some((t) => /Your code is/.test(t.body))).toBe(false);
    const [c] = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455552801"));
    expect(c.response).toBe("checked");
    // no promotion is held back for a missing code while the check is off
    expect(await unprovenWebPromo("+18455552801")).toBe(true); // the record itself is unproven ...
    // ... but only counts once the check runs (WB-54: or when the Owner chose exclude; default leave)
    expect(readFileSync("src/lib/sms.ts", "utf8")).toContain('unprovenBlocksPromo(to, input.exec)) return "no_marketing_consent"');
    expect(await (await import("@/lib/unproven-signups")).unprovenBlocksPromo("+18455552801")).toBe(false);
  });

  it("live site, not approved: a number already on the list gets Abraham's D18 line as today (no second record or text)", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.TWILIO_MESSAGING_SERVICE_SID = "MG-test";
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    await signUpForTexts({}, form({ phone: "845-555-2802", marketing: "on" }));
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "845-555-2802", marketing: "on" }));
    expect(r).toMatchObject({ ok: true, alreadyPromo: true });
    expect(h.texts).toEqual([]);
    expect(await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455552802"))).toHaveLength(1);
  });

  it("the pages show today's done lines without the code, Abraham's line only after it", () => {
    expect(readFileSync("src/app/text-alerts/SignUpForm.tsx", "utf8")).toContain("if (state.promo && state.verified) {");
    expect(readFileSync("src/components/site/StayInformed.tsx", "utf8")).toContain(") : s.verified ? (");
  });
});
