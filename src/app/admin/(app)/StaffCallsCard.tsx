import type { StaffCallStats } from "@/lib/call-analytics";

const secs = (s: number | null) => (s === null ? "—" : s < 60 ? `${s} sec` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

/** New plan (Rental spec 10.2, #26-28): answered calls, answer time and each staff member's calls. Admin "callStatsMore" (off). */
export default function StaffCallsCard({ s, periodLabel }: { s: StaffCallStats; periodLabel: string }) {
  return (
    <div className="card mb-5 p-5" data-staff-calls-card>
      <h2 className="mb-3 text-lg font-bold">
        Staff Calls <span className="text-xs font-semibold text-muted">· {periodLabel.toLowerCase()}</span>
      </h2>
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Rang Staff" value={s.rung} />
        <Stat label="Answered" value={s.answered} />
        <Stat label="Hung Up While Ringing" value={s.hungUpWhileRinging} />
        <Stat label="Average Answer Time" value={secs(s.avgAnswerSeconds)} />
      </div>
      {s.perStaff.length === 0 ? (
        <p className="text-sm text-muted">No answered calls recorded yet. Counting started December 3, 2026.</p>
      ) : (
        <table className="w-full text-sm" data-staff-calls>
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1">Staff Phone</th>
              <th className="py-1">Answered</th>
              <th className="py-1">Average Answer Time</th>
            </tr>
          </thead>
          <tbody>
            {s.perStaff.map((p) => (
              <tr key={p.phone} className="border-t border-line">
                <td className="py-1">{p.label}</td>
                <td className="py-1 font-bold">{p.answered}</td>
                <td className="py-1">{secs(p.avgAnswerSeconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="text-2xl font-black">{value}</div>
    </div>
  );
}
