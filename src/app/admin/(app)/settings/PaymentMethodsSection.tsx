import Link from "next/link";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { getSettings } from "@/lib/settings";
import { canUndoPage } from "@/lib/page-undo";
import { NEEDS_CLAUDE, PLACEMENTS, PLACEMENT_LABEL, connected, parseMethods, type PayMethod } from "@/lib/payment-methods";
import { payMethodCommandAction, savePayLinkMethodsAction, savePayMethodAction, undoPayMethodsAction } from "./payment-methods-actions";

/** New plan item 59 (Abraham, Dec 2, 2026): General settings > Payment Methods (Owner only; the page checks it). */
export default async function PaymentMethodsSection() {
  const s = await getSettings();
  const list = parseMethods(s.paymentMethodList);
  const canUndo = await canUndoPage(["paymentMethodList", "payLinkOwnMethodsOn", "payLinkOwnMethodsTitle"]);
  return (
    <section className="card mb-6 p-5" id="payment-methods" data-payment-methods>
      <h2 className="mb-1 text-lg font-extrabold">Payment Methods</h2>
      <p className="mb-3 text-sm text-muted">Every way to pay, in one list: on or off, its place, and where it shows. Today&rsquo;s methods are here as they work now. A new method (for example a new app) is paid outside the system and marked paid by hand on the order with Record a Payment; it is booked as Other with its name. A place marked &ldquo;{NEEDS_CLAUDE}&rdquo; does not follow this list yet. The card methods&rsquo; own switches stay on their pages (Sola PhonePay, Stripe backup, payment link).</p>
      <ol className="grid gap-2">
        {list.map((m, i) => (
          <li key={m.key} className="rounded-xl border border-line p-3" data-pay-method={m.key}>
            <div className="flex flex-wrap items-center gap-2"><b>{i + 1}. {m.name}</b><span className="text-xs text-muted">{m.on ? "On" : "Off"}{m.builtIn ? " · Built In" : " · Your Own (Paid by Hand)"}</span></div>
            <p className="mt-1 text-sm text-muted">Shows on: {m.shows.length ? m.shows.map((p) => `${PLACEMENT_LABEL[p]}${connected(m, p) ? "" : ` (${NEEDS_CLAUDE})`}`).join(", ") : "nowhere"}.</p>
            {m.instructions && <p className="text-sm text-muted">How to pay: {m.instructions}</p>}
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              {(["toggle", "up", "down"] as const).map((cmd) => (
                <form key={cmd} action={payMethodCommandAction}><input type="hidden" name="key" value={m.key} /><input type="hidden" name="cmd" value={cmd} />
                  <button className="rounded-lg border border-line px-2 py-1 font-semibold" disabled={(cmd === "up" && i === 0) || (cmd === "down" && i === list.length - 1)}>{cmd === "toggle" ? (m.on ? "Turn Off" : "Turn On") : cmd === "up" ? "Move Up" : "Move Down"}</button>
                </form>
              ))}
              {!m.builtIn && <form action={payMethodCommandAction}><input type="hidden" name="key" value={m.key} /><input type="hidden" name="cmd" value="remove" /><ConfirmSubmit message={`Remove ${m.name}? Undo the last change brings it back.`} className="rounded-lg border border-line px-2 py-1 font-semibold text-coral">Remove</ConfirmSubmit></form>}
            </div>
            <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-navy">Edit</summary><MethodForm m={m} /></details>
          </li>
        ))}
      </ol>
      <details className="mt-3"><summary className="cursor-pointer font-semibold text-navy">Add a Payment Method</summary><MethodForm /></details>
      <form action={savePayLinkMethodsAction} className="mt-4 grid gap-3 rounded-xl border border-line p-3" data-pay-link-methods>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented name="payLinkOwnMethodsOn" defaultOn={s.payLinkOwnMethodsOn === true} ariaLabel="Show your own methods on the payment link" />
          <span className="font-semibold">Show Your Own Methods on the Payment Link</span>
        </div>
        <p className="text-sm text-muted">Off (as before): the payment link shows only the card form. On: each of your own methods that is on, ticks Payment Link and has How to Pay words shows under the heading below. Turning this on is your OK of those words. Payments made that way are still marked paid by hand with Record a Payment.</p>
        <label className="block max-w-md"><span className="label">Heading on the Payment Link (Draft Until On)</span><input name="payLinkOwnMethodsTitle" maxLength={60} defaultValue={String(s.payLinkOwnMethodsTitle ?? "Other Ways to Pay")} className="input" /></label>
        <button className="btn-dark w-fit">Save</button>
      </form>
      <form action={undoPayMethodsAction} className="mt-4"><ConfirmSubmit message="Undo the last change to the payment methods? Press again later to step back further." className={`font-semibold underline ${canUndo ? "text-navy" : "text-muted"}`}>Undo the Last Change</ConfirmSubmit></form>
      <p className="text-xs text-muted">Every change here is saved in <Link href="/admin/activity" className="underline">Activity</Link>.</p>
    </section>
  );
}

function MethodForm({ m }: { m?: PayMethod }) {
  return (
    <form action={savePayMethodAction} className="mt-2 grid gap-3" data-pay-method-form>
      {m && <input type="hidden" name="key" value={m.key} />}
      <label className="block"><span className="label">Name</span><input name="name" required maxLength={60} defaultValue={m?.name ?? ""} className="input" /></label>
      <fieldset><legend className="label">Shows On</legend>
        <div className="flex flex-wrap gap-3 text-sm">{PLACEMENTS.map((p) => <label key={p} className="flex items-center gap-1"><input type="checkbox" name="shows" value={p} defaultChecked={m ? m.shows.includes(p) : p === "bookkeeping"} /> {PLACEMENT_LABEL[p]}</label>)}</div>
      </fieldset>
      {!m?.builtIn && <label className="block"><span className="label">How to Pay</span><textarea name="instructions" rows={2} maxLength={500} defaultValue={m?.instructions ?? ""} className="input" /><span className="text-xs text-muted">Shown on the payment link only while &ldquo;Show Your Own Methods on the Payment Link&rdquo; below is on (off to start).</span></label>}
      <div className="flex items-center gap-2"><Segmented name="on" defaultOn={m ? m.on : true} ariaLabel="Method on" /> <span className="font-semibold">On</span></div>
      <button className="btn-dark w-fit">{m ? "Save Method" : "Add Method"}</button>
    </form>
  );
}
