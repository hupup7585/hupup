/**
 * Sola hang-up helper (Abraham, Nov 18, 2026, option a). Free Cloudflare plan: a Worker and one Durable Object per card
 * try. Twilio sends it the audio of the call to Sola PhonePay (Media Streams). It never decides the result: Sola's
 * record does (our site checks it every second). It only times the hang-up:
 *  - after our site says Sola's record shows approved or declined (POST /result/<try>), it waits until Sola has been
 *    quiet for about half a second (the end of Sola's sentence), then asks our site to hang up the call to Sola;
 *  - silence check: no Sola voice, no caller key tones and no result for N seconds (Admin setting, 20 to start): it asks
 *    our site to check Sola's record once more. It never hangs up (Abraham, Dec 3, 2026): no result = look again after
 *    the same silence; a stuck call ends at the payment call's normal time limit.
 * No card digits are kept or sent anywhere: the audio is only measured for loudness, never stored or transcribed.
 * Our site's addresses (signed by our site) arrive in the stream's start message.
 * Key (deep check Nov 27, item 18; P1 item 3, Dec 3, 2026): every /stream and /result address carries a key made from
 * the try number and our site's helper key, which changes by itself every few days (Admin, 45 to start). The Worker
 * keeps no copy of it: it asks our site (SITE_URL, in wrangler.sola-listen.toml) whether the key is good, so a key
 * change needs nothing done here and there is no downtime. A wrong key, or our site not answering: 403, so nobody else
 * can open a stream or end a payment call.
 *
 * Sola word listener (Abraham approved, Dec 3, 2026, 7:58 PM ET; Admin switch solaWordsOn, Off): only when our site
 * sends words=1 in the start message. Then, besides everything above (kept as the backup, unchanged), the helper
 * listens to SOLA'S SIDE ONLY (the solaTrack; the caller's side is never buffered or sent, so a caller saying
 * "approved" counts for nothing). Each stretch of Sola talking (ended by a half-second pause) is sent to our site,
 * which turns it into words with Google Speech-to-Text (data logging off) and answers only: approved, declined or
 * nothing, and the digits of the reference number. A stretch with key tones in it (or a caller key press during it)
 * is dropped and never sent, so card digits never reach speech recognition; nothing is stored or logged here.
 *  - Sola says declined: our site is told at once (it hangs up the Sola call before Sola offers to enter the card again).
 *  - Sola says approved: the helper waits for the reference number, and once Sola pauses after it (refPauseMs) our site
 *    is told the number (it saves it and hangs up the Sola call right after it was read).
 *  - Anything unclear, slow or failed: nothing is told, and today's way (Sola's record + the loudness end) decides.
 */

const VOICE_RMS = 700; // 16-bit loudness that counts as someone talking (phone audio)
const RATE = 8000; // phone audio: 8,000 mu-law bytes a second
const SEG_MIN_BYTES = 0.3 * RATE; // shorter than 0.3 s: not a word worth sending
const SEG_MAX_BYTES = 15 * RATE; // a long stretch is sent in pieces of 15 s at most
const DTMF_ROWS = [697, 770, 852, 941];
const DTMF_COLS = [1209, 1336, 1477, 1633];

/** One mu-law byte to 16-bit linear. */
function ulaw(b) {
  b = ~b & 0xff;
  const sign = b & 0x80;
  const exponent = (b >> 4) & 0x07;
  const mantissa = b & 0x0f;
  let s = ((mantissa << 3) + 0x84) << exponent;
  s -= 0x84;
  return sign ? -s : s;
}

/** Power of one frequency in the samples (Goertzel). */
function goertzel(x, f) {
  const k = 2 * Math.cos((2 * Math.PI * f) / RATE);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const s0 = x[i] + k * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return s1 * s1 + s2 * s2 - k * s1 * s2;
}

/**
 * A key tone in this frame (binary mu-law string)? One strong row tone and one strong column tone, each carrying a
 * large share of the frame's energy (speech spreads its energy; a key tone is two pure notes).
 */
export function frameHasKeyTone(bin) {
  if (bin.length < 80) return false;
  const x = new Array(bin.length);
  let e = 0;
  for (let i = 0; i < bin.length; i++) {
    x[i] = ulaw(bin.charCodeAt(i));
    e += x[i] * x[i];
  }
  if (Math.sqrt(e / bin.length) < 300) return false;
  const share = (fs) => Math.max(...fs.map((f) => goertzel(x, f))) / (e * (bin.length / 4));
  return share(DTMF_ROWS) > 0.3 && share(DTMF_COLS) > 0.3;
}

/** Loudness (RMS) of a base64 mu-law frame. */
export function frameRms(b64) {
  const bin = atob(b64);
  if (!bin.length) return 0;
  let sum = 0;
  for (let i = 0; i < bin.length; i++) {
    const v = ulaw(bin.charCodeAt(i));
    sum += v * v;
  }
  return Math.sqrt(sum / bin.length);
}

