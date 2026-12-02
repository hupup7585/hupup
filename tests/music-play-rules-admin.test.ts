import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9B item 15 (Abraham, Dec 2, 2026): how the music plays per place: radio or from the start, the start song,
   quiet first, a limit then a line and the voicemail, and a line between songs. Every default is today's. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  session: { callSid: "CAplay", fromNumber: "+18455550616", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAplay" ? h.session : null),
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

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAplay") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550616" });

let A = 0;
let B = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  const rows = await db.insert(schema.musicTracks).values([{ name: "Song A", pieces: 2, pieceSeconds: 8, complete: true }, { name: "Song B", pieces: 2, pieceSeconds: 8, complete: true }]).returning({ id: schema.musicTracks.id });
  A = rows[0].id;
  B = rows[1].id;
  await saveSetting("musicStaffWait", `${A},${B}`);
  // the caller's call row (deep check 06:00 M42/M43: the ring rounds and the press-1 claim are saved on it)
  await db.insert(schema.callSessions).values({ callSid: "CAplay", fromNumber: "+18455550616" });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "1" as never);
});



import { getSettings } from "@/lib/settings";
import { parsePlaceRules, startOrder } from "@/lib/music-places";
import { savePlacesAction } from "@/app/admin/(app)/phone/music/actions";

const rules = (r: object) => saveSetting("musicPlaceRules", JSON.stringify(r));
const hold = (qt: number) => call("staff-hold", { QueueTime: String(qt) }, "k=0");
const played = (xml: string) => [...xml.matchAll(/\/api\/music\/music\/(\d+)\/(\d+)\.wav/g)].map((m) => `${m[1]}/${m[2]}`);

describe("9B item 15: how the music plays", () => {
  it("default (blank rules): the shared radio, nothing saved on the call", async () => {
    await saveSetting("musicPlaceRules", "");
    const xml = await hold(0);
    expect(played(xml)).toEqual([`${A}/0`]);
    expect(h.session.data.music).toBeUndefined();
  });
  it("quiet first: before N seconds a pause, then the music", async () => {
    await rules({ staff: { startAfter: 20 } });
    const quiet = await hold(5);
    expect(quiet).toContain("<Pause");
    expect(played(quiet)).toEqual([]);
    expect(played(await hold(20))).toHaveLength(1);
  });
  it("from the start, start song B: this caller hears B 0, B 1, A 0, A 1, B 0 in turn", async () => {
    h.session.data = {};
    await rules({ staff: { style: "start", startSong: B } });
    const out: string[] = [];
    for (let i = 0; i < 5; i++) out.push(...played(await hold(i * 8)));
    expect(out).toEqual([`${B}/0`, `${B}/1`, `${A}/0`, `${A}/1`, `${B}/0`]);
    // a new wait (the queue seconds start again) starts at the start song again
    expect(played(await hold(0))).toEqual([`${B}/0`]);
  });
  it("a line between songs at most every N minutes, only where a song starts", async () => {
    h.session.data = {};
    await rules({ staff: { style: "start", betweenLine: "no_choice", betweenEvery: 1 } });
    const xs: string[] = [];
    for (let i = 0; i < 12; i++) xs.push(await hold(i * 8));
    const withLine = xs.map((x, i) => (x.includes("<Play>") && /no_choice|Sorry|did not/i.test(x) && played(x)[0]?.endsWith("/0") ? i : -1)).filter((i) => i >= 0);
    expect(xs.slice(0, 8).every((x) => played(x).length === 1)).toBe(true);
    expect(withLine.length).toBeGreaterThanOrEqual(1);
    expect(withLine.every((i) => i * 8 >= 60)).toBe(true);
    expect(withLine).toHaveLength(1); // once in the minutes after (every 1 minute, songs of 16 seconds: next one at 120 s+)
  });
  it("staff: after N minutes of music, the line, then the queue exit (the line's voicemail)", async () => {
    await rules({ staff: { stopAfter: 1, stopLine: "no_choice" } });
    const x = await hold(60);
    expect(x).toContain("<Leave/>");
    expect(played(x)).toEqual([]);
    expect(await hold(59)).not.toContain("<Leave/>");
    const exit = await call("staff-queue-exit", { QueueResult: "leave" }, "k=0");
    expect(exit).toContain("voicemail");
  });
  it("the payment line never gets a stop of its own (it has its own fixed limit)", () => {
    expect(parsePlaceRules(JSON.stringify({ pay: { stopAfter: 2 }, staff: { stopAfter: 2 } }))).toEqual({ pay: {}, staff: { stopAfter: 2 } });
  });
  it("shuffle with from the start: the start song first, the same order for the same call, every song once a round", () => {
    const t = [1, 2, 3, 4, 5].map((id) => ({ id }));
    const a = startOrder(t, 3, true, "CAx");
    expect(a[0].id).toBe(3);
    expect(startOrder(t, 3, true, "CAx")).toEqual(a);
    expect([...a].map((x) => x.id).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(startOrder(t, 3, false, "CAx").map((x) => x.id)).toEqual([3, 4, 5, 1, 2]);
  });
  it("the Music page saves the play rules and refuses a wrong slot or number before saving anything", async () => {
    await saveSetting("musicPlaceRules", "");
    const fd = new FormData();
    fd.append("staff", String(A));
    fd.set("staff-style", "start");
    fd.set("staff-start", String(B));
    fd.set("staff-after", "10");
    fd.set("staff-stop", "5");
    fd.set("staff-stopline", "no_choice");
    fd.set("staff-between", "none");
    fd.set("staff-every", "2");
    fd.set("pay-style", "radio");
    await expect(savePlacesAction(fd)).rejects.toThrow(/REDIRECT .*Saved/);
    expect(parsePlaceRules((await getSettings()).musicPlaceRules)).toEqual({ staff: { style: "start", startSong: B, startAfter: 10, stopAfter: 5, stopLine: "no_choice" } });
    const bad = new FormData();
    bad.append("staff", String(B));
    bad.set("staff-between", "not_a_slot");
    bad.set("staff-every", "2");
    await expect(savePlacesAction(bad)).rejects.toThrow(/not a recording slot/);
    expect((await getSettings()).musicStaffWait).toBe(String(A));
    const badN = new FormData();
    badN.set("staff-stop", "999");
    await expect(savePlacesAction(badN)).rejects.toThrow(/Stop after/);
  });
});
