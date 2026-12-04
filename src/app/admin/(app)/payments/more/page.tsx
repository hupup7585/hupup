import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { orderNumber } from "@/lib/order-number";
import { titleCase } from "@/lib/title-case";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";
import DraftWordsForm from "../../owner-settings/DraftWordsForm";
import ToolForm from "./ToolForm";

export const metadata = { title: "More Payment Tools | Payments | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Payments, Abraham's approved list of 26 (Dec 3, 2026, 2:52 PM ET): the tools that are not on one order. Each part has
 * its own Admin switch (All Settings, Payments), Off to start; a part that is Off shows only that it is Off. Nothing on
 * this page charges, refunds or voids a card or sends anything to a customer.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

function Off({ name, q }: { name: string; q: string }) {
  return (
    <p className="text-sm text-muted" data-tool-off>
      {name} is switched off. Turn it on in <Link className="text-navy underline" href={`/admin/config?q=${encodeURIComponent(q)}`}>All Settings</Link> (Payments).
    </p>
  );
}

export default async function MorePaymentToolsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireAdmin();
  const owner = me.role === "owner";
  const lead = owner || me.role === "secretary";
  const sp = await searchParams;
  const st = (await getSettings()) as unknown as S;
  const [P, G, L, C, B] = await Promise.all([import("@/lib/payment-policies"), import("@/lib/gift-cards"), import("@/lib/loyalty"), import("@/lib/post-event-charges"), import("@/lib/combined-billing")]);

  const policies = P.policiesOn(st) ? P.parsePolicies(st.paymentPolicies) : [];
  const cards = G.giftCardsOn(st) && owner ? await G.listGiftCards(30) : [];
  const lookup = G.giftCardsOn(st) && owner && sp.code ? await G.lookupGiftCard(sp.code) : null;
  const waiting = C.postEventChargesOn(st) ? await C.waitingCharges(50) : [];
  const custId = /^\d{1,9}$/.test(sp.customer ?? "") ? Number(sp.customer) : null;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : null;
  const billing = B.combinedBillingOn(st) || B.monthlyBillingOn(st);
  const statement = billing && custId ? await B.customerStatement(custId, B.monthlyBillingOn(st) ? month : null) : null;
  const points = L.loyaltyOn(st) && custId ? await L.loyaltyBalance(custId) : null;
  // Ideas #8 (Dec 4, 2026, payTipOn, Off): checkout tips with the staff each one goes to (Owner and secretary)
  const tipsSince = /^\d{4}-\d{2}-\d{2}$/.test(sp.tipsFrom ?? "") ? sp.tipsFrom! : new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const tips = on(st.payTipOn) && lead ? await (await import("@/lib/pay-extras")).checkoutTips(st, tipsSince) : [];
  const products = on(st.depositPerItemOn) && owner ? ((await (await import("@/lib/db")).db.execute((await import("drizzle-orm")).sql`SELECT id, name, deposit_cents FROM products ORDER BY name LIMIT 300`)).rows as { id: number; name: string; deposit_cents: number | null }[]) : [];

  return (
    <div className="w-full max-w-4xl space-y-5" data-more-payment-tools>
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/payments/exceptions">Payments</Link> › More Payment Tools
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">More Payment Tools</h1>
      <p className="text-sm text-muted">Each part below has its own switch in All Settings (Payments) and is Off to start. Nothing here charges, refunds or voids a card or sends anything to a customer. Tools for one order are on that order&apos;s page.</p>

      <section className="card space-y-3 p-5" data-section="policies">
        <h2 className="text-lg font-bold">Payment Policies</h2>
        {!P.policiesOn(st) ? (
          <Off name="Payment Policies" q="payment policies" />
        ) : (
          <>
            <p className="text-sm text-muted">A policy is a customer&apos;s standing payment terms: a deposit as a percent or a set amount, no deposit, or net terms (pay after the event). Give a customer a policy below; their orders show it on the order page.</p>
            {policies.length === 0 ? <p className="text-sm">No policies yet.</p> : (
              <ul className="space-y-1 text-sm" data-policy-list>
                {policies.map((p) => (
                  <li key={p.id}><b>{p.name}</b>: {P.POLICY_KIND_LABEL[p.kind]}{p.kind === "percent" ? ` ${p.value}%` : p.kind === "amount" ? ` ${formatMoney(p.value)}` : p.kind === "net" ? `, ${p.netDays} days` : ""}{p.kind === "percent" || p.kind === "amount" ? `, rest due ${p.daysBefore} days before` : ""} <span className="text-muted">(id {p.id})</span></li>
                ))}
              </ul>
            )}
            {owner ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <ToolForm tool="policyAdd" button="Add Policy" fields={[{ name: "name", label: "Name" }, { name: "kind", label: "Kind", options: P.POLICY_KINDS.map((k) => ({ value: k, label: P.POLICY_KIND_LABEL[k] })) }, { name: "value", label: "Percent or Amount", placeholder: "50 or 100.00" }, { name: "daysBefore", label: "Rest Due Days Before", placeholder: "0" }, { name: "netDays", label: "Net Days", placeholder: "30" }]} />
                <ToolForm tool="policyRename" button="Rename Policy" fields={[{ name: "id", label: "Policy", options: policies.map((p) => ({ value: p.id, label: p.name })) }, { name: "name", label: "New Name" }]} />
                <ToolForm tool="policyDelete" button="Delete Policy" confirm="Delete this policy? A policy a customer still has cannot be deleted." fields={[{ name: "id", label: "Policy", options: policies.map((p) => ({ value: p.id, label: p.name })) }]} />
                <ToolForm tool="customerPolicy" button="Save Customer's Policy" fields={[{ name: "customerId", label: "Customer Number" }, { name: "policyId", label: "Policy", options: [{ value: "", label: "None (as today)" }, ...policies.map((p) => ({ value: p.id, label: p.name }))] }]} />
              </div>
            ) : <p className="text-sm text-muted">Only the Owner can change policies.</p>}
          </>
        )}
      </section>

      <section className="card space-y-3 p-5" data-section="item-deposits">
        <h2 className="text-lg font-bold">Item Deposits</h2>
        {!on(st.depositPerItemOn) ? <Off name="Deposit per Item" q="deposit per item" /> : !owner ? <p className="text-sm text-muted">Only the Owner can set item deposits.</p> : (
          <>
            <p className="text-sm text-muted">Each item&apos;s own deposit, used when the deposit kind is &quot;each item&apos;s own deposit&quot;. Leave the amount empty for none.</p>
            <ul className="text-sm" data-item-deposits>{products.filter((p) => (p.deposit_cents ?? 0) > 0).map((p) => <li key={p.id}>{p.name}: {formatMoney(Number(p.deposit_cents))} each</li>)}</ul>
            <ToolForm tool="itemDeposit" button="Save Item Deposit" fields={[{ name: "productId", label: "Item", options: products.map((p) => ({ value: String(p.id), label: p.name })) }, { name: "amount", label: "Deposit Each", placeholder: "25.00" }]} />
          </>
        )}
      </section>

      <section className="card space-y-3 p-5" data-section="gift-cards">
        <h2 className="text-lg font-bold">Gift Cards</h2>
        {!G.giftCardsOn(st) ? <Off name="Gift Cards" q="gift cards" /> : !owner ? <p className="text-sm text-muted">Only the Owner can issue or look up gift cards. Use one on an order from the order page.</p> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <ToolForm tool="giftIssue" button="Issue Gift Card" fields={[{ name: "amount", label: "Amount", placeholder: "50.00" }, { name: "customerId", label: "Customer Number (Optional)" }, { name: "soldOnOrderId", label: "Sold on Order (Optional)" }, { name: "note", label: "Note", wide: true }]} />
              <ToolForm tool="giftVoid" button="Void Gift Card" confirm="Void this gift card? Its balance can no longer be used." fields={[{ name: "code", label: "Code" }, { name: "reason", label: "Reason" }]} />
            </div>
            <form className="flex flex-wrap items-end gap-2" method="get">
              <label><span className="label">Find a Gift Card by Code</span><input className="input" name="code" defaultValue={sp.code ?? ""} /></label>
              <button className="btn-secondary" type="submit">Look Up</button>
            </form>
            {sp.code && !lookup && <p className="text-sm">No gift card with that code.</p>}
            {lookup && (
              <div className="text-sm" data-gift-lookup>
                <p><b>{lookup.card.code}</b>: {formatMoney(lookup.card.balanceCents)} left of {formatMoney(lookup.card.initialCents)} ({lookup.card.status})</p>
                <ul className="list-disc pl-5">{lookup.uses.map((u) => <li key={u.id}>{u.cents > 0 ? "Used" : "Put back"} {formatMoney(Math.abs(u.cents))}{u.orderId ? ` on order ${u.orderId}` : ""}{u.note ? `: ${u.note}` : ""}</li>)}</ul>
              </div>
            )}
            {cards.length > 0 && (
              <table className="w-full text-sm" data-gift-list>
                <thead><tr className="text-left"><th>Code</th><th>Balance</th><th>Issued</th><th>Status</th></tr></thead>
                <tbody>{cards.map((g) => <tr key={g.id}><td className="font-mono">{g.code}</td><td>{formatMoney(g.balanceCents)}</td><td>{formatMoney(g.initialCents)}</td><td>{titleCase(g.status)}</td></tr>)}</tbody>
              </table>
            )}
          </>
        )}
      </section>

      <section className="card space-y-3 p-5" data-section="customer">
        <h2 className="text-lg font-bold">Customer Statement and Points</h2>
        {!billing && !L.loyaltyOn(st) ? <Off name="Combined Billing, Monthly Billing and Loyalty Points" q="billing" /> : (
          <>
            <form className="flex flex-wrap items-end gap-2" method="get">
              <label><span className="label">Customer Number</span><input className="input" name="customer" defaultValue={sp.customer ?? ""} /></label>
              {B.monthlyBillingOn(st) && <label><span className="label">Month (Optional)</span><input className="input" name="month" placeholder="2026-12" defaultValue={sp.month ?? ""} /></label>}
              <button className="btn-secondary" type="submit">Show</button>
            </form>
            {custId && billing && !statement && <p className="text-sm">No customer with that number.</p>}
            {statement && (
              <div className="text-sm" data-statement>
                <p className="font-semibold">{statement.customerName}{statement.month ? `, ${statement.month}` : ", open balances"}: {statement.lines.length} orders, total {formatMoney(statement.totalCents)}, paid {formatMoney(statement.paidCents)}, due {formatMoney(statement.dueCents)}</p>
                <table className="mt-2 w-full">
                  <thead><tr className="text-left"><th>Order</th><th>Event Day</th><th>Invoice</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead>
                  <tbody>{statement.lines.map((l) => <tr key={l.orderId}><td><Link className="text-navy underline" href={`/admin/orders/${l.orderId}`}>{l.orderId}</Link></td><td>{l.eventDate}</td><td>{l.invoiceNumber ?? ""}</td><td>{formatMoney(l.totalCents)}</td><td>{formatMoney(l.paidCents)}</td><td>{formatMoney(l.dueCents)}</td></tr>)}</tbody>
                </table>
                <p className="mt-2"><a className="font-semibold text-navy underline" href={`/api/admin/statement?customer=${statement.customerId}${statement.month ? `&month=${statement.month}` : ""}`}>Download Statement (CSV)</a></p>
              </div>
            )}
            {points !== null && (
              <div className="space-y-2 text-sm" data-points>
                <p><b>Loyalty points:</b> {points} (worth {formatMoney(points * L.pointValueCents(st))})</p>
                {lead && <ToolForm tool="loyaltyAdd" button="Add or Take Off Points" hidden={{ customerId: custId! }} fields={[{ name: "points", label: "Points (Minus to Take Off)" }, { name: "note", label: "Reason" }]} />}
              </div>
            )}
          </>
        )}
      </section>

      <section className="card space-y-3 p-5" data-section="post-event-charges">
        <h2 className="text-lg font-bold">Charges After the Event</h2>
        {!C.postEventChargesOn(st) ? <Off name="Charges After the Event" q="after the event" /> : (
          <>
            <p className="text-sm text-muted">Charges staff proposed on an order after the event (damage, missing items, cleaning, late return). Approving adds it to the order as a service; the customer pays it as any balance. Nothing is charged here.</p>
            {waiting.length === 0 ? <p className="text-sm">Nothing waiting.</p> : (
              <ul className="space-y-3" data-waiting-charges>
                {waiting.map((c) => (
                  <li key={c.id} className="text-sm">
                    <p><Link className="text-navy underline" href={`/admin/orders/${c.orderId}`}>Order number {orderNumber(c.orderId)}</Link>: {C.CHARGE_KIND_LABEL[c.kind as keyof typeof C.CHARGE_KIND_LABEL] ?? c.kind}{c.item ? ` (${c.item})` : ""}, {formatMoney(c.amountCents)}{c.note ? `: ${c.note}` : ""}</p>
                    {owner && (
                      <div className="mt-1 flex flex-wrap gap-4">
                        <ToolForm tool="chargeDecide" button="Approve" hidden={{ id: c.id, approve: "yes", orderId: c.orderId }} />
                        <ToolForm tool="chargeDecide" button="Turn Down" hidden={{ id: c.id, approve: "no", orderId: c.orderId }} fields={[{ name: "reason", label: "Reason" }]} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="card space-y-3 p-5" data-section="checkout-tips">
        <h2 className="text-lg font-bold">Tips at Checkout</h2>
        {!on(st.payTipOn) ? (
          <Off name="Tips at checkout" q="payTip" />
        ) : !lead ? (
          <p className="text-sm text-muted">Only the Owner and the secretary see the tips report.</p>
        ) : (
          <>
            <form className="flex flex-wrap items-end gap-2 text-sm">
              <label>
                <span className="label">From</span>
                <input type="date" name="tipsFrom" defaultValue={tipsSince} className="input" />
              </label>
              <button className="btn-secondary" type="submit">Show</button>
            </form>
            {tips.length === 0 ? (
              <p className="text-sm text-muted">No tips at checkout since {tipsSince}.</p>
            ) : (
              <ul className="space-y-1 text-sm" data-tips-list>
                {tips.map((t, i) => (
                  <li key={i}>
                    <Link className="text-navy underline" href={`/admin/orders/${t.orderId}`}>Order number {orderNumber(t.orderId)}</Link>: {formatMoney(t.cents)}
                    {t.staff.length ? `, to ${t.staff.map((x) => `${x.name} ${formatMoney(x.cents)}`).join(", ")}` : st.payTipGoesTo === "business" ? ", kept by the business" : ", no delivery staff on the order yet"}
                  </li>
                ))}
                <li className="font-semibold">Total: {formatMoney(tips.reduce((a, t) => a + t.cents, 0))}</li>
              </ul>
            )}
          </>
        )}
      </section>

      {owner && (
        <section className="space-y-3" data-section="draft-words">
          <h2 className="text-lg font-bold">Words for Customers (Drafts)</h2>
          <DraftWordsForm id="invoicePoLabel" title={DRAFT_WORDS.invoicePoLabel.title} help={DRAFT_WORDS.invoicePoLabel.help} {...draftWordsState("invoicePoLabel", st)} />
          <DraftWordsForm id="combinedSummaryTitle" title={DRAFT_WORDS.combinedSummaryTitle.title} help={DRAFT_WORDS.combinedSummaryTitle.help} {...draftWordsState("combinedSummaryTitle", st)} />
          {(["offlineReceiptSubject", "offlineReceipt", "giftCardPayPage", "giftCardPayPageDone", "giftCardPayPageNo", "tipLineName", "payLinkSplit", "payTipHeading", "cardHoldWords"] as const).map((id) => (
            <DraftWordsForm key={id} id={id} title={DRAFT_WORDS[id].title} help={DRAFT_WORDS[id].help} {...draftWordsState(id, st)} />
          ))}
        </section>
      )}
    </div>
  );
}
