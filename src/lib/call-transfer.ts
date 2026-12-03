/**
 * A12 (Complete Rental System checklist p.23, "call transfers"; Abraham's rule Dec 3, 2026: new options behind a
 * switch, Off). Today a caller moves between lines only with the keypad. On: the Owner (and the secretary, when
 * Click-to-Call: Who May Call allows it) can move a call that is on the line now to another ring line from Calls on the
 * Line. The caller is sent to that line's ringing step, so its ring list, hours, Do Not Disturb, Shabbos and voicemail
 * rules apply exactly as if the caller had pressed its key. No new words are played. No extra cost beyond the ringing
 * the line does anyway.
 */
import { and, eq } from "drizzle-orm";
import { config } from "@/lib/config";
import { db, schema } from "@/lib/db";
import { RING_KEYS, lineLabel, type RingKey } from "@/lib/ivr/routing";

export function adminTransferOn(s: Record<string, unknown> | null | undefined): boolean {
  return s?.adminCallTransferOn === true || s?.adminCallTransferOn === "true";
}

/** The lines a call can be moved to, with their Admin names. */
export function transferLines(s: Record<string, unknown>): { key: RingKey; label: string }[] {
  return RING_KEYS.filter((k) => s[`ringOn${k}`] !== false).map((k) => ({ key: k, label: k === "0" ? "Operator (Key 0)" : lineLabel(s as never, k) }));
}

export type TransferResult = { ok: true } | { ok: false; reason: "off" | "bad_line" | "not_live" | "preview" | "no_twilio" | "failed" };
export const TRANSFER_REASON: Record<Exclude<TransferResult, { ok: true }>["reason"], string> = {
  off: "Moving calls from Admin is switched off (Settings, Move a Call to Another Line).",
  bad_line: "Choose a line from the list.",
  not_live: "That call has ended or is no longer on the line. Press Check Again.",
  preview: "Calls cannot be moved from a preview site.",
  no_twilio: "The phone company is not connected here.",
  failed: "The phone company did not accept the move. The caller stays where they are.",
};

type Client = { calls: (sid: string) => { update: (p: { url: string; method: string }) => Promise<unknown> } };

/** Sends a live hotline call to line k's ringing step. Every rule is checked on the server. */
export async function transferLiveCall(
  callSid: string,
  k: string,
  deps: { settings: Record<string, unknown>; client?: Client | null; previewRefuses?: () => boolean },
): Promise<TransferResult> {
  if (!adminTransferOn(deps.settings)) return { ok: false, reason: "off" };
  if (!transferLines(deps.settings).some((l) => l.key === k)) return { ok: false, reason: "bad_line" };
  const [live] = await db.select({ sid: schema.callSessions.callSid }).from(schema.callSessions).where(and(eq(schema.callSessions.callSid, callSid), eq(schema.callSessions.status, "in_progress")));
  if (!live) return { ok: false, reason: "not_live" };
  const refuses = deps.previewRefuses ?? (() => false);
  if (refuses()) return { ok: false, reason: "preview" };
  const client = deps.client;
  if (!client) return { ok: false, reason: "no_twilio" };
  try {
    await client.calls(callSid).update({ url: `${config.baseUrl()}/api/voice/ring?k=${k}`, method: "POST" });
    return { ok: true };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