export class SolaListen {
  constructor(state) {
    this.state = state;
    this.ws = null;
    this.urls = null; // { hangup, silence } from our site (signed)
    this.solaTrack = "inbound";
    this.pauseMs = 500;
    this.silenceMs = 20000;
    this.maxUntil = 0; // P1 item 4: the longest time it listens (Admin)
    this.lastSola = 0;
    this.lastActivity = Date.now();
    this.resultAt = 0;
    this.done = false;
    this.silenceAsked = false;
    this.timer = null;
    this.resetWords();
  }

  /** The word listener's state for one stream (Off unless our site sent words=1). */
  resetWords() {
    this.words = null; // { url, heard, refPauseMs, refWaitMs } from our site
    this.seg = ""; // Sola's side of the current stretch (binary mu-law); never kept after it is sent
    this.segTainted = false; // a key tone in it: never sent
    this.toneFrames = 0;
    this.pending = 0;
    this.chain = Promise.resolve();
    this.approvedAt = 0;
    this.ref = "";
    this.wordsDone = false;
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (req.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      this.accept(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname.startsWith("/result/")) {
      // Sola's record shows approved or declined: hang up at the end of Sola's sentence
      if (!this.resultAt) this.resultAt = Date.now();
      return Response.json({ listening: Boolean(this.ws && this.urls) && !this.done });
    }
    return new Response("Not found", { status: 404 });
  }

  accept(ws) {
    ws.accept();
    if (this.timer) clearInterval(this.timer);
    // A new stream for this try (the backup number): start fresh; a result already in still counts
    this.ws = ws;
    this.urls = null;
    this.lastSola = 0;
    this.done = false;
    this.silenceAsked = false;
    this.lastActivity = Date.now();
    this.resetWords();
    ws.addEventListener("message", (ev) => this.onMessage(ev.data));
    ws.addEventListener("close", () => this.ws === ws && this.stop());
    ws.addEventListener("error", () => this.ws === ws && this.stop());
    this.timer = setInterval(() => this.tick(), 100);
  }

  onMessage(data) {
    let m;
    try {
      m = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data));
    } catch {
      return;
    }
    const now = Date.now();
    if (m.event === "start") {
      const p = (m.start && m.start.customParameters) || {};
      this.urls = { hangup: p.hangup, silence: p.silence };
      this.solaTrack = p.solaTrack === "outbound" ? "outbound" : "inbound";
      this.pauseMs = Number(p.pauseMs) || 500;
      this.silenceMs = (Number(p.silenceSec) || 20) * 1000;
      this.maxUntil = now + (Number(p.maxSec) || 600) * 1000;
      this.lastActivity = now;
      if (p.words === "1" && p.wordsUrl && p.heard) this.words = { url: p.wordsUrl, heard: p.heard, refPauseMs: Number(p.refPauseMs) || 1000, refWaitMs: (Number(p.refWaitSec) || 15) * 1000 };
    } else if (m.event === "media" && m.media) {
      const loud = frameRms(m.media.payload) >= VOICE_RMS;
      const sola = (m.media.track || "inbound") === this.solaTrack;
      if (loud) {
        this.lastActivity = now; // Sola talking, or the caller's key tones
        if (sola) this.lastSola = now;
      }
      // Word listener: Sola's side only. The caller's side is never kept or sent.
      if (this.words && !this.wordsDone && sola) this.feed(m.media.payload, loud);
    } else if (m.event === "dtmf") {
      this.lastActivity = now;
      if (this.seg) this.segTainted = true; // a key pressed during this stretch: it is never sent
    } else if (m.event === "stop") {
      this.stop();
    }
  }

  /** Adds one frame of Sola's side to the current stretch (only while Sola talks, and the quiet right after). */
  feed(payload, loud) {
    let bin;
    try {
      bin = atob(payload);
    } catch {
      return;
    }
    // two frames in a row with a key tone (40 ms) = key tones on Sola's side: this stretch is never sent
    this.toneFrames = frameHasKeyTone(bin) ? this.toneFrames + 1 : 0;
    if (this.toneFrames >= 2) this.segTainted = true;
    if (!this.seg && !loud) return;
    this.seg += bin;
    if (this.seg.length >= SEG_MAX_BYTES) this.flush();
  }

  /** Sends the finished stretch to our site for its words (or drops it: too short, or key tones in it). */
  flush() {
    const seg = this.seg;
    const tainted = this.segTainted;
    this.seg = "";
    this.segTainted = false;
    if (tainted || seg.length < SEG_MIN_BYTES || this.wordsDone) return;
    const audio = btoa(seg);
    const after = this.approvedAt ? 1 : 0;
    this.pending++;
    this.chain = this.chain.then(async () => {
      const r = await this.call(this.words.url, { audio, after });
      this.pending--;
      this.onWords(r);
    });
  }

  /** Our site's answer for one stretch: { word: "approved" | "declined" | null, digits: "..." }. */
  onWords(r) {
    if (this.wordsDone || this.done || !r) return;
    if (r.word === "declined") {
      // hang up at once, before Sola offers to enter the card again
      this.wordsDone = true;
      this.done = true;
      this.call(this.words.heard, { word: "declined" });
      return;
    }
    if (r.word === "approved" && !this.approvedAt) this.approvedAt = Date.now();
    if (this.approvedAt && typeof r.digits === "string") this.ref += r.digits.replace(/\D/g, "");
  }

  /** Word listener: after approved and the reference number, Sola's pause = hang up now (our site does it). */
  wordsTick(now) {
    if (!this.words || this.wordsDone) return;
    if (this.seg && now - this.lastSola >= this.pauseMs) this.flush();
    if (!this.approvedAt) return;
    if (this.ref.length >= 4 && this.ref.length <= 20 && !this.pending && !this.seg && now - this.lastSola >= this.words.refPauseMs) {
      this.wordsDone = true;
      this.done = true;
      this.call(this.words.heard, { word: "approved", ref: this.ref });
      return;
    }
    // no reference number heard in time: give up; today's way (Sola's record) decides, as before
    if (now - this.approvedAt > this.words.refWaitMs) this.wordsDone = true;
  }

  tick() {
    if (this.done || !this.urls) return;
    const now = Date.now();
    // P1 item 4: past the longest listening time: stop listening (nothing is hung up; the call's own time limit applies)
    if (this.maxUntil && now > this.maxUntil) {
      this.stop();
      return;
    }
    this.wordsTick(now);
    if (this.done) return;
    // After the result: Sola quiet for about half a second = the end of its sentence
    if (this.resultAt && now - this.lastSola >= this.pauseMs && now - this.resultAt >= 200) {
      this.done = true;
      this.call(this.urls.hangup);
      return;
    }
    // Silence check (only before a result): nobody talking, no keys, for the set seconds
    if (!this.resultAt && !this.silenceAsked && now - this.lastActivity >= this.silenceMs) {
      this.silenceAsked = true;
      this.call(this.urls.silence).then((r) => {
        // Our site found a result after all: hang up at the end of Sola's sentence, as usual
        if (r && r.result) this.resultAt = Date.now();
        else {
          // P1 silence fix (Dec 3, 2026): nothing is hung up; keep listening and check again after the same silence
          this.lastActivity = Date.now();
          this.silenceAsked = false;
        }
      });
    }
  }

  async call(url, body) {
    if (!url) return null;
    try {
      const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) } : { method: "POST" });
      return await r.json().catch(() => null);
    } catch {
      return null;
    }
  }

  stop() {
    this.done = true;
    this.seg = ""; // nothing of the call is kept
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.ws = null;
  }
}

