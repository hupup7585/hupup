import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 2026), catalog (key 8) items 53-58: whole simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAhotAcat", fromNumber: "+18455550133", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  emails: [] as { to: string; subject: string }[],
  texts: [] as { to: string; body: string }[],
  emailOk: true,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (to: string, body: string) => (h.texts.push({ to, body }), { sent: true }),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: h.emailOk }),
}));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550133" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.test";
});
afterEach(() => {
  h.emails = [];
  h.texts = [];
  h.emailOk = true;
});

describe("item 58: the no-pictures alert once an hour, never the same catalog twice, and a spoken result", () => {
  it("no catalog pictures: two key 8 text requests within the hour alert the Owner once", async () => {
    for (const sid of ["CAcat58a", "CAcat58b"]) {
      h.session.callSid = sid;
      h.session.data = { catPhone: "+18455550133" };
      expect(redirect(await call("tx-confirm", { Digits: "1" }, "p=cat"))).toBe("catalog-email?p=cat");
    }
    h.session.callSid = "CAhotAcat";
    expect(h.emails.filter((e) => e.subject === "Catalog failed to send")).toHaveLength(1);
  });
  it("the catalog email asked for twice on one call goes out once; the second time plays the same 'sent' ending", async () => {
    h.session.data = { catLocal: "dina", catDomain: "gmail.com" };
    await call("catalog-send");
    await call("catalog-send");
    expect(h.emails.filter((e) => e.to === "dina@gmail.com")).toHaveLength(1);
  });
  it("the receipt by email: the caller hears whether it went out; a failure tells the Owner to send it", async () => {
    const { db, schema } = await import("@/lib/db");
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-03-02", pickupDate: "2027-03-03", subtotalCents: 10000, totalCents: 10000, paidCents: 10000 }).returning();
    h.session.data = { catLocal: "rivky", catDomain: "gmail.com", emailFor: "receipt", payOrder: o.id };
    expect(said(await call("catalog-final-choice", { Digits: "1" }))).toEqual([PROMPTS.receipt_emailed.text]);
    h.emailOk = false;
    h.session.data = { catLocal: "rivky", catDomain: "gmail.com", emailFor: "receipt", payOrder: o.id };
    expect(said(await call("catalog-final-choice", { Digits: "1" }))).toEqual([PROMPTS.receipt_email_failed.text]);
    expect(h.emails.some((e) => /please send it by hand/.test(e.subject))).toBe(true);
    for (const k of ["receipt_emailed", "receipt_email_failed", "confirmation_texted", "confirmation_text_failed"] as const) expect(PROMPTS[k]).toMatchObject({ pending: true });
  });
});

describe("item 56: the failure lines say what really happens", () => {
  afterEach(() => void delete process.env.VERCEL_ENV);
  // Abraham, Dec 3, 2026, 10:39 PM ET: catalog_email_failed approved (1 try again, 2 main menu), on live and preview
  it("catalog email failed, live: Abraham's line with keys 1 and 2, never the went_wrong line", async () => {
    process.env.VERCEL_ENV = "production";
    h.emailOk = false;
    h.session.data = { catLocal: "john", catDomain: "gmail.com" };
    const xml = await call("catalog-send");
    expect(said(xml)).toEqual([]);
    expect(redirect(xml)).toBe("catalog-email-failed");
    expect(said(await call("catalog-email-failed"))).toEqual([PROMPTS.catalog_email_failed.text]);
    expect((PROMPTS.catalog_email_failed as { pending?: boolean }).pending).toBeUndefined();
  });
  it("catalog email failed, preview: the same", async () => {
    h.emailOk = false;
    h.session.data = { catLocal: "john", catDomain: "gmail.com" };
    expect(redirect(await call("catalog-send"))).toBe("catalog-email-failed");
  });
  it("payment link by email with no order on the call: never 'We could not send the text'; the Owner is emailed to call back", async () => {
    process.env.VERCEL_ENV = "production";
    h.session.data = { catLocal: "john", catDomain: "gmail.com", emailFor: "pay", payOrder: undefined };
    const xml = await call("catalog-final-choice", { Digits: "1" });
    expect(said(xml).join(" ")).not.toContain("We could not send the text");
    expect(redirect(xml)).toBe("promo-consent");
    expect(h.emails.some((e) => e.to === "owner@example.test" && /payment link could not be sent/.test(e.subject))).toBe(true);
    expect(PROMPTS.link_failed_email).toMatchObject({ pending: true, text: "We could not send the email, so someone from our team will call you back shortly to finish up." });
  });
});

