import { TZ as BUSINESS_TZ } from "@/lib/dates";
import { alertName, alertNamesFirstFirst, nameForAlerts } from "@/lib/name-last-first";
import { and, desc, eq, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { sendEmail, sendSms } from "@/lib/notify";
import { formatPhone, toE164 } from "@/lib/phone";
import { getTwilio } from "@/lib/twilio-client";
import { voicemailPlayLink } from "@/lib/signed-link";
import { getSettings } from "@/lib/settings";

/**
 * Hotline voicemail (plan Round 1, Main box). Audio stays in Twilio; staff play and download it through
 * /api/admin/voicemail/[id]/audio (signed in), so there is no public link and no extra storage service.
 */
export type VoicemailBox = typeof schema.voicemailBoxes.$inferSelect;
export type Voicemail = typeof schema.voicemails.$inferSelect;

/** The Main box, created on first use with the owner as the default recipient. */
export async function mainBox(): Promise<VoicemailBox> {
  const [box] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.isMain, true)).limit(1);
  if (box) return box;
  const owner = toE164(config.adminPhone());
  const email = process.env.ADMIN_EMAIL || "";
  const [created] = await db
    .insert(schema.voicemailBoxes)
    .values({ name: "Main", isMain: true, notifySms: owner ? [owner] : [], notifyEmail: email ? [email] : [] })
    .returning();
  return created;
}

export async function boxById(id: number | null | undefined): Promise<VoicemailBox> {
  if (id) {
    const [b] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, id)).limit(1);
    if (b) return b;
  }
  return mainBox();
}

/** The voicemail box for a main-menu key (2, 4, 5, 6, 8, and 9 for feedback), made on first use with the Main box's alert recipients. Key 0 uses the Main box. */
export async function boxForKey(key: string | null | undefined, name?: string): Promise<VoicemailBox> {
  if (!key || !["2", "4", "5", "6", "8", "9"].includes(key)) return mainBox();
  const { extensionNumber } = await import("@/lib/ivr/routing");
  // Deep check Nov 28 S17: line 8 (schools and corporate) has no extension number, so its box is just its name, the same
  // rule as extensionLabel (it was "Extension , Schools and Corporate Orders"); item 21: the number from Phone settings
  const num = extensionNumber((await getSettings()) as never, key as "4");
  const label = num ? `Extension ${num}${name ? `, ${name}` : ""}` : name || `Extension ${key}`;
  const [found] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.extensionKey, key)).limit(1);
  if (found) {
    if (name && found.name !== label) {
      const [renamed] = await db.update(schema.voicemailBoxes).set({ name: label }).where(eq(schema.voicemailBoxes.id, found.id)).returning();
      return renamed ?? found;
    }
    return found;
  }
  const main = await mainBox();
  const [created] = await db
    .insert(schema.voicemailBoxes)
    .values({ name: label, extensionKey: key, transcribe: main.transcribe, maxLengthSec: main.maxLengthSec, notifySms: main.notifySms, notifyEmail: main.notifyEmail })
    .onConflictDoNothing({ target: schema.voicemailBoxes.extensionKey })
    .returning();
  if (created) return created;
  const [again] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.extensionKey, key)).limit(1);
  return again;
}

/** The "Delivery instructions" box (Box 34, Abraham, Nov 25, 2026), made on first use with the Main box's alert recipients. */
export async function deliveryInstructionsBox(): Promise<VoicemailBox> {
  const [found] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.extensionKey, "directions")).limit(1);
  if (found) return found;
  const main = await mainBox();
  const [created] = await db
    .insert(schema.voicemailBoxes)
    .values({ name: "Delivery instructions", extensionKey: "directions", transcribe: false, maxLengthSec: 180, notifySms: [], notifyEmail: main.notifyEmail })
    .onConflictDoNothing({ target: schema.voicemailBoxes.extensionKey })
    .returning();
  if (created) return created;
  const [again] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.extensionKey, "directions")).limit(1);
  return again;
}