/** The key for one try: the first 32 hex characters of HMAC-SHA256(secret, "sola-listen:<try>") (same as our site). */
export async function tryKey(secret, tryId) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`sola-listen:${tryId}`)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

const CHECKED = new Map(); // "<try>:<key>" -> time it was found good (this Worker copy only; 10 minutes)

/** P1 item 3: our site says whether this is the try's key (the key changes by itself there; no copy is kept here). */
export async function keyIsGood(env, tryId, key, fetcher = fetch) {
  const k = `${tryId}:${key}`;
  const at = CHECKED.get(k);
  if (at && Date.now() - at < 600_000) return true;
  const site = String(env.SITE_URL || "").replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(site)) return false;
  try {
    const r = await fetcher(`${site}/api/voice-watch/sola-listen?a=${tryId}&do=key&k=${key}`, { method: "POST", signal: AbortSignal.timeout(4000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok === true) {
      // keep only keys checked in the last 10 minutes (this copy of the Worker can run for a long time)
      for (const [old, t] of CHECKED) if (Date.now() - t >= 600_000) CHECKED.delete(old);
      CHECKED.set(k, Date.now());
      return true;
    }
  } catch {
    /* our site did not answer: refused (the call goes on with the watcher's own timing) */
  }
  return false;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/(stream|result)\/(\d+)\/([0-9a-f]{32})$/);
    if (!m) return new Response("Hup Up Attractions", { status: 200 });
    // A wrong key (or our site not answering): nothing is opened or ended
    if (!(await keyIsGood(env, m[2], m[3]))) return new Response("Forbidden", { status: 403 });
    const stub = env.LISTEN.get(env.LISTEN.idFromName(`try-${m[2]}`));
    return stub.fetch(req);
  },
};
