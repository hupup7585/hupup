import { requireBooks } from "@/lib/books";
import { statement, statementEmailWords } from "@/lib/invoices";
import { sendStatementEmailAction } from "./actions";
import { trustedMsg } from "@/lib/url-message";
import { publicEmail } from "@/lib/config";
import { todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import PrintButton from "../print/PrintButton";

export const dynamic = "force-dynamic";
const m = (c: number) => (c < 0 ? `-${formatMoney(-c)}` : formatMoney(c));

/** Customer statement (Bookkeeping spec 3.1): every invoice, credit and payment with a running balance. */
export default async function StatementPage({ searchParams }: { searchParams: Promise<{ c?: string; style?: string; from?: string; se?: string; ses?: string }> }) {
  const s = await requireBooks();
  const sp = await searchParams;
  const name = (sp.c ?? "").slice(0, 200);
  if (name) await (await import("@/lib/export-audit")).logExport(s.userId, "books:statement", { customer: name }); // Website-First p9 (Books plan B1)
  const all = name ? await statement(name) : [];
  // Books Spec P2-17: balance forward and open item, only while Statement Styles is on (today: every transaction)
  const st = await import("@/lib/books-statement-styles");
  const styles = name ? await st.stylesOn() : false;
  const style = styles ? st.parseStyle(sp.style) : "transaction";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : `${todayISO().slice(0, 7)}-01`;
  const rows = style === "forward" ? st.balanceForward(all, from) : style === "open" ? await st.customerOpenItems(name) : all;
  const balance = rows.at(-1)?.balanceCents ?? 0;
  const emailWords = name ? await statementEmailWords() : null;
  // Books Spec P2-21: the customer's whole account in one panel (Admin only, not printed)
  const ap = await import("@/lib/books-account-panel");
  const panel = name && (await ap.panelOn()) ? ap.accountPanel(all, await st.customerInvoices(name), todayISO()) : null;
  const href = (v: string) => `/admin/bookkeeping/statement?c=${encodeURIComponent(name)}&style=${v}${v === "forward" ? `&from=${from}` : ""}`;
  return (
    <div className="w-full">
      <div className="no-print mb-4 flex gap-2"><a href="/admin/bookkeeping?tab=invoices" className="btn-ghost">← Invoices</a><PrintButton /></div>
      {panel && (
        <div className="no-print card mb-4 grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-4" data-account-panel>
          {(
            [
              ["Invoiced", m(panel.invoicedCents)],
              ["Paid", m(panel.paidCents)],
              ["Credit Notes", m(panel.creditCents)],
              ["Refunds", m(panel.refundCents)],
              ["Balance", m(panel.balanceCents)],
              ["Oldest Due Date", panel.oldestDue ?? "—"],
              ["Days Overdue", String(panel.daysOverdue)],
              ["Status", panel.status],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <div className="text-muted">{k}</div>
              <div className="font-bold">{v}</div>
            </div>
          ))}
        </div>
      )}
      {styles && (
        <div className="no-print mb-4 flex flex-wrap items-center gap-2 text-sm" data-statement-styles>
          {(
            [
              ["transaction", "Every Transaction"],
              ["forward", "Balance Forward"],
              ["open", "Open Items"],
            ] as const
          ).map(([v, label]) => (
            <a key={v} href={href(v)} className={style === v ? "btn-primary" : "btn-ghost"}>
              {label}
            </a>
          ))}
          {style === "forward" && (
            <form className="flex items-center gap-2" action="/admin/bookkeeping/statement">
              <input type="hidden" name="c" value={name} />
              <input type="hidden" name="style" value="forward" />
              <label htmlFor="stmt-from">From</label>
              <input id="stmt-from" name="from" type="date" defaultValue={from} className="input w-auto" />
              <button className="btn-ghost">Show</button>
            </form>
          )}
          <span className="text-muted">The words on the new lines are drafts until Abraham approves them.</span>
        </div>
      )}
      <article className="card bg-white p-8 print:p-0" data-statement>
        <header className="mb-6 flex justify-between gap-4 border-b border-line pb-4">
          <div className="text-sm leading-6"><div className="text-lg font-black">Hup Up Attractions</div><div>(845) 777-7585</div><div>{publicEmail()}</div></div>
          <div className="text-right text-sm leading-6"><div className="text-2xl font-black">Statement</div><div>{todayISO()}</div><div className="font-bold">{name}</div></div>
        </header>
        <table className="w-full text-sm">
          <thead><tr className="border-b-2 border-navy text-left"><th className="py-2">Date</th><th className="py-2">Reference</th><th className="py-2">Details</th><th className="py-2 text-right">Amount</th><th className="py-2 text-right">Balance</th></tr></thead>
          <tbody>
            {rows.map((r, i) => <tr key={i} className="border-b border-line"><td className="py-2">{r.date}</td><td className="py-2">{r.ref}</td><td className="py-2">{r.what}</td><td className="py-2 text-right">{m(r.cents)}</td><td className="py-2 text-right">{m(r.balanceCents)}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted">Nothing on this account.</td></tr>}
          </tbody>
        </table>
        <div className="mt-4 text-right text-base font-black">Balance due: {m(balance)}</div>
      </article>
      {/* Books B-27: Email Statement only once Abraham approves the words (Settings, New Plan Words); nothing is sent meanwhile */}
      {name && trustedMsg(sp.se, sp.ses) && <p className="no-print card mt-4 p-3 text-sm font-semibold" role="status" data-statement-email-msg>{trustedMsg(sp.se, sp.ses)}</p>}
      {name && (emailWords ? (
        <form action={sendStatementEmailAction} className="no-print mt-4" data-statement-email>
          <input type="hidden" name="c" value={name} />
          <button className="btn-dark" type="submit">Email Statement</button>
        </form>
      ) : (
        <p className="no-print card mt-4 border-l-4 border-sun p-4 text-sm" data-statement-email-draft>
          Email Statement is off until Abraham approves the words on Settings, New Plan Words, Statement Email. Nothing is sent meanwhile.
        </p>
      ))}
    </div>
  );
}