/**
 * A delivery-instructions message (Box 34): recorded, not transcribed, saved with its booking (order number, name and
 * address in the note), also when the caller hung up mid-message. Saved once per recording.
 */
export async function saveDeliveryInstructions(input: { orderId: number | null; callSid: string | null; from: string | null; recordingSid: string; recordingUrl: string; durationSec: number; ready: boolean }) {
  if (!input.recordingSid || !input.recordingUrl) return null;
  const box = await deliveryInstructionsBox();
  let note: string | null = null;
  if (input.orderId) {
    const [o] = await db.select({ address: schema.orders.deliveryAddress, customerId: schema.orders.customerId }).from(schema.orders).where(eq(schema.orders.id, input.orderId)).limit(1);
    const [c] = o?.customerId ? await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
    const { orderNumber } = await import("@/lib/orders");
    note = [`Order #${orderNumber(input.orderId)}`, c?.name ? await nameForAlerts(c.name) : null, o?.address].filter(Boolean).join(", "); // last name first (Dec 1, 2026)
  }
  const [row] = await db
    .insert(schema.voicemails)
    .values({ boxId: box.id, orderId: input.orderId, callSid: input.callSid, fromNumber: input.from, recordingSid: input.recordingSid, recordingUrl: input.recordingUrl, durationSec: input.durationSec, transcriptionStatus: "off", state: "submitted", ready: input.ready, note })
    .onConflictDoUpdate({ target: schema.voicemails.recordingSid, set: { durationSec: input.durationSec, ...(input.ready ? { ready: true } : {}), ...(input.orderId ? { orderId: input.orderId } : {}) } })
    .returning();
  // Decision 13 (Nov 30, 2026, 10:44 PM ET): the staff email with the mp3 attached goes out as soon as the audio file is
  // ready (before, only the 15-minute sweep sent it); once per message
  if (row?.ready) await maybeNotify(row.id).catch((e) => console.error("[delivery note alert]", (e as Error).message));
  return row ?? null;
}

/** The delivery-instructions messages of one booking (newest first), for the order page. */
export async function deliveryInstructionsFor(orderId: number, staff?: { role: string } | null) {
  // M64: never a message from the Owner's personal box for anyone else (Box 34 messages are in their own box anyway)
  const { visibleBoxSql } = await import("@/lib/vm-privacy");
  // Deep check Nov 30 (X4): a note recorded on a call that booked several days is saved on the first day's order; every
  // other day booked on that call shows it too (delivery-instructions box only, never another voicemail of that call)
  const [o] = await db.select({ callSid: schema.orders.callSid }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const box = o?.callSid ? await deliveryInstructionsBox() : null;
  const mine = box && o?.callSid ? or(eq(schema.voicemails.orderId, orderId), and(eq(schema.voicemails.callSid, o.callSid), eq(schema.voicemails.boxId, box.id))) : eq(schema.voicemails.orderId, orderId);
  return db.select().from(schema.voicemails).where(and(mine, isNull(schema.voicemails.deletedAt), visibleBoxSql(schema.voicemails.boxId, staff ?? null))).orderBy(desc(schema.voicemails.createdAt));
}

/** Note on the alert when the caller pressed # and then hung up without pressing 1 (Abraham, word for word). */
export const HUNG_UP_UNCONFIRMED_NOTE = "The customer hung up without confirming or deleting this message.";

export type RecordingState = "recording" | "reviewing" | "submitted" | "replaced";

/** Send the alert once the message is submitted, the audio file is ready and any transcription is back. */
export async function maybeNotify(id: number) {
  const [v] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.id, id)).limit(1);
  if (!v || v.state !== "submitted" || !v.ready || v.deletedAt || v.notifiedAt || v.transcriptionStatus === "pending") return { sent: 0 };
  return notifyVoicemail(id);
}

/**
 * The caller finished recording (the Record action: # pressed, silence, or hang-up). Saves the message with the
 * caller's state; the audio file may not be ready yet (the status callback marks it ready).
 */
