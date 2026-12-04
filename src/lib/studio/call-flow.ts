/**
 * Recording Studio item 34, the call flow player: every recording a caller hears on a menu path, in order, with the
 * live pauses between them. It runs the real phone flow as a preview call (nothing is saved, nothing shows in the call
 * log), starting on a screen and pressing the keys the Owner chooses, and turns the phone instructions into a play list.
 */
export type FlowItem =
  | { kind: "play"; url: string; label: string }
  | { kind: "pause"; ms: number }
  | { kind: "say"; text: string }
  | { kind: "listen"; action: string; timeout: number }
  | { kind: "end"; text: string };

const unescape = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];

/** The play list from one phone reply (TwiML), in the order the caller hears it. */
export function flowItems(xml: string): FlowItem[] {
  const out: FlowItem[] = [];
  for (const m of xml.matchAll(/<(Say|Play|Gather|Pause|Redirect|Hangup|Dial)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>|>)/g)) {
    const [, tag, attrs, , inner = ""] = m;
    if (tag === "Say") out.push({ kind: "say", text: unescape(inner) });
    else if (tag === "Play") {
      const u = unescape(inner).trim();
      const ms = u.match(/pause-(\d+)ms|\/voice-audio\/silence\/(\d+)/);
      if (ms) out.push({ kind: "pause", ms: Number(ms[1] ?? ms[2]) });
      else out.push({ kind: "play", url: u.replace(/^https?:\/\/[^/]+/, ""), label: u.replace(/^.*\//, "").split("?")[0] });
    } else if (tag === "Pause") out.push({ kind: "pause", ms: Number(attr(attrs, "length") ?? 1) * 1000 });
    else if (tag === "Gather") {
      out.push(...flowItems(inner));
      out.push({ kind: "listen", action: unescape(attr(attrs, "action") ?? ""), timeout: Number(attr(attrs, "timeout") ?? 5) });
    } else if (tag === "Hangup") out.push({ kind: "end", text: "The call ends" });
    else if (tag === "Dial") out.push({ kind: "end", text: "Connects the call to a phone number" });
    else if (tag === "Redirect") out.push({ kind: "end", text: `Goes on to ${unescape(inner).replace(/^.*\/api\/voice\//, "").split("?")[0]}` });
  }
  return out;
}

/** The step and its query from a phone instruction address (".../api/voice/book?x=1" -> book, x=1). */
export function actionOf(u: string): { action: string; query: URLSearchParams } | null {
  const m = unescape(u).match(/\/api\/voice\/([^?#]+)(?:\?([^#]*))?/);
  return m ? { action: decodeURIComponent(m[1]), query: new URLSearchParams(m[2] ?? "") } : null;
}

export const FLOW_MAX_KEYS = 10;

/** Runs a screen and then each key in turn as one preview call. Null when the screen cannot start fresh. */
export async function callFlow(screen: string, keys: string[]): Promise<{ steps: { at: string; items: FlowItem[] }[] } | null> {
  const { LIVE_PREVIEW_SCREENS } = await import("@/lib/ivr/screen-preview");
  if (!LIVE_PREVIEW_SCREENS.includes(screen)) return null;
  const { handleVoice } = await import("@/lib/ivr/flow");
  const { PREVIEW_PREFIX } = await import("@/lib/ivr/preview");
  const { randomUUID } = await import("node:crypto");
  const sid = `${PREVIEW_PREFIX}${randomUUID()}`;
  const steps: { at: string; items: FlowItem[] }[] = [];
  let xml = await handleVoice({ action: screen, query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "" });
  steps.push({ at: screen, items: flowItems(xml) });
  for (const key of keys.slice(0, FLOW_MAX_KEYS)) {
    if (!/^[0-9*#]{1,12}$/.test(key)) break;
    const listen = [...steps[steps.length - 1].items].reverse().find((i): i is Extract<FlowItem, { kind: "listen" }> => i.kind === "listen");
    const next = listen ? actionOf(listen.action) : null;
    if (!next) break;
    xml = await handleVoice({ action: next.action, query: next.query, body: { CallSid: sid, Digits: key }, callSid: sid, from: "" });
    steps.push({ at: `${next.action} (key ${key})`, items: flowItems(xml) });
  }
  return { steps };
}
