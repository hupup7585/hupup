import { todayISO } from "@/lib/dates";
import Link from "next/link";
import { and, desc, inArray } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/staff/SubmitButton";
import InvoiceDocument from "@/components/InvoiceDocument";
import { WORD_DEFS, WORD_KEY, WORD_SECTIONS, loadWords, word } from "@/lib/customer-words";
import { unwrap } from "@/lib/config-versions";
import { trustedMsg } from "@/lib/url-message";
import { resetWordsAction, saveWordsAction, undoWordsAction } from "./actions";

export const metadata = { title: "Wording | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const eastern = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** Settings > Wording: every customer word of a section, its explanation and example, both resets and its history. */
export default async function WordsPage({ searchParams }: { searchParams: Promise<{ section?: string; ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/words");
  const sp = await searchParams;
  const section = sp.section && WORD_SECTIONS[sp.section] ? sp.section : "invoice";
  const defs = WORD_DEFS.filter((d) => d.section === section);
  await loadWords();
  const keys = defs.map((d) => WORD_KEY(d.id));
  const hist = keys.length ? await db.select().from(schema.configVersions).where(and(inArray(schema.configVersions.key, keys), inArray(schema.configVersions.status, ["live", "replaced"]))).orderBy(desc(schema.configVersions.id)).limit(300) : [];
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  // the live preview: a made-up invoice in the words as they are now
  const now = todayISO(); // U12: the New York day (UTC showed tomorrow after 7-8 PM)
  const sample = {
    doc: { id: 0, kind: "invoice", number: "INV-1001", issueDate: now, dueDate: now, orderId: 68, customerName: "Sample Customer", billingAddress: "1 Sample Lane, Monroe, NY 10950", customerEmail: null, customerPhone: null, taxExempt: false, exemptCertNo: null, subtotalCents: 32000, discountCents: 2500, taxCents: 2397, amountCents: 31897, depositRequiredCents: 0, notes: null },
    lines: [
      { id: 1, description: word("invoice.rentalLine", { item: "Jumping Balloon - Wheel Thrill", date: now }), qty: 1, unitCents: 20000, lineCents: 20000 },
      { id: 2, description: word("receipt.secondDay"), qty: 1, unitCents: 10000, lineCents: 10000 },
      { id: 3, description: word("receipt.delivery"), qty: 1, unitCents: 2000, lineCents: 2000 },
    ],
    status: "Sent",
    payments: [{ id: 1, kind: "income", amountCents: 10000 }],
    paidCents: 10000,
    creditCents: 0,
    balanceCents: 21897,
  } as unknown as Parameters<typeof InvoiceDocument>[0]["d"];
  return (
    <div className="w-full">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Wording</p>
      <h1 className="text-2xl font-black sm:text-3xl">Wording: {WORD_SECTIONS[section].title}</h1>
      <p className="mb-3 mt-1 text-muted">{WORD_SECTIONS[section].help} Write your own words for any line and press Save: {WORD_SECTIONS[section].staff ? "staff" : "customers"} see them right away. Words in curly brackets, like {"{date}"}, are filled in with the real value, so they must stay in the text. Undo last change goes back one change each time you press it; Reset to original puts back the first words. Every change is kept in the history and the audit log.</p>
      <p className="mb-3 text-sm"><Link href="/admin/owner-settings/words/translations" className="underline" data-translations-link>Translations</Link></p>
      <div className="mb-4 flex flex-wrap gap-2" data-words-sections>
        {Object.entries(WORD_SECTIONS).map(([k, v]) => (
          <Link key={k} href={`/admin/owner-settings/words?section=${k}`} className={`pill rounded-full border text-sm font-semibold ${k === section ? "border-transparent bg-[#D3E7F8] text-navy" : "border-line bg-white"}`}>{v.title}</Link>
        ))}
      </div>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]">{err}</p>}
      <div className="grid gap-5 xl:grid-cols-[1fr_28rem]">
        <div className="grid gap-3">
          {defs.map((d) => {
            const h = hist.filter((v) => v.key === WORD_KEY(d.id));
            const current = word(d.id, Object.fromEntries(d.blanks.map((b) => [b, `{${b}}`])));
            return (
              <section key={d.id} id={d.id} className="card p-4" data-word={d.id}>
                <h2 className="font-bold">{d.label}</h2>
                <p className="text-sm text-muted">{d.explain} Example: <i>{d.example}</i>.{d.blanks.length ? <> Needs: {d.blanks.map((b) => <code key={b} className="mx-0.5 rounded bg-bg px-1">{`{${b}}`}</code>)}.</> : null}</p>
                <form action={saveWordsAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={d.id} />
                  <input type="hidden" name="section" value={section} />
                  <input name="text" defaultValue={current} maxLength={500} required className="input min-w-[16rem] flex-1" aria-label={d.label} />
                  <SubmitButton>Save</SubmitButton>
                </form>
                <div className="mt-2 flex flex-wrap gap-3 text-xs">
                  {h.length > 0 && (
                    <form action={undoWordsAction}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="section" value={section} /><ConfirmSubmit message="Undo the last change? The words from before it come back now. Press again later to step back further." className="font-semibold text-navy underline">Undo Last Change</ConfirmSubmit></form>
                  )}
                  {current !== d.text && (
                    <form action={resetWordsAction}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="section" value={section} /><ConfirmSubmit message={`Reset to the original words ("${d.text}")?`} className="font-semibold text-navy underline">Reset to Original</ConfirmSubmit></form>
                  )}
                  <span className="text-muted">Original: “{d.text}”</span>
                </div>
                {h.length > 0 && (
                  <details className="mt-1 text-xs" data-word-history>
                    <summary className="cursor-pointer text-muted">History ({h.length})</summary>
                    <ul className="mt-1 grid gap-1">
                      {h.slice(0, 10).map((v) => (
                        <li key={v.id}>{eastern(v.publishedAt ?? v.createdAt)} ET · {v.publishedBy ? (users.get(v.publishedBy) ?? "Staff") : "Owner"} · “{String(unwrap(v.previous) ?? "")}” → “{String(unwrap(v.value) ?? "")}”</li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            );
          })}
        </div>
        <aside className="xl:sticky xl:top-4 xl:self-start" data-words-preview>
          <h2 className="mb-2 font-bold">Preview: A Sample Invoice in These Words</h2>
          <div className="origin-top-left scale-[0.85]"><InvoiceDocument d={sample} /></div>
        </aside>
      </div>
    </div>
  );
}
