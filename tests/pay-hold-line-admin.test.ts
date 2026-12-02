import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9B item 17 (Abraham, Dec 2, 2026): the hold line before the payment line (on or off, which recording), the
   longest the call to Sola waits for it (60) and the wait before calling Sola again (3 s), on the Sola PhonePay page. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { savePayHoldAction, undoPayHoldAction } from "@/app/admin/(app)/phone/phonepay/actions";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550635" });
const holdText = String((PROMPTS as Record<string, { text?: string }>).pay_hold_secure?.text ?? "").slice(0, 30);
const newTry = async (sid: string) => (await db.insert(schema.phonepayAttempts).values({ callSid: sid, amountCents: 15000, startedAt: new Date(), tryNumber: 1 } as never).returning())[0];
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("9B item 17: the hold line before the payment line", () => {
  it("defaults are today's: on, pay_hold_secure, 60 seconds, 3 seconds", () => {
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    expect([d.phonePayHoldLineOn, d.phonePayHoldLine, d.phonePayHoldMaxWait, d.phonePayRetryWaitSeconds]).toEqual([true, "pay_hold_secure", "60", "3"]);
    expect(holdText.length).toBeGreaterThan(5);
  });
  it("on: the first turn in the payment queue plays the hold line, and the call to Sola waits for it", async () => {
    await call("CAh1", "incoming");
    const a = await newTry("CAh1");
    const first = await call("CAh1", "music", { QueueTime: "0" }, { place: "pay", a: String(a.id) });
    expect(first).toContain(holdText);
    const wait = await call("CAleg1", "pay-leg-wait", {}, { a: String(a.id), n: "5" });
    expect(wait).toContain("<Pause");
    expect(await call("CAleg1", "pay-leg-wait", {}, { a: String(a.id), n: "60" })).toContain("<Queue");
  });
  it("the longest wait is from Admin: 20 seconds joins at 20", async () => {
    await saveSetting("phonePayHoldMaxWait", "20");
    await call("CAh2", "incoming");
    const a = await newTry("CAh2");
    await call("CAh2", "music", { QueueTime: "0" }, { place: "pay", a: String(a.id) });
    expect(await call("CAleg2", "pay-leg-wait", {}, { a: String(a.id), n: "19" })).toContain("<Pause");
    expect(await call("CAleg2", "pay-leg-wait", {}, { a: String(a.id), n: "20" })).toContain("<Queue");
    await saveSetting("phonePayHoldMaxWait", "60");
  });
  it("off: no hold line; Sola joins as soon as it is ready", async () => {
    await saveSetting("phonePayHoldLineOn", false);
    await call("CAh3", "incoming");
    const a = await newTry("CAh3");
    const first = await call("CAh3", "music", { QueueTime: "0" }, { place: "pay", a: String(a.id) });
    expect(first).not.toContain(holdText);
    const [row] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a.id));
    expect(row.holdDoneAt).toBeTruthy();
    expect(await call("CAleg3", "pay-leg-wait", {}, { a: String(a.id), n: "0" })).toContain("<Queue");
    await saveSetting("phonePayHoldLineOn", true);
  });
  it("another recording can be the hold line", async () => {
    await saveSetting("phonePayHoldLine", "no_choice");
    await call("CAh4", "incoming");
    const a = await newTry("CAh4");
    const first = await call("CAh4", "music", { QueueTime: "0" }, { place: "pay", a: String(a.id) });
    expect(first).not.toContain(holdText);
    expect(first).toMatch(/<Play>|<Say/);
    await saveSetting("phonePayHoldLine", "pay_hold_secure");
  });
  it("the retry wait is read from Admin at both second-call places", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src.match(/waitMs: process\.env\.VITEST \? 0 : payRetryWaitMs\(s\)/g)).toHaveLength(2);
    expect(src).not.toMatch(/waitMs: process\.env\.VITEST \? 0 : 3000/);
  });
  it("the Sola PhonePay page saves all four (Owner only), refuses wrong values before saving, and has Undo", async () => {
    await expect(savePayHoldAction(form({ holdLineOn: "on", holdLine: "nope", holdMaxWait: "60", retryWait: "3" }))).rejects.toThrow(/not a recording slot/);
    await expect(savePayHoldAction(form({ holdLineOn: "on", holdLine: "pay_hold_secure", holdMaxWait: "500", retryWait: "3" }))).rejects.toThrow(/10 to 120/);
    await expect(savePayHoldAction(form({ holdLineOn: "on", holdLine: "pay_hold_secure", holdMaxWait: "60", retryWait: "0" }))).rejects.toThrow(/1 to 15/);
    await expect(savePayHoldAction(form({ holdLine: "pay_hold_secure", holdMaxWait: "45", retryWait: "5" }))).rejects.toThrow(/Saved/);
    const s = await getSettings();
    expect([s.phonePayHoldLineOn, s.phonePayHoldLine, s.phonePayHoldMaxWait, s.phonePayRetryWaitSeconds]).toEqual([false, "pay_hold_secure", "45", "5"]);
    await expect(undoPayHoldAction()).rejects.toThrow(/Undone/);
    const u = await getSettings();
    expect([u.phonePayHoldLineOn, u.phonePayHoldMaxWait, u.phonePayRetryWaitSeconds]).toEqual([true, "60", "3"]);
    const src = readFileSync("src/app/admin/(app)/phone/phonepay/actions.ts", "utf8");
    for (const f of ["savePayHoldAction", "undoPayHoldAction"]) expect(src.split(`export async function ${f}`)[1].slice(0, 120)).toContain("requireOwner()");
  });
});
