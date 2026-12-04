"use server";

import { isDbId } from "@/lib/db-id";
import { eq } from "drizzle-orm";

import { easternInput } from "@/lib/eastern-input";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { repliesActive, saveReplyFileChunk, sendNewEmail, sendReply, setRead, startReplyFile } from "@/lib/inbox";
import { BULK_ACTIONS, bulkEmails, createLabel, discardDraft, draftSent, editLabel, removeLabel, saveDraft, scheduleDraft, snoozeOptions, unscheduleDraft, type BulkAction } from "@/lib/inbox-folders";
import { redirect } from "next/navigation";

type R = { ok: boolean; message: string; id?: number };

export async function setReadAction(id: number, read: boolean): Promise<R> {
  if (!isDbId(id)) return { ok: false, message: "Email not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await requireOwner("/admin/inbox");
  await setRead(id, read);
  revalidatePath("/admin", "layout");
  return { ok: true, message: read ? "Marked read" : "Marked unread" };
}

export async function startReplyFileAction(name: string, type: string, size: number): Promise<R> {
  const s = await requireOwner("/admin/inbox");
  try {
    const f = await startReplyFile(name, type, size, s.userId);
    return { ok: true, message: "", id: f.id };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function replyFileChunkAction(form: FormData): Promise<R> {
  await requireOwner("/admin/inbox");
  try {
    const blob = form.get("data") as Blob | null;
    if (!blob) return { ok: false, message: "That piece of the file didn't arrive." };
    await saveReplyFileChunk(Number(form.get("id")), Number(form.get("idx")), Buffer.from(await blob.arrayBuffer()), form.get("last") === "1");
    return { ok: true, message: "" };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function sendReplyAction(emailId: number, body: string, fileIds: number[], draftId?: number | null, bodyHtml?: string | null, ccRaw?: string): Promise<R> {
  const s = await requireOwner("/admin/inbox");
  const cc = await ccFor(ccRaw, "");
  if (!Array.isArray(cc)) return cc;
  if (await (await import("@/lib/inbox-hide")).blockedFor(s.role, emailId)) return { ok: false, message: "Email not found." }; // A516
  // deep audit (Dec 1, 2026): crafted ids never reach the database (Z24)
  if (!isDbId(emailId) || !Array.isArray(fileIds) || !fileIds.every(isDbId) || (draftId != null && !isDbId(draftId))) return { ok: false, message: "Email not found." };
  if (!repliesActive()) return { ok: false, message: "Not active yet: replies go out from info@ once the sender is set up." };
  try {
    if (cc.length && (await (await import("@/lib/staff-pause")).staffPauseNow()).paused) return { ok: false, message: "An email with copies can't wait for the end of Shabbos. Send it after, or without the copies." };
    const held = await holdForPause({ draftId: draftId ?? null, replyToEmailId: emailId, to: "", subject: "", body, fileIds, bodyHtml: bodyHtml ?? null, userId: s.userId });
    if (held) return held;
    const r = await sendReply({ emailId, body, fileIds, userId: s.userId, bodyHtml: bodyHtml ?? null, ...(cc.length ? { cc } : {}) });
    if (draftId && r.sent) await draftSent(draftId, r.id);
    await db.insert(schema.auditLog).values({ userId: s.userId, action: r.sent ? "inbox.reply_sent" : "inbox.reply_failed", entityType: "inbox_email", entityId: String(emailId), after: { to: r.toAddress, subject: r.subject, files: fileIds.length } });
    revalidatePath(`/admin/inbox/${emailId}`);
    return r.sent ? { ok: true, message: "Reply sent from info@hupupattractions.com." } : { ok: false, message: `Not sent: ${r.error}. The reply is saved below.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** A508 (emailCcOn, Off): the checked copy addresses; none while the switch is Off (anything typed is ignored). */
async function ccFor(raw: string | undefined, to: string): Promise<string[] | R> {
  if (!raw || !String(raw).trim()) return [];
  const M = await import("@/lib/msg-extras");
  if (!M.emailCcOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)) return [];
  try {
    return M.parseCc(raw, to);
  } catch (e) {
    if (e instanceof M.MsgExtrasError) return { ok: false, message: e.message };
    throw e;
  }
}

/**
 * Q59 (Abraham, Dec 1, 2026): an info@ email typed during the Shabbos / Yom Tov pause (15 minutes before candle lighting
 * until 10 minutes after havdalah) is held: saved as a scheduled email for the end of the pause, and sent by itself then.
 * null = not the pause (send now).
 */
async function holdForPause(x: { draftId: number | null; replyToEmailId: number | null; forwardOf?: number | null; attachCatalog?: boolean; to: string; subject: string; body: string; fileIds: number[]; bodyHtml: string | null; userId: number | null }): Promise<R | null> {
  const { staffPauseNow, heldNotice, HELD_LABEL } = await import("@/lib/staff-pause");
  const p = await staffPauseNow();
  if (!p.paused || !p.until) return null;
  if (!x.body.trim()) return { ok: false, message: "Write your email first." };
  if (!x.replyToEmailId) {
    const { validAddress } = await import("@/lib/inbox");
    if (!validAddress(x.to)) return { ok: false, message: "Enter one email address to send to." };
    if (!x.subject.trim()) return { ok: false, message: "Write a subject first." };
  }
  const d = schema.inboxDrafts;
  const values = { replyToEmailId: x.replyToEmailId, forwardOfEmailId: x.forwardOf ?? null, toAddress: x.to.trim(), subject: x.subject.trim(), body: x.body, bodyHtml: x.bodyHtml, fileIds: x.fileIds, attachCatalog: Boolean(x.attachCatalog), userId: x.userId, sendAt: p.until, sendError: HELD_LABEL, updatedAt: new Date() };
  let id = x.draftId;
  if (id) await db.update(d).set(values).where(eq(d.id, id));
  else [{ id }] = await db.insert(d).values(values).returning({ id: d.id });
  await db.insert(schema.auditLog).values({ userId: x.userId, action: "inbox.held_for_pause", entityType: "inbox_draft", entityId: String(id), after: { sendAt: p.until.toISOString(), reply: Boolean(x.replyToEmailId) } });
  revalidatePath("/admin/inbox");
  return { ok: true, message: heldNotice(p.until) };
}

/** Owner: a new email from info@ (not a reply), with attachments. */
export async function sendNewEmailAction(to: string, subject: string, body: string, fileIds: number[], draftId?: number | null, forwardOf?: number | null, attachCatalog?: boolean, bodyHtml?: string | null, ccRaw?: string): Promise<R> {
  const s = await requireOwner("/admin/inbox");
  const cc = await ccFor(ccRaw, to);
  if (!Array.isArray(cc)) return cc;
  if (!repliesActive()) return { ok: false, message: "Not active yet: email goes out from info@ once the sender is set up." };
  try {
    if (cc.length && (await (await import("@/lib/staff-pause")).staffPauseNow()).paused) return { ok: false, message: "An email with copies can't wait for the end of Shabbos. Send it after, or without the copies." };
    const held = await holdForPause({ draftId: draftId ?? null, replyToEmailId: null, forwardOf: forwardOf ?? null, attachCatalog: Boolean(attachCatalog), to, subject, body, fileIds, bodyHtml: bodyHtml ?? null, userId: s.userId });
    if (held) return held;
    const r = await sendNewEmail({ to, subject, body, fileIds, userId: s.userId, forwardOf: forwardOf ?? null, attachCatalog: Boolean(attachCatalog), bodyHtml: bodyHtml ?? null, ...(cc.length ? { cc } : {}) });
    if (draftId && r.sent) await draftSent(draftId, r.id);
    await db.insert(schema.auditLog).values({ userId: s.userId, action: r.sent ? "inbox.new_email_sent" : "inbox.new_email_failed", entityType: "inbox_reply", entityId: String(r.id), after: { to: r.toAddress, subject: r.subject, files: fileIds.length, catalog: Boolean(attachCatalog) } });
    revalidatePath("/admin/inbox");
    return r.sent ? { ok: true, message: `Sent to ${r.toAddress} from info@hupupattractions.com.` } : { ok: false, message: `Not sent: ${r.error}. It's saved under Sent emails.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/* ---- Gmail-style Inbox (Abraham, Nov 15, 2026) ---- */

/** The check boxes and the toolbar: one action on every chosen email. Comes back to the same folder. */
export async function bulkAction(form: FormData) {
  const me = await requireOwner("/admin/inbox");
  const action = String(form.get("action") ?? "") as BulkAction;
  const hide = await import("@/lib/inbox-hide");
  const ids: number[] = [];
  for (const n of form.getAll("id").map(Number)) if (!(await hide.blockedFor(me.role, n))) ids.push(n); // A516
  const back = String(form.get("back") || "/admin/inbox");
  // Snooze: a preset (later today, tomorrow, weekend, next week) or a date and time picked (Eastern)
  let until: Date | null = null;
  if (action === "snooze") {
    const pick = String(form.get("snooze") ?? "");
    const preset = snoozeOptions().find((x) => x.key === pick);
    until = preset ? preset.at : easternInput(String(form.get("snoozeAt") ?? ""));
  }
  if (action === ("markall" as BulkAction)) {
    const { markAllRead, isFolder } = await import("@/lib/inbox-folders");
    const f = String(form.get("folder") ?? "inbox");
    await markAllRead(isFolder(f) ? f : "inbox", String(form.get("labelFilter") ?? "") || undefined);
  } else if (BULK_ACTIONS.includes(action)) {
    try {
      await bulkEmails(ids, action, String(form.get("label") ?? ""), until);
    } catch {
      /* no label chosen, or a snooze time in the past: nothing changes */
    }
  }
  revalidatePath("/admin", "layout");
  redirect(back.startsWith("/admin/inbox") ? back : "/admin/inbox");
}

export async function createLabelAction(form: FormData) {
  const me = await requireOwner("/admin/inbox");
  try {
    await createLabel(String(form.get("name") ?? ""), String(form.get("color") ?? ""), me.userId ?? null);
  } catch {
    /* empty name: nothing to add */
  }
  revalidatePath("/admin/inbox");
  redirect("/admin/inbox");
}

export async function removeLabelAction(form: FormData) {
  const me = await requireOwner("/admin/inbox");
  await removeLabel(String(form.get("name") ?? ""), me.userId ?? null);
  revalidatePath("/admin/inbox");
  redirect("/admin/inbox");
}

export async function saveDraftAction(input: { id?: number | null; to: string; subject: string; body: string; replyTo?: number | null; forwardOf?: number | null }): Promise<R> {
  const s = await requireOwner("/admin/inbox");
  const id = await saveDraft({ ...input, userId: s.userId });
  return { ok: true, message: "Draft saved", id };
}

export async function discardDraftAction(id: number): Promise<R> {
  if (!isDbId(id)) return { ok: false, message: "Draft not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await requireOwner("/admin/inbox");
  await discardDraft(id);
  revalidatePath("/admin/inbox");
  return { ok: true, message: "Draft discarded" };
}

/** The star on one email (list or reading view). */
export async function toggleStarAction(id: number, on: boolean): Promise<R> {
  if (!isDbId(id)) return { ok: false, message: "Email not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await requireOwner("/admin/inbox");
  await bulkEmails([id], on ? "star" : "unstar");
  revalidatePath("/admin/inbox");
  return { ok: true, message: on ? "Starred" : "Star removed" };
}

/** One click on a row (Abraham, Nov 16, 2026): Trash, or Restore from Trash. Trash only hides the email. */
export async function trashOneAction(id: number, restore = false) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await requireOwner("/admin/inbox");
  await bulkEmails([id], restore ? "restore" : "trash");
  revalidatePath("/admin", "layout");
}

/** Discard a draft from the Drafts list (it stops showing; nothing was sent). */
export async function discardDraftRowAction(id: number) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await requireOwner("/admin/inbox");
  const { discardDraft } = await import("@/lib/inbox-folders");
  await discardDraft(id);
  revalidatePath("/admin", "layout");
}

/** Manage labels: rename or change the color (every email keeps the label under its new name). */
export async function editLabelAction(form: FormData) {
  await requireOwner("/admin/inbox");
  try {
    await editLabel(String(form.get("old") ?? ""), String(form.get("name") ?? ""), String(form.get("color") ?? ""));
  } catch {
    /* empty name: nothing changes */
  }
  revalidatePath("/admin", "layout");
  redirect("/admin/inbox/labels");
}

/**
 * Schedule send (Gmail-style, Abraham, Nov 19, 2026): the email waits under Scheduled and the every-5-minutes job sends
 * it at its time, with its files and the catalog. `when` is a preset ("tomorrow-am", "tomorrow-pm", "monday-am") or a
 * date and time typed in Eastern time.
 */
export async function scheduleSendAction(input: { draftId?: number | null; to: string; subject: string; body: string; fileIds: number[]; attachCatalog: boolean; forwardOf?: number | null; when: string; bodyHtml?: string | null }): Promise<R> {
  const s = await requireOwner("/admin/inbox");
  if (!repliesActive()) return { ok: false, message: "Not active yet: email goes out from info@ once the sender is set up." };
  const to = input.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, message: "Enter one email address to send to." };
  if (!input.subject.trim() || !input.body.trim()) return { ok: false, message: "Write a subject and your email first." };
  const sendAt = schedulePreset(input.when) ?? easternInput(input.when);
  if (!sendAt || sendAt.getTime() <= Date.now()) return { ok: false, message: "Choose a time in the future." };
  try {
    const id = await scheduleDraft({ id: input.draftId ?? null, to, subject: input.subject, body: input.body, fileIds: input.fileIds, attachCatalog: input.attachCatalog, forwardOf: input.forwardOf ?? null, sendAt, userId: s.userId, bodyHtml: input.bodyHtml ?? null });
    revalidatePath("/admin", "layout");
    return { ok: true, message: `Scheduled for ${sendAt.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}.`, id };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

function schedulePreset(key: string): Date | null {
  const opts = snoozeOptions();
  const tomorrow = opts.find((x) => x.key === "tomorrow")!.at; // tomorrow 8:00 AM Eastern
  if (key === "tomorrow-am") return tomorrow;
  if (key === "tomorrow-pm") return new Date(tomorrow.getTime() + 5 * 3600_000); // 1:00 PM
  if (key === "monday-am") return opts.find((x) => x.key === "nextweek")!.at;
  return null;
}

/** Cancel a scheduled send: back to Drafts. */
export async function unscheduleAction(form: FormData) {
  await requireOwner("/admin/inbox");
  if (isDbId(Number(form.get("id")))) await unscheduleDraft(Number(form.get("id"))); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  revalidatePath("/admin", "layout");
  redirect("/admin/inbox?f=drafts");
}

/** Decided item A44 (Off): the Owner's Send Now for an info@ email held for Shabbos or Yom Tov. Logged. */
export async function sendHeldEmailNowAction(form: FormData): Promise<void> {
  const s = await requireOwner("/admin/inbox");
  if (s.role !== "owner") return; // the Owner only (not someone given the section)
  if (!(await import("@/lib/send-now")).staffSendNowOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)) return;
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const sent = await (await import("@/lib/inbox")).sendScheduledNow(id);
  await db.insert(schema.auditLog).values({ userId: s.userId ?? null, action: "inbox.send_now", entityType: "inbox_draft", entityId: String(id), after: { sent } });
  revalidatePath("/admin/inbox");
}

/** A516 (Dec 3, 2026): the Owner hides one email from other staff, or shows it again. Owner only; switch inboxHideOn. */
export async function hideEmailAction(form: FormData) {
  const s = await requireOwner("/admin/inbox");
  const id = Number(form.get("id"));
  const back = isDbId(id) ? `/admin/inbox/${id}` : "/admin/inbox";
  const hide = await import("@/lib/inbox-hide");
  if (s.role === "owner" && isDbId(id) && (await hide.inboxHideOn())) {
    await hide.setHidden(id, form.get("hide") === "1", { userId: s.userId, name: s.name });
    revalidatePath("/admin/inbox");
  }
  redirect(back);
}
