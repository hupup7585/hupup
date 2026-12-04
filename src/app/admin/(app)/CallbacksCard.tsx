import type { CallbackRow } from "@/lib/callback-list";
import { formatPhone } from "@/lib/phone";
import { markCalledBackAction } from "./callback-actions";

const time = (ms: number) => new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
const mins = (ms: number) => `${Math.max(0, Math.round(ms / 60000))} min`;

/**
 * P-B (Admin "phoneCallbackOffer", off): the callers who asked for a call back instead of waiting, in wait order (the
 * longest wait first). Call Back dials from the staff member's own phone; Called takes it off the list. On Shabbos and
 * Yom Tov the list waits: no Call Back button until it is out.
 */
export default function CallbacksCard({ rows, paused, lineName }: { rows: CallbackRow[]; paused: boolean; lineName: (k: string) => string }) {
  return (
    <div className="card mb-5 p-5" data-callbacks-card>
      <h2 className="mb-3 text-lg font-bold">Call Backs</h2>
      {paused ? <p className="mb-3 text-sm font-semibold text-muted" data-callbacks-paused>Shabbos or Yom Tov now: the call backs wait until it is out.</p> : null}
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No one is waiting for a call back.</p>
      ) : (
        <table className="w-full text-sm" data-callbacks>
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1">#</th>
              <th className="py-1">Number</th>
              <th className="py-1">Line</th>
              <th className="py-1">Started Waiting</th>
              <th className="py-1">Waited</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.callSid} className="border-t border-line">
                <td className="py-1">{i + 1}</td>
                <td className="py-1 font-bold">{formatPhone(r.phone)}</td>
                <td className="py-1">{lineName(r.line)}</td>
                <td className="py-1">{time(r.since)}</td>
                <td className="py-1">{mins(r.at - r.since)}</td>
                <td className="py-1 text-right">
                  {paused ? null : (
                    <a className="btn btn-sm mr-2" href={`tel:${r.phone}`} data-callback-dial>
                      Call Back
                    </a>
                  )}
                  <form action={markCalledBackAction} className="inline">
                    <input type="hidden" name="callSid" value={r.callSid} />
                    <button className="btn btn-sm" type="submit" data-callback-done>
                      Called
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
