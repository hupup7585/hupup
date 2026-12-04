import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { titleCase } from "@/lib/title-case";
import ToolForm from "../../payments/more/ToolForm";

type S = Record<string, unknown>;
type O = { id: number; status: string; customerId: number | null; totalCents: number | null; subtotalCents: number; paidCents: number; eventDate: string; poNumber?: string | null; depositOverrideCents?: number | null; paymentPolicyId?: string | null; cashHidden?: boolean };

/**
 * Payments, Abraham's approved list of 26 (Dec 3, 2026): the order page's More Payment Tools. Each part shows only
 * while its own switch is On (All Settings, Payments); with every switch Off nothing is shown (the page as today).
 * Nothing here charges, refunds or voids a card or sends anything to a customer.
 */
export default async function MorePaymentPanel({ o, st, role, due, methods }: { o: O; st: S; role: string; due: number; methods: { value: string; label: string }[] }) {
  const owner = role === "owner";
  const lead = owner || role === "secretary";
  const [P, Sd, Po, G, L, C, B] = await Promise.all([import("@/lib/payment-policies"), import("@/lib/security-deposits"), import("@/lib/po-number"), import("@/lib/gift-cards"), import("@/lib/loyalty"), import("@/lib/post-event-charges"), import("@/lib/combined-billing")]);
  const open = !["CANCELLED", "HOLD_EXPIRED"].includes(o.status);
  const parts: React.ReactNode[] = [];

  if (P.policiesOn(st)) {
    const op = await P.orderPolicy(o.id);
    parts.push(
      <div key="policy" className="space-y-2" data-more-part="policy">
        <h3 className="font-bold">Payment Policy</h3>
        {op ? <p className="text-sm">{op.terms.line}</p> : <p className="text-sm text-muted">This customer has no payment policy (paid as usual).</p>}
        {lead && op?.terms.confirmWithoutPayment && ["PENDING_PAYMENT", "ON_HOLD"].includes(o.status) && <ToolForm tool="confirmOnPolicy" button="Confirm on Payment Policy" hidden={{ orderId: o.id }} confirm="Confirm this order with nothing paid, on the customer's payment policy?" />}
      </div>,
    );
  }
  // Parked items built around Abraham's open questions (Dec 3, 2026): each only while its own switch is On
  const X = await import("@/lib/payments-parked");
  if (X.policyPerOrderOn(st) && P.policiesOn(st)) {
    const list = P.parsePolicies(st.paymentPolicies);
    parts.push(
      <div key="order-policy" className="space-y-2" data-more-part="order-policy">
        <h3 className="font-bold">Payment Policy for This Order</h3>
        <p className="text-sm">{o.paymentPolicyId ? `This order's own policy: ${list.find((p) => p.id === o.paymentPolicyId)?.name ?? o.paymentPolicyId}` : "None (the customer's policy, if any)."}</p>
        {lead && <ToolForm tool="orderPolicy" button="Save Order's Policy" hidden={{ orderId: o.id }} fields={[{ name: "policyId", label: "Policy", options: [{ value: "", label: "The Customer's Policy" }, ...list.map((p) => ({ value: p.id, label: p.name }))] }]} />}
        {owner && <ToolForm tool="policyAdd" button="Make a New Policy" hidden={{ orderId: o.id }} fields={[{ name: "name", label: "Name" }, { name: "kind", label: "Kind", options: P.POLICY_KINDS.map((k) => ({ value: k, label: P.POLICY_KIND_LABEL[k] })) }, { name: "value", label: "Percent or Amount", placeholder: "50 or 100.00" }, { name: "daysBefore", label: "Rest Due Days Before", placeholder: "0" }, { name: "netDays", label: "Net Days", placeholder: "30" }]} />}
      </div>,
    );
  }
  if (X.depositPerOrderOn(st) && owner && open) {
    parts.push(
      <div key="order-deposit" className="space-y-2" data-more-part="order-deposit">
        <h3 className="font-bold">Deposit for This Order</h3>
        <p className="text-sm">{o.depositOverrideCents ? `This order's own deposit: ${formatMoney(o.depositOverrideCents)} (used while deposits are on).` : "The usual deposit rule."}</p>
        <ToolForm tool="orderDeposit" button="Save Deposit" hidden={{ orderId: o.id }} fields={[{ name: "amount", label: "Deposit (Empty = Usual Rule)" }]} />
      </div>,
    );
  }
  if (X.cashPerOrderOn(st) && lead && open) {
    parts.push(
      <div key="cash" className="space-y-2" data-more-part="cash">
        <h3 className="font-bold">Cash on the Payment Page</h3>
        <p className="text-sm">{o.cashHidden ? "Cash is left off this order's payment page." : "Cash shows as usual."}</p>
        <ToolForm tool="cashHidden" button={o.cashHidden ? "Show Cash Again" : "Hide Cash on This Order"} hidden={{ orderId: o.id, hidden: o.cashHidden ? "no" : "yes" }} />
      </div>,
    );
  }
  if (X.giveBackWaiverOn(st) && owner) {
    const w = await X.waiverLineOf(st, o.id);
    if (w) parts.push(
      <div key="waiver" className="space-y-2" data-more-part="waiver">
        <h3 className="font-bold">Damage Waiver</h3>
        <p className="text-sm">{w.name}: {formatMoney(w.amountCents)}</p>
        <ToolForm tool="waiverGiveBack" button="Give Back Damage Waiver" hidden={{ orderId: o.id }} confirm="Give back the damage waiver as a discount of the same amount? Nothing is refunded by itself." />
      </div>,
    );
  }
  if (X.orderTipsOn(st) && lead) {
    const name = X.tipLineName(st);
    parts.push(
      <div key="tip" className="space-y-2" data-more-part="tip">
        <h3 className="font-bold">Tip</h3>
        {name ? <ToolForm tool="tipAdd" button="Add Tip Line" hidden={{ orderId: o.id }} fields={[{ name: "amount", label: "Tip Amount" }]} /> : <p className="text-sm text-muted">The tip line name waits for approval (Payments, More Payment Tools).</p>}
      </div>,
    );
  }
  if (Po.poNumberOn(st)) {
    parts.push(
      <div key="po" className="space-y-2" data-more-part="po">
        <h3 className="font-bold">Purchase Order Number</h3>
        <p className="text-sm">{o.poNumber ? `Now: ${o.poNumber}` : "None yet."}</p>
        <ToolForm tool="poNumber" button="Save PO Number" hidden={{ orderId: o.id }} fields={[{ name: "po", label: "PO Number (Empty to Clear)" }]} />
      </div>,
    );
  }
  if (Sd.securityDepositOn(st)) {
    const list = await Sd.securityDepositsFor(o.id);
    const cardHold = (await import("@/lib/card-hold")).cardHoldOn(st); // ideas #4 (Off)
    const suggest = Sd.suggestedSecurity(st, { totalCents: o.totalCents ?? o.subtotalCents, itemValueCents: await Sd.orderItemValueCents(o.id) });
    parts.push(
      <div key="security" className="space-y-2" data-more-part="security">
        <h3 className="font-bold">Security Deposit</h3>
        {list.length === 0 ? <p className="text-sm text-muted">None recorded.{suggest ? ` Suggested: ${formatMoney(suggest)}.` : ""}</p> : (
          <ul className="space-y-2 text-sm">
            {list.map((d) => (
              <li key={d.id}>
                {formatMoney(d.amountCents)} by {d.method}, {titleCase(d.status)}{d.keptCents > 0 ? `, kept ${formatMoney(d.keptCents)}` : ""}{d.note ? `: ${d.note}` : ""}
                {d.status === "held" && d.method === "cardHold" && owner && cardHold && (
                  <>
                    <ToolForm tool="cardHoldRelease" button="Release Hold" hidden={{ id: d.id, orderId: o.id }} fields={[]} />
                    <ToolForm tool="cardHoldKeep" button="Keep From Hold" confirm="Sola will charge the customer's card for the amount kept. Continue?" hidden={{ id: d.id, orderId: o.id }} fields={[{ name: "kept", label: "Amount Kept" }, { name: "reason", label: "Reason" }]} />
                  </>
                )}
                {d.status === "held" && d.method !== "cardHold" && lead && <ToolForm tool="securityDecide" button="Return or Keep Part" hidden={{ id: d.id, orderId: o.id }} fields={[{ name: "kept", label: "Amount Kept (Empty = All Returned)" }, { name: "reason", label: "Reason" }]} />}
              </li>
            ))}
          </ul>
        )}
        {lead && open && cardHold && !list.some((d) => d.status === "held") && <ToolForm tool="cardHoldLink" button="Make Card Hold Link" hidden={{ orderId: o.id }} fields={[{ name: "amount", label: "Hold Amount", placeholder: suggest ? (suggest / 100).toFixed(2) : "" }]} />}
        {lead && open && <ToolForm tool="securityTake" button="Record Security Deposit" hidden={{ orderId: o.id }} fields={[{ name: "amount", label: "Amount", placeholder: suggest ? (suggest / 100).toFixed(2) : "" }, { name: "way", label: "Taken By", options: Sd.TAKEN_WAYS.map((w) => ({ value: w, label: titleCase(w) })) }, { name: "note", label: "Note" }]} />}
      </div>,
    );
  }
  if (B.splitPaymentOn(st) && open && due > 0) {
    const f = [1, 2].flatMap((i) => [{ name: `method${i}`, label: `Part ${i}: Method`, options: methods }, { name: `amount${i}`, label: `Part ${i}: Amount` }, { name: `ref${i}`, label: `Part ${i}: Reference` }]);
    parts.push(
      <div key="split" className="space-y-2" data-more-part="split">
        <h3 className="font-bold">Split Payment</h3>
        <p className="text-sm text-muted">One payment in parts (for example some cash and some by check), each recorded as a usual payment. The parts may not add up to more than the {formatMoney(due)} due. Nothing is charged here.</p>
        <ToolForm tool="splitPayment" button="Record Split Payment" hidden={{ orderId: o.id }} fields={f} />
      </div>,
    );
  }
  if (G.giftCardsOn(st) && owner && open && due > 0) {
    parts.push(
      <div key="gift" className="space-y-2" data-more-part="gift">
        <h3 className="font-bold">Use a Gift Card</h3>
        <ToolForm tool="giftUse" button="Use Gift Card" hidden={{ orderId: o.id }} fields={[{ name: "code", label: "Code" }, { name: "amount", label: "Amount", placeholder: (due / 100).toFixed(2) }]} />
      </div>,
    );
  }
  if (L.loyaltyOn(st) && o.customerId) {
    const bal = await L.loyaltyBalance(o.customerId);
    parts.push(
      <div key="loyalty" className="space-y-2" data-more-part="loyalty">
        <h3 className="font-bold">Loyalty Points</h3>
        <p className="text-sm">The customer has {bal} points (worth {formatMoney(bal * L.pointValueCents(st))}).</p>
        {lead && o.paidCents > 0 && <ToolForm tool="loyaltyEarn" button="Add Points for This Order" hidden={{ orderId: o.id }} />}
      </div>,
    );
  }
  if (C.postEventChargesOn(st)) {
    const list = await C.chargesFor(o.id);
    parts.push(
      <div key="charges" className="space-y-2" data-more-part="charges">
        <h3 className="font-bold">Charges After the Event</h3>
        {list.length > 0 && <ul className="text-sm">{list.map((c) => <li key={c.id}>{C.CHARGE_KIND_LABEL[c.kind as keyof typeof C.CHARGE_KIND_LABEL] ?? c.kind}{c.item ? ` (${c.item})` : ""}: {formatMoney(c.amountCents)}, {titleCase(c.status)}</li>)}</ul>}
        <ToolForm tool="chargePropose" button="Propose a Charge" hidden={{ orderId: o.id }} fields={[{ name: "kind", label: "Kind", options: C.CHARGE_KINDS.map((k) => ({ value: k, label: C.CHARGE_KIND_LABEL[k] })) }, { name: "item", label: "Item (Optional)" }, { name: "amount", label: "Amount" }, { name: "note", label: "Note", wide: true }]} />
        <p className="text-xs text-muted">The Owner approves or turns it down on Payments &gt; More Payment Tools; nothing is charged.</p>
      </div>,
    );
  }
  if (!parts.length) return null;
  return (
    <div className="card mb-4 space-y-5 p-5" data-more-payment-panel>
      <h2 className="text-lg font-bold">More Payment Tools</h2>
      {parts}
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/payments/more">All More Payment Tools</Link></p>
    </div>
  );
}
