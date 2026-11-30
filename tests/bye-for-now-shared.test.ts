import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * "Bye for now!" (Abraham's phone rule, Sun Nov 29, 2026, 3:35 PM ET): ONE shared recording (goodbye_bye_for_now)
 * every time the phone says "Bye for now!". A line ending with it plays its own words without them, a 0.3 s gap, then
 * the shared piece, in recordings and in the computer voice alike. disconnect_goodbye, no_input_final and
 * catalog_texted were re-recorded with the shared piece inside: their uploads play as is. Admin keeps each whole
 * sentence and marks the shared piece. Also: disconnect_goodbye reads "We look forward to serving you again."
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import twilio from "twilio";
import { BYE_FULL_RECORDINGS, PROMPTS, byeLead, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";
import { _speakForTests } from "@/lib/ivr/flow";
import { allSlots } from "@/lib/recording-slots";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const BYE = "https://rec.example/bye-for-now.mp3";
const ov = (o: Record<string, { audioUrl?: string; text?: string }>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { text: v.text ?? null, audioUrl: v.audioUrl ?? null }])) as unknown as PromptOverrides;
/** What the phone plays, in order: ["say:...", "play:..."] */
function played(key: PromptKey, prompts: PromptOverrides, vars?: Record<string, string>) {
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, prompts, key, vars);
  const xml = vr.toString();
  return [...xml.matchAll(/<(Say|Play)[^>]*>([^<]*)<\/\1>/g)].map((m) => `${m[1].toLowerCase()}:${m[2].replace(/&amp;/g, "&").replace(/^https?:\/\/[^/]+(?=\/audio\/pause)/, "")}`);
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});

const LINES = ["whole_catalog_emailed", "no_input_final", "catalog_bye", "voicemail_none", "voicemail_thanks", "goodbye_order_days", "goodbye_order", "disconnect_goodbye"] as const;

