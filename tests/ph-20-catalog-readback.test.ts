import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* PH-20 (Dec 2, 2026): the catalog email read-back keys match the words in every option. Default today. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcat", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  emails: [] as { to: string; subject: string; text: string }[],
  sms: [] as string[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, body: string) => (h.sms.push(body), { sent: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const OWNER = "+18457777585";
const call = (action: string, body: Record<string, string> = {}, query = "", from = OWNER) =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAcat", ...body }, callSid: "CAcat", from });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));

import { saveSetting } from "@/lib/settings";
import { readbackKeys } from "@/lib/menu-words";
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const ov = (o: object) => ((globalThis as { __ov?: object }).__ov = o);

beforeAll(() => { process.env.PUBLIC_BASE_URL = "https://hupup.example"; });
beforeEach(async () => {
  ov({});
  h.session.data = { catLocal: "yossi" };
  await set("catalogGotKeys", "today");
});

describe("PH-20: catalog email read-back keys", () => {
  it("today (default): pound continues, 1 starts over, 2 adds more, as the words say", async () => {
    expect(plain(await call("catalog-got", {}, "part=local"))).toContain("To continue, press pound. To start over, press 1. To add more, press 2.");
    expect(redirect(await call("catalog-got-choice", { Digits: "#" }, "part=local"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-got-choice", { Digits: "1" }, "part=local"))).toBe("catalog-part?part=local");
    expect(redirect(await call("catalog-got-choice", { Digits: "2" }, "part=local"))).toBe("catalog-part?part=local&add=1");
  });
  it("confirm ending: today's until both lines are approved; then 1 correct, 2 try again, 3 add more", async () => {
    await set("catalogGotKeys", "confirm_ending");
    expect(redirect(await call("catalog-got-choice", { Digits: "#" }, "part=local"))).toBe("catalog-ending");
    ov({ catalog_got_heard: { text: "We got {letters}.", approvedAt: new Date() }, catalog_add_more_3: { text: "To add more, press 3.", approvedAt: new Date() } });
    const x = plain(await call("catalog-got", {}, "part=local"));
    expect(x).toContain("If that is correct, press 1. To try again, press 2.");
    expect(x).toContain("To add more, press 3.");
    expect(x).not.toContain("press pound");
    expect(redirect(await call("catalog-got-choice", { Digits: "1" }, "part=local"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-got-choice", { Digits: "2" }, "part=local"))).toBe("catalog-part?part=local");
    expect(redirect(await call("catalog-got-choice", { Digits: "3" }, "part=local"))).toBe("catalog-part?part=local&add=1");
    expect(redirect(await call("catalog-got-choice", { Digits: "#" }, "part=local"))).toBe("catalog-got?part=local");
  });
  it("custom: the keys Abraham's words name", async () => {
    await set("catalogGotKeys", "custom");
    ov({ catalog_got: { text: "We got {letters}. If that is correct, press 1. To add more, press 2. To start over, press 3." } });
    expect(redirect(await call("catalog-got-choice", { Digits: "1" }, "part=local"))).toBe("catalog-ending");
    expect(redirect(await call("catalog-got-choice", { Digits: "2" }, "part=local"))).toBe("catalog-part?part=local&add=1");
    expect(redirect(await call("catalog-got-choice", { Digits: "3" }, "part=local"))).toBe("catalog-part?part=local");
  });
  it("words that do not name each job once: today's keys", () => {
    expect(readbackKeys("We got x. To continue, press pound. To start over, press 1. To add more, press 2.")).toEqual({ cont: "#", restart: "1", add: "2" });
    expect(readbackKeys("We got x. To continue, press 1. To start over, press 1.")).toBeNull();
    expect(readbackKeys("We got x. To add more, press 2.")).toBeNull();
  });
});
