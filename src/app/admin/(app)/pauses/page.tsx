import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { pauseList } from "@/lib/automation-pause";
import { orderNumber } from "@/lib/order-number";
import { pauseAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pauses · Hup Up Attractions" };

/** CR-B151 / CR-B19 (Dec 3, 2026): automatic messages paused for one order or one customer. Owner only. */
export default async function PausesPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireOwner("/admin/pauses");
  const sp = await searchParams;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const l = await pauseList();
  const row = (kind: "order" | "customer", id: number) => (
    <form key={`${kind}${id}`} action={pauseAction} className="flex items-center justify-between px-4 py-2 text-sm">
      {kind === "order" ? <Link href={`/admin/orders/${id}`} className="font-semibold underline">Order number {orderNumber(id)}</Link> : <Link href={`/admin/customers/${id}`} className="font-semibold underline">Customer number {id}</Link>}
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="n" value={kind === "order" ? orderNumber(id) : String(id)} />
      <input type="hidden" name="on" value="0" />
      <button className="font-semibold underline">Take Off</button>
    </form>
  );
  const services = [["pauseTexts", "Texts"], ["pauseEmails", "Emails"], ["pauseCalendarSync", "Google Calendar Sync"], ["pauseWeather", "Weather Alerts"]].filter(([k]) => st[k] === true).map(([, n]) => n);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-2xl font-bold">Pauses</h1>
      <p className="mb-4 text-muted">Stop automatic texts and emails for one order or one customer. Messages staff type themselves still go.</p>
      <div className="card mb-4 p-4 text-sm" data-pauses-state>
        {st.pausesOn === true ? "The pause list is on." : "The pause list is Off: listed orders and customers still get messages. Turn it on in Settings (System): Pauses."}
        {services.length > 0 && <p className="mt-1 font-semibold">Paused services: {services.join(", ")}.</p>}
      </div>
      {sp.err && <p className="mb-3 rounded-lg bg-coral/10 px-3 py-2 text-sm font-semibold text-coral-dark" role="alert">{sp.err === "number" ? "No order or customer with that number." : "Only the Owner can change this."}</p>}
      {sp.ok && <p className="mb-3 rounded-lg bg-mint/20 px-3 py-2 text-sm font-semibold" role="status">Saved.</p>}
      <form action={pauseAction} className="card mb-4 flex flex-wrap items-end gap-2 p-4">
        <label className="text-sm font-semibold">
          Pause
          <select name="kind" className="input ml-2">
            <option value="order">Order Number</option>
            <option value="customer">Customer Number</option>
          </select>
        </label>
        <input name="n" inputMode="numeric" className="input w-32" aria-label="Number" />
        <input type="hidden" name="on" value="1" />
        <button className="btn-ghost">Pause</button>
      </form>
      <div className="card divide-y divide-line" data-paused-list>
        {l.orders.map((id) => row("order", id))}
        {l.customers.map((id) => row("customer", id))}
        {!l.orders.length && !l.customers.length && <p className="px-4 py-6 text-center text-muted">Nothing paused.</p>}
      </div>
    </div>
  );
}
