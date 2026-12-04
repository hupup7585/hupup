import { requireStaff } from "@/lib/auth";
import { ROLES } from "@/lib/db/schema";
import { selfClockAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "My Time Clock | Hup Up Attractions" };

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) : "");

/** My Time Clock (Books register A620; Books Options "Staff Clock Themselves", Off to start). Hours are a record only:
 *  they never become payroll by themselves. Each change is in the Activity log; only the Owner fixes a shift. */
export default async function MyTimeClock({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const me = await requireStaff([...ROLES]);
  const { msg, err } = await searchParams;
  const P = await import("@/lib/books-staff-pay");
  const on = await P.selfClockOn();
  const now = on && me.userId ? await P.myShiftNow(me.userId) : null;
  const btn = "rounded-lg border-2 border-navy px-4 py-3 text-base font-bold";
  return (
    <main className="mx-auto max-w-md p-4" data-my-time-clock>
      <h1 className="mb-2 text-2xl font-black">My Time Clock</h1>
      {msg && <p className="mb-3 rounded bg-mint/10 p-2 text-sm" role="status">{msg}</p>}
      {err && <p className="mb-3 rounded bg-coral/10 p-2 text-sm" role="alert">{err}</p>}
      {!now ? (
        <p className="text-muted">The time clock is not open to staff.</p>
      ) : (
        <>
          <p className="mb-4 text-muted">
            {me.name}: {now.open ? (now.onBreak ? "on a break" : `clocked in since ${time(now.open.clockIn)}`) : "not clocked in"}.
          </p>
          <form action={selfClockAction} className="grid grid-cols-2 gap-3">
            {!now.open && <button name="what" value="in" className={btn}>Clock In</button>}
            {now.open && !now.onBreak && <button name="what" value="breakStart" className={btn}>Start Break</button>}
            {now.open && now.onBreak && <button name="what" value="breakEnd" className={btn}>End Break</button>}
            {now.open && <button name="what" value="out" className={btn}>Clock Out</button>}
          </form>
          {now.today.length > 0 && (
            <ul className="mt-5 space-y-1 text-sm" data-my-shifts>
              {now.today.map((x) => (
                <li key={x.id}>
                  {time(x.clockIn)} to {x.open ? "now" : time(x.clockOut)}: {Math.floor(x.minutes / 60)}h {String(x.minutes % 60).padStart(2, "0")}m
                </li>
              ))}
            </ul>
          )}
          <p className="mt-5 text-xs text-muted">A record of your hours only. Ask the Owner to fix a time.</p>
        </>
      )}
    </main>
  );
}
