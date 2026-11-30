import Link from "next/link";
import { inArray } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { trustedMsg } from "@/lib/url-message";
import { getSettings } from "@/lib/settings";
import { ACTIVE_HOURS, approved, keywordsOf, listAutoReplies, repeatDefaults, type AutoReply } from "@/lib/sms-auto-replies";
import { deleteAutoReplyAction, saveAutoReplyAction, setAutoReplyOnAction } from "./actions";

export const metadata = { title: "Automatic Replies | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Plain-English explanations shown on the page (Abraham, Nov 30, 2026, 12:47 PM ET). */
const EXPLAIN = {
  page: "Replies that go out by themselves when a customer texts the hotline (845) 415-7585 or emails info@hupupattractions.com. Add as many as you like, change them, turn them On or Off, or delete them. Every change is kept in the activity log with who and when.",
  approval: "New or changed words are customer wording, so a reply is saved Off and shows \"Waiting for Owner approval\". Switching it On is your approval of those exact words; it then goes out. If you change the words later, it waits again until you switch it On.",
  smsKeywords: "The word the customer texts (one or more, separated by commas, for extra words that mean the same). Capitals, spaces and punctuation do not matter: \"Prices!\" counts as PRICES.",
  emailKeywords: "The subject must contain one of these words (separated by commas, for extra words that mean the same). Capitals do not matter: \"Price list please\" contains PRICE. Or choose Any email to answer every email.",
  reply: "Your words, sent back. Leave it empty to send only the file.",
  emailSubject: "The subject of the reply email. Empty: \"Re:\" and the customer's own subject.",
  file: "A PDF, picture or other file sent with the reply. By text: pictures and PDFs up to 5 MB go as a picture message, anything else as a link. By email: attached.",
  catalog: "Sends the catalog too: by text its words and pictures, by email the catalog PDF attached.",
  repeat: "Do not send this reply again to the same number (or email address) for this long. A repeat inside that time is not answered. \"Use the default\" takes the time shown at the top.",
  active: "When the reply is active. \"Only while we are closed\" answers after hours and on Shabbos and Yom Tov; during open hours the message goes to the inbox as usual.",
  after: "Texts only: only answer if the customer already texted another keyword first, within this time (keywords in a row).",
  locked: "These are the law's and the phone company's rules. They always answer the same way and cannot be changed, turned off or used as your own keywords.",
};

const unitSelect = (name: string, value: string) => (
  <select name={name} defaultValue={value} className="input w-auto" aria-label="Minutes, hours or days">
    <option value="minutes">minutes</option>
    <option value="hours">hours</option>
    <option value="days">days</option>
  </select>
);

function Status({ r }: { r: AutoReply }) {
  if (!approved(r)) return <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#A87800]" data-auto-reply-status="waiting">Waiting for Owner Approval</span>;
  return r.enabled ? <span className="rounded-full bg-mint/15 px-2 py-0.5 text-xs font-bold text-[#13895C]" data-auto-reply-status="live">Live</span> : <span className="rounded-full bg-bg px-2 py-0.5 text-xs font-bold text-muted" data-auto-reply-status="off">Off</span>;
}

/** One reply's form (a new one when `r` is null). */
function ReplyForm({ r, channel, all, files }: { r: AutoReply | null; channel: "sms" | "email"; all: AutoReply[]; files: Map<number, { name: string | null }> }) {
  const f = r?.fileId ? files.get(r.fileId) : null;
  const email = channel === "email";
  const title = r ? (email && r.emailMatch === "any" ? "Any Email" : keywordsOf(r).join(", ")) : email ? "Add an Email Reply" : "Add a Text Reply";
  return (
    <section className="card p-4" data-auto-reply={r?.id ?? `new-${channel}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{title}</h3>
        {r && <Status r={r} />}
      </div>
      {r && (
        <form action={setAutoReplyOnAction} className="mb-3 flex flex-wrap items-center gap-2" data-auto-reply-switch>
          <input type="hidden" name="id" value={r.id} />
          <Segmented name="enabled" defaultOn={r.enabled && approved(r)} ariaLabel={`${title}: On or Off`} />
          <SubmitButton>{approved(r) ? "Save On | Off" : "Approve These Words and Save"}</SubmitButton>
        </form>
      )}
      <form action={saveAutoReplyAction} className="grid gap-3">
        {r && <input type="hidden" name="id" value={r.id} />}
        <input type="hidden" name="channel" value={channel} />
        {r && r.enabled && <input type="hidden" name="enabled" value="on" />}
        {email && (
          <label className="block">
            <span className="label">Answer</span>
            <select name="emailMatch" defaultValue={r?.emailMatch ?? "subject"} className="input w-auto">
              <option value="subject">When the Subject Contains a Word</option>
              <option value="any">Any Email</option>
            </select>
          </label>
        )}
        <label className="block"><span className="label">{email ? "Words in the Subject" : "Keywords"}</span><input name="keywords" defaultValue={r?.keywords ?? ""} className="input" /><span className="text-xs text-muted">{email ? EXPLAIN.emailKeywords : EXPLAIN.smsKeywords}</span></label>
        {email && <label className="block"><span className="label">Email Subject</span><input name="emailSubject" maxLength={200} defaultValue={r?.emailSubject ?? ""} className="input" /><span className="text-xs text-muted">{EXPLAIN.emailSubject}</span></label>}
        <label className="block"><span className="label">Reply</span><textarea name="reply" rows={4} maxLength={1500} defaultValue={r?.reply ?? ""} className="input" /><span className="text-xs text-muted">{EXPLAIN.reply}</span></label>
        <div>
          <span className="label">File</span>
          {f && <p className="text-sm" data-auto-reply-file>Attached: {f.name ?? "file"} <label className="ml-2 text-xs"><input type="checkbox" name="removeFile" /> remove</label></p>}
          <input type="file" name="file" className="input" />
          <span className="text-xs text-muted">{EXPLAIN.file}</span>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="isCatalog" defaultChecked={r?.isCatalog ?? false} className="mt-1" /><span><b>Send the Catalog</b><span className="block text-xs text-muted">{EXPLAIN.catalog}</span></span></label>
        <div>
          <span className="label">Do Not Send Again to the Same {email ? "Address" : "Number"} For</span>
          <div className="flex flex-wrap items-center gap-2">
            <input name="repeatAmount" type="number" min={0} defaultValue={r?.repeatAmount ?? ""} className="input w-28" aria-label="How long" />
            {unitSelect("repeatUnit", r?.repeatUnit ?? "days")}
            <label className="text-sm"><input type="checkbox" name="repeatDefault" defaultChecked={r ? r.repeatAmount === null : true} /> Use the default</label>
          </div>
          <span className="text-xs text-muted">{EXPLAIN.repeat}</span>
        </div>
        <label className="block">
          <span className="label">Active</span>
          <select name="activeHours" defaultValue={r?.activeHours ?? "always"} className="input w-auto">
            {Object.entries(ACTIVE_HOURS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="block text-xs text-muted">{EXPLAIN.active}</span>
        </label>
        {!email && (
          <div>
            <span className="label">Only Answer if the Customer Already Texted</span>
            <div className="flex flex-wrap items-center gap-2">
              <select name="afterReplyId" defaultValue={r?.afterReplyId ? String(r.afterReplyId) : ""} className="input w-auto">
                <option value="">No previous word needed</option>
                {all.filter((x) => x.id !== r?.id).map((x) => <option key={x.id} value={x.id}>{keywordsOf(x).join(", ")}</option>)}
              </select>
              <span className="text-sm">within:</span>
              <input name="afterAmount" type="number" min={1} defaultValue={r?.afterAmount ?? 1} className="input w-24" aria-label="Within" />
              {unitSelect("afterUnit", r?.afterUnit ?? "hours")}
            </div>
            <span className="text-xs text-muted">{EXPLAIN.after}</span>
          </div>
        )}
        <SubmitButton>{r ? "Save" : "Add"}</SubmitButton>
      </form>
      {r && (
        <form action={deleteAutoReplyAction} className="mt-2">
          <input type="hidden" name="id" value={r.id} />
          <ConfirmSubmit message={`Delete the automatic reply "${title}"? Customers get no automatic reply for it after this.`} className="text-sm font-semibold text-[#C83A2F] underline">Delete</ConfirmSubmit>
        </form>
      )}
    </section>
  );
}

/**
 * Settings > Automatic Replies (Abraham, Nov 30, 2026, 12:47 PM ET): one page for the Owner's text AND email automatic
 * replies (add, edit, On | Off, delete), each with its trigger, words (and email subject), file or catalog, repeat limit
 * and active time. New words wait Off for the Owner's approval. The built-in replies show at the top; STOP, START and
 * HELP are locked. Owner only. (Replaces Settings > Text auto-replies, which now opens this page.)
 */
export default async function AutoRepliesPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const all = await listAutoReplies();
  const sms = all.filter((r) => (r.channel ?? "sms") === "sms");
  const email = all.filter((r) => r.channel === "email");
  const fileIds = all.map((r) => r.fileId).filter((x): x is number => Boolean(x));
  const files = new Map((fileIds.length ? await db.select({ id: schema.messageFiles.id, name: schema.messageFiles.fileName }).from(schema.messageFiles).where(inArray(schema.messageFiles.id, fileIds)) : []).map((f) => [f.id, { name: f.name }]));
  const d = await repeatDefaults();
  const s = await getSettings();
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="w-full">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Automatic Replies</p>
      <h1 className="text-2xl font-black sm:text-3xl">Automatic Replies</h1>
      <p className="mb-2 mt-1 text-muted" data-auto-replies-explain>{EXPLAIN.page}</p>
      <p className="mb-2 text-sm" data-auto-replies-approval>{EXPLAIN.approval}</p>
      <p className="mb-4 text-sm" data-repeat-defaults>The default &ldquo;do not send again&rdquo; time: <b>{d.days} days</b>; the catalog: <b>{d.catalogDays} days</b> (<Link className="text-navy underline" href="/admin/config?q=auto-replies">change</Link>).</p>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{err}</p>}

      <section className="card mb-6 p-4" data-built-in-replies>
        <h2 className="text-lg font-bold">Built-In Replies</h2>
        <ul className="mt-2 grid gap-2 text-sm">
          <li data-built-in="catalog-email"><b>Email, subject &ldquo;Catalog&rdquo;:</b> the catalog email with the PDF, once per sender per day (your approved catalog email; its words are on <Link className="text-navy underline" href="/admin/catalog-send">Catalog Email &amp; Text</Link>). <span className="font-semibold text-[#13895C]">Live</span></li>
          <li data-built-in="locked"><b>Texts STOP, START, HELP (and UNSTOP, JOIN, YES, NOPROMO):</b> {EXPLAIN.locked} HELP answers: &ldquo;{String(s.smsHelpText ?? "")}&rdquo; <span className="font-semibold text-muted">Locked</span></li>
        </ul>
      </section>

      <h2 id="sms" className="mb-2 text-xl font-black">Text Replies (Hotline (845) 415-7585)</h2>
      <div className="mb-8 grid gap-4 xl:grid-cols-2">
        {sms.map((r) => <ReplyForm key={r.id} r={r} channel="sms" all={sms} files={files} />)}
        <ReplyForm r={null} channel="sms" all={sms} files={files} />
      </div>
      <h2 id="email" className="mb-2 text-xl font-black">Email Replies (info@hupupattractions.com)</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        {email.map((r) => <ReplyForm key={r.id} r={r} channel="email" all={email} files={files} />)}
        <ReplyForm r={null} channel="email" all={email} files={files} />
      </div>
    </div>
  );
}
