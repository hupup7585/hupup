import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 29, 2026, 3:40 PM ET (system-wide rule, final): when an Admin setting changes something a recording
 * says, Admin shows "We need to change the following recording(s):" with every affected slot (name, label, old words,
 * new words), the Owner picks per slot A "New computer voice" (default: a Puck clip of the exact new words) or B
 * "Split recordings" ("within the next" + the number clips + "minutes"), an upload for the slot clears its alert and
 * plays, and every alert, choice and clear is in the audit log. First use: the payment-link line (box 146) follows the
 * phone link hold minutes. Whole simulated booking calls (same call as board-dc2-ocean-two-day-call) reach box 146.
 */
const h = vi.hoisted(() => ({ tts: [] as { text: string; voice: string; rate?: number }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { and, eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { promptRecordingLink } from "@/lib/signed-link";
import { getSettings } from "@/lib/settings";
import { recordingFlags } from "@/lib/recording-flags";
import { splitParts } from "@/lib/recording-flag-play";
import { saveLinkHoldsAction } from "@/app/admin/(app)/settings/hold-actions";
import { recordingAlertChoiceAction } from "@/app/admin/(app)/phone/prompts/actions";
import RecordingFlagsBanner from "@/components/staff/RecordingFlagsBanner";

const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
const ORIGINAL = "Done! We just sent you your payment link. Please complete your payment to keep your booking reserved within the next ten minutes. Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!";
const NEW_25 = "Done! We just sent you your payment link. Please complete your payment to keep your booking reserved within the next twenty five minutes. Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!";
let n = 0;
const call = async () => {
  n++;
  const r = await simulateCall({
    sid: `CAalert${n}`,
    from: `+1845558${String(1000 + n)}`,
    keys: ["1", "1", "1", null, "1", ["0112", "0119", "0126", "0202", "0209", "0216"][n - 1] /* Tuesdays */, "2", "9", "1", "0", ...CHECKOUT, "1", "1", null, null],
    before: () => {
      vi.setSystemTime(new Date(Date.now() + 8000));
      process.env.HUP_CALENDAR_NOW = new Date().toISOString();
    },
  });
  expect(r.problems, transcript(r)).toEqual([]);
  // the whole call reached the payment link (box 145 / 146)
  expect(r.steps.some((s) => s.action === "tx-which-choice"), transcript(r)).toBe(true);
  return { r, xml: r.steps.map((s) => s.xml).join("\n"), said: r.steps.flatMap((s) => s.said).join(" ") };
};
const form = (phone: string) => {
  const f = new FormData();
  f.set("phone", phone);
  f.set("admin", "25");
  return f;
};
async function putOnLine(key: string, bytes = Buffer.from("ID3fakeaudio-" + key)) {
  const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: key, source: "upload", fileName: `${key}.mp3`, contentType: "audio/mpeg", sizeBytes: bytes.length, complete: true } as never).returning();
  await db.insert(schema.promptRecordingChunks).values({ recordingId: rec.id, idx: 0, data: bytes });
  await db.insert(schema.voicePrompts).values({ key, recordingId: rec.id } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { recordingId: rec.id } });
  return rec.id;
}
const flags = async () => recordingFlags((await getSettings()) as never);
const audit = async (action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, action), eq(schema.auditLog.entityId, "pay_link_sent")));
let oldRec = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.GOOGLE_TTS_API_KEY = "test-tts-key";
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (!String(url).includes("texttospeech.googleapis.com")) throw new Error(`unexpected fetch ${url}`);
    const b = JSON.parse(String(init?.body ?? "{}"));
    h.tts.push({ text: b.input.text, voice: b.voice.name, rate: b.audioConfig.speakingRate });
    return new Response(JSON.stringify({ audioContent: Buffer.from("ID3puck-clip").toString("base64") }), { headers: { "Content-Type": "application/json" } });
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-05T17:00:00Z")); // a Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-05T17:00:00Z";
  await seedPhoneCatalog();
  oldRec = await putOnLine("pay_link_sent"); // Hark's recording of "within the next ten minutes"
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_TTS_API_KEY;
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("Abraham's rule: a changed Admin setting that a recording says", () => {
  it("before any change: box 146 plays Hark's recording", async () => {
    const c = await call();
    expect(c.xml).toContain(promptRecordingLink(oldRec));
  });

  it("hold minutes 10 -> 25: the alert lists the slot with its label, the old and the new words (logged)", async () => {
    expect((await saveLinkHoldsAction(null, form("25"))).ok).toBe(true);
    const f = (await flags()).find((x) => x.slot === "pay_link_sent")!;
    expect(f).toMatchObject({ slotLabel: "Box 146: payment link sent", oldWords: ORIGINAL, newWords: NEW_25, choice: "A", from: "10", to: "25" });
    const html = renderToStaticMarkup(await RecordingFlagsBanner({ choices: true }));
    const count = new Set((await flags()).map((x) => x.slot)).size;
    expect(html).toContain(count === 1 ? "We need to change the following recording:" : "We need to change the following recordings:");
    expect(html).toContain("pay_link_sent");
    expect(html).toContain("<p class=\"font-bold\">Payment link sent</p>"); // the plain name (Abraham, 8:10 PM)
    expect(html).not.toMatch(/Box 146|Why:|\.\.\./); // no box numbers, "Why:" lines or "..." in the main view
    expect(html).toContain("Now says:");
    expect(html).toContain("Should say:");
    expect(html).toContain("Until recorded:");
    expect(html).toContain("within the next ten minutes");
    expect(html).toContain("within the next twenty five minutes");
    expect(html).toContain("New computer voice");
    expect(html).toContain("Split recordings");
    const [a] = await audit("recording.alert");
    expect(a.after).toMatchObject({ oldWords: ORIGINAL, newWords: NEW_25, choice: "A" });
    expect(String((a.after as { at: string }).at)).toMatch(/ ET$/);
  });

  it("option A (default): a Puck clip of the exact new words, normal speed, plays instead of the old recording", async () => {
    const mine = h.tts.filter((t) => t.text === NEW_25);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ voice: "en-US-Chirp3-HD-Puck" });
    expect(mine[0].rate).toBeUndefined(); // the same speed as the other lines
    const f = (await flags()).find((x) => x.slot === "pay_link_sent")!;
    expect(f.clipId).toBeTruthy();
    const P = await import("@/lib/ivr/prompts");
    const o = await P.loadPromptOverrides();
    expect(P.flagPieces(o, "pay_link_sent")).toEqual([{ url: promptRecordingLink(f.clipId!) }]);
    const c = await call();
    expect(c.xml).toContain(promptRecordingLink(f.clipId!));
    expect(c.xml).not.toContain(promptRecordingLink(oldRec));
  });

  it("option B: split recordings: within_the_next + the number clip + minutes (pieces with no recording said by Puck)", async () => {
    expect((await recordingAlertChoiceAction("pay_link_sent", "B")).ok).toBe(true);
    expect((await audit("recording.alert_choice"))[0].after).toMatchObject({ choice: "B", meaning: "Split recordings" });
    const within = await putOnLine("piece:within_the_next");
    const twentyFive = await putOnLine("word:twenty five");
    const minutes = await putOnLine("piece:minutes");
    const c = await call();
    const a = c.xml.indexOf(promptRecordingLink(within));
    const b = c.xml.indexOf(promptRecordingLink(twentyFive));
    const m = c.xml.indexOf(promptRecordingLink(minutes));
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect(m).toBeGreaterThan(b);
    expect(c.xml).not.toContain(promptRecordingLink(oldRec));
    // the start and end pieces are not recorded yet: Puck says them
    expect(c.said).toContain("Done! We just sent you your payment link. Please complete your payment to keep your booking reserved");
    expect(c.said).toContain("Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!");
  });

  it("the split pieces are on the Recording text list for Hark (group Split recordings)", async () => {
    const { slotsWithStatus } = await import("@/lib/slot-status");
    const keys = (await slotsWithStatus()).filter((s) => s.group === "Split recordings").map((s) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["piece:pay_link_sent_start", "piece:within_the_next", "piece:minutes", "piece:pay_link_sent_end"]));
  });

  it("a new recording uploaded for the slot: put on the line by itself, the alert clears (logged), and it plays", async () => {
    vi.useRealTimers(); // the upload's time comes from the database clock
    await saveLinkHoldsAction(null, form("30")); // the alert is renewed now (30 minutes)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 2000));
    const { confirmSlot } = await import("@/lib/slot-status");
    await confirmSlot("pay_link_sent", null);
    const { startRecordingUpload, saveRecordingChunk } = await import("@/lib/prompt-recordings");
    const bytes = Buffer.from("ID3hark-new-thirty-minutes");
    const up = await startRecordingUpload("pay_link_sent", "pay_link_sent-30.mp3", bytes.length, null);
    expect(await saveRecordingChunk(up.id, 0, bytes, true, null)).toMatchObject({ complete: true, live: true });
    expect((await flags()).some((x) => x.slot === "pay_link_sent")).toBe(false);
    expect((await audit("recording.alert_cleared")).length).toBeGreaterThanOrEqual(1);
    expect(await RecordingFlagsBanner({ choices: true })).toBeNull(); // nothing left to change
    vi.setSystemTime(new Date("2027-01-05T17:00:00Z"));
    process.env.HUP_CALENDAR_NOW = "2027-01-05T17:00:00Z";
    const c = await call();
    expect(c.xml).toContain(promptRecordingLink(up.id));
  });

  it("generic: a line not declared is split around its value (before / after pieces)", () => {
    expect(splitParts("box_x", "Call back within two hours, thank you.", "Call back within three hours, thank you.", "setting:x", "3")).toEqual([
      { key: "split:box_x:before", text: "Call back within" },
      { value: true },
      { key: "split:box_x:after", text: "hours, thank you." },
    ]);
  });
});
