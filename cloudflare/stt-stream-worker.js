/**
 * Google speech relay (Abraham, Dec 3, 2026, 8:34 PM ET). Free Cloudflare Workers plan, no Durable Object, no storage.
 * Twilio streams the caller's side of ONE speaking step here (Media Streams, inbound track). The relay only holds that
 * step's audio in memory while the stream is open; when Twilio stops the stream (our site stops it as soon as the
 * step's answer arrives), it sends the audio once to our site (the "back" address from the stream's start message),
 * together with the step's signed token, and forgets it. It never stores, logs or types up anything itself: our site
 * checks the token and calls Google. At most the last 55 seconds are kept.
 * Deploy (free):
 *   npx wrangler deploy --config cloudflare/wrangler.stt.toml
 * then set STT_STREAM_URL in Vercel to wss://<the worker's address>/stt
 */

const MAX_BYTES = 8000 * 55;

/** Decodes Twilio's base64 audio frame (8 kHz mu-law). */
function frameBytes(b64) {
  const s = atob(b64 || "");
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** One step's audio, kept in memory only until the stream stops. */
export class StepAudio {
  constructor() {
    this.parts = [];
    this.bytes = 0;
    this.start = null;
    this.sent = false;
  }
  onMessage(data) {
    let m;
    try {
      m = JSON.parse(String(data));
    } catch {
      return null;
    }
    if (m.event === "start") {
      const p = (m.start && m.start.customParameters) || {};
      // Twilio's start message carries our parameters (the stream name is one of them, the start message has no name)
      this.start = { callSid: String(p.callSid || (m.start && m.start.callSid) || ""), name: String(p.name || ""), token: String(p.token || ""), hints: String(p.hints || ""), back: String(p.back || "") };
      return null;
    }
    if (m.event === "media" && m.media && (!m.media.track || m.media.track === "inbound")) {
      const b = frameBytes(m.media.payload);
      this.parts.push(b);
      this.bytes += b.length;
      while (this.bytes > MAX_BYTES && this.parts.length > 1) this.bytes -= this.parts.shift().length;
      return null;
    }
    if (m.event === "stop") return this.delivery();
    return null;
  }
  /** The one delivery for our site (null if already sent or the start message was missing). */
  delivery() {
    if (this.sent || !this.start || !/^https:\/\/[^\s]+$/.test(this.start.back)) return null;
    this.sent = true;
    const all = new Uint8Array(this.bytes);
    let at = 0;
    for (const p of this.parts) {
      all.set(p, at);
      at += p.length;
    }
    this.parts = [];
    let bin = "";
    for (let i = 0; i < all.length; i += 0x8000) bin += String.fromCharCode.apply(null, all.subarray(i, i + 0x8000));
    return { url: this.start.back, body: { callSid: this.start.callSid, name: this.start.name, token: this.start.token, hints: this.start.hints, audio: btoa(bin) } };
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname !== "/stt" || req.headers.get("Upgrade") !== "websocket") return new Response("Hup Up Attractions", { status: 200 });
    const pair = new WebSocketPair();
    const ws = pair[1];
    ws.accept();
    const step = new StepAudio();
    const send = (d) => {
      if (!d) return;
      const p = fetch(d.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d.body) }).catch(() => null);
      if (ctx && ctx.waitUntil) ctx.waitUntil(p);
    };
    ws.addEventListener("message", (ev) => send(step.onMessage(ev.data)));
    ws.addEventListener("close", () => send(step.delivery()));
    ws.addEventListener("error", () => send(step.delivery()));
    return new Response(null, { status: 101, webSocket: pair[0] });
  },
};
