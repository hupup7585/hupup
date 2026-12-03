import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 21 (Abraham, Dec 2, 2026): ring lines in Phone settings: on/off, extension number, what an empty
   list does, which number staff phones show, up to 20 numbers and 10 rounds, Undo, and added extensions (Needs Claude
   to Connect). Every default is today's. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  session: { callSid: "CAlines", fromNumber: "+18455550616", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
  getSession: async (sid: string) => (sid === "CAlines" ? h.session : null),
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

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAlines") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550616" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  // the caller's call row (deep check 06:00 M42/M43: the ring rounds and the press-1 claim are saved on it)
  await db.insert(schema.callSessions).values({ callSid: "CAlines", fromNumber: "+18455550616" });
  await saveSetting("staffHoldMusicOn", false);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "1" as never);
});



import { getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { EXTENSION_NUMBER, RING_KEYS, extensionLabel, extensionNumber, lineLabel, parseExtraLines, ringAttempts, ringListFor, staffAnnouncement } from "@/lib/ivr/routing";
import { boxForKey } from "@/lib/voicemail";
import { saveExtraLinesAction, saveRoutingAction, undoRoutingAction } from "@/app/admin/(app)/settings/routing-actions";

const lineForm = (k: string, o: Record<string, string> = {}) => {
  const f = new FormData();
  const base: Record<string, string> = { ringKey: k, targets: "Office | (845) 555-0101 | 20", mode: "sequential", accept: "on", attempts: "3", lineOn: "on", number: k === "0" ? "0" : EXTENSION_NUMBER[k as "2"], fallback: "operator", ...o };
  for (const [a, b] of Object.entries(base)) if (b !== "") f.set(a, b);
  if (o.number === "") f.set("number", "");
  return f;
};
const s = async () => (await getSettings()) as never;

describe("9C item 21: ring lines", () => {
  it("defaults are today's: the numbers, on, operator fallback, the caller's number, 3 rounds (up to 10)", async () => {
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    for (const k of RING_KEYS) {
      expect(extensionNumber(d as never, k)).toBe(EXTENSION_NUMBER[k]);
      expect(d[`ringOn${k}`]).toBe(true);
      expect(d[`ringShowHotline${k}`]).toBe(false);
      if (k !== "0") expect(d[`ringFallback${k}`]).toBe("operator");
    }
    expect(lineLabel(d as never, "4")).toBe("Extension 3: Customer Service");
    expect(lineLabel(d as never, "8")).toBe("Bookings menu 9: Schools and Corporate Orders (no extension number)");
    expect(ringAttempts({ ringAttempts2: "10" }, "2")).toBe(10);
    expect(ringAttempts({ ringAttempts2: "11" }, "2")).toBe(3);
    const xml = await call("ring", {}, "k=0");
    expect(xml).toMatch(/<Dial[^>]*callerId="\+18455550616"/);
  });
  it("staff phones can show the hotline number instead (per line)", async () => {
    await saveSetting("ringShowHotline0" as never, true as never);
    expect(await call("ring", {}, "k=0")).toMatch(/<Dial[^>]*callerId="\+18454157585"/);
    await saveSetting("ringShowHotline0" as never, false as never);
  });
  it("a line switched off rings no one: its voicemail", async () => {
    await saveSetting("ringOn0" as never, false as never);
    expect(await call("ring", {}, "k=0")).toMatch(/voicemail\?x=0/);
    await saveSetting("ringOn0" as never, true as never);
  });
  it("an empty list rings the operator list (today) or, if chosen, goes to the line's voicemail", async () => {
    await saveSetting("ringTargets5" as never, "" as never);
    expect(ringListFor(await s(), "5").usesOperatorList).toBe(true);
    await saveSetting("ringFallback5" as never, "voicemail" as never);
    expect(ringListFor(await s(), "5").targets).toEqual([]);
    expect(await call("ring", {}, "k=5")).toMatch(/voicemail\?x=5/);
    await saveSetting("ringFallback5" as never, "operator" as never);
  });
  it("a new extension number is what staff hear and what alerts and the voicemail box show", async () => {
    await saveSetting("ringNumber4" as never, "7" as never);
    const st = await s();
    expect(extensionLabel(st, "4")).toBe("Extension 7, Customer Service");
    expect(staffAnnouncement("4", "Customer Service", null, undefined, extensionNumber(st, "4"))).toBe("Call from Hup Up Attractions, extension 7, Customer Service. Press 1 to accept, or press 2 to reject.");
    expect((await boxForKey("4", "Customer Service")).name).toBe("Extension 7, Customer Service");
    expect(staffAnnouncement("8", "Schools", null, undefined, "12")).toContain("extension 12, Schools");
    await saveSetting("ringNumber4" as never, "3" as never);
  });
  it("Phone settings saves the new fields; 20 numbers and 10 rounds are allowed; a number used by another line is refused", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `P${i} | (845) 555-${String(1000 + i)} | 20`).join("\n");
    expect(await saveRoutingAction(null, lineForm("6", { targets: twenty, attempts: "10", number: "15", fallback: "voicemail", showHotline: "on", lineOn: "" }))).toEqual({ ok: true, message: "Saved." });
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    expect([st.ringAttempts6, st.ringNumber6, st.ringFallback6, st.ringShowHotline6, st.ringOn6]).toEqual(["10", "15", "voicemail", true, false]);
    expect((await saveRoutingAction(null, lineForm("6", { targets: twenty + "\nX | (845) 555-1999 | 20" }))).message).toMatch(/Up to 20/);
    expect((await saveRoutingAction(null, lineForm("6", { attempts: "11" }))).message).toMatch(/1 to 10/);
    expect((await saveRoutingAction(null, lineForm("6", { number: "3" }))).message).toMatch(/already Customer Service/);
    expect((await saveRoutingAction(null, lineForm("6", { number: "12345" }))).message).toMatch(/up to 4 digits/);
  });
  it("Undo Last Change puts the line back as it was before its last save", async () => {
    const f = new FormData();
    f.set("ringKey", "6");
    await undoRoutingAction(f);
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    expect([st.ringAttempts6, st.ringNumber6, st.ringFallback6, st.ringShowHotline6, st.ringOn6]).toEqual(["3", "5", "operator", false, true]);
  });
  it("everyone at once rings at most 10 phones in one call", async () => {
    // A6 (Dec 3, 2026): the step's phones come from ringStepPhones in routing.ts (the cap moved there with it)
    expect((await import("node:fs")).readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("ringStepPhones(list.mode, targets, i)");
    const { ringStepPhones, RING_AT_ONCE_MAX } = await import("@/lib/ivr/routing");
    expect(ringStepPhones("simultaneous", Array.from({ length: 14 }, (_, i) => i), 0)).toHaveLength(RING_AT_ONCE_MAX);
  });
  it("added extensions are listed as Needs Claude to Connect; a number already used or a wrong line is refused", async () => {
    expect(parseExtraLines("6 | Party Planning\n7|Rentals")).toEqual({ lines: [{ number: "6", name: "Party Planning" }, { number: "7", name: "Rentals" }], problem: null });
    expect(parseExtraLines("x | y").problem).toMatch(/number \| name/);
    const f = new FormData();
    f.set("lines", "16 | Party Planning");
    await expect(saveExtraLinesAction(f)).rejects.toThrow(/Saved/);
    expect((await getSettings()).ringExtraLines).toBe("16 | Party Planning");
    f.set("lines", "3 | Clash");
    await expect(saveExtraLinesAction(f)).rejects.toThrow(/already used/);
    const page = (await import("node:fs")).readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    expect(page).toContain("Needs Claude to Connect");
  });
  it("Phone Line audit Dec 3: reached by a submenu, a 10th added extension is saved with a warning that keys 1 to 9 cannot reach it", async () => {
    await saveSetting("extReachedBy" as never, "submenu" as never);
    const f = new FormData();
    f.set("lines", Array.from({ length: 10 }, (_, i) => `${20 + i} | Desk ${i + 1}`).join("\n"));
    await expect(saveExtraLinesAction(f)).rejects.toThrow(/only the first 9 are offered; 29 Desk 10 cannot be picked/);
    f.set("lines", "20 | Desk 1");
    const msg = await saveExtraLinesAction(f).then(() => "", (e: Error) => e.message);
    expect(msg).toMatch(/Saved/);
    expect(msg).not.toMatch(/first 9/);
    await saveSetting("extReachedBy" as never, SETTING_DEFAULTS.extReachedBy as never);
  });
  it("Phone Line audit Dec 3: a line cannot take an added extension's number (that save already checked the other way)", async () => {
    await saveSetting("ringExtraLines" as never, "16 | Party Planning" as never);
    const r = await saveRoutingAction(null, lineForm("6", { number: "16" }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/already the added extension Party Planning/);
    expect(((await getSettings()) as unknown as Record<string, unknown>).ringNumber6).not.toBe("16");
    expect((await saveRoutingAction(null, lineForm("6", { number: "17" }))).ok).toBe(true);
    expect((await saveRoutingAction(null, lineForm("6", { number: "" }))).ok).toBe(true); // blank: no number, no clash
  });
});