export async function recordingFinished(input: { boxId: number; callSid: string | null; from: string | null; recordingSid: string; recordingUrl: string; durationSec: number; transcribe: boolean; state: RecordingState }) {
  const [row] = await db
    .insert(schema.voicemails)
    .values({
      boxId: input.boxId,
      callSid: input.callSid,
      fromNumber: input.from,
      recordingSid: input.recordingSid,
      recordingUrl: input.recordingUrl,
      durationSec: input.durationSec,
      transcriptionStatus: input.transcribe ? "pending" : "off",
      state: input.state,
      ready: false,
    })
    .onConflictDoNothing({ target: schema.voicemails.recordingSid })
    .returning();
  if (row) return row;
  // The status callback got here first (the file is ready): only move the state forward.
  const [updated] = await db.update(schema.voicemails).set({ state: input.state }).where(and(eq(schema.voicemails.recordingSid, input.recordingSid), sql`${schema.voicemails.state} in ('recording','reviewing')`)).returning();
  if (updated) await maybeNotify(updated.id);
  return updated ?? null;
}

/** The caller's choice in the review menu: 1 sends it, 3 replaces it with a new recording. */
export async function setRecordingState(recordingSid: string, state: RecordingState, note?: string | null) {
  const [row] = await db
    .update(schema.voicemails)
    .set({ state, ...(note !== undefined ? { note } : {}) })
    .where(and(eq(schema.voicemails.recordingSid, recordingSid), sql`${schema.voicemails.state} in ('recording','reviewing')`))
    .returning();
  if (row) await maybeNotify(row.id);
  return row ?? null;
}

/**
 * The call ended: anything the caller didn't decide is kept as a submitted voicemail, so no message is ever lost.
 * Pressed # and hung up without pressing 1 gets Abraham's note on the alert. Returns how many messages were kept.
 */
export async function finalizeCallRecordings(callSid: string): Promise<number> {
  const rows = await db.select().from(schema.voicemails).where(eq(schema.voicemails.callSid, callSid));
  // Decision 13 (Abraham, Nov 29, 2026, 10:44 PM, final): a recorded delivery note from a caller counts as a message,
  // so it does not trigger a missed-call alert (this undoes the 14:58 deep check's V23 change)
  let kept = 0;
  for (const r of rows) {
    if (r.state === "replaced") continue;
    // Deep check Nov 30 21:00 E9: a message a staff member records by phone (star 7 4: send or reply, fromBoxId) is
    // sent only when they press 1. Hanging up before that sent it to the other box with the CUSTOMER note ("The
    // customer hung up without confirming ..."); it is now dropped, as if they had not recorded it
    if (r.fromBoxId && (r.state === "recording" || r.state === "reviewing")) {
      await db.update(schema.voicemails).set({ state: "replaced" }).where(and(eq(schema.voicemails.id, r.id), sql`${schema.voicemails.state} in ('recording','reviewing')`));
      continue;
    }
    kept++;
    if (r.state === "recording" || r.state === "reviewing") {
      await db
        .update(schema.voicemails)
        .set({ state: "submitted", note: r.state === "reviewing" ? HUNG_UP_UNCONFIRMED_NOTE : r.note })
        .where(and(eq(schema.voicemails.id, r.id), sql`${schema.voicemails.state} in ('recording','reviewing')`));
      await maybeNotify(r.id);
    }
  }
  return kept;
}

/**
 * Twilio recording status callback (the audio file is ready). Idempotent on RecordingSid (Twilio retries).
 * A message the caller is still deciding on waits; one from a call that already ended is kept as submitted.
 */
