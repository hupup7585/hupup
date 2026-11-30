import Link from "next/link";
import { inArray } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { trustedMsg } from "@/lib/url-message";
import { FIXED_KEYWORDS, keywordsOf, listAutoReplies, repeatDefaults, type AutoReply } from "@/lib/sms-auto-replies";
import { deleteAutoReplyAction, saveAutoReplyAction } from "./actions";

export const metadata = { title: "Text auto-replies | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const EXPLAIN = {
  keywords: "The word the customer texts (one or more, separated by commas). Capitals, spaces and punctuation do not matter: \"Prices!\" counts as PRICES.",
  reply: "Your words, sent back as a text. Leave it empty to send only the file.",
  file: "A PDF, picture or other file sent with the reply. Pictures and PDFs up to 5 MB go by picture message (MMS); anything else goes as a link in the text.",
  enabled: "On: the reply is sent. Off: the keyword is treated like any other text (it goes to the inbox).",
  catalog: "Sends the catalog (its words and pictures from Catalog email & text). Your words above replace the catalog's first words when you type any.",
  repeat: "Do not send this reply again to the same number for this long. Inside that time a repeat is not answered; it shows in the customer's texts as \"ignored - repeat within ...\". \"Use the default\" takes the time below (30 days; the catalog 7 days).",
  after: "Only answer if the customer already texted another keyword first, within this time: keywords in a row (step 1, then step 2, and so on). Without it the text is treated like any other text and logged. \"No previous word needed\" is the default.",
};

const unitSelect = (name: string, value: string) => (
  <select name={name} defaultValue={value} className="input w-auto">
    <option value="minutes">minutes</option>
    <option value="hours">hours</option>
    <option value="days">days</option>
  </select>
);

/** One reply's form (a new one when `r` is null). */
function ReplyForm({ r, all, files }: { r: AutoReply | null; all: AutoReply[]; files: Map<number, { name: string | null; type: string }> }) {
  const f = r?.fileId ? files.get(r.fileId) : null;
  return (
    <section className="card p-4" data-auto-reply={r?.id ?? "new"}>
      <form action={saveAutoReplyAction} className="grid gap-3">
        {r && <input type="hidden" name="id" value={r.id} />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">{r ? keywordsOf(r).join(", ") : "Add a keyword reply"}</h2>
          <Segmented name="enabled" defaultOn={r ? r.enabled : true} ariaLabel="This auto-reply" />
        </div>
        <p className="-mt-2 text-xs text-muted">{EXPLAIN.enabled}</p>
        <label className="block"><span className="label">Keyword(s)</span><input name="keywords" defaultValue={r?.keywords ?? ""} required className="input" /><span className="text-xs text-muted">{EXPLAIN.keywords}</span></label>
        <label className="block"><span className="label">Reply</span><textarea name="reply" rows={3} maxLength={1500} defaultValue={r?.reply ?? ""} className="input" /><span className="text-xs text-muted">{EXPLAIN.reply}</span></label>
        <div>
          <span className="label">File</span>
          {f && <p className="text-sm" data-auto-reply-file>Attached: {f.name ?? "file"} <label className="ml-2 text-xs"><input type="checkbox" name="removeFile" /> remove</label></p>}
          <input type="file" name="file" className="input" />
          <span className="text-xs text-muted">{EXPLAIN.file}</span>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="isCatalog" defaultChecked={r?.isCatalog ?? false} className="mt-1" /><span><b>Send the catalog</b><span className="block text-xs text-muted">{EXPLAIN.catalog}</span></span></label>
        <div>
          <span className="label">Do not send again to the same number for:</span>
          <div className="flex flex-wrap items-center gap-2">
            <input name="repeatAmount" type="number" min={0} defaultValue={r?.repeatAmount ?? ""} className="input w-28" />
            {unitSelect("repeatUnit", r?.repeatUnit ?? "days")}
            <label className="text-sm"><input type="checkbox" name="repeatDefault" defaultChecked={r ? r.repeatAmount === null : true} /> Use the default</label>
          </div>
          <span className="text-xs text-muted">{EXPLAIN.repeat}</span>
        </div>
        <div>
          <span className="label">Only answer if the customer already texted:</span>
          <div className="flex flex-wrap items-center gap-2">
            <select name="afterReplyId" defaultValue={r?.afterReplyId ? String(r.afterReplyId) : ""} className="input w-auto">
              <option value="">No previous word needed</option>
              {all.filter((x) => x.id !== r?.id).map((x) => <option key={x.id} value={x.id}>{keywordsOf(x).join(", ")}</option>)}
            </select>
            <span className="text-sm">within:</span>
            <input name="afterAmount" type="number" min={1} defaultValue={r?.afterAmount ?? 1} className="input w-24" />
            {unitSelect("afterUnit", r?.afterUnit ?? "hours")}
          </div>
          <span className="text-xs text-muted">{EXPLAIN.after}</span>
        </div>
        <SubmitButton>{r ? "Save" : "Add"}</SubmitButton>
      </form>
      {r && (
        <form action={deleteAutoReplyAction} className="mt-2">
          <input type="hidden" name="id" value={r.id} />
          <ConfirmSubmit message={`Delete the auto-reply for ${keywordsOf(r).join(", ")}? Customers texting it get no automatic reply after this.`} className="text-sm font-semibold text-[#C83A2F] underline">Delete</ConfirmSubmit>
        </form>
      )}
    </section>
  );
}

/**
 * Settings > Text auto-replies (Abraham, Nov 30, 2026, 12:33 / 12:34 / 12:38 AM ET): the Owner's keyword replies. Each
 * reply: keywords, words, a file, On | Off, its own repeat time, and an optional previous keyword (chains). STOP, HELP,
 * START, UNSTOP and JOIN are fixed and always answered. Every change is logged (who, when, Eastern). Owner only.
 */
export default async function TextRepliesPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const all = await listAutoReplies();
  const fileIds = all.map((r) => r.fileId).filter((x): x is number => Boolean(x));
  const files = new Map((fileIds.length ? await db.select({ id: schema.messageFiles.id, name: schema.messageFiles.fileName, type: schema.messageFiles.contentType }).from(schema.messageFiles).where(inArray(schema.messageFiles.id, fileIds)) : []).map((f) => [f.id, { name: f.name, type: f.type }]));
  const d = await repeatDefaults();
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="w-full">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Text auto-replies</p>
      <h1 className="text-2xl font-black sm:text-3xl">Text auto-replies</h1>
      <p className="mb-2 mt-1 text-muted">When a customer texts one of these keywords to the hotline number, the reply goes back by itself. A repeat inside its time is not answered (it shows in the customer&rsquo;s texts). Every change is kept in the activity log with who and when.</p>
      <p className="mb-4 text-sm text-muted" data-fixed-keywords>Always answered the usual way, and cannot be changed here: {FIXED_KEYWORDS.filter((w) => ["STOP", "HELP", "START", "UNSTOP", "JOIN"].includes(w)).join(", ")}.</p>
      <p className="mb-4 text-sm" data-repeat-defaults>The default &ldquo;do not send again&rdquo; time: <b>{d.days} days</b>; the catalog: <b>{d.catalogDays} days</b> (<Link className="text-navy underline" href="/admin/config?q=auto-replies">change</Link>).</p>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]">{err}</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {all.map((r) => <ReplyForm key={r.id} r={r} all={all} files={files} />)}
        <ReplyForm r={null} all={all} files={files} />
      </div>
    </div>
  );
}
