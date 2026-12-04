import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9B item 12 (Abraham, Dec 2, 2026): what callers hear while staff are rung: ringing (default, today),
   music, or ringing for N seconds then music. Editable on the Music page (and All settings). */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  session: { callSid: "CAwait", fromNumber: "+18455550616", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAwait" ? h.session : null),
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, erevCandleLighting: () => null }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: Object.assign((sid: string) => ({ update: async (body: Record<string, unknown>) => (h.updated.push({ sid, body }), {}) }), {
      create: async (p: { to: string; url: string; statusCallback: string }) => (h.created.push(p), { sid: `CAstaff${h.created.length}` }),
    }),
  }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAwait") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550616" });

beforeAll(async () => {
  await saveSetting("staffWaitP29" as never, false as never); // the staff waits before P29 (Dec 3, 2026); P29 has its own test
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  // the caller's call row (deep check 06:00 M42/M43: the ring rounds and the press-1 claim are saved on it)
  await db.insert(schema.callSessions).values({ callSid: "CAwait", fromNumber: "+18455550616" });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "1" as never);
});


const ringing = (xml: string) => xml.includes("/audio/ring-on-1s.wav") && !xml.includes("/api/music/");
const music = (xml: string) => /<Play>[^<]*\/api\/music\/music\/\d+\/\d+\.wav<\/Play>/.test(xml);

describe("9B item 12: waiting for staff", () => {
  it("default is today's behavior: the switch off, no ringing-first seconds; key 0 rings directly", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    expect(d.staffHoldMusicOn).toBe(true); // P29 (Abraham, Dec 3, 2026): on once its tests passed
    expect(String(d.timerStaffRingBeforeMusic)).toBe("0");
    await saveSetting("staffHoldMusicOn", false);
    const xml = await call("ring", {}, "k=0");
    expect(xml).not.toContain("<Enqueue");
    expect(xml).toContain("<Dial");
  });
  it("music: the queue plays the songs from the first second", async () => {
    await saveSetting("staffHoldMusicOn", true);
    await saveSetting("timerStaffRingBeforeMusic" as never, "0" as never);
    h.session.data = {};
    const xml = await call("ring", {}, "k=0");
    expect(xml).toMatch(/<Enqueue [^>]*waitUrl="[^"]*staff-hold\?k=0"/);
    expect(music(await call("staff-hold", { QueueTime: "0" }, "k=0"))).toBe(true);
  });
  it("ringing 30 seconds, then music: ringing before 30 seconds, the songs from 30 seconds", async () => {
    await saveSetting("timerStaffRingBeforeMusic" as never, "30" as never);
    expect(ringing(await call("staff-hold", { QueueTime: "0" }, "k=0"))).toBe(true);
    expect(ringing(await call("staff-hold", { QueueTime: "24" }, "k=0"))).toBe(true);
    expect(music(await call("staff-hold", { QueueTime: "30" }, "k=0"))).toBe(true);
    expect(music(await call("staff-hold", { QueueTime: "48" }, "k=0"))).toBe(true);
  });
  it("the safety limit still ends the wait while ringing first", async () => {
    await saveSetting("timerStaffRingBeforeMusic" as never, "300" as never);
    expect(await call("staff-hold", { QueueTime: "100000" }, "k=0")).toContain("<Leave/>");
  });
  it("the Music page saves the choice into the same two settings (Owner only, with history), and warns when no song plays", async () => {
    const { readFileSync } = await import("node:fs");
    const act = readFileSync("src/app/admin/(app)/phone/music/actions.ts", "utf8").split("export async function saveStaffWaitAction")[1];
    expect(act).toContain("requireOwner(");
    expect(act).toContain('saveSetting("staffHoldMusicOn"');
    expect(act).toContain('saveSetting("timerStaffRingBeforeMusic"');
    const page = readFileSync("src/app/admin/(app)/phone/music/page.tsx", "utf8");
    expect(page).toContain("data-staff-wait-no-song");
    expect(page).toContain('value="ring-then-music"');
  });
});