export async function saveRecording(input: { boxId: number; callSid: string | null; from: string | null; recordingSid: string; recordingUrl: string; durationSec: number; transcribe: boolean; callEnded?: boolean }) {
  const [row] = await db
    .insert(schema.voicemails)
    .values({
      boxId: input.boxId,
      callSid: input.callSid,
      fromNumber: input.from,
      recordingSid: input.recordingSid,
      recordingUrl: input.recordingUrl,
      durationSec: input.durationSec,
      transcriptionStatus: input.transcribe ? "pending" : "off",
      state: input.callEnded === false ? "recording" : "submitted",
      ready: true,
    })
    .onConflictDoNothing({ target: schema.voicemails.recordingSid })
    .returning();
  if (row) {
    await maybeNotify(row.id);
    piecesLater(row);
    return row;
  }
  const [updated] = await db
    .update(schema.voicemails)
    .set({ ready: true, recordingUrl: input.recordingUrl, durationSec: input.durationSec })
    .where(eq(schema.voicemails.recordingSid, input.recordingSid))
    .returning();
  if (updated) {
    await maybeNotify(updated.id);
    piecesLater(updated);
  }
  return updated ?? null;
}

/** Voicemail by phone (Nov 23, 2026): cut the message into 5-second pieces in R2 right after it arrives. */
function piecesLater(v: Voicemail) {
  if (process.env.VITEST) return;
  void import("next/server")
    .then(({ after }) => after(async () => void (await (await import("@/lib/vm-audio")).ensurePieces(v))))
    .catch(() => null);
}

/** Twilio transcription callback: store the text, then notify (once). */
export async function saveTranscription(recordingSid: string, status: string, text: string | null) {
  const [row] = await db
    .update(schema.voicemails)
    .set({ transcription: text?.trim() || null, transcriptionStatus: status === "completed" ? "completed" : "failed" })
    .where(eq(schema.voicemails.recordingSid, recordingSid))
    .returning();
  if (row) await maybeNotify(row.id);
  return row ?? null;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;


/** Texting is live once Twilio approves our texting registration (A2P) and the messaging service is set. */
export const textingActive = (env: Record<string, string | undefined> = process.env) => Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_MESSAGING_SERVICE_SID);
export const TEXT_ALERTS_NOT_ACTIVE = "Not active yet: waiting for Twilio A2P";

/** Carriers often reject audio MMS above about 600 KB; bigger recordings go by text with the play link only. */
export const MMS_AUDIO_MAX_BYTES = 600_000;

/** "Mon, Nov 9, 2026, 3:15 PM" (New York time). */
export function alertDateTime(d: Date): string {
  const tz = BUSINESS_TZ;
  const date = d.toLocaleDateString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return `${date}, ${time}`;
}

/** Which key or box the message came from, e.g. "Key 0 (no one answered)", "Key 9 (voicemail)", "Main voicemail". */
export function voicemailSource(box: Pick<VoicemailBox, "name" | "isMain">, data: { menuKeys?: string[]; missed?: string } | null | undefined): string {
  const key = data?.menuKeys?.at(-1);
  if (!box.isMain) return box.name;
  if (key && data?.missed) return `Key ${key} (${data.missed === "closed" ? "office closed" : "no one answered"})`;
  if (key === "9") return "Key 9 (voicemail)";
  return "Main voicemail";
}

export type VoicemailAlert = { subject: string; email: string; text: string };

/** The words of one voicemail alert (email and text). */
export function voicemailAlert(
  v: Pick<Voicemail, "fromNumber" | "durationSec" | "transcription" | "urgent" | "createdAt"> & { note?: string | null },
  info: { callerName?: string | null; box: string; playLink: string; attached: boolean; firstFirst?: boolean },
): VoicemailAlert {
  const caller = v.fromNumber ? formatPhone(v.fromNumber) : "a withheld number";
  // Abraham, Dec 1, 2026, 4:51 PM ET: the caller's name last name first ("Gluck, Mordche"), like every other screen
  const who = info.callerName ? `${alertName(info.callerName, info.firstFirst === true)} ${caller}` : caller; // A47 switch
  const when = alertWhen(v.createdAt);
  const urgent = v.urgent ? "Urgent: " : ""; // deep check Nov 30 11:58 B18: never ALL-CAPS (capitals guide rule 3)
  // Abraham: the box first, so it's seen right away.
  const subject = `${urgent}New voicemail - ${info.box} - ${caller}`;
  const email = [
    `New voicemail on ${info.box}.`,
    "",
    `Caller: ${who}`,
    `Date and time: ${when} (Eastern)`,
    `Length: ${mmss(v.durationSec)}`,
    ...(v.note ? ["", v.note] : []),
    "",
    info.attached ? "The recording is attached as an MP3 file." : "Recording attached failed, use the link.",
    `Play it here (private link, expires in 14 days): ${info.playLink}`,
    ...(v.transcription ? ["", "Transcription:", v.transcription] : []),
    "",
    `All voicemails: ${config.baseUrl()}/admin/voicemail`,
  ].join("\n");
  const text = `${urgent}${BUSINESS_NAME}: New voicemail on ${info.box}, from ${caller}, ${when}, ${mmss(v.durationSec)} long.${v.note ? ` ${v.note}` : ""} Play: ${info.playLink}`;
  return { subject, email, text };
}

