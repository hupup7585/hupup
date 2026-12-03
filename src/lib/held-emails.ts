import { and, eq, gte, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Deep check W-03 (Dec 2, 2026). Abraham, Nov 30, 2026, 4:09 PM ET (final): "Automatic emails (customer and owner) send
 * until the zman Friday/Erev Yom Tov; from then all held and sent after Shabbos/Yom Tov ends", and 8:2x PM: "All about
 * order related emails should be stopped before Schkia and should send after Rabbino tam zman". Customer-requested
 * emails (the catalog), sign-in codes and auto-replies are never held.
 *
 * Admin: Messages and triggers > "Hold order emails over Shabbos and Yom Tov" (emailHoldRestOn, On as decided) and
 * "Which emails" (emailHoldRestKinds, all ticked). The email is kept whole and goes out at the phone's reopen time
 * (Rabbeinu Tam plus the reopen minutes), the same time the payment links open again.
 */
import { HOLD_KINDS, HOLD_KINDS_DEFAULT, type HoldKind } from "@/lib/held-email-kinds";
export { HOLD_KINDS, HOLD_KINDS_DEFAULT, type HoldKind };

export { checkHoldKinds } from "@/lib/held-email-kinds";

async function holdSettings(): Promise<{ on: boolean; kinds: Set<string>; s: Record<string, unknown> }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const raw = s.emailHoldRestOn;
  const on = raw === undefined ? true : raw === true || raw === "on" || raw === "true";
  const kinds = new Set(String(s.emailHoldRestKinds ?? HOLD_KINDS_DEFAULT).split(/[\n,]/).map((x) => x.trim()).filter(Boolean));
  return { on, kinds, s };
}

/** When this email has to wait (Shabbos / Yom Tov now, the switch on and its kind ticked): the time it goes out; else null. */
export async function holdUntil(kind: HoldKind | undefined, now = new Date()): Promise<Date | null> {
  if (!kind) return null;
  try {
    const h = await holdSettings();
    if (!h.on || !h.kinds.has(kind)) return null;
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const lock = bookingLock(now, h.s as never);
    if (!lock.locked) return null;
    return lock.opensAt ?? new Date(now.getTime() + 25 * 3_600_000);
  } catch {
    return null; // never lose an email because the calendar could not be read: it goes as today
  }
}

/** Keep the email whole until `until`; the jobs wake at that time (as held texts do). */
export async function keepEmail(input: { to: string; subject: string; text: string; attachments: { filename: string; content: string }[]; opts: Record<string, unknown>; kind: HoldKind; until: Date }) {
  const { hold: _h, ...opts } = input.opts;
  await db.insert(schema.heldEmails).values({ toAddress: input.to, subject: input.subject, body: input.text, attachments: input.attachments, opts, holdKind: input.kind, sendAt: input.until });
  await (await import("@/lib/wake-flags")).armWake("held-texts", input.until, { earliest: true }).catch(() => undefined);
}

/** Audit Dec 3, 2026: a claim this old with no send (the run was cut off mid-send) is free again, so the email is not lost. */
export const HELD_CLAIM_STALE_MS = 30 * 60_000;
export const HELD_MAX_TRIES = 5;

/** Send the held emails now due (never during Shabbos / Yom Tov). Each is claimed first, so two runs never both send it. */
export async function sendHeldEmails(now = new Date()): Promise<{ due: number; sent: number; waiting?: string }> {
  const { getSettings } = await import("@/lib/settings");
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, (await getSettings()) as never).locked) return { due: 0, sent: 0, waiting: "Shabbos or Yom Tov" };
  // O40 audit (Dec 3, 2026): while the emergency pause is on, held emails wait (their tries are not used up)
  if (await (await import("@/lib/emergency-pause")).sendsPaused({}).catch(() => false)) return { due: 0, sent: 0, waiting: "Emergency pause" };
  const h = schema.heldEmails;
  const staleBefore = new Date(now.getTime() - HELD_CLAIM_STALE_MS);
  const free = or(isNull(h.claimedAt), lt(h.claimedAt, staleBefore));
  const due = await db.select().from(h).where(and(isNull(h.sentAt), free, lte(h.sendAt, now), sql`${h.tries} < ${HELD_MAX_TRIES}`));
  const { sendEmail } = await import("@/lib/notify");
  let sent = 0;
  for (const x of due) {
    const [claimed] = await db.update(h).set({ claimedAt: now, tries: sql`${h.tries} + 1` }).where(and(eq(h.id, x.id), free, isNull(h.sentAt))).returning({ id: h.id, tries: h.tries });
    if (!claimed) continue;
    // a claim taken back from a cut-off run: if the email went out before the cut-off, it is marked sent, not sent twice
    if (x.claimedAt && (await sentSince(x.toAddress, x.subject, (x.opts as { kind?: string }).kind, x.claimedAt))) {
      await db.update(h).set({ sentAt: x.claimedAt, error: null }).where(eq(h.id, x.id));
      continue;
    }
    try {
      const r = await sendEmail(x.toAddress, x.subject, x.body, x.attachments ?? [], { ...(x.opts as object), hold: undefined } as never);
      if (r.sent) {
        await db.update(h).set({ sentAt: new Date(), error: null }).where(eq(h.id, x.id));
        sent++;
      } else await failed(x.id, claimed.tries, x.subject, r.error ?? "not sent");
    } catch (e) {
      await failed(x.id, claimed.tries, x.subject, (e as Error).message);
    }
  }
  return { due: due.length, sent };
}

/** A failed try: free the email for the next run; on the last try, write it in the problems log so it is not lost silently. */
async function failed(id: number, tries: number, subject: string, error: string) {
  const h = schema.heldEmails;
  await db.update(h).set({ claimedAt: null, error }).where(eq(h.id, id));
  if (tries >= HELD_MAX_TRIES) {
    const { logProblem } = await import("@/lib/error-log");
    await logProblem("Held email not sent after " + HELD_MAX_TRIES + " tries", `held email ${id} ("${subject.slice(0, 80)}"): ${error}`);
  }
}

/** Did an email with this subject reach this address since `since` (its sent copy, under the test address while that is set)? */
async function sentSince(to: string, subject: string, kind: string | undefined, since: Date): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const { emailTestRoute } = await import("@/lib/email-test-route");
  const route = emailTestRoute(to, subject, kind, ((await getSettings()) as unknown as Record<string, unknown>).emailTestOnlyTo);
  const r = schema.inboxReplies;
  const [row] = await db.select({ id: r.id }).from(r).where(and(eq(r.toAddress, route.to), eq(r.subject, route.subject), eq(r.sent, true), gte(r.createdAt, since))).limit(1);
  return Boolean(row);
}
