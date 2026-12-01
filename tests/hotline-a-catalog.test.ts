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

describe("item 53: 'start pressing keys now' means any key starts typing the email", () => {
  it("2 (a letter key) starts typing and is kept as the first typed key", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-key", { Digits: "2" }, "part=local"))).toBe("catalog-type?part=local");
    expect(redirect(await call("catalog-typed", { Digits: "#" }, "part=local"))).toBe("catalog-got?part=local");
    expect(h.session.data.catLocal).toBe("a");
  });
  it("9 still switches to typing without being a letter; star and pound keep their jobs", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-key", { Digits: "9" }, "part=local"))).toBe("catalog-type?part=local");
    expect(h.session.data.catKeys).toBe("");
    expect(redirect(await call("catalog-key", { Digits: "*" }, "part=domain"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-key", { Digits: "#" }, "part=local"))).toBe("catalog-got?part=local");
  });
  it("the lines that promise it", () => {
    expect(PROMPTS.catalog_email_local.text).toContain("start pressing keys on your keypad now");
  });
});