/** "Nov 10, 2026 at 3:15 PM" in New York time. */
export function alertWhen(d: Date): string {
  const tz = BUSINESS_TZ;
  const date = d.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return `${date} at ${time}`;
}

/** The box as shown in alerts: "Extension 4, Customer Service"; the general box is extension 0 (Operator). */
export async function boxLabel(box: Pick<VoicemailBox, "isMain" | "extensionKey" | "name">): Promise<string> {
  const { extensionLabel } = await import("@/lib/ivr/routing");
  const s = await getSettings();
  const k = box.extensionKey ?? (box.isMain ? "0" : null);
  if (k && ["0", "2", "4", "5", "6", "8", "9"].includes(k)) return extensionLabel(s, k as "0");
  return box.name;
}

/** Email (with the MP3 attached) and text the box's recipients. Runs once per message (claims notified_at atomically). */
export async function notifyVoicemail(id: number): Promise<{ sent: number }> {
  const [v] = await db
    .update(schema.voicemails)
    .set({ notifiedAt: new Date() })
    .where(and(eq(schema.voicemails.id, id), isNull(schema.voicemails.notifiedAt)))
    .returning();
  if (!v) return { sent: 0 };
  // Deep check 06:00 M71 (G1 leftover): an error anywhere between the claim and the sending frees the claim, so the
  // scheduled job tries this alert again (the error is still reported)
  // Deep check 11-28 B6: only when nothing went out yet (nothing sent, nothing held for after Shabbes); an error after
  // some alerts went out keeps the claim, so those people are never alerted a second time
  const progress = { sent: 0, held: 0 };
  try {
    return await sendVoicemailAlert(v, progress);
  } catch (e) {
    if (!progress.sent && !progress.held) await db.update(schema.voicemails).set({ notifiedAt: null }).where(eq(schema.voicemails.id, v.id)).catch(() => null);
    throw e;
  }
}

