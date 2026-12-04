import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { trustedMsg } from "@/lib/url-message";
import { todayISO } from "@/lib/dates";
import { dualDate } from "@/lib/dual-date";
import { formatMoney } from "@/lib/money";
import { payRatesAction, tipAction } from "./actions";

export const metadata = { title: "Pay Sheets · Admin" };
export const dynamic = "force-dynamic";

/**
 * New plan A624 A625 A626 (Dec 3, 2026): the Owner's weekly pay sheet: stops done, miles logged and tips, at the
 * Owner's rates. A record only: it never pays anyone and no money moves. Not found while all three switches are Off.
 */
export default async function PaySheetsPage({ searchParams }: { searchParams: Promise<{ ps?: string; pss?: string; w?: string }> }) {
  await requireOwner("/admin/pay-sheets");
  const L = await import("@/lib/worker-time-pay");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L.anyPaySheetOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.ps, sp.pss);
  const week = L.weekStartOf(sp.w && /^\d{4}-\d{2}-\d{2}$/.test(sp.w) ? sp.w : todayISO());
  const shift = (d: number) => new Date(Date.parse(`${week}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  const sheet = await L.paySheet(week);
  const [stops, miles, tips] = [L.driverPayOn(st), L.mileagePayOn(st), L.workerTipsOn(st)];
  const staff = tips ? await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true)).orderBy(asc(schema.adminUsers.name)) : [];
  const total = (r: (typeof sheet.rows)[number]) => (stops ? r.stopPayCents : 0) + (miles ? r.milePayCents : 0) + (tips ? r.tipCents : 0);
  return (
    <div className="w-full space-y-5">
      <h1 className="text-2xl font-black sm:text-3xl">Pay Sheets</h1>
      {msg && <p className="card p-3 text-sm font-semibold" role="status">{msg}</p>}
      <p className="text-sm text-muted">A record for the Owner only. Nothing here pays anyone or moves money; pay as today and record it in Bookkeeping.</p>
      {(stops || miles) && (
        <form action={payRatesAction} className="card flex flex-wrap items-end gap-2 p-4 text-sm" data-pay-rates>
          {stops && <label className="block"><span className="label">Pay per Stop (Dollars)</span><input name="perStop" className="input" defaultValue={(sheet.rates.perStopCents / 100).toFixed(2)} /></label>}
          {miles && <label className="block"><span className="label">Pay per Mile (Dollars)</span><input name="perMile" className="input" defaultValue={(sheet.rates.perMileCents / 100).toFixed(2)} /></label>}
          {!stops && <input type="hidden" name="perStop" value={(sheet.rates.perStopCents / 100).toFixed(2)} />}
          {!miles && <input type="hidden" name="perMile" value={(sheet.rates.perMileCents / 100).toFixed(2)} />}
          <button className="btn-dark" type="submit">Save Rates</button>
        </form>
      )}
      {tips && (
        <form action={tipAction} className="card flex flex-wrap items-end gap-2 p-4 text-sm" data-worker-tip>
          <label className="block"><span className="label">Worker</span><select name="userId" required className="input" defaultValue=""><option value="" disabled>Choose</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label className="block"><span className="label">Tip (Dollars)</span><input name="amount" required className="input" /></label>
          <label className="block"><span className="label">Date</span><input type="date" name="date" required defaultValue={todayISO()} className="input" /></label>
          <label className="block"><span className="label">Note</span><input name="note" maxLength={200} className="input" /></label>
          <button className="btn-dark" type="submit">Write Down Tip</button>
        </form>
      )}
      <section className="card p-4 text-sm" data-pay-sheet>
        <h2 className="text-lg font-extrabold">Week of {dualDate(week)}</h2>
        <p className="mb-2"><Link className="text-navy underline" href={`/admin/pay-sheets?w=${shift(-7)}`}>Week Before</Link> · <Link className="text-navy underline" href={`/admin/pay-sheets?w=${shift(7)}`}>Week After</Link></p>
        {sheet.rows.length === 0 ? <p className="text-muted">Nothing recorded this week.</p> : (
          <table className="w-full text-left">
            <thead>
              <tr><th>Name</th>{stops && <th>Stops</th>}{stops && <th>Stop Pay</th>}{miles && <th>Miles</th>}{miles && <th>Mileage Pay</th>}{tips && <th>Tips</th>}<th>Total</th></tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <tr key={r.userId}>
                  <td>{r.name}</td>
                  {stops && <td>{r.stops}</td>}
                  {stops && <td>{formatMoney(r.stopPayCents)}</td>}
                  {miles && <td>{(r.milesTenths / 10).toFixed(1)}</td>}
                  {miles && <td>{formatMoney(r.milePayCents)}</td>}
                  {tips && <td>{formatMoney(r.tipCents)}</td>}
                  <td className="font-semibold">{formatMoney(total(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
