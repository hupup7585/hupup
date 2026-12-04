import { afterEach, describe, expect, it, vi } from "vitest";

/* Recording Studio stage 4 (Abraham, Dec 4, 2026): Make from Text, text checks, pronunciation, word replace, call flow.
   Google is never called: a fake answers with a made WAV. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import * as E from "@/lib/studio/engine";
import {
  DEFAULT_STUDIO_VOICE, PUCK_SPEED_DEFAULT, STUDIO_VOICES, checkText, cleanTemplates, fillTemplate, marksToSsml, plainWords, spokenDate, templateParts, textBlocked,
} from "@/lib/studio/text";
import { TTS_PRICE, makeClipFromText, makeWord, ttsParts, wordTimes } from "@/lib/studio/tts";
import { actionOf, callFlow, flowItems } from "@/lib/studio/call-flow";
import { getStudioFile, studioFileBytes } from "@/lib/studio/store";

const tone = (sec: number, amp = 0.4) => E.clip(24000, Float32Array.from({ length: Math.round(sec * 24000) }, (_, i) => amp * Math.sin(i / 4)));
/** A fake Google: answers every request with `sec` seconds of sound, and keeps what was asked. */
function fakeGoogle(sec = 0.5) {
  const asked: { text?: string; ssml?: string; rate?: number; voice: string }[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    asked.push({ text: b.input.text, ssml: b.input.ssml, rate: b.audioConfig.speakingRate, voice: b.voice.name });
    expect(b.audioConfig.audioEncoding).toBe("LINEAR16");
    return new Response(JSON.stringify({ audioContent: Buffer.from(E.encodeWav(tone(sec))).toString("base64") }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, asked };
}
afterEach(() => { delete process.env.GOOGLE_TTS_API_KEY; clearSettingsCache(); });

describe("Make from Text: voices and speed", () => {
  it("offers every English Chirp 3 HD voice, Puck first; Puck clips start at 95%", () => {
    expect(STUDIO_VOICES[0]).toBe(DEFAULT_STUDIO_VOICE);
    expect(STUDIO_VOICES).toContain("en-GB-Chirp3-HD-Charon");
    expect(STUDIO_VOICES.length).toBe(30 * 4);
    expect(new Set(STUDIO_VOICES).size).toBe(STUDIO_VOICES.length);
    expect(PUCK_SPEED_DEFAULT).toBe(95);
    expect(SETTING_DEFAULTS.studioPuckSpeed).toBe("95");
    expect(configDef("studioPuckSpeed")!.rule!("95")).toBeNull();
    expect(configDef("studioPuckSpeed")!.rule!("300")).not.toBeNull();
    expect(configDef("studioTemplates")!.rule!("not json")).not.toBeNull();
    expect(TTS_PRICE).toMatch(/\$30 per 1 million characters/);
  });
});

describe("Make from Text: text checks (item 30)", () => {
  it("stops contractions and numeric dates", () => {
    expect(textBlocked(checkText("We're closed today."))).toBe(true);
    expect(textBlocked(checkText("We are closed on 12/6."))).toBe(true);
    expect(textBlocked(checkText("We are closed on December 6."))).toBe(true);
    expect(textBlocked(checkText("We are closed on the 6th."))).toBe(true);
    expect(textBlocked(checkText("We are closed on Sunday, December sixth."))).toBe(false);
    expect(checkText("We are closed on Sunday, December sixth.")).toEqual([]);
  });
  it("warns on a date without the weekday, Oops, sorry twice, and 'we will be happy to help you'", () => {
    const w = (t: string) => checkText(t).map((c) => c.level + ":" + c.message);
    expect(w("We are closed on December sixth.")[0]).toMatch(/^warn:.*day of the week/);
    expect(w("Oops, that key is not right.")[0]).toMatch(/^warn:.*Oops/);
    expect(w("Sorry. We are sorry.")[0]).toMatch(/^warn:.*more than once/);
    expect(w("We will be happy to help you.")[0]).toMatch(/^warn:.*happy to help/);
    expect(textBlocked(checkText("Oops."))).toBe(false);
  });
  it("writes a date the phone way", () => {
    expect(spokenDate("2026-12-06")).toBe("Sunday, December sixth");
    expect(spokenDate("2026-12-21")).toBe("Monday, December twenty-first");
  });
});

describe("Make from Text: pauses, stress, speed for one part (item 24) and templates (item 29)", () => {
  it("turns marks into parts and SSML, and keeps the plain words", () => {
    const t = "Thank you. [pause 1.5] Press *one* to book. {slow: Please listen closely.}";
    expect(plainWords(t)).toBe("Thank you. Press one to book. Please listen closely.");
    expect(marksToSsml(t)).toBe('<speak>Thank you. <break time="1500ms"/> Press <emphasis level="strong">one</emphasis> to book. <prosody rate="90%">Please listen closely.</prosody></speak>');
    expect(ttsParts(t, 95)).toEqual([
      { text: "Thank you.", rate: 0.95, stress: false, pauseAfter: 1.5 },
      { text: "Press", rate: 0.95, stress: false, pauseAfter: 0 },
      { text: "one", rate: 0.95, stress: true, pauseAfter: 0 },
      { text: "to book.", rate: 0.95, stress: false, pauseAfter: 0 },
      { text: "Please listen closely.", rate: 0.95 * 0.9, stress: false, pauseAfter: 0 },
    ]);
    expect(ttsParts("One two three.", 100)).toEqual([{ text: "One two three.", rate: 1, stress: false, pauseAfter: 0 }]);
  });
  it("fills templates and lists what is missing", () => {
    const [tp] = cleanTemplates([{ name: "Closed", text: "We are closed on {{day}}. We open again on {{ Open Day }}.", samples: { day: "Sunday, December sixth" } }, { name: "" }]);
    expect(templateParts(tp.text)).toEqual(["day", "open day"]);
    expect(fillTemplate(tp.text, tp.samples)).toEqual({ text: "We are closed on Sunday, December sixth. We open again on {{Open Day}}.", missing: ["open day"] });
  });
});

describe("Make from Text: making a clip", () => {
  it("is refused while the paid Make Recording switch is off (today), and nothing is called", async () => {
    const g = fakeGoogle();
    const r = await makeClipFromText({ text: "Thank you for calling.", voice: DEFAULT_STUDIO_VOICE, speed: 95 }, 1, g.f);
    expect(r).toMatchObject({ ok: false });
    expect(g.asked).toHaveLength(0);
  });

  it("with the switch and the key: pronunciation used, pauses exact, saved as a draft with the exact words", async () => {
    await saveSetting("makeRecordingOn", true, null, "test");
    await saveSetting("pronunciations", JSON.stringify([{ written: "Kiryas Joel", spoken: "Keer-yas Joel", on: true }]) as never, null, "test");
    clearSettingsCache();
    process.env.GOOGLE_TTS_API_KEY = "test";
    const g = fakeGoogle(0.5);
    const text = "We deliver to Kiryas Joel. [pause 1] Thank you.";
    const r = await makeClipFromText({ text, voice: DEFAULT_STUDIO_VOICE, speed: 95 }, 1, g.f);
    expect(r.ok).toBe(true);
    expect(g.asked.map((a) => a.text)).toEqual(["We deliver to Keer-yas Joel.", "Thank you."]);
    expect(g.asked.every((a) => a.rate === 0.95 && a.voice === DEFAULT_STUDIO_VOICE)).toBe(true);
    const f = (await getStudioFile((r as { id: number }).id))!;
    expect(f).toMatchObject({ source: "tts", text, textStatus: "draft", voice: DEFAULT_STUDIO_VOICE, speedPercent: 95 });
    const clip = E.decodeWav(new Uint8Array((await studioFileBytes(f.id))!));
    expect(E.seconds(clip)).toBeCloseTo(2, 2); // 0.5 + 1 s pause + 0.5
    // a warning needs Make Anyway; a stop is never made
    expect(await makeClipFromText({ text: "Oops, try again.", voice: DEFAULT_STUDIO_VOICE, speed: 95 }, 1, g.f)).toMatchObject({ ok: false });
    expect(await makeClipFromText({ text: "Oops, try again.", voice: DEFAULT_STUDIO_VOICE, speed: 95, overrideWarnings: true }, 1, g.f)).toMatchObject({ ok: true });
    expect(await makeClipFromText({ text: "We're closed.", voice: DEFAULT_STUDIO_VOICE, speed: 95, overrideWarnings: true }, 1, g.f)).toMatchObject({ ok: false });
    expect(await makeClipFromText({ text: "Hello.", voice: "fr-FR-Chirp3-HD-Puck", speed: 95 }, 1, g.f)).toMatchObject({ ok: false, message: "Choose an English Google voice." });
  });

  it("replaces one word in the same voice and speed (item 22), and finds where words are", async () => {
    await saveSetting("makeRecordingOn", true, null, "test");
    clearSettingsCache();
    process.env.GOOGLE_TTS_API_KEY = "test";
    const g = fakeGoogle(0.3);
    const r = await makeWord("eight", DEFAULT_STUDIO_VOICE, 95, g.f);
    expect(r.ok).toBe(true);
    expect(g.asked[0]).toMatchObject({ text: "eight", rate: 0.95 });
    const said = E.join([E.silence(24000, 0.2), tone(0.4), E.silence(24000, 0.2), tone(0.8), E.silence(24000, 0.2)]);
    const times = wordTimes(said, ["Press", "eleven"]);
    expect(times).toHaveLength(2);
    expect(times[0].from).toBeCloseTo(0.2, 1);
    expect(times[0].to).toBeCloseTo(0.7, 1);
    expect(times[1].to).toBeCloseTo(1.6, 1);
  });
});

describe("Call flow player (item 34)", () => {
  it("reads recordings, pauses, the computer voice and where a key goes", () => {
    const xml = '<Response><Gather action="https://x.com/api/voice/menu-key?a=1&amp;b=2" timeout="5"><Play>https://x.com/api/voice-audio/prompt/12?sig=abc</Play><Play>https://x.com/pause-500ms.wav</Play><Say>Hello there</Say></Gather><Redirect>https://x.com/api/voice/menu</Redirect></Response>';
    expect(flowItems(xml)).toEqual([
      { kind: "play", url: "/api/voice-audio/prompt/12?sig=abc", label: "12" },
      { kind: "pause", ms: 500 },
      { kind: "say", text: "Hello there" },
      { kind: "listen", action: "https://x.com/api/voice/menu-key?a=1&b=2", timeout: 5 },
      { kind: "end", text: "Goes on to menu" },
    ]);
    const a = actionOf("https://x.com/api/voice/menu-key?a=1&b=2")!;
    expect(a.action).toBe("menu-key");
    expect(a.query.get("b")).toBe("2");
  });

  it("runs the main menu and a key as a preview call", async () => {
    const r = await callFlow("menu", ["1"]);
    expect(r!.steps.length).toBeGreaterThanOrEqual(1);
    expect(r!.steps[0].items.some((i) => i.kind === "play" || i.kind === "say")).toBe(true);
    expect(await callFlow("not_a_screen", [])).toBeNull();
  });
});
