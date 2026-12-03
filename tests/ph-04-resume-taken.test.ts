import { beforeEach, describe, expect, it, vi } from "vitest";

/* PH-04 (Dec 2, 2026): welcome back, other old items taken meanwhile. Admin "resumeTakenMeanwhile", default "skip". */
const h = vi.hoisted(() => ({ session: { callSid: "CAph04", fromNumber: "+18455550404", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" } }));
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAph04", ...body }, callSid: "CAph04", from: "+18455550404" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]);
const mode = (m: string) => saveSetting("resumeTakenMeanwhile" as never, m as never);
const lines = (n: number) => [
  { p: 1, name: "Castle Combo", qty: 1, d: "2027-01-12", holdId: null, state: "added" },
  ...[{ p: 2, name: "Garbage maze" }, { p: 3, name: "Paddle boat" }, { p: 4, name: "Water slide" }].slice(0, n).map((x) => ({ ...x, qty: 1, d: "2027-01-12", holdId: null, state: "taken" })),
];

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  (globalThis as { __ov?: object }).__ov = {};
  await mode("skip");
});

describe("PH-04: welcome back, items taken meanwhile", () => {
  it("default skip: nothing said, the key goes where it leads", async () => {
    h.session.data = { resumeLines: lines(2) };
    const r = await call("resume-added-choice", { Digits: "1" });
    expect(said(r)).toEqual([]);
    expect(redirect(r)).toBe("cats");
  });
  it("name: just_booked for each, then where the key leads; nothing twice", async () => {
    await mode("name");
    h.session.data = { resumeLines: lines(2) };
    const r = await call("resume-added-choice", { Digits: "0" });
    expect(said(r)).toEqual(["Oh no, someone just grabbed the last Garbage maze for that date.", "Oh no, someone just grabbed the last Paddle boat for that date."]);
    expect(redirect(r)).toBe("cart");
    expect((h.session.data.resumeLines as { state: string }[]).map((l) => l.state)).toEqual(["added", "done", "done"]);
    expect(said(await call("resume-added-choice", { Digits: "0" }))).toEqual([]);
  });
  it("one_line: silent while its line waits; once approved, one line names all", async () => {
    await mode("one_line");
    h.session.data = { resumeLines: lines(3) };
    expect(said(await call("resume-added-choice", { Digits: "2" }))).toEqual([]);
    (globalThis as { __ov?: object }).__ov = { resume_taken_all: { text: "Sorry, {items} are not available on your date.", approvedAt: new Date() } };
    h.session.data = { resumeLines: lines(3) };
    const r = await call("resume-added-choice", { Digits: "2" });
    expect(said(r)).toEqual(["Sorry, the Garbage maze, the Paddle boat, and the Water slide are not available on your date."]);
    expect(redirect(r)).toBe("date?a=1");
    h.session.data = { resumeLines: lines(2) };
    expect(said(await call("resume-added-choice", { Digits: "2" }))).toEqual(["Sorry, the Garbage maze and the Paddle boat are not available on your date."]);
  });
  it("offer: the item taken menu for the first one", async () => {
    await mode("offer");
    h.session.data = { resumeLines: lines(2) };
    expect(redirect(await call("resume-added-choice", { Digits: "1" }))).toBe("booked?p=2&d=2027-01-12");
  });
});
