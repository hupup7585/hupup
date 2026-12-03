import { describe, expect, it, vi } from "vitest";

/*
 * Deep audit (Phone Line, Dec 2, 2026): the steps added today (quantity question, more categories, added extensions,
 * added attractions) never crash on missing or tampered values (an old link, a replayed request); each answers with a
 * normal step.
 */
const h = vi.hoisted(() => ({ session: { callSid: "CArob", fromNumber: "+18455550999", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CArob", ...body }, callSid: "CArob", from: "+18455550999" });

const CASES: [string, Record<string, string>, string][] = [
  ["qty-ask", {}, ""],
  ["qty-ask", {}, "p=abc&d=x&m=99"],
  ["qty-choice", { Digits: "5" }, "p=999999&d=2027-01-01&m=-3"],
  ["qty-choice", { Digits: "*" }, "p=999999&d=2027-01-01&m=3"],
  ["qty-choice", {}, "p=1&d=2027-01-01"],
  ["cats-more", {}, ""],
  ["cats-more-choice", { Digits: "1" }, ""],
  ["cats-more-choice", { Digits: "#" }, ""],
  ["ext", {}, ""],
  ["ext", {}, "n=abc"],
  ["attraction", {}, "m=l&t=c999999"],
  ["attraction", {}, "m=i&t=c"],
  ["attraction-choice", { Digits: "9" }, "m=l"],
];

describe("today's new phone steps with missing or bad values", () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  for (const [action, body, q] of CASES)
    it(`${action} ${JSON.stringify(body)} ${q}`, async () => {
      const xml = await call(action, body, q);
      expect(xml).toMatch(/^<\?xml/);
      expect(xml).toMatch(/<(Redirect|Gather|Hangup|Dial|Enqueue)/);
    });
});
