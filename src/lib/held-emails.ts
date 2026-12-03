import { and, eq, isNull, lte, sql } from "drizzle-orm";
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

/** Send the held emails now due (never during Shabbos / Yom Tov). Each is claimed first, so two runs never both send it. */
export async function sendHeldEmails(now = new Date()): Promise<{ due: number; sent: number; waiting?: string }> {
  const { getSettings } = await import("@/lib/settings");
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, (await getSettings()) as never).locked) return { due: 0, sent: 0, waiting: "Shabbos or Yom Tov" };
  // O40 audit (Dec 3, 2026): while the emergency pause is on, held emails wait (their tries are not used up)
  if (await (await import("@/lib/emergency-pause")).sendsPaused({}).catch(() => false)) return { due: 0, sent: 0, waiting: "Emergency pause" };
  const h = schema.heldEmails;
  const due = await db.select().from(h).where(and(isNull(h.sentAt), isNull(h.claimedAt), lte(h.sendAt, now), sql`${h.tries} < 5`));
  const { sendEmail } = await import("@/lib/notify");
  let sent = 0;
  for (const x of due) {
    const [claimed] = await db.update(h).set({ claimedAt: now, tries: sql`${h.tries} + 1` }).where(and(eq(h.id, x.id), isNull(h.claimedAt), isNull(h.sentAt))).returning({ id: h.id });
    if (!claimed) continue;
    try {
      const r = await sendEmail(x.toAddress, x.subject, x.body, x.attachments ?? [], { ...(x.opts as object), hold: undefined } as never);
      if (r.sent) {
        await db.update(h).set({ sentAt: new Date(), error: null }).where(eq(h.id, x.id));
        sent++;
      } else await db.update(h).set({ claimedAt: null, error: r.error ?? "not sent" }).where(eq(h.id, x.id));
    } catch (e) {
      await db.update(h).set({ claimedAt: null, error: (e as Error).message }).where(eq(h.id, x.id));
    }
  }
  return { due: due.length, sent };
}