async function sendVoicemailAlert(v: typeof schema.voicemails.$inferSelect, progress: { sent: number; held: number } = { sent: 0, held: 0 }): Promise<{ sent: number }> {
  const box = await boxById(v.boxId);
  const [session] = v.callSid ? await db.select({ data: schema.callSessions.data }).from(schema.callSessions).where(eq(schema.callSessions.callSid, v.callSid)).limit(1) : [];
  const phone = toE164(v.fromNumber || "");
  const [cust] = phone ? await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1) : [];
  const playLink = voicemailPlayLink(v.id);
  // The recording itself, fetched once from Twilio; if that fails the alert still goes out with the play link.
  let mp3: Buffer | null = null;
  try {
    const res = await fetchRecordingAudio(v);
    if (res) mp3 = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    console.error("voicemail alert: recording download failed", e);
  }
  void session;
  const alert = voicemailAlert(v, { callerName: cust?.name ?? null, box: await boxLabel(box), playLink, attached: Boolean(mp3?.length), firstFirst: await alertNamesFirstFirst() });
  const stamp = alertDateTime(v.createdAt).replace(/[^0-9A-Za-z]+/g, "-").replace(/-+$/, "");
  // New plan 9C item 20: per box, the MP3 on alert emails (today: yes) and in alert texts (today: the switch for all)
  const { boxRule } = await import("@/lib/vm-box-rules");
  const rule = boxRule((await getSettings()) as Record<string, unknown>, box.id);
  const attachments = mp3?.length && rule.mp3Email !== false ? [{ filename: `voicemail-${stamp}-${(v.fromNumber || "unknown").replace(/\D/g, "")}.mp3`, content: mp3.toString("base64") }] : [];
  let sent = 0;
  let held = 0;
  let tried = 0;
  // M64 (Abraham, Nov 27, 2026): alerts for the Owner's personal box go only to the Owner (the Owner accounts' own email
  // and phone, and the business owner address and phone), never to anyone else, even if added to the box
  const { ownerOnlyRecipients } = await import("@/lib/vm-privacy");
  const rcpt = await ownerOnlyRecipients(box.id, box.notifyEmail, box.notifySms);
  for (const to of rcpt.emails) {
    tried++;
    if ((await sendEmail(to, alert.subject, alert.email, attachments).catch(() => ({ sent: false }))).sent) progress.sent = ++sent;
  }
  // Text alerts start by themselves once Twilio approves texting. The MP3 rides along as an MMS only when the Owner
  // has turned that on (it costs more per message) and the file is small enough for carriers; the link is always there.
  if (textingActive()) {
    const mms = (rule.mp3Text ?? Boolean((await getSettings()).voicemailMms)) && Boolean(mp3?.length) && mp3!.length <= MMS_AUDIO_MAX_BYTES;
    for (const to of rcpt.phones) {
      tried++;
      const r = await sendSms(to, alert.text, { kind: "system", event: "owner_alert", ...(mms ? { mediaUrls: [playLink] } : {}) }).catch(() => ({ sent: false, blocked: undefined }));
      if (r.sent) progress.sent = ++sent;
      else if (r.blocked === "quiet_hours") progress.held = ++held; // held for Shabbes or Yom Tov: it goes out after, by itself
    }
  }
  // Extra check G1 (Nov 27, 2026): when there was someone to tell but nothing went out (and nothing is waiting for
  // after Shabbes), the claim is released, so the 3-hourly safety net tries this alert again
  if (tried && !sent && !held) await db.update(schema.voicemails).set({ notifiedAt: null }).where(eq(schema.voicemails.id, v.id));
  return { sent };
}

/** Daily safety net: alert for messages whose transcription never came back (older than 15 minutes). */
export async function notifyStragglers() {
  // Undecided messages from calls whose hang-up never reached us: keep them (never lose a message).
  const stuck = await db
    .select({ callSid: schema.voicemails.callSid })
    .from(schema.voicemails)
    .where(and(sql`${schema.voicemails.state} in ('recording','reviewing')`, lt(schema.voicemails.createdAt, sql`now() - interval '15 minutes'`)));
  for (const r of stuck) if (r.callSid) await finalizeCallRecordings(r.callSid);
  await db.update(schema.voicemails).set({ ready: true }).where(and(eq(schema.voicemails.ready, false), lt(schema.voicemails.createdAt, sql`now() - interval '15 minutes'`)));
  const rows = await db
    .select({ id: schema.voicemails.id })
    .from(schema.voicemails)
    .where(and(isNull(schema.voicemails.notifiedAt), isNull(schema.voicemails.deletedAt), eq(schema.voicemails.state, "submitted"), lt(schema.voicemails.createdAt, sql`now() - interval '15 minutes'`)));
  let n = 0;
  // One alert that fails never stops the others (deep check 06:00 M71); it is tried again next run
  for (const r of rows) n += (await notifyVoicemail(r.id).catch((e) => (console.error("voicemail alert failed", e), { sent: 0 }))).sent ? 1 : 0;
  return n;
}

