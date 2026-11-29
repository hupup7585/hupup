/*
 * A simulated phone call, in process (deep check Nov 29, 2026, phone only). It plays the part of Twilio: starts at
 * "incoming", follows every <Redirect>, answers every <Gather> with the next scripted key (null = no key: the step after
 * the Gather runs, as when Twilio times out), answers <Dial>, <Enqueue> and <Record> with the given results, and stops at
 * <Hangup> (or when the script runs out at a Gather: the caller hangs up). Every step's action and the lines it speaks
 * are kept, so a test can check the whole journey and the driver can flag the things a real caller would hit:
 * a crash (the tech_error line), a step with no way on (dead end), or a loop (too many steps without a key).
 */
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

export type Step = { action: string; query: string; body: Record<string, string>; said: string[]; xml: string };
export type CallResult = { steps: Step[]; ended: "hangup" | "script_done" | "loop" | "dead_end"; problems: string[] };
export type DialAnswer = { DialCallStatus?: string; DialCallSid?: string; [k: string]: string | undefined };

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const TECH = PROMPTS.tech_error.text.slice(0, 40);

/** "https://x/api/voice/<action>?a=1" -> { action, query } */
export function target(u: string): { action: string; query: string } {
  const m = decode(u).match(/\/api\/voice\/([^?"]+)\??([^"]*)/);
  if (!m) throw new Error(`not a voice URL: ${u}`);
  return { action: m[1], query: m[2] };
}

/** The lines a step speaks: <Say> text, and the slot or file of each <Play>. */
export function saidIn(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<(Say|Play)\b[^>]*>([^<]*)<\/\1>/g)) out.push(m[1] === "Say" ? decode(m[2]) : `[play ${decode(m[2]).replace(/^.*\/(prompt-recordings?|voice-audio|music)\//, "").split("?")[0]}]`);
  return out;
}

export async function simulateCall(opts: Parameters<typeof playCall>[0]): Promise<CallResult> {
  const r = await playCall(opts);
  // Twilio's status callback when the call is over (the caller hung up, or the line did): what the call left behind
  // (a cart for welcome back, a missed call) is saved then
  if (opts.endCall !== false) await handleCallStatus(opts.sid, "completed").catch((e) => r.problems.push(`call status: THROWS ${(e as Error).message}`));
  return r;
}

async function playCall(opts: {
  sid: string;
  from: string;
  keys: (string | null)[];
  start?: { action: string; query?: string };
  /** answer for a <Dial> (default completed), by the step that dialed */
  dial?: (step: Step) => DialAnswer;
  /** answer for a <Record> (default a 5-second recording) */
  record?: (step: Step) => Record<string, string>;
  /** called before each request (to change the clock, the database, Sola's report ...) */
  before?: (action: string, n: number) => Promise<void> | void;
  maxSteps?: number;
  /** false: leave the call open (no status callback at the end) */
  endCall?: boolean;
}): Promise<CallResult> {
  const keys = [...opts.keys];
  const steps: Step[] = [];
  const problems: string[] = [];
  let next: { action: string; query: string; body: Record<string, string> } | null = { action: opts.start?.action ?? "incoming", query: opts.start?.query ?? "", body: {} };
  let sinceKey = 0;
  const max = opts.maxSteps ?? 400;
  while (next) {
    if (steps.length >= max) return { steps, ended: "loop", problems: [...problems, `more than ${max} steps`] };
    await opts.before?.(next.action, steps.length);
    let xml: string;
    try {
      xml = await handleVoice({ action: next.action, query: new URLSearchParams(next.query), body: { CallSid: opts.sid, From: opts.from, ...next.body }, callSid: opts.sid, from: opts.from });
    } catch (e) {
      problems.push(`${next.action}: THROWS ${(e as Error).message.split("\n")[0]}`);
      return { steps, ended: "dead_end", problems };
    }
    const step: Step = { ...next, said: saidIn(xml), xml };
    steps.push(step);
    if (xml.includes(TECH) || step.said.some((l) => l.includes(TECH))) problems.push(`${next.action}?${next.query}: tech_error line`);
    if (++sinceKey > 60) return { steps, ended: "loop", problems: [...problems, `60 steps with no key at ${next.action}`] };
    const gather = xml.match(/<Gather\b[^>]*\baction="([^"]+)"[^>]*>/);
    const after = gather ? xml.slice(xml.indexOf("</Gather>") + 9) : xml;
    const redirect = after.match(/<Redirect\b[^>]*>([^<]+)<\/Redirect>/);
    const dial = xml.match(/<Dial\b[^>]*\baction="([^"]+)"[^>]*>/);
    const enqueue = xml.match(/<Enqueue\b[^>]*\baction="([^"]+)"[^>]*>/);
    const rec = xml.match(/<Record\b[^>]*\baction="([^"]+)"[^>]*\/?>/);
    if (gather) {
      if (!keys.length) return { steps, ended: "script_done", problems };
      const k = keys.shift()!;
      sinceKey = 0;
      if (k !== null) {
        // "say:<words>" = the caller speaks (the speech result arrives on the menu's action, as on a speech menu)
        next = { ...target(gather[1]), body: k.startsWith("say:") ? { SpeechResult: k.slice(4), Confidence: "0.9" } : { Digits: k } };
        continue;
      }
      if (/actionOnEmptyResult="true"/.test(gather[0])) {
        next = { ...target(gather[1]), body: { Digits: "" } };
        continue;
      }
      // Twilio goes on to the next verb after the menu: a recording (voicemail tone) or a dial there is the way on
      // (website session, Nov 29, 2026: the random-key fuzz flagged cs-closed, whose Record follows its menu)
      if (!redirect && !xml.includes("<Hangup") && !/<(Record|Dial|Enqueue)\b/.test(after)) {
        // Twilio goes on to the next verb; nothing after the Gather = the call ends (a dead end for the caller)
        problems.push(`${step.action}?${step.query}: no step after the menu when no key is pressed`);
        return { steps, ended: "dead_end", problems };
      }
    }
    if (rec && (!gather || /<Record\b/.test(xml.slice(xml.indexOf("</Gather>") + 9)))) {
      next = { ...target(rec[1]), body: opts.record?.(step) ?? { RecordingUrl: "https://api.twilio.com/rec/RE1", RecordingSid: "RE1", RecordingDuration: "5" } };
      continue;
    }
    if (dial) {
      next = { ...target(dial[1]), body: Object.fromEntries(Object.entries(opts.dial?.(step) ?? { DialCallStatus: "completed" }).filter(([, v]) => v !== undefined)) as Record<string, string> };
      continue;
    }
    if (enqueue) {
      next = { ...target(enqueue[1]), body: { QueueResult: "bridged" } };
      continue;
    }
    if (redirect) {
      next = { ...target(redirect[1]), body: {} };
      continue;
    }
    if (xml.includes("<Hangup")) return { steps, ended: "hangup", problems };
    problems.push(`${step.action}?${step.query}: no next step and no hang-up`);
    return { steps, ended: "dead_end", problems };
  }
  return { steps, ended: "hangup", problems };
}

/** A readable transcript (for a failing test's message). */
export const transcript = (r: CallResult) => r.steps.map((s) => `${s.action}${s.query ? `?${s.query}` : ""}${s.body.Digits !== undefined ? ` [${s.body.Digits}]` : ""}: ${s.said.join(" | ").slice(0, 2000)}`).join("\n");
