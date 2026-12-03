import { afterEach, describe, expect, it, vi } from "vitest";

/* Decided item W18 (Dec 2, 2026): Abraham's decision stays the default (a website sign-up needs no YES). The YES way is
   an Admin choice that runs only with both of its lines approved; a YES within 24 hours finishes the sign-up once. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.160", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string; event?: string }) => (h.texts.push({ to: m.to, body: m.body, event: m.event }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { signUpForTexts, finishSignUpAfterYes } from "@/app/text-alerts/actions";
import { checkYesAsk, takeSignupYes, yesModeOn, yesWords } from "@/lib/signup-yes";

const ASK = "Hup Up Attractions: Reply YES to confirm your sign-up for our text offers. Reply STOP to cancel.";
const LINE = "Almost done: please reply YES to our text.";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const live = () => Object.assign(process.env, { VERCEL_ENV: "production", TWILIO_MESSAGING_SERVICE_SID: "MG-test", PUBLIC_BASE_URL: "https://hupup.example", AUTH_SECRET: "test-secret-for-w18-0123456789abc" });
const consents = (p: string) => db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, p));

describe("W18: the YES way", () => {
  it("off by default; needs the choice and both approved lines; the ask text's check", () => {
    expect(yesModeOn({})).toBe(false);
    expect(yesModeOn({ signupCodeMode: "yes" })).toBe(false);
    expect(yesModeOn({ signupCodeMode: "yes", signupYesAskText: ASK })).toBe(false);
    expect(yesModeOn({ signupCodeMode: "yes", signupYesAskText: ASK, signupYesPageLine: LINE })).toBe(true);
    expect(yesWords({ signupYesAskText: ASK, signupYesPageLine: LINE })).toEqual({ ask: ASK, pageLine: LINE });
    expect(checkYesAsk(ASK)).toBeNull();
    expect(checkYesAsk("Reply YES. Reply STOP.")).toMatch(/business name/);
    expect(checkYesAsk("Hup Up Attractions: reply STOP to cancel")).toMatch(/YES/);
  });
  it("on: the sign-up waits; a YES finishes it once, recorded as proven by the YES reply", async () => {
    live();
    await saveSetting("signupCodeMode" as never, "yes" as never);
    await saveSetting("signupYesAskText" as never, ASK as never);
    await saveSetting("signupYesPageLine" as never, LINE as never);
    const r = await signUpForTexts({}, form({ phone: "845-555-3601", marketing: "on" }));
    expect(r).toMatchObject({ yesAsked: true, message: LINE });
    expect(h.texts.at(-1)).toMatchObject({ to: "+18455553601", body: ASK, event: "signup_yes_ask" });
    expect(await consents("+18455553601")).toHaveLength(0);
    expect(await takeSignupYes("+18455553609")).toBe(false); // another number
    expect(await takeSignupYes("+18455553601")).toBe(true);
    const rows = await consents("+18455553601");
    expect(rows.some((c) => c.scope === "marketing" && c.action === "opt_in" && String(c.response).includes("verified by YES reply"))).toBe(true);
    expect(await takeSignupYes("+18455553601")).toBe(false); // once only
  });
  it("a late YES (after 24 hours) does nothing; a forged token is refused", async () => {
    live();
    await signUpForTexts({}, form({ phone: "845-555-3602", marketing: "on" }));
    expect(await takeSignupYes("+18455553602", new Date(Date.now() + 25 * 3600 * 1000))).toBe(false);
    expect(await finishSignUpAfterYes("+18455553602", 1, "forged")).toBe(false);
    expect(await consents("+18455553602")).toHaveLength(0);
    await saveSetting("signupCodeMode" as never, "today" as never);
  });
});
