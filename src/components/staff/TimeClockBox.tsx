import { clockAction } from "@/app/admin/(app)/time-clock/actions";

/** New plan A620 (timeClockOn, Off): one person's clock buttons. Rendered only while the switch is On. */
export default async function TimeClockBox({ userId, msg }: { userId: number | null; msg?: string | null }) {
  const L = await import("@/lib/worker-time-pay");
  const state = userId ? await L.clockState(userId) : "out";
  const buttons: [string, string][] = state === "out" ? [["in", "Clock In"]] : state === "break" ? [["break_end", "End Break"], ["out", "Clock Out"]] : [["break_start", "Start Break"], ["out", "Clock Out"]];
  return (
    <section id="time-clock" className="card no-print mb-4 p-4 text-sm" data-time-clock={state}>
      <h2 className="text-lg font-extrabold">Time Clock</h2>
      {msg && <p className="font-semibold" role="status">{msg}</p>}
      <p className="mb-2 text-muted">{state === "out" ? "You are clocked out." : state === "break" ? "You are on a break." : "You are clocked in."}</p>
      <div className="flex flex-wrap gap-2">
        {buttons.map(([v, l]) => (
          <form key={v} action={clockAction}><input type="hidden" name="clock" value={v} /><button className="btn-dark" type="submit">{l}</button></form>
        ))}
      </div>
    </section>
  );
}
