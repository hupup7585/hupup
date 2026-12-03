"use client";

import { useEffect, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { addLine, amountToCents, quoteTotals, setQty, usd, type QuoteLine } from "@/lib/quote-calc";
import { quoteCatalogAction, type QuoteCatalog } from "@/app/admin/(app)/quote-calc-actions";
import { quoteSendAction } from "@/app/admin/(app)/quote-send-actions";

/**
 * Quote mode of the Admin calculator (Abraham, Dec 1, 2026, 4:08 PM ET: "And I can just calculate items and custom
 * amounts with tax, without sales tax."). Catalog items and services at today's Admin prices, custom amounts, the total
 * with and without sales tax side by side, and a switch for a tax-exempt quote. It saves nothing.
 */
export default function QuoteCalc() {
  const [cat, setCat] = useState<QuoteCatalog | null | "loading">("loading");
  const [lines, setLines] = useState<QuoteLine[]>([]);
  const [pick, setPick] = useState("");
  const [pickQty, setPickQty] = useState("1");
  const [custom, setCustom] = useState({ name: "", amount: "", taxable: true });
  const [customErr, setCustomErr] = useState("");
  const [taxOff, setTaxOff] = useState(false);
  const [n, setN] = useState(0); // numbers the custom lines
  // decided item A19 (Off): email the quote to the customer
  const [email, setEmail] = useState("");
  const [sendMsg, setSendMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let live = true;
    quoteCatalogAction()
      .then((c) => live && setCat(c))
      .catch(() => live && setCat(null));
    return () => {
      live = false;
    };
  }, []);

  if (cat === "loading") return <p className="p-3 text-sm text-white/80">Loading prices…</p>;
  if (!cat) return <p className="p-3 text-sm text-white/80">Prices could not be loaded. Please try again.</p>;

  const t = quoteTotals(lines, cat.taxPercent, taxOff);
  const addPicked = () => {
    const [kind, id] = pick.split(":");
    if (kind === "i") {
      const it = cat.items.find((x) => String(x.id) === id);
      if (it) setLines((l) => addLine(l, { key: pick, name: it.name, unitCents: it.priceCents, taxable: true }, Number(pickQty)));
    } else if (kind === "s") {
      const sv = cat.services.find((x) => String(x.id) === id);
      if (sv) setLines((l) => addLine(l, { key: pick, name: sv.name, unitCents: sv.priceCents, taxable: sv.taxable }, Number(pickQty)));
    }
    setPick("");
    setPickQty("1");
  };
  const addCustom = () => {
    const c = amountToCents(custom.amount);
    if (c === null) return setCustomErr("Enter an amount above $0.");
    const k = n + 1;
    setN(k);
    setLines((l) => addLine(l, { key: `c:${k}`, name: custom.name.trim() || `Custom Amount ${k}`, unitCents: c, taxable: custom.taxable, custom: true }));
    setCustom({ name: "", amount: "", taxable: true });
    setCustomErr("");
  };
  const clear = () => {
    setLines([]);
    setPick("");
    setPickQty("1");
    setCustom({ name: "", amount: "", taxable: true });
    setCustomErr("");
    setTaxOff(false);
  };
  const field = "rounded-lg border-0 bg-white px-2 py-2 text-sm text-navy";

  return (
    <div className="space-y-3 text-sm" data-quote-calc>
      {/* catalog items and services */}
      <div className="flex gap-2">
        <select value={pick} onChange={(e) => setPick(e.target.value)} className={`${field} min-w-0 flex-1`} aria-label="Item or Service" data-quote-pick>
          <option value="">Choose an Item or Service…</option>
          <optgroup label="Catalog Items">
            {cat.items.map((i) => (
              <option key={i.id} value={`i:${i.id}`}>{i.name} · {usd(i.priceCents)}</option>
            ))}
          </optgroup>
          {cat.services.length > 0 && (
            <optgroup label="Services">
              {cat.services.map((s) => (
                <option key={s.id} value={`s:${s.id}`}>{s.name} · {usd(s.priceCents)}{s.taxable ? "" : " (No Tax)"}</option>
              ))}
            </optgroup>
          )}
        </select>
        <input value={pickQty} onChange={(e) => setPickQty(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" className={`${field} w-14 shrink-0 text-center`} aria-label="Quantity" data-quote-pick-qty />
        <button type="button" onClick={addPicked} disabled={!pick} className="rounded-lg bg-sun px-3 font-bold text-navy disabled:opacity-50" data-quote-add>Add</button>
      </div>

      {/* custom amount */}
      <div className="rounded-xl bg-white/10 p-2">
        <div className="flex gap-2">
          <input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value.slice(0, 60) })} placeholder="Name (Optional)" className={`${field} min-w-0 flex-1`} aria-label="Custom Amount Name" data-quote-custom-name />
          <input value={custom.amount} onChange={(e) => setCustom({ ...custom, amount: e.target.value })} placeholder="$0.00" inputMode="decimal" className={`${field} w-24 shrink-0 text-right`} aria-label="Custom Amount" data-quote-custom-amount onKeyDown={(e) => e.key === "Enter" && addCustom()} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={custom.taxable} onChange={(e) => setCustom({ ...custom, taxable: e.target.checked })} className="h-4 w-4 accent-sun" data-quote-custom-taxable />
            Taxable
          </label>
          <button type="button" onClick={addCustom} className="rounded-lg bg-white/20 px-3 py-1.5 font-bold hover:bg-white/30" data-quote-custom-add>Add Custom Amount</button>
        </div>
        {customErr && <p className="mt-1 text-xs text-sun" role="alert">{customErr}</p>}
      </div>

      {/* the lines */}
      {lines.length > 0 && (
        <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl bg-white p-2 text-navy" data-quote-lines>
          {lines.map((l) => (
            <li key={l.key} className="flex items-center gap-2" data-quote-line={l.key}>
              <span className="min-w-0 flex-1 truncate">
                {l.name}
                {!l.taxable && <span className="ml-1 text-xs text-muted">(No Tax)</span>}
              </span>
              <button type="button" onClick={() => setLines((x) => setQty(x, l.key, l.qty - 1))} className="rounded p-1 hover:bg-bg" aria-label={`One less ${l.name}`} data-quote-minus>
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-6 text-center tabular-nums" data-quote-qty>{l.qty}</span>
              <button type="button" onClick={() => setLines((x) => setQty(x, l.key, l.qty + 1))} className="rounded p-1 hover:bg-bg" aria-label={`One more ${l.name}`} data-quote-plus>
                <Plus className="h-3.5 w-3.5" />
              </button>
              <span className="w-20 text-right font-semibold tabular-nums">{usd(l.unitCents * l.qty)}</span>
              <button type="button" onClick={() => setLines((x) => setQty(x, l.key, 0))} className="rounded p-1 text-coral hover:bg-bg" aria-label={`Remove ${l.name}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <label className="flex cursor-pointer items-center gap-2 font-semibold">
        <input type="checkbox" checked={taxOff} onChange={(e) => setTaxOff(e.target.checked)} className="h-4 w-4 accent-sun" data-quote-tax-off />
        No Sales Tax (Tax Exempt)
      </label>

      {/* totals */}
      <div className="rounded-xl bg-white p-3 text-navy" data-quote-totals>
        <div className="flex justify-between"><span className="text-muted">Subtotal</span><span className="font-semibold tabular-nums" data-quote-subtotal>{usd(t.subtotalCents)}</span></div>
        {!taxOff && (
          <div className="flex justify-between"><span className="text-muted">Sales Tax ({cat.taxPercent}%)</span><span className="font-semibold tabular-nums" data-quote-tax>{usd(t.taxCents)}</span></div>
        )}
        <div className={`mt-2 grid gap-2 ${taxOff ? "grid-cols-1" : "grid-cols-2"}`}>
          {!taxOff && (
            <div className="rounded-lg bg-bg p-2 text-center">
              <div className="text-xs text-muted">Total With Tax</div>
              <div className="text-xl font-bold tabular-nums" data-quote-total-with-tax>{usd(t.totalWithTaxCents)}</div>
            </div>
          )}
          <div className="rounded-lg bg-bg p-2 text-center">
            <div className="text-xs text-muted">Total Without Sales Tax</div>
            <div className="text-xl font-bold tabular-nums" data-quote-total-without-tax>{usd(t.totalWithoutTaxCents)}</div>
          </div>
        </div>
      </div>

      {cat.sendOn && lines.length > 0 && (
        <div className="rounded-xl bg-white/10 p-2" data-quote-send>
          <div className="flex gap-2">
            <input value={email} onChange={(e) => setEmail(e.target.value.slice(0, 200))} placeholder="Customer Email" inputMode="email" className={`${field} min-w-0 flex-1`} aria-label="Customer Email" />
            <button
              type="button"
              disabled={sending || !email.trim()}
              onClick={async () => {
                setSending(true);
                setSendMsg(await quoteSendAction({ email, lines, taxOff }).catch(() => ({ ok: false, message: "Not sent. Please try again." })));
                setSending(false);
              }}
              className="shrink-0 rounded-lg bg-sun px-3 font-bold text-navy disabled:opacity-50"
              data-quote-send-button
            >
              {sending ? "Sending…" : "Email Quote"}
            </button>
          </div>
          {sendMsg && <p className={`mt-1 text-xs ${sendMsg.ok ? "text-white" : "text-sun"}`} role="status">{sendMsg.message}</p>}
        </div>
      )}

      <button type="button" onClick={clear} className="w-full rounded-xl bg-white/15 py-2 font-bold hover:bg-white/25" data-quote-clear>Clear</button>
      <p className="text-xs text-white/70">Only a calculation: nothing is saved, no order is made and nothing is charged.{cat.sendOn ? " Email Quote only sends the email." : ""}</p>
    </div>
  );
}
