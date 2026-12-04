import Link from "next/link";
import { inventoryProblems, moneyProblems, officeQueue, quotesWaiting, type InventoryProblems, type MoneyProblems, type OfficeQueue, type QuoteWaiting } from "@/lib/problem-cards";
import { dualDate } from "@/lib/dual-date";
import { formatMoney } from "@/lib/money";
import { orderNumber } from "@/lib/orders";
import { orderPath } from "@/lib/order-path";

/**
 * New plan WF-4.1 (Website-First p.5, Dec 3, 2026): two Dashboard cards, Inventory Problems and Money Problems. Each is
 * off until the Owner ticks it in "Cards shown"; they only read and link, nothing is changed from here. Admin-only words.
 */
const MAX = 8;

export async function InventoryProblemsCard({ today }: { today: string }) {
  let p: InventoryProblems;
  try {
    p = await inventoryProblems(today);
  } catch {
    return null;
  }
  const count = p.overbooked.length + p.soldOut.length + p.units.length;
  return (
    <div className={`card mb-5 p-5 ${p.overbooked.length ? "border-2 border-[#C83A2F]" : ""}`} data-inventory-problems>
      <div className="mb-2 flex items-center justify-between">
        <Link href="/admin/units" className="text-lg font-bold text-navy hover:underline">Inventory Problems ({count})</Link>
        <span className="text-xs text-muted">Next 14 days</span>
      </div>
      {!count && <p className="text-sm text-muted">No inventory problems.</p>}
      {p.overbooked.length > 0 && (
        <div className="mb-2" data-overbooked>
          <p className="text-sm font-bold text-[#8A1C14]">Booked More Than We Have</p>
          <ul className="text-sm">
            {p.overbooked.slice(0, MAX).map((r) => (
              <li key={`${r.productId}-${r.day}`}>
                <Link href={`/admin/bookings-by-date?date=${r.day}`} className="hover:underline">{dualDate(r.day, "short")}</Link>: {r.name}, {r.booked} booked, {r.owned} owned
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.soldOut.length > 0 && (
        <div className="mb-2" data-sold-out>
          <p className="text-sm font-bold">Sold Out This Week</p>
          <ul className="text-sm">
            {p.soldOut.slice(0, MAX).map((r) => (
              <li key={`${r.productId}-${r.day}`}>{dualDate(r.day, "short")}: {r.name} (all {r.owned} booked)</li>
            ))}
          </ul>
        </div>
      )}
      {p.units.length > 0 && (
        <div data-units-out>
          <p className="text-sm font-bold">Units Out of Service</p>
          <ul className="text-sm">
            {p.units.slice(0, MAX).map((u) => (
              <li key={u.id}>
                <Link href={`/admin/units?unit=${u.id}`} className="hover:underline">{u.code}</Link> · {u.name} · {u.status}{u.notes ? `: ${u.notes}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export async function MoneyProblemsCard({ today }: { today: string }) {
  let p: MoneyProblems;
  try {
    p = await moneyProblems(today);
  } catch {
    return null;
  }
  const count = p.needsAttention.length + p.balanceDue.length + p.creditOwed.length;
  const link = (id: number) => <Link href={orderPath(id)} className="font-semibold hover:underline">{orderNumber(id)}</Link>;
  return (
    <div className={`card mb-5 p-5 ${p.needsAttention.length ? "border-2 border-[#C83A2F]" : ""}`} data-money-problems>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-lg font-bold text-navy">Money Problems ({count})</span>
        <span className="text-xs text-muted">Nothing is charged or refunded from here</span>
      </div>
      {!count && <p className="text-sm text-muted">No money problems.</p>}
      {p.needsAttention.length > 0 && (
        <div className="mb-2" data-needs-attention>
          <p className="text-sm font-bold text-[#8A1C14]">Needs Attention</p>
          <ul className="text-sm">
            {p.needsAttention.slice(0, MAX).map((o) => <li key={o.id}>{link(o.id)} · {dualDate(o.eventDate, "short")}</li>)}
          </ul>
        </div>
      )}
      {p.balanceDue.length > 0 && (
        <div className="mb-2" data-balance-due>
          <p className="text-sm font-bold">Balance Due, Event Within 7 Days</p>
          <ul className="text-sm">
            {p.balanceDue.slice(0, MAX).map((o) => <li key={o.id}>{link(o.id)} · {dualDate(o.eventDate, "short")} · {formatMoney(o.dueCents)} due</li>)}
          </ul>
        </div>
      )}
      {p.creditOwed.length > 0 && (
        <div data-credit-owed>
          <p className="text-sm font-bold">Paid More Than the Total</p>
          <ul className="text-sm">
            {p.creditOwed.slice(0, MAX).map((o) => <li key={o.id}>{link(o.id)} · {dualDate(o.eventDate, "short")} · {formatMoney(o.creditCents)} credit</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

/** New plan WF-4.1-1 / 4.1-5 / 4.1-6: staff holds, voicemails not heard yet and open tasks per person (each by permission). */
export async function OfficeQueueCard({ staff, today }: { staff: { userId: number | null; role: string }; today: string }) {
  let q: OfficeQueue;
  try {
    q = await officeQueue(staff, today);
  } catch {
    return null;
  }
  if (q.holds === null && q.unheardVoicemails === null && q.tasks === null) return null;
  return (
    <div className="card mb-5 p-5" data-office-queue>
      <p className="mb-2 text-lg font-bold">Office To-Do</p>
      {q.holds !== null && (
        <div className="mb-2" data-office-holds>
          <p className="text-sm font-bold">Staff Holds Still On ({q.holds.length})</p>
          {!q.holds.length ? <p className="text-sm text-muted">None.</p> : (
            <ul className="text-sm">
              {q.holds.slice(0, MAX).map((h) => (
                <li key={h.id}>
                  <Link href={orderPath(h.id)} className="hover:underline">{orderNumber(h.id)}</Link> · {h.customer ?? "No name"} · {dualDate(h.eventDate, "short")}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {q.unheardVoicemails !== null && (
        <p className="mb-2 text-sm" data-office-voicemails>
          <Link href="/admin/voicemail" className="font-bold text-navy hover:underline">Voicemails Not Heard Yet: {q.unheardVoicemails}</Link>
        </p>
      )}
      {q.tasks !== null && (
        <div data-office-tasks>
          <p className="text-sm font-bold">Open Tasks by Person</p>
          {!q.tasks.length ? <p className="text-sm text-muted">No open tasks.</p> : (
            <ul className="text-sm">
              {q.tasks.map((t) => (
                <li key={t.name}>
                  <Link href="/admin/tasks" className="hover:underline">{t.name}</Link>: {t.open} open{t.overdue ? `, ${t.overdue} overdue` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** WF-4.1-1 / WF-4.1-4: Bookkeeping quotes not yet an invoice; past or near their date flagged. */
export async function QuotesWaitingCard({ today }: { today: string }) {
  let q: QuoteWaiting[];
  try {
    q = await quotesWaiting(today);
  } catch {
    return null;
  }
  return (
    <div className="card mb-5 p-5" data-quotes-waiting>
      <p className="mb-2 text-lg font-bold">Quotes Waiting ({q.length})</p>
      {!q.length ? <p className="text-sm text-muted">None.</p> : (
        <ul className="text-sm">
          {q.map((x) => (
            <li key={x.id}>
              <Link href={`/admin/bookkeeping/invoice/${x.id}`} className="hover:underline">{x.number ?? `Number ${x.id}`}</Link> · {x.customer} · {formatMoney(x.cents)} · {x.status === "draft" ? "Draft" : "Sent"} · valid until {dualDate(x.dueDate, "short")}
              {x.past && <span className="ml-1 font-bold text-coral" data-quote-past> Past Its Date</span>}
              {x.soon && <span className="ml-1 font-bold text-[#8A5A00]" data-quote-soon> Ends This Week</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Main proof 4 (Dec 3, 2026), checklist A253, A254, A255, A335: Stock Conflicts and Late Returns on the Dashboard. Shown
 * only while stockConflictListOn or lateReturnsOn is on (both Off to start = nothing shows or runs, as today). Read only:
 * every line links to the order; nothing is changed from here. Admin-only words.
 */
export async function StockConflictsCard({ today }: { today: string }) {
  const { getSettings } = await import("@/lib/settings");
  const lib = await import("@/lib/stock-conflicts");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const conflictsOn = lib.stockConflictListOn(st);
  const lateOn = lib.lateReturnsOn(st);
  if (!conflictsOn && !lateOn) return null;
  let c: Awaited<ReturnType<typeof lib.stockConflicts>> = { overbooked: [], close: [] };
  let late: Awaited<ReturnType<typeof lib.lateReturns>> = [];
  try {
    if (conflictsOn) c = await lib.stockConflicts(today);
    if (lateOn) late = await lib.lateReturns(today);
  } catch {
    return null;
  }
  const link = (id: number) => <Link href={orderPath(id)} className="font-semibold hover:underline" data-conflict-order={id}>{orderNumber(id)}</Link>;
  const links = (ids: number[]) => ids.map((id, i) => <span key={id}>{i ? ", " : ""}{link(id)}</span>);
  const count = c.overbooked.length + c.close.length + late.length;
  return (
    <div className={`card mb-5 p-5 ${c.overbooked.length || late.length ? "border-2 border-[#C83A2F]" : ""}`} data-stock-conflicts>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-lg font-bold text-navy">Stock Conflicts ({count})</span>
        <span className="text-xs text-muted">Next 60 days</span>
      </div>
      {!count && <p className="text-sm text-muted">No conflicts.</p>}
      {c.overbooked.length > 0 && (
        <div className="mb-2" data-conflict-overbooked>
          <p className="text-sm font-bold text-[#8A1C14]">Booked More Than We Have</p>
          <ul className="text-sm">
            {c.overbooked.map((r) => (
              <li key={`${r.productId}-${r.day}`}>{dualDate(r.day, "short")}: {r.name}, {r.booked} booked, {r.owned} owned. Orders: {links(r.orders.map((o) => o.orderId))}</li>
            ))}
          </ul>
        </div>
      )}
      {c.close.length > 0 && (
        <div className="mb-2" data-conflict-close>
          <p className="text-sm font-bold">Close Turnarounds (Picked Up and Delivered the Same Day)</p>
          <ul className="text-sm">
            {c.close.map((r) => (
              <li key={`${r.productId}-${r.day}`}>{dualDate(r.day, "short")}: {r.name} ({r.owned} owned). Picked up: {links(r.pickingUp.map((o) => o.orderId))}. Going out: {links(r.goingOut.map((o) => o.orderId))}</li>
            ))}
          </ul>
        </div>
      )}
      {late.length > 0 && (
        <div data-late-returns>
          <p className="text-sm font-bold text-[#8A1C14]">Late Returns</p>
          <ul className="text-sm">
            {late.map((r) => (
              <li key={r.orderId}>{link(r.orderId)}: pickup was {dualDate(r.pickupDate, "short")} ({r.daysLate} {r.daysLate === 1 ? "day" : "days"} late){r.items.length ? `, ${r.items.join(", ")}` : ""}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
