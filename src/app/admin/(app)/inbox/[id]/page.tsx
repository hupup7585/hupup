import { isDbId } from "@/lib/db-id";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getInboxEmail, replyAddressFor, repliesActive, setRead } from "@/lib/inbox";
import { htmlToText, inboxWhen, sizeLabel } from "@/lib/inbox-format";
import EmailHtml from "@/components/admin/EmailHtml";
import ReplyForm from "./ReplyForm";
import MailShell from "../MailShell";
import StarButton from "./StarButton";
import { bulkAction, hideEmailAction } from "../actions";
import { listDrafts, listLabels, threadEmails } from "@/lib/inbox-folders";
import { AlarmClock, Archive, Bookmark, Forward, Inbox, Mail, OctagonAlert, Reply, Trash2, Undo2 } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email · Inbox · Hup Up Attractions" };

import { snoozeMenu } from "@/lib/inbox-snooze-menu";

export default async function InboxEmailPage({ params }: { params: Promise<{ id: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the snooze menu in the Owner's words (Settings > Wording)
  const snooze = snoozeMenu();
  const me = await requireOwner("/admin/inbox/x");
  const id = Number((await params).id);
  // A516: an email the Owner hid from other staff does not open for them (only while the switch is on)
  const hideMod = await import("@/lib/inbox-hide");
  const [hideOn, hideHidden] = [await hideMod.inboxHideOn(), await hideMod.hidesFor(me.role)];
  const found = isDbId(id) && !(await hideMod.blockedFor(me.role, id)) ? await getInboxEmail(id) : null;
  if (!found) notFound();
  const { email, files, replies, replyFiles, contact } = found;
  if (!email.readAt) await setRead(email.id, true); // opening it marks it read
  // The whole conversation, like Gmail (Abraham, Nov 19, 2026): the other emails in it, oldest first, folded
  const thread = (await threadEmails(email, hideHidden)).filter((x) => x.id !== email.id);
  for (const x of thread) if (!x.readAt) await setRead(x.id, true);
  const older = thread.filter((x) => x.receivedAt <= email.receivedAt);
  const newer = thread.filter((x) => x.receivedAt > email.receivedAt);
  const folded = (x: (typeof thread)[number]) => (
    <details key={x.id} className="card mb-2 px-5 py-3" data-thread-email={x.id}>
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{x.fromName || x.fromAddress}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-muted">{(x.textBody?.trim() ? x.textBody : htmlToText(x.htmlBody ?? "")).replace(/\s+/g, " ").slice(0, 140)}</span>
        <span className="text-xs text-muted">{inboxWhen(x.receivedAt)}</span>
      </summary>
      <pre className="mt-3 whitespace-pre-wrap break-words border-t border-line pt-3 font-sans text-[15px] leading-relaxed">{x.textBody?.trim() ? x.textBody : htmlToText(x.htmlBody ?? "")}</pre>
      <Link href={`/admin/inbox/${x.id}`} className="mt-2 inline-block text-sm font-semibold text-navy underline">Open This Email</Link>
    </details>
  );
  const labels = await listLabels();
  const replyDraft = (await listDrafts()).find((d) => d.replyToEmailId === email.id);
  const folder = email.trashedAt ? "trash" : email.spamAt ? "spam" : email.snoozedUntil && email.snoozedUntil > new Date() ? "snoozed" : email.archivedAt ? "archive" : "inbox";
  const back = folder === "inbox" ? "/admin/inbox" : `/admin/inbox?f=${folder}`;
  const act = (action: string, icon: React.ReactNode, text: string, to = back) => (
    <form action={bulkAction}>
      <input type="hidden" name="id" value={email.id} />
      <input type="hidden" name="back" value={to} />
      <button name="action" value={action} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm hover:bg-bg">{icon} {text}</button>
    </form>
  );
  const ic = "h-4 w-4";
  return (
    <MailShell folder={folder}>
      <div className="card mb-3 flex flex-wrap items-center gap-1 px-2 py-1.5" data-email-toolbar>
        <Link href={back} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold text-navy hover:bg-bg">← Back</Link>
        {folder === "trash"
          ? act("restore", <Undo2 className={ic} aria-hidden />, "Restore", `/admin/inbox/${email.id}`)
          : (
            <>
              {folder === "archive" ? act("inbox", <Inbox className={ic} aria-hidden />, "Move to Inbox", `/admin/inbox/${email.id}`) : act("archive", <Archive className={ic} aria-hidden />, "Archive")}
              {folder === "spam" ? act("notspam", <Inbox className={ic} aria-hidden />, "Not spam", `/admin/inbox/${email.id}`) : act("spam", <OctagonAlert className={ic} aria-hidden />, "Report spam")}
              {act("trash", <Trash2 className={ic} aria-hidden />, "Trash")}
            </>
          )}
        {act("unread", <Mail className={ic} aria-hidden />, "Mark as unread")}
        {hideOn && me.role === "owner" && (
          <form action={hideEmailAction}>
            <input type="hidden" name="id" value={email.id} />
            <input type="hidden" name="hide" value={email.hiddenAt ? "0" : "1"} />
            <button className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm hover:bg-bg" data-hide-email={email.hiddenAt ? "shown" : "hidden"}>{email.hiddenAt ? "Show to Staff" : "Hide From Staff"}</button>
          </form>
        )}
        {hideOn && me.role === "owner" && email.hiddenAt && <span className="rounded-full bg-bg px-2 py-0.5 text-xs font-semibold text-muted" data-hidden-badge>Hidden From Staff</span>}
        {/* Snooze (Abraham, Nov 19, 2026): back in the Inbox at the chosen time */}
        <details className="relative">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full px-3 py-1.5 text-sm hover:bg-bg"><AlarmClock className={ic} aria-hidden /> {folder === "snoozed" ? "Snoozed" : "Snooze"}</summary>
          <form action={bulkAction} className="absolute left-0 z-30 mt-1 w-60 rounded-xl border border-line bg-white p-2 text-sm shadow-lg">
            <input type="hidden" name="id" value={email.id} />
            <input type="hidden" name="back" value={back} />
            <div className="px-2 pb-1 text-xs font-bold text-muted">{snooze.title}</div>
            {snooze.choices.map(([k, t]) => (
              <button key={k} name="snooze" value={k} className="block w-full rounded px-2 py-1.5 text-left hover:bg-bg">{t}</button>
            ))}
            <input type="hidden" name="action" value="snooze" />
            <label className="mt-1 block border-t border-line px-2 pt-2 text-xs text-muted">Pick Date and Time</label>
            <div className="flex gap-1 px-2">
              <input type="datetime-local" name="snoozeAt" className="input !py-1 text-xs" />
              <button className="btn-dark !px-2 !py-1 text-xs">Save</button>
            </div>
          </form>
        </details>
        {folder === "snoozed" && act("unsnooze", <Inbox className={ic} aria-hidden />, "Unsnooze", `/admin/inbox/${email.id}`)}
        {act(email.important ? "unimportant" : "important", <Bookmark className={`${ic} ${email.important ? "fill-[#F4B400] text-[#F4B400]" : ""}`} aria-hidden />, email.important ? "Not important" : "Important", `/admin/inbox/${email.id}`)}
        <StarButton id={email.id} starred={email.starred} />
        {labels.length > 0 && (
          <form action={bulkAction} className="inline-flex items-center gap-1">
            <input type="hidden" name="id" value={email.id} />
            <input type="hidden" name="back" value={`/admin/inbox/${email.id}`} />
            <select name="label" className="input !w-36 !py-1 text-sm" aria-label="Label">{labels.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}</select>
            <button name="action" value="label" className="rounded-full px-2 py-1.5 text-sm hover:bg-bg">Add Label</button>
            <button name="action" value="unlabel" className="rounded-full px-2 py-1.5 text-sm hover:bg-bg">Remove</button>
          </form>
        )}
        <a href="#reply" className="ml-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm hover:bg-bg"><Reply className={ic} aria-hidden /> Reply</a>
        <Link href={`/admin/inbox/new?forward=${email.id}`} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm hover:bg-bg" data-forward><Forward className={ic} aria-hidden /> Forward</Link>
      </div>
      {thread.length > 0 && <p className="mb-2 text-sm text-muted" data-thread-count>{thread.length + 1} emails in this conversation</p>}
      {older.map(folded)}
      <div className="card p-5" data-inbox-email>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-black sm:text-2xl">{email.subject || "(no subject)"}</h1>
            <p className="mt-1 text-sm">
              <b>From:</b> {email.fromName ? `${email.fromName} <${email.fromAddress}>` : email.fromAddress}
              {contact && (
                <>
                  {" "}
                  ·{" "}
                  <Link className="font-semibold underline" href={`/admin/customers/${contact.id}`}>
                    Contact: {contact.name || contact.phone || contact.email}
                  </Link>
                </>
              )}
            </p>
            <p className="text-sm text-muted">{inboxWhen(email.receivedAt)}</p>
          </div>
          {email.labels.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {email.labels.map((n) => <span key={n} className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ background: labels.find((l) => l.name === n)?.color ?? "#2585D8" }}>{n}</span>)}
            </div>
          )}
        </div>
        <div className="mt-4 border-t border-line pt-4">
          {email.textBody?.trim() && !email.htmlBody?.trim() ? (
            <pre className="whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed">{email.textBody}</pre>
          ) : email.htmlBody?.trim() ? (
            // HTML-only email: shown in a locked frame (no scripts, no forms, no outside requests run)
            <EmailHtml html={email.htmlBody} text={email.textBody?.trim() || htmlToText(email.htmlBody)} />
          ) : (
            <p className="text-muted">(no text)</p>
          )}
        </div>
        {files.length > 0 && (
          <div className="mt-4 border-t border-line pt-4">
            <h2 className="mb-2 font-bold">Attachments</h2>
            <ul className="space-y-1 text-sm">
              {files.map((f) => (
                <li key={f.id}>
                  {f.tooBig ? (
                    <span className="text-muted">
                      {f.fileName} ({sizeLabel(f.sizeBytes)}): {f.sizeBytes > 18 * 1024 * 1024 ? "over 18 MB" : "the database was nearly full"}, so it is only in the Gmail copy
                    </span>
                  ) : (
                    <a className="font-semibold underline" href={`/api/admin/inbox/file/${f.id}`} target="_blank" rel="noreferrer">
                      {f.fileName}
                    </a>
                  )}{" "}
                  {!f.tooBig && <span className="text-muted">({sizeLabel(f.sizeBytes)})</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {replies.map((r) => (
        <div key={r.id} className="card mt-3 border-l-4 border-sky p-5">
          <p className="text-sm">
            <b>{r.sent ? "Reply sent" : "Reply not sent"}</b> to {r.toAddress} · {inboxWhen(r.createdAt)}
            {r.error && <span className="text-coral-dark"> ({r.error})</span>}
          </p>
          <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[15px]">{r.body}</pre>
          {replyFiles.filter((f) => f.replyId === r.id).map((f) => (
            <a key={f.id} className="mr-3 text-sm font-semibold underline" href={`/api/admin/inbox/file/${f.id}`}>
              {f.fileName}
            </a>
          ))}
        </div>
      ))}
      {newer.length > 0 && <div className="mt-3">{newer.map(folded)}</div>}
      <div id="reply">
        <ReplyForm ccOn={(await import("@/lib/msg-extras")).emailCcOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)} emailId={email.id} to={await replyAddressFor(email)} active={repliesActive()} draftId={replyDraft?.id} initialBody={replyDraft?.body} />
      </div>
    </MailShell>
  );
}
