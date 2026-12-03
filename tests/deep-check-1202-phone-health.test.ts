import { beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, items 26, 27, 28 and 31 (Phone line health on System status). Every check is OFF by default
   (today: nothing runs, nothing changes for callers); each works fully once switched on. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const alertOwner = vi.fn(async () => undefined);
vi.mock("@/lib/ops-alerts", () => ({ alertOwner }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, getSettings, saveSetting } from "@/lib/settings";
import { callsNowTile, emailProblemSummary, noteStep, poolerTile, readLog, runTtsHealthCheck, ttsFallbackVoice, ttsHealthTile, twilioFallbackTile } from "@/lib/phone-health";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
const env = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_PHONE_NUMBER: "+18457777585" };
const answer = (fb: string | null) => (async () => new Response(JSON.stringify({ incoming_phone_numbers: [{ voice_fallback_url: fb }] }), { status: 200 })) as unknown as typeof fetch;
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);

describe("defaults are today's behavior", () => {
  it("every switch starts off", () => {
    expect(D.twilioFallbackCheck).toBe(false);
    expect(D.ttsHealthCheck).toBe(false);
    expect(D.ttsFallbackVoice).toBe("none");
    expect(D.slowStepAlertSeconds).toBe("0");
    expect(D.ivrErrorLog).toBe(false);
    expect(D.ivrLogKeepDays).toBe("30");
  });
  it("off: no Twilio read, no Google check, nothing kept", async () => {
    const f = vi.fn(answer(""));
    expect((await twilioFallbackTile({ fetcher: f, env })).state).toBe("off");
    expect(f).not.toHaveBeenCalled();
    const synth = vi.fn(async () => undefined);
    expect(await runTtsHealthCheck({ synth })).toBe("off");
    expect(synth).not.toHaveBeenCalled();
    expect(await noteStep({ callSid: "CA1", action: "menu", ms: 20_000, error: "boom" })).toBe(false);
    expect(readLog((await getSettings()) as Record<string, unknown>)).toEqual([]);
    expect(ttsFallbackVoice({})).toBeNull();
  });
});

describe("item 26: Twilio fallback check (read only)", () => {
  beforeEach(async () => set("twilioFallbackCheck", true));
  it("red when the number has no fallback address, green when it has one", async () => {
    expect((await twilioFallbackTile({ fetcher: answer(""), env })).state).toBe("red");
    expect((await twilioFallbackTile({ fetcher: answer("https://handler.twilio.com/x"), env })).state).toBe("green");
  });
  it("only reads (a GET of the number), unknown without the account", async () => {
    const f = vi.fn(answer("x"));
    await twilioFallbackTile({ fetcher: f, env });
    const [u, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(u).toContain("IncomingPhoneNumbers.json?PhoneNumber=%2B18457777585");
    expect(init.method ?? "GET").toBe("GET");
    expect((await twilioFallbackTile({ fetcher: f, env: {} })).state).toBe("unknown");
  });
});

describe("item 27: Google voice check and fallback voice", () => {
  it("on: the check runs in business hours, stores the result, and the tile shows it", async () => {
    await set("ttsHealthCheck", true);
    expect(await runTtsHealthCheck({ synth: async () => undefined, now: new Date("2026-12-03T08:00:00Z") })).toBe("skipped"); // 3 AM
    expect(await runTtsHealthCheck({ synth: async () => undefined, now: new Date("2026-12-03T17:00:00Z") })).toBe("ok");
    expect((await ttsHealthTile()).state).toBe("green");
    expect(await runTtsHealthCheck({ synth: async () => { throw new Error("quota"); }, now: new Date("2026-12-03T18:00:00Z") })).toBe("failed");
    const t = await ttsHealthTile();
    expect(t.state).toBe("red");
    expect(t.detail).toContain("quota");
  });
  it("fallback voice: only a Twilio voice name is used", () => {
    expect(ttsFallbackVoice({ ttsFallbackVoice: "Polly.Matthew" })).toBe("Polly.Matthew");
    expect(ttsFallbackVoice({ ttsFallbackVoice: "none" })).toBeNull();
    expect(ttsFallbackVoice({ ttsFallbackVoice: "<bad>" })).toBeNull();
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("ttsFallbackVoice((await getSettings())");
  });
});

describe("item 28: slow or failed phone steps", () => {
  it("slow steps over the Admin seconds and caught errors are kept; the daily email lists them", async () => {
    await set("slowStepAlertSeconds", "3");
    expect(await noteStep({ callSid: "CA1", action: "menu", ms: 1000 })).toBe(false);
    expect(await noteStep({ callSid: "CA1", action: "cart", ms: 4000 })).toBe(true);
    expect(await noteStep({ callSid: "CA1", action: "pay", ms: 100, error: "db down" })).toBe(false); // error list off
    await set("ivrErrorLog", true);
    expect(await noteStep({ callSid: "CA1", action: "pay", ms: 100, error: "db down" })).toBe(true);
    const rows = readLog((await getSettings()) as Record<string, unknown>);
    expect(rows.map((r) => r.action)).toEqual(["cart", "pay"]);
    expect(await emailProblemSummary()).toBe(2);
    expect(alertOwner).toHaveBeenCalledWith("Phone problems in the last day", expect.stringContaining("db down"));
  });
  it("old rows drop after the Admin days; at most 200 kept", async () => {
    await set("ivrLogKeepDays", "1");
    await noteStep({ callSid: "CA2", action: "menu", ms: 9000 }, new Date(Date.now() + 3 * 86_400_000));
    expect(readLog((await getSettings()) as Record<string, unknown>).map((r) => r.callSid)).toEqual(["CA2"]);
    for (let i = 0; i < 205; i++) await noteStep({ callSid: `C${i}`, action: "menu", ms: 9000 }, new Date(Date.now() + 3 * 86_400_000));
    expect(readLog((await getSettings()) as Record<string, unknown>).length).toBe(200);
  });
  it("every phone step is timed in handleVoice; the email runs daily", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("m.noteStep({ callSid: raw.callSid, action: raw.action");
    expect(readFileSync("src/app/api/cron/release-holds/route.ts", "utf8")).toContain("emailProblemSummary()");
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain("runTtsHealthCheck()");
  });
});

describe("item 31: calls right now and the pooled database address", () => {
  it("counts calls in progress started in the last 15 minutes", async () => {
    const now = new Date();
    await db.insert(schema.callSessions).values([
      { callSid: "CAx", status: "in_progress", startedAt: new Date(now.getTime() - 60_000) },
      { callSid: "CAy", status: "in_progress", startedAt: new Date(now.getTime() - 3_600_000) },
      { callSid: "CAz", status: "completed", startedAt: now },
    ] as never);
    const t = await callsNowTile(now);
    expect(t.detail).toMatch(/^1 call on the line/);
  });
  it("pooler: green with -pooler, red without", () => {
    expect(poolerTile({ DATABASE_URL: "postgres://u:p@ep-x-pooler.us-east-2.aws.neon.tech/db" }).state).toBe("green");
    expect(poolerTile({ DATABASE_URL: "postgres://u:p@ep-x.us-east-2.aws.neon.tech/db" }).state).toBe("red");
    expect(poolerTile({}).state).toBe("unknown");
  });
  it("System status shows the section", () => {
    const page = readFileSync("src/app/admin/(app)/status/page.tsx", "utf8");
    expect(page).toContain("Phone Line Health");
    expect(page).toContain("phoneHealthTiles()");
  });
});
