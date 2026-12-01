import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 17: a number that replied STOP asks for the catalog by text (key 8). It hears the approved
   opt-out line (consent_stopped) and goes to the email steps; never "we cannot send it by text just yet", and Abraham
   gets no false "catalog failed to send" alert. Simulated call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcatstop", fromNumber: "+18455550177", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sent: [] as { to: string; body: string }[],
  alerts: [] as string[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (_t: string, b: string) => (h.alerts.push(b), { sent: true }),
  sendEmail: async (_t: string, s: string) => (h.alerts.push(s), { sent: true }),
}));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push(p), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const FROM = "+18455550177";
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAcatstop", ...body }, callSid: "CAcatstop", from: FROM });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const env = { ...process.env };
const KEYS = ["VERCEL_ENV", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_MESSAGING_SERVICE_SID", "TWILIO_PHONE_NUMBER", "ADMIN_EMAIL"];

beforeAll(async () => {
  Object.assign(process.env, {
    PUBLIC_BASE_URL: "https://hupup.example",
    VERCEL_ENV: "production",
    TWILIO_ACCOUNT_SID: "ACtest",
    TWILIO_AUTH_TOKEN: "test",
    TWILIO_MESSAGING_SERVICE_SID: "MGtest",
    TWILIO_PHONE_NUMBER: "+18454157585",
    ADMIN_EMAIL: "owner@example.test",
  });
  await db.insert(schema.customers).values({ name: "Stopped Caller", phone: FROM, smsOptOut: true });
});
afterAll(() => {
  for (const k of KEYS) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
});

describe("Hotline A item 17: key 8 catalog by text to a number that replied STOP", () => {
  it("the opt-out line, then the email steps; no 'just yet' line, nothing sent, no false alert", async () => {
    const xml = await call("tx-which-choice", { Digits: "1" }, "p=cat");
    expect(said(xml)).toEqual([PROMPTS.consent_stopped.text]);
    expect(said(xml).join(" ")).not.toContain("just yet");
    expect(redirect(xml)).toBe("catalog-email?p=cat");
    expect(h.sent).toHaveLength(0);
    expect(h.alerts).toHaveLength(0);
  });
});
