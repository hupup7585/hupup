import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * P22 (Abraham, Dec 3, 2026, 9:49 PM ET, exact text): the catalog email keypad step has no "start pressing keys" words
 * (only 9 types there); after the email is read back the line is "If that is correct, press 1. To try again, press 2."
 * (computer voice until the recording is uploaded). Simulated calls: key 1, key 2 and a wrong key.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAp22", fromNumber: "+18455550122", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  emails: [] as { to: string; subject: string }[],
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
  sendSms: async () => ({ sent: true }),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
}));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS, rerecordFrom } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550122" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const APPROVED = "If that is correct, press 1. To try again, press 2.";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
});

describe("P22: the catalog email keypad step", () => {
  it("the email lines no longer say 'start pressing keys' (and are marked for a new recording)", () => {
    for (const k of ["catalog_email_local", "catalog_domain"] as const) {
      expect(PROMPTS[k].text).not.toMatch(/start pressing keys/i);
      expect(rerecordFrom(k)?.toISOString()).toBe("2026-12-04T02:49:00.000Z");
    }
  });
  it("only 9 starts typing; another key is the wrong-key line and the same question", async () => {
    h.session.data = { catLocal: "", catDomain: "" };
    expect(redirect(await call("catalog-key", { Digits: "9" }, "part=local"))).toBe("catalog-type?part=local");
    const other = await call("catalog-key", { Digits: "5" }, "part=local");
    expect(said(other)).toEqual([PROMPTS.not_valid.text]);
    expect(redirect(other)).toBe("catalog-part?part=local");
  });
  it("after the read-back the line is exactly the approved one, in the computer voice until recorded", async () => {
    expect(PROMPTS.confirm_ending.text).toBe(APPROVED);
    h.session.data = { catLocal: "dina", catDomain: "gmail.com" };
    const lines = said(await call("catalog-final"));
    const at = lines.findIndex((l) => l.startsWith("Your email address is"));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(lines[at + 1]).toBe(APPROVED);
    expect(lines.join(" ")).not.toMatch(/start pressing keys/i);
  });
  it("key 1 confirms (and goes on to save and send)", async () => {
    h.session.data = { catLocal: "dina", catDomain: "gmail.com" };
    expect(redirect(await call("catalog-final-choice", { Digits: "1" }))).toBe("catalog-save");
  });
  it("key 2 enters the email again from the start", async () => {
    h.session.data = { catLocal: "dina", catDomain: "gmail.com" };
    expect(redirect(await call("catalog-final-choice", { Digits: "2" }))).toBe("catalog-email");
  });
  it("a wrong key: the wrong-key line and the same read-back again, nothing sent", async () => {
    h.session.data = { catLocal: "dina", catDomain: "gmail.com" };
    const xml = await call("catalog-final-choice", { Digits: "7" });
    expect(said(xml)).toEqual([PROMPTS.not_valid.text]);
    expect(redirect(xml)).toBe("catalog-final");
    expect(h.emails).toHaveLength(0);
  });
});
