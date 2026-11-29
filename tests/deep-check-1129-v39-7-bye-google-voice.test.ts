import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V39-7 (shared "Bye for now!", live since 4:10 PM): the three lines Hark re-recorded with
   the shared "Bye for now!" inside play their upload as is; with no upload but a Google voice recording of their words
   (Google's own "Bye for now!"), that recording also played whole, so the shared recording was skipped. Now those split
   like every other line; Hark's uploads still play as is. */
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
void PROMPTS;
import { _speakForTests } from "@/lib/ivr/flow";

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

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
});

describe("V39-7 the three as-is lines with only a Google voice recording", () => {
  it("each plays its words, the 0.3 s gap, then the shared 'Bye for now!' (never Google's own)", () => {
    for (const k of BYE_FULL_RECORDINGS as PromptKey[]) {
      const prompts = { ...ov({ goodbye_bye_for_now: { audioUrl: BYE } }), [k]: { text: k === "catalog_texted" ? "Done! We just texted you our catalog. Thank you for calling Hup Up Attractions! Bye for now!" : null, audioUrl: null, googleRecordingId: 77 } } as unknown as PromptOverrides;
      const out = played(k, prompts);
      expect(out.at(-1), k).toBe(`play:${BYE}`);
      expect(out.filter((x) => x === `play:${BYE}`), k).toHaveLength(1);
      expect(out.some((x) => x.includes("/prompt/77") || x.includes("prompt-recording")), k).toBe(false);
      expect(out[0].startsWith("say:"), k).toBe(true);
      expect(byeLead(out[0].slice(4))).toBeNull(); // the words without "Bye for now!"
    }
  });
  it("Hark's own upload still plays as is", () => {
    const full = "https://rec.example/disconnect_goodbye.mp3";
    expect(played("disconnect_goodbye", ov({ disconnect_goodbye: { audioUrl: full }, goodbye_bye_for_now: { audioUrl: BYE } }))).toEqual([`play:${full}`]);
  });
});
