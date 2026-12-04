import { trustedMsg } from "@/lib/url-message";
import { askToTakeAction, eventReportAction, offerStopAction, takeOfferAction, timeOffAction, trainingAction } from "../(app)/team/actions";
import { orderNumber } from "@/lib/order-number";

type Row = { id: number; deliveryDriverId: number | null; pickupDriverId: number | null; pickupDate: string };

/**
 * New plan A615 A619 A627 A630 (Dec 3, 2026): a worker's own box on Deliveries: ask for an open stop, offer one of
 * theirs for a trade, take a trade, ask for time off, take a training quiz, write an event report. Each part only
 * while its switch is on; nothing shows while all are Off.
 */
export default async function MyTeamBox({ st, userId, rows, day, sp }: { st: Record<string, unknown>; userId: number | null; rows: Row[]; day: string; sp: { tm?: string; tms?: string } }) {
  const L = await import("@/lib/staff-extras");
  const shifts = L.staffShiftsOn(st);
  const timeOff = L.staffTimeOffOn(st);
  const training = L.staffTrainingOn(st) ? L.trainingItems(st) : [];
  const reports = L.staffEventReportOn(st);
  if (!shifts && !timeOff && !training.length && !reports) return null;
  const msg = trustedMsg(sp.tm, sp.tms);
  const kindOf = (r: Row) => (r.pickupDate === day ? "pickup" : "delivery");
  const open = shifts ? rows.filter((r) => (kindOf(r) === "delivery" ? r.deliveryDriverId : r.pickupDriverId) == null) : [];
  const mine = rows.filter((r) => userId !== null && (r.deliveryDriverId === userId || r.pickupDriverId === userId));
  const offers = shifts ? (await L.entries("shift_offer", { status: "open" })).filter((e) => e.userId !== userId && !e.data.takenBy) : [];
  return (
    <section className="no-print card mb-5 p-4 text-sm" data-my-team-box aria-label="My requests">
      <h2 className="text-lg font-extrabold">My Requests</h2>
      {msg && <p className="font-semibold" role="status">{msg}</p>}
      {shifts && (
        <div className="mt-2" data-my-shifts>
          {open.map((r) => (
            <form key={`o${r.id}`} action={askToTakeAction} className="flex items-center gap-2">
              <input type="hidden" name="orderId" value={r.id} /><input type="hidden" name="stop" value={kindOf(r)} />
              <span>Order number {orderNumber(r.id)}, {kindOf(r)}, has no driver.</span><button className="btn-ghost px-2 py-1 text-xs" type="submit">Ask to Take It</button>
            </form>
          ))}
          {mine.map((r) => (
            <form key={`m${r.id}`} action={offerStopAction} className="flex items-center gap-2">
              <input type="hidden" name="orderId" value={r.id} /><input type="hidden" name="stop" value={r.deliveryDriverId === userId ? "delivery" : "pickup"} />
              <span>My stop: Order number {orderNumber(r.id)}.</span><input name="note" maxLength={200} placeholder="Note (optional)" className="input py-1" aria-label="Note" /><button className="btn-ghost px-2 py-1 text-xs" type="submit">Offer for a Trade</button>
            </form>
          ))}
          {offers.map((e) => (
            <form key={`t${e.id}`} action={takeOfferAction} className="flex items-center gap-2">
              <input type="hidden" name="id" value={e.id} />
              <span>Offered: the {String(e.data.stop)} of Order number {e.orderId ? orderNumber(Number(e.orderId)) : ""}{e.data.note ? ` (${e.data.note})` : ""}.</span><button className="btn-ghost px-2 py-1 text-xs" type="submit">Take It</button>
            </form>
          ))}
        </div>
      )}
      {timeOff && (
        <form action={timeOffAction} className="mt-3 flex flex-wrap items-end gap-2" data-my-time-off>
          <label className="block"><span className="label">First Day Off</span><input type="date" name="from" required className="input" /></label>
          <label className="block"><span className="label">Last Day Off</span><input type="date" name="to" required className="input" /></label>
          <label className="block grow"><span className="label">Reason (Optional)</span><input name="reason" maxLength={200} className="input" /></label>
          <button className="btn-ghost" type="submit">Ask for Time Off</button>
        </form>
      )}
      {training.map((t) => (
        <form key={t.title} action={trainingAction} className="mt-3 flex flex-wrap items-end gap-2" data-my-training>
          <input type="hidden" name="title" value={t.title} />
          <span className="w-full font-semibold">{t.title}</span>
          {t.question && <label className="block grow"><span className="label">{t.question}</span><input name="answer" maxLength={80} className="input" /></label>}
          <button className="btn-ghost" type="submit">{t.question ? "Send Answer" : "Mark as Done"}</button>
        </form>
      ))}
      {reports && mine.length > 0 && (
        <form action={eventReportAction} className="mt-3 flex flex-wrap items-end gap-2" data-my-event-report>
          <label className="block"><span className="label">Order</span><select name="orderId" className="input">{mine.map((r) => <option key={r.id} value={r.id}>Order number {orderNumber(r.id)}</option>)}</select></label>
          <label className="block grow"><span className="label">What Happened</span><input name="text" maxLength={1000} required className="input" /></label>
          <label className="flex items-center gap-1"><input type="checkbox" name="problem" value="1" /> There Was a Problem</label>
          <button className="btn-ghost" type="submit">Send Event Report</button>
        </form>
      )}
    </section>
  );
}