export async function listVoicemails(boxId?: number) {
  return db
    .select()
    .from(schema.voicemails)
    .where(and(boxId ? eq(schema.voicemails.boxId, boxId) : undefined, isNull(schema.voicemails.deletedAt), eq(schema.voicemails.state, "submitted")))
    .orderBy(desc(schema.voicemails.urgent), desc(schema.voicemails.createdAt))
    .limit(500);
}

export async function unheardCount() {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.voicemails)
    .where(and(isNull(schema.voicemails.heardAt), isNull(schema.voicemails.deletedAt), eq(schema.voicemails.state, "submitted")));
  return r?.n ?? 0;
}

/** Fetch the recording audio from Twilio (account credentials stay on the server). */
export async function fetchRecordingAudio(v: Pick<Voicemail, "recordingUrl">): Promise<Response | null> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return null;
  const u = new URL(v.recordingUrl);
  if (u.hostname !== "api.twilio.com") return null; // never proxy anything else
  const res = await fetch(`${v.recordingUrl.replace(/\.(mp3|wav)$/, "")}.mp3`, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` } });
  return res.ok ? res : null;
}

/** Delete (Owner and Secretary): hide the message from the list. The recording is kept (Abraham, Nov 13, 2026). */
export async function deleteVoicemail(id: number) {
  const [v] = await db.update(schema.voicemails).set({ deletedAt: new Date() }).where(eq(schema.voicemails.id, id)).returning();
  return Boolean(v);
}

/** Show a hidden message again (Owner). */
export async function restoreVoicemail(id: number) {
  const [v] = await db.update(schema.voicemails).set({ deletedAt: null }).where(and(eq(schema.voicemails.id, id), isNull(schema.voicemails.purgedAt))).returning();
  return Boolean(v);
}

/** Delete for good (Owner only, after a confirm step): remove the recording from Twilio. */
export async function purgeVoicemail(id: number) {
  const vm = schema.voicemails;
  const [v] = await db.select().from(vm).where(eq(vm.id, id)).limit(1);
  if (!v || v.purgedAt) return false;
  // Extra check I2 (Nov 27, 2026): a forwarded copy plays the original's recording. The Twilio recording (and the
  // 5-second pieces) go only with the last copy still kept; a copy has no Twilio recording of its own.
  const audioId = v.audioOf ?? v.id;
  const [other] = await db
    .select({ id: vm.id })
    .from(vm)
    .where(and(or(eq(vm.id, audioId), eq(vm.audioOf, audioId)), isNull(vm.purgedAt), ne(vm.id, v.id)))
    .limit(1);
  if (!other) {
    const [orig] = audioId === v.id ? [v] : await db.select().from(vm).where(eq(vm.id, audioId)).limit(1);
    if (orig && !orig.recordingSid.startsWith("fwd-")) {
      try {
        await getTwilio()?.recordings(orig.recordingSid).remove();
      } catch (e) {
        // already gone at Twilio is fine; anything else: nothing is changed, so it can be tried again
        if ((e as { status?: number }).status !== 404) {
          console.error("[voicemail] Twilio recording delete failed:", e);
          return false;
        }
      }
    }
    if (orig?.pieces) {
      const { deletePieces } = await import("@/lib/vm-audio");
      await deletePieces(audioId, orig.pieces);
      await db.update(vm).set({ pieces: null }).where(eq(vm.id, audioId));
    }
  }
  if (v.noteKey) await (await import("@/lib/r2")).r2Delete(v.noteKey).catch(() => null);
  await db.update(vm).set({ purgedAt: new Date(), deletedAt: v.deletedAt ?? new Date() }).where(eq(vm.id, id));
  return true;
}

/** Hidden messages the Owner can show again or delete for good. */
export async function hiddenVoicemails() {
  return db
    .select()
    .from(schema.voicemails)
    .where(and(isNotNull(schema.voicemails.deletedAt), isNull(schema.voicemails.purgedAt), eq(schema.voicemails.state, "submitted")))
    .orderBy(desc(schema.voicemails.deletedAt))
    .limit(500);
}