describe("the shared 'Bye for now!'", () => {
  it("disconnect_goodbye: Abraham's approved words, 'We look forward to serving you again.'", () => {
    expect(PROMPTS.disconnect_goodbye.text).toMatch(/^We look forward to serving you again\./);
    expect(PROMPTS.disconnect_goodbye.text).not.toMatch(/forward serving/);
  });
  it("every listed line ends with 'Bye for now!' and has a lead without it", () => {
    for (const k of LINES) {
      const lead = byeLead(PROMPTS[k].text);
      expect(lead, k).not.toBeNull();
      expect(lead!, k).not.toMatch(/bye for now/i);
    }
  });
  for (const k of ["catalog_bye", "voicemail_none", "voicemail_thanks", "no_input_final", "disconnect_goodbye"] as const) {
    it(`${k}, computer voice: its words, the 0.3 s gap, then "Bye for now!" (never twice, never inside the line)`, () => {
      const p = played(k, ov({}));
      expect(p).toEqual([`say:${byeLead(PROMPTS[k].text)}`, "play:/audio/pause-300ms.wav", "say:Bye for now!"]);
    });
    it(`${k}, with the shared recording: its words, the gap, then the ONE shared recording`, () => {
      const p = played(k, ov({ goodbye_bye_for_now: { audioUrl: BYE } }));
      expect(p).toEqual([`say:${byeLead(PROMPTS[k].text)}`, "play:/audio/pause-300ms.wav", `play:${BYE}`]);
    });
  }
  it("a line with its OLD whole recording (old 'Bye for now!' inside) no longer plays it: the shared piece instead", () => {
    const p = played("catalog_bye", ov({ catalog_bye: { audioUrl: "https://rec.example/old-catalog-bye.mp3" }, goodbye_bye_for_now: { audioUrl: BYE } }));
    expect(p).not.toContain("play:https://rec.example/old-catalog-bye.mp3");
    expect(p.at(-1)).toBe(`play:${BYE}`);
  });
  it("disconnect_goodbye and no_input_final: Hark's new uploads (shared piece inside) play as is (catalog_texted left the list Nov 30, 2026: its words are piece 1 only now)", () => {
    expect([...BYE_FULL_RECORDINGS].sort()).toEqual(["disconnect_goodbye", "no_input_final"]);
    for (const k of BYE_FULL_RECORDINGS as PromptKey[]) {
      const full = `https://rec.example/${k}.mp3`;
      expect(played(k, ov({ [k]: { audioUrl: full, ...(k === "catalog_texted" ? { text: "Done! We just texted you our catalog. Thank you for calling Hup Up Attractions! Bye for now!" } : {}) }, goodbye_bye_for_now: { audioUrl: BYE } })), k).toEqual([`play:${full}`]);
    }
  });
  it("any line whose Admin text ends with 'Bye for now!' follows the rule (catalog_texted with no upload)", () => {
    const text = "Done! We just texted you our catalog. Thank you for calling Hup Up Attractions! Bye for now!";
    expect(played("catalog_texted", ov({ catalog_texted: { text }, goodbye_bye_for_now: { audioUrl: BYE } }))).toEqual([
      "say:Done! We just texted you our catalog. Thank you for calling Hup Up Attractions!",
      "play:/audio/pause-300ms.wav",
      `play:${BYE}`,
    ]);
  });
  it("a line with blanks (goodbye_order, no longer played) splits the same way", () => {
    const p = played("goodbye_order", ov({ goodbye_bye_for_now: { audioUrl: BYE } }), { date: "Tuesday, January nineteenth", pickup: "Wednesday, January twentieth" });
    expect(p[0]).toMatch(/^say:We will deliver on Tuesday, January nineteenth and pick up on Wednesday, January twentieth\. Thanks so much/);
    expect(p.slice(1)).toEqual(["play:/audio/pause-300ms.wav", `play:${BYE}`]);
  });
  it("the shared piece itself plays once (no gap, no lead)", () => {
    expect(played("goodbye_bye_for_now", ov({ goodbye_bye_for_now: { audioUrl: BYE } }))).toEqual([`play:${BYE}`]);
  });
  it("Admin > Recording text list: the whole sentence stays, marked; each line's words before it are their own slot to record", () => {
    const slots = allSlots([], { catalog_texted: "Done! We just texted you our catalog. Thank you for calling Hup Up Attractions! Bye for now!" });
    for (const k of [...LINES.filter((x) => x !== "goodbye_order" && x !== "goodbye_order_days"), "catalog_texted"]) {
      const line = slots.find((s) => s.key === k);
      if (line) {
        expect(line.text, k).toMatch(/Bye for now!$/);
        expect(line.label, k).toContain('("Bye for now!" plays from the shared piece goodbye_bye_for_now)');
      }
      const lead = slots.find((s) => s.key === `${k}#lead`);
      expect(lead, `${k}#lead`).toBeTruthy();
      expect(lead!.text).not.toMatch(/bye for now/i);
    }
    expect(slots.find((s) => s.key === "goodbye_bye_for_now")?.text).toBe("Bye for now!");
  });
});

describe("whole simulated call: no key at the bookings menu (3 plays) ends with the disconnect line and one shared 'Bye for now!'", () => {
  it("the disconnect line's words, then 'Bye for now!' once, then the call ends", async () => {
    const r = await simulateCall({ sid: "CAbye1", from: "+18455580111", keys: ["1", ...Array(12).fill(null)], maxSteps: 60, before: () => { vi.setSystemTime(new Date(Date.now() + 25_000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });
    expect(r.problems, transcript(r)).toEqual([]);
    const last = r.steps.at(-1)!;
    const lead = byeLead(PROMPTS.no_input_final.text)!;
    expect(last.said, transcript(r)).toContain(lead);
    expect(last.said.filter((x) => /Bye for now!/.test(x))).toEqual(["Bye for now!"]);
    expect(last.xml).toContain("/audio/pause-300ms.wav");
    expect(last.xml).toContain("<Hangup/>");
  });
});
