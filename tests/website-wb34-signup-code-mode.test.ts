import { afterEach, describe, expect, it, vi } from "vitest";

/* WB-34 (deep check website, Dec 2, 2026): the text sign-up code box chosen in Admin. Default today = as before (open
   sign-up on the live site, code check on preview); draft and own run the code check on the live site; off hides the
   homepage sign-up box on the live site. The limits (5 wrong tries, expiry, per-number hour limit, honeypot, consent only
   after the code) are the existing check's, tested here through the switch. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.134", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpForTexts, verifySignUpCode } from "@/app/text-alerts/actions";
import { saveSetting } from "@/lib/settings";
import { DRAFT_CODE_WORDS, checkOwnCodeWords, codeCheckOn, codeWordsFor, effectiveCodeMode, fillPhone, parseOwnCodeWords, stayBoxHidden } from "@/lib/signup-code-mode";

const LIVE = { VERCEL_ENV: "production" };
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const live = () => {
  process.env.VERCEL_ENV = "production";
  process.env.TWILIO_MESSAGING_SERVICE_SID = "MG-test";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret-for-wb34-0123456789";
};
const consent = async (phone: string) => db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, phone));

describe("WB-34: the choice", () => {
  it("default today: live open sign-up, preview code check, box shown", () => {
    expect(codeCheckOn({}, LIVE, false)).toBe(false);
    expect(codeCheckOn({}, { VERCEL_ENV: "preview" }, false)).toBe(true);
    expect(codeCheckOn({}, LIVE, true)).toBe(true); // once approved in code, as before
    expect(stayBoxHidden({}, LIVE)).toBe(false);
    expect(codeWordsFor({})).toEqual(DRAFT_CODE_WORDS);
  });
  it("draft and own turn the check on for the live site; own with no words counts as today", () => {
    expect(codeCheckOn({ signupCodeMode: "draft" }, LIVE, false)).toBe(true);
    expect(codeCheckOn({ signupCodeMode: "own" }, LIVE, false)).toBe(false);
    expect(effectiveCodeMode({ signupCodeMode: "own" })).toBe("today");
    expect(codeCheckOn({ signupCodeMode: "own", signupCodeOwnWords: "button: Send" }, LIVE, false)).toBe(true);
  });
  it("own words go over the draft words; the Admin check keeps names and {phone}", () => {
    const w = codeWordsFor({ signupCodeMode: "own", signupCodeOwnWords: "button: Send\nsentLine: Code sent to {phone}." });
    expect(w.button).toBe("Send");
    expect(fillPhone(w.sentLine, "(845) 555-0100")).toBe("Code sent to (845) 555-0100.");
    expect(w.label).toBe(DRAFT_CODE_WORDS.label);
    expect(parseOwnCodeWords("nope: x")).toEqual({});
    expect(checkOwnCodeWords("")).toBeNull();
    expect(checkOwnCodeWords("button: Send")).toBeNull();
    expect(checkOwnCodeWords("nope: x")).toMatch(/one "name: words" per line/);
    expect(checkOwnCodeWords("sentLine: Code sent.")).toMatch(/\{phone\}/);
  });
  it("off hides the homepage box on the live site only", () => {
    expect(stayBoxHidden({ signupCodeMode: "off" }, LIVE)).toBe(true);
    expect(stayBoxHidden({ signupCodeMode: "off" }, { VERCEL_ENV: "preview" })).toBe(false);
  });
});

describe("WB-34: on the live site", () => {
  it("today: one-step sign-up, no code text", async () => {
    live();
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "845-555-3401", marketing: "on" }));
    expect(r).toMatchObject({ ok: true });
    expect(h.texts.some((t) => /Your code is/.test(t.body))).toBe(false);
  });
  it("draft: a code is texted; nothing saved until the right code; wrong 5 times ends it; honeypot saves nothing", async () => {
    await saveSetting("signupCodeMode" as never, "draft" as never);
    live();
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "845-555-3402", marketing: "on" }));
    expect(r).toMatchObject({ codeSent: true });
    expect(await consent("+18455553402")).toHaveLength(0);
    const code = /Your code is (\d{6})/.exec(h.texts.at(-1)!.body)![1];
    expect(await verifySignUpCode({}, form({ phone: "8455553402", code, company: "bot" }))).toMatchObject({ phone: "" });
    expect(await consent("+18455553402")).toHaveLength(0);
    const wrong = code === "000000" ? "111111" : "000000";
    let last = {} as Awaited<ReturnType<typeof verifySignUpCode>>;
    for (let i = 0; i < 5; i++) last = await verifySignUpCode({}, form({ phone: "8455553402", code: wrong }));
    expect(last.error).toBe(DRAFT_CODE_WORDS.tooManyTries);
    expect(await verifySignUpCode({}, form({ phone: "8455553402", code }))).toMatchObject({ codeSent: false }); // the ended code no longer works
    expect(await consent("+18455553402")).toHaveLength(0);
  });
  it("draft: the right code saves the consent as verified", async () => {
    await saveSetting("signupCodeMode" as never, "draft" as never);
    live();
    h.texts.length = 0;
    await signUpForTexts({}, form({ phone: "845-555-3403", marketing: "on" }));
    const code = /Your code is (\d{6})/.exec(h.texts.at(-1)!.body)![1];
    expect(await verifySignUpCode({}, form({ phone: "8455553403", code }))).toMatchObject({ ok: true });
    const rows = await consent("+18455553403");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((c) => String(c.response).includes("verified by code"))).toBe(true);
  });
  it("own: the error lines use the own words", async () => {
    await saveSetting("signupCodeMode" as never, "own" as never);
    await saveSetting("signupCodeOwnWords" as never, "wrong: Not right, try again." as never);
    live();
    h.texts.length = 0;
    await signUpForTexts({}, form({ phone: "845-555-3404", marketing: "on" }));
    const code = /Your code is (\d{6})/.exec(h.texts.at(-1)!.body)![1];
    const r = await verifySignUpCode({}, form({ phone: "8455553404", code: code === "000000" ? "111111" : "000000" }));
    expect(r.error).toBe("Not right, try again.");
  });
  it("a number gets at most 3 codes an hour", async () => {
    await saveSetting("signupCodeMode" as never, "draft" as never);
    live();
    for (let i = 0; i < 3; i++) expect(await signUpForTexts({}, form({ phone: "845-555-3405", marketing: "on" }))).toMatchObject({ codeSent: true });
    expect((await signUpForTexts({}, form({ phone: "845-555-3405", marketing: "on" }))).error).toBe(DRAFT_CODE_WORDS.tooManyCodes);
  });
});
