import { describe, expect, it, vi } from "vitest";

/* Recording Studio stage 5 (Abraham, Dec 4, 2026; every switch Off). Sound tools, export zip, hang-up report,
   scheduled versions, approve by email, record by phone (simulated call, no Twilio), hall lists. No network. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { confirmSlot } from "@/lib/slot-status";
import { clip, encodeWav, fromDb, peak, rms, seconds } from "@/lib/studio/engine";
import { compress, cleanMarkers, deEss, eq as eqFilter, limit, moveClip, pitch, reduceNoise, removeClicks, renderTracks, reverb, rippleDelete, snap, type Track } from "@/lib/studio/effects";
import { crc32, makeStoredZip, readStoredZip } from "@/lib/studio/zip-browser";
import { hangupRows } from "@/lib/studio/hangups";
import { applySchedule, cleanSchedules, ruleOn, scheduleCalendar, scheduledNow } from "@/lib/studio/schedule";
import { LINK_DAYS, makeLinkToken, readLinkToken, sendApprovalEmail, useLink } from "@/lib/studio/email-approve";
import { PHONE_WORDS, PIN_TRIES, phoneRecordStep, pinMatches } from "@/lib/studio/phone-record";
import { assignHallKeys, buildHallLists, cleanBuilt, cleanHallKeys, hallsWithKeys, listsNeedingRebuild, spokenKey } from "@/lib/studio/hall-lists";
import { saveStudioFile, saveToSlot, useThisOne } from "@/lib/studio/store";
import { loadPromptOverrides } from "@/lib/ivr/prompts";

const R = 24000;
const sine = (hz: number, sec = 0.5, amp = 0.5, rate = R) => clip(rate, Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate)));
const power = (d: Float32Array) => Math.sqrt(d.reduce((a, v) => a + v * v, 0) / Math.max(1, d.length)); // every sample, quiet ones too
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);

describe("Stage 5: sound tools", () => {
  it("EQ Phone Clear cuts the low rumble and keeps the voice range", () => {
    const low = sine(50), mid = sine(1000);
    expect(rms(eqFilter(low, "phoneClear"))).toBeLessThan(rms(low) * 0.5);
    expect(rms(eqFilter(mid, "phoneClear"))).toBeGreaterThan(rms(mid) * 0.7);
  });
  it("compressor turns the loud part down; limiter keeps every sample under the ceiling", () => {
    const loud = sine(300, 0.5, 0.95);
    const after = (c: { data: Float32Array }) => clip(R, c.data.slice(R * 0.05)); // after the 5 ms attack
    expect(peak(after(compress(loud, -20, 4)))).toBeLessThan(peak(after(loud)) * 0.5);
    expect(peak(limit(loud, -6))).toBeLessThanOrEqual(fromDb(-6) + 1e-3);
  });
  it("noise reduction lowers the quiet hiss and keeps the voice", () => {
    const hiss = sine(3000, 0.5, 0.005), voice = sine(300, 0.5, 0.5);
    const both = clip(R, new Float32Array([...hiss.data, ...voice.data]));
    const out = reduceNoise(both, 12);
    expect(power(out.data.slice(2400, hiss.data.length))).toBeLessThan(power(hiss.data) * 0.5);
    expect(power(out.data.slice(hiss.data.length + 2400))).toBeGreaterThan(power(voice.data) * 0.8);
  });
  it("de-ess lowers a hard s sound; click removal takes out a single spike", () => {
    const s = sine(7000, 0.5, 0.6);
    expect(rms(deEss(s, -30, 8))).toBeLessThan(rms(s));
    const quiet = sine(300, 0.2, 0.1);
    const d = new Float32Array(quiet.data); d[2000] = 0.99;
    expect(peak(removeClicks(clip(R, d)))).toBeLessThan(0.5);
  });
  it("pitch keeps the length; reverb never shortens", () => {
    const v = sine(300, 1);
    expect(Math.abs(seconds(pitch(v, 2)) - 1)).toBeLessThan(0.03);
    expect(seconds(reverb(v))).toBeGreaterThanOrEqual(1);
  });
  it("tracks: render places clips at their start; a muted track is silent; ripple delete closes the gap; move snaps", () => {
    const a = sine(300, 1), b = sine(500, 1);
    const voice: Track = { name: "Voice", kind: "voice", clips: [{ id: "a", name: "A", clip: a, start: 0 }, { id: "b", name: "B", clip: b, start: 2 }] };
    const music: Track = { name: "Music", kind: "music", mute: true, clips: [{ id: "m", name: "M", clip: sine(200, 5), start: 0 }] };
    const out = renderTracks([voice, music], R);
    expect(seconds(out)).toBeCloseTo(3, 2);
    expect(rms(clip(R, out.data.slice(R * 1.2, R * 1.8)))).toBeLessThan(1e-4); // the gap, and the muted music is not in it
    const rip = rippleDelete(voice, "a");
    expect(rip.clips.map((c) => [c.id, c.start])).toEqual([["b", 1]]);
    expect(moveClip(voice, "b", 2.437).clips.find((c) => c.id === "b")!.start).toBeCloseTo(2.4, 6);
    expect(snap(1.26, false)).toBe(1.26);
    expect(cleanMarkers([{ at: 2, name: " Price " }, { at: -1, name: "x" }, { at: 0.5, name: "" }])).toEqual([{ at: 0.5, name: "Marker" }, { at: 2, name: "Price" }]);
  });
});

describe("Stage 5: export and import zip", () => {
  it("crc32 matches the standard check value and the zip round-trips", () => {
    expect(crc32(new TextEncoder().encode("123456789")) >>> 0).toBe(0xcbf43926);
    const files = [{ name: "manifest.json", data: new TextEncoder().encode('{"kind":"hupup-recording-studio"}') }, { name: "files/1 Main menu.wav", data: encodeWav(sine(300, 0.2)) }];
    const back = readStoredZip(makeStoredZip(files));
    expect(back.map((f) => f.name)).toEqual(files.map((f) => f.name));
    expect(Buffer.from(back[1].data).equals(Buffer.from(files[1].data))).toBe(true);
  });
});

describe("Stage 5: hang-up report", () => {
  it("counts calls that reached a screen and hung up there, per line; a booked call is not a hang-up", () => {
    const screens = { menu: { lines: ["main_menu", "greeting"] }, dates: { lines: ["ask_date"] } };
    const ev = (callSid: string, kind: string, step: string | null, detail: Record<string, unknown> = {}) => ({ callSid, kind, step, detail });
    const rows = hangupRows([
      ev("c1", "step", "menu"), ev("c2", "step", "menu"), ev("c3", "step", "menu"), ev("c3", "step", "menu"),
      ev("c1", "hung_up", null, { lastStep: "menu" }), ev("c2", "step", "dates"), ev("c2", "hung_up", null, { lastStep: "dates", booked: true }),
    ], screens);
    const main = rows.find((r) => r.key === "main_menu")!;
    expect(main).toMatchObject({ reached: 3, hungUp: 1, rate: 33.3 });
    expect(rows.find((r) => r.key === "ask_date")).toMatchObject({ reached: 1, hungUp: 0, rate: 0 });
  });
});

describe("Stage 5: scheduled versions", () => {
  it("rules: date range, summer, days of the week, Chanukah 5787 (Dec 5 to 12, 2026), Chol Hamoed", () => {
    expect(ruleOn({ kind: "range", from: "2026-12-01", to: "2026-12-03" }, "2026-12-03")).toBe(true);
    expect(ruleOn({ kind: "range", from: "2026-12-01", to: "2026-12-03" }, "2026-12-04")).toBe(false);
    expect(ruleOn({ kind: "summer", from: "06-15", to: "09-01" }, "2027-07-04")).toBe(true);
    expect(ruleOn({ kind: "summer", from: "06-15", to: "09-01" }, "2027-09-02")).toBe(false);
    expect(ruleOn({ kind: "summer", from: "12-20", to: "01-05" }, "2027-01-02")).toBe(true); // across the new year
    expect(ruleOn({ kind: "weekdays", days: [0] }, "2026-12-06")).toBe(true); // Sunday
    expect(ruleOn({ kind: "weekdays", days: [0] }, "2026-12-07")).toBe(false);
    expect(ruleOn({ kind: "chanukah" }, "2026-12-04")).toBe(false);
    expect(ruleOn({ kind: "chanukah" }, "2026-12-05")).toBe(true);
    expect(ruleOn({ kind: "chanukah" }, "2026-12-12")).toBe(true);
    expect(ruleOn({ kind: "chanukah" }, "2026-12-13")).toBe(false);
    expect(ruleOn({ kind: "cholHamoed" }, "2026-09-29")).toBe(true); // Sukkos 5787
    expect(ruleOn({ kind: "cholHamoed" }, "2026-09-26")).toBe(false); // first day of Yom Tov
    expect(ruleOn({ kind: "cholHamoed" }, "2027-04-25")).toBe(true); // Pesach 5787
  });
  it("cleans bad rules; the first rule for a slot wins; the calendar lists each day", () => {
    const list = cleanSchedules(JSON.stringify([
      { slot: "greeting", recordingId: 7, rule: { kind: "chanukah" } },
      { slot: "greeting", recordingId: 8, rule: { kind: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] } },
      { slot: "x", recordingId: 0, rule: { kind: "chanukah" } },
      { slot: "y", recordingId: 3, rule: { kind: "range", from: "2027-01-02", to: "2027-01-01" } },
    ]));
    expect(list.map((s) => s.recordingId)).toEqual([7, 8]);
    expect(scheduledNow(list, new Date("2026-12-07T17:00:00Z")).get("greeting")).toBe(7);
    expect(scheduledNow(list, new Date("2026-12-14T17:00:00Z")).get("greeting")).toBe(8);
    const cal = scheduleCalendar(list, "2026-12-04", 3);
    expect(cal.map((d) => d.plays[0]?.recordingId)).toEqual([8, 7, 7]);
  });
  it("switch Off (today): the rows are not touched", () => {
    const rows = [{ key: "greeting", recordingId: 1 }];
    const st = { studioScheduleOn: false, studioSchedules: JSON.stringify([{ slot: "greeting", recordingId: 9, rule: { kind: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] } }]) };
    expect(applySchedule(rows, st)).toBe(rows);
    expect(applySchedule(rows, { ...st, studioScheduleOn: true })).toEqual([{ key: "greeting", recordingId: 9 }]);
    expect(SETTING_DEFAULTS.studioScheduleOn).toBe(false);
  });
  it("simulated phone check: Off plays the Use This One file; On plays the scheduled file; never another slot's file", async () => {
    const KEY = "main_menu";
    await confirmSlot(KEY, null);
    const tone = (amp: number) => encodeWav(sine(300, 0.5, amp, 8000));
    const live = await saveToSlot((await saveStudioFile({ name: "Every day", source: "studio", voice: "Puck" }, tone(0.3), 1)).id, KEY, 1);
    const chan = await saveToSlot((await saveStudioFile({ name: "Chanukah", source: "studio", voice: "Puck" }, tone(0.4), 1)).id, KEY, 1);
    await useThisOne(KEY, live.recordingId, 1);
    const every = JSON.stringify([{ slot: KEY, recordingId: chan.recordingId, rule: { kind: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] } }]);
    await set("studioSchedules", every);
    expect((await loadPromptOverrides())[KEY]?.recordingId).toBe(live.recordingId); // switch Off
    await set("studioScheduleOn", true);
    expect((await loadPromptOverrides())[KEY]?.recordingId).toBe(chan.recordingId);
    // a recording made for another slot is never played, even when a schedule names it
    const other = await db.select().from(schema.promptRecordings).where(eq(schema.promptRecordings.id, chan.recordingId));
    await db.update(schema.promptRecordings).set({ promptKey: "greeting" }).where(eq(schema.promptRecordings.id, other[0].id));
    expect((await loadPromptOverrides())[KEY]?.recordingId ?? null).toBeNull();
    await set("studioScheduleOn", false);
    await set("studioSchedules", "");
  });
});

describe("Stage 5: approve by email", () => {
  const S = "test-secret";
  it("links are signed, last 7 days, and cannot be changed", () => {
    const now = new Date("2026-12-04T12:00:00Z");
    const t = makeLinkToken({ a: "words", f: 5 }, now, S);
    expect(readLinkToken(t, now, S)).toMatchObject({ ok: true, p: { a: "words", f: 5 } });
    expect(readLinkToken(t, new Date(now.getTime() + (LINK_DAYS + 0.01) * 86_400_000), S)).toMatchObject({ ok: false });
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), a: "use" })).toString("base64url");
    expect(readLinkToken(`${forged}.${sig}`, now, S)).toMatchObject({ ok: false, why: "That link is not valid." });
    expect(readLinkToken(t, now, "another-secret")).toMatchObject({ ok: false });
  });
  it("Off: no email; On: one email to the Owner; the link works once, for the Owner only; the Use link needs the second switch", async () => {
    const f = await saveStudioFile({ name: "Greeting words", source: "tts", voice: "Puck", text: "Thank you for calling Hup Up Attractions." }, encodeWav(sine(300, 0.3, 0.3, 8000)), 1);
    const sent: { to: string; text: string }[] = [];
    const send = async (to: string, _s: string, text: string) => void sent.push({ to, text });
    await expect(sendApprovalEmail(f.id, "https://hupup.example", 1, { send, to: "owner@example.com" })).rejects.toThrow("Approve by email is off");
    expect(sent).toHaveLength(0);
    await set("studioEmailApproveOn", true);
    expect(await sendApprovalEmail(f.id, "https://hupup.example", 1, { send, to: "owner@example.com" })).toEqual({ useLink: false });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Thank you for calling Hup Up Attractions.");
    expect(sent[0].text).not.toContain("Use This One on");
    const t = sent[0].text.match(/approve\?t=(\S+)/)![1];
    expect((await useLink(t, { userId: 2, role: "secretary" })).ok).toBe(false);
    expect((await useLink(t, null)).ok).toBe(false);
    expect(await useLink(t, { userId: 1, role: "owner" })).toMatchObject({ ok: true });
    const [row] = await db.select().from(schema.studioFiles).where(eq(schema.studioFiles.id, f.id));
    expect(row.textStatus).toBe("approved");
    expect(await useLink(t, { userId: 1, role: "owner" })).toMatchObject({ ok: false, message: "That link was already used." });
    await set("studioEmailApproveOn", false);
  });
});

describe("Stage 5: record by phone (simulated call, Off)", () => {
  const saves: string[] = [];
  const o = { baseUrl: "https://hupup.example", voice: "Polly.Joanna", save: async (u: string) => void saves.push(u) };
  const q = (s = "") => new URLSearchParams(s);
  it("Off (today): says it is off and hangs up, nothing recorded", async () => {
    expect(SETTING_DEFAULTS.studioPhoneRecordOn).toBe(false);
    const x = await phoneRecordStep("start", {}, q(), { studioPhoneRecordOn: false, studioPhonePin: "1234" }, o);
    expect(x).toContain(PHONE_WORDS.off);
    expect(x).toContain("<Hangup/>");
    expect(x).not.toContain("<Record");
  });
  it("On: PIN asked; wrong PIN three times hangs up; the right PIN records; the saved step keeps the file", async () => {
    const st = { studioPhoneRecordOn: true, studioPhonePin: "4826" };
    expect(await phoneRecordStep("start", {}, q(), st, o)).toContain(PHONE_WORDS.pin);
    let tries = 0;
    for (; tries < PIN_TRIES - 1; tries++) expect(await phoneRecordStep("pin", { Digits: "1111" }, q(`tries=${tries}`), st, o)).toContain(PHONE_WORDS.wrong);
    const locked = await phoneRecordStep("pin", { Digits: "1111" }, q(`tries=${tries}`), st, o);
    expect(locked).toContain(PHONE_WORDS.locked);
    expect(locked).not.toContain("<Record");
    const rec = await phoneRecordStep("pin", { Digits: "4826" }, q("tries=0"), st, o);
    expect(rec).toContain("<Record");
    expect(rec).toContain("/api/studio-phone/saved");
    expect(await phoneRecordStep("saved", { RecordingUrl: "https://evil.example/x", RecordingDuration: "4" }, q(), st, o)).toContain(PHONE_WORDS.nothing);
    expect(saves).toHaveLength(0);
    expect(await phoneRecordStep("saved", { RecordingUrl: "https://api.twilio.com/2010-04-01/Accounts/AC1/Recordings/RE1", RecordingDuration: "4" }, q(), st, o)).toContain(PHONE_WORDS.saved);
    expect(saves).toHaveLength(1);
    expect(pinMatches("", "")).toBe(false);
    expect(pinMatches("12", "12")).toBe(false); // a PIN is 4 to 8 digits
  });
  it("spoken words have no contractions", () => {
    for (const w of Object.values(PHONE_WORDS)) expect(w).not.toMatch(/\b\w+'(s|t|re|ll|ve|d)\b/i);
  });
});

describe("Stage 5: hall list helper", () => {
  const halls = [{ id: 1, lastName: "Apiryon Hall" }, { id: 2, lastName: "Bais Rochel Paradise" }, { id: 3, lastName: "Beer Sheva Hall" }];
  it("builds the full list and each letter's list", () => {
    const lists = buildHallLists(halls, null);
    expect(lists.map((l) => l.id)).toEqual(["full", "letter-A", "letter-B"]);
    expect(lists[0].lines[0]).toBe("For Apiryon Hall, press 0 1.");
    expect(lists[2].lines).toEqual(["For Bais Rochel Paradise, press 1.", "For Beer Sheva Hall, press 2."]);
    expect(spokenKey(7)).toBe("0 7");
  });
  it("adding and removing a test hall: the changed lists show as needing a rebuild; key numbers are kept", () => {
    const built = Object.fromEntries(buildHallLists(halls, null).map((l) => [l.id, l.fingerprint]));
    expect(listsNeedingRebuild(buildHallLists(halls, null), built)).toEqual([]);
    const withTest = [...halls, { id: 9, lastName: "Aaa Test Hall" }];
    const keys0 = assignHallKeys(halls, {});
    const keys1 = assignHallKeys(withTest, keys0);
    expect(keys1).toMatchObject({ 1: 1, 2: 2, 3: 3, 9: 4 }); // the old halls keep 1, 2, 3; the new one gets the lowest free
    const need = listsNeedingRebuild(buildHallLists(withTest, keys1), built);
    expect(need.map((n) => n.id).sort()).toEqual(["full", "letter-A"]);
    const keys2 = assignHallKeys(halls.filter((h) => h.id !== 1), keys1); // remove Apiryon: nobody moves
    expect(keys2).toEqual({ 2: 2, 3: 3 });
    const back = listsNeedingRebuild(buildHallLists(halls, null), built);
    expect(back).toEqual([]); // the test hall removed again: the lists match what was made
    expect(hallsWithKeys(withTest, keys1).map((x) => x.key)).toEqual([1, 2, 3, 4]);
    expect(cleanHallKeys('{"1":5,"2":5,"x":3,"4":100}')).toEqual({ 1: 5 });
    expect(cleanBuilt({ full: "0123456789abcdef", "letter-A": "bad", other: "0123456789abcdef" })).toEqual({ full: "0123456789abcdef" });
  });
});