describe("item 57: the typed phone number", () => {
  it("11 digits starting with 1 are taken; 0000000000 and numbers starting 0 or 1 are not", async () => {
    const { tenDigitNumber } = await import("@/lib/phone-promo");
    expect(tenDigitNumber("18455550199")).toBe("+18455550199");
    expect(tenDigitNumber("8455550199#")).toBe("+18455550199");
    expect(tenDigitNumber("0000000000")).toBeNull();
    expect(tenDigitNumber("1455550199")).toBeNull();
    expect(tenDigitNumber("8451550199")).toBeNull();
    expect(tenDigitNumber("845555019")).toBeNull();
  });
  it("a simulated call: '1 845 ...' is read back; three wrong numbers go one step back, never the same question forever", async () => {
    h.session.data = {};
    expect(redirect(await call("tx-heard", { Digits: "18455550199" }, "p=cat"))).toBe("tx-heard-again?p=cat");
    expect(h.session.data.catPhone).toBe("+18455550199");
    expect(redirect(await call("tx-heard", { Digits: "0000000000" }, "p=cat"))).toBe("tx-enter?p=cat&t=1");
    expect(redirect(await call("tx-heard", { Digits: "123" }, "p=cat&t=1"))).toBe("tx-enter?p=cat&t=2");
    expect(redirect(await call("tx-heard", { Digits: "123" }, "p=cat&t=2"))).toBe("tx-which?p=cat");
  });
});

describe("item 55: a spoken email keeps its dots and at symbol", () => {
  it("spokenLetters: 'john.smith@gmail.com' stays whole; spelled letters still lose speech periods", async () => {
    const { spokenLetters } = await import("@/lib/ivr/catalog-keys");
    expect(spokenLetters("john.smith@gmail.com")).toBe("john.smith@gmail.com");
    expect(spokenLetters("john at gmail dot com")).toBe("john@gmail.com");
    expect(spokenLetters("Y. O. S. S. I.")).toBe("yossi");
    expect(spokenLetters("j o h n dot s m i t h.")).toBe("john.smith");
  });
  it("the whole address said in one go: both parts saved, straight to the final check (read back with 'dot' and 'at')", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-said", { SpeechResult: "john.smith@gmail.com" }, "part=local"))).toBe("catalog-final");
    expect(h.session.data).toMatchObject({ catLocal: "john.smith", catDomain: "gmail.com" });
    expect(said(await call("catalog-final")).join(" ")).toContain("j o h n dot s m i t h at gmail dot com");
  });
  it("only the first part said: read back as before", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-said", { SpeechResult: "john.smith" }, "part=local"))).toBe("catalog-got?part=local");
    expect(h.session.data.catLocal).toBe("john.smith");
  });
});

describe("item 54: star, 9 and pound work while saying the email", () => {
  it("the listening step passes one key on (no pound swallowed)", async () => {
    const xml = await call("catalog-part", {}, "part=local");
    expect(xml).toMatch(/<Gather [^>]*input="speech dtmf"[^>]*numDigits="1"/);
  });
  it("star = one step back; 9 = type it; pound = read back what we have", async () => {
    h.session.data = { catLocal: "yossi", catDomain: "" };
    expect(redirect(await call("catalog-said", { Digits: "*" }, "part=domain"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-said", { Digits: "9" }, "part=local"))).toBe("catalog-type?part=local");
    expect(redirect(await call("catalog-said", { Digits: "#" }, "part=local"))).toBe("catalog-got?part=local");
    expect(h.session.data.catLocal).toBe("yossi");
  });
  it("speech to text: star and 9 end the recording and do their job; pound still finishes the spoken answer", async () => {
    expect(redirect(await call("catalog-stt-recorded", { Digits: "*", RecordingUrl: "https://x/r", RecordingDuration: "2" }, "part=domain"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-stt-recorded", { Digits: "9", RecordingUrl: "https://x/r", RecordingDuration: "2" }, "part=local"))).toBe("catalog-type?part=local");
    expect(redirect(await call("catalog-stt-recorded", { Digits: "#" }, "part=local"))).toMatch(/^catalog-said\?part=local&empty=1/);
  });
});

describe("P22 (Dec 3, 2026): no 'start pressing keys' words, so only 9 starts typing the email", () => {
  it("2 (a letter key) gets the wrong-key line and the same question", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-key", { Digits: "2" }, "part=local"))).toBe("catalog-part?part=local");
    expect(h.session.data.catKeys ?? "").toBe("");
  });
  it("9 still switches to typing without being a letter; star and pound keep their jobs", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-key", { Digits: "9" }, "part=local"))).toBe("catalog-type?part=local");
    expect(h.session.data.catKeys).toBe("");
    expect(redirect(await call("catalog-key", { Digits: "*" }, "part=domain"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-key", { Digits: "#" }, "part=local"))).toBe("catalog-got?part=local");
  });
  it("the lines no longer say it", () => {
    expect(PROMPTS.catalog_email_local.text).not.toContain("start pressing keys");
    expect(PROMPTS.catalog_domain.text).not.toContain("start pressing keys");
  });
});
