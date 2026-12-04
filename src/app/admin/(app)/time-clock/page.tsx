import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { todayISO } from "@/lib/dates";
import { dualDate } from "@/lib/dual-date";
import TimeClockBox from "@/components/staff/TimeClockBox";

export const metadata = { title: "Time Clock · Admin" };
export const dynamic = "force-dynamic";

const hours = (m: number) => `${Math.floor(m / 60)} hours ${m % 60} minutes`;

/** New plan A620 (Dec 3, 2026): clock in and out, breaks, and (Owner) the hours each person worked each week. Not found while timeClockOn is Off. */
export default async function TimeClockPage({ searchParams }: { searchParams: Promise<{ tc?: string; tcs?: string; w?: string }> }) {
  const s = await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/worker-time-pay");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L.timeClockOn(st)) notFound();
  const sp = await searchParams;
  const week = L.weekStartOf(sp.w && /^\d{4}-\d{2}-\d{2}$/.test(sp.w) ? sp.w : todayISO());
  const shift = (d: number) => new Date(Date.parse(`${week}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  const rows = s.role === "owner" ? await L.weeklyHours(week) : [];
  return (
    <div className="w-full">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Time Clock</h1>
      <TimeClockBox userId={s.userId ?? null} msg={trustedMsg(sp.tc, sp.tcs)} />
      {s.role === "owner" && (
        <section className="card p-4 text-sm" data-weekly-hours>
          <h2 className="text-lg font-extrabold">Hours per Week</h2>
          <p className="mb-2 text-muted">
            Week of {dualDate(week)} (Sunday to Shabbos). Breaks are taken off. A record only. <Link className="text-navy underline" href={`/admin/time-clock?w=${shift(-7)}`}>Week Before</Link> · <Link className="text-navy underline" href={`/admin/time-clock?w=${shift(7)}`}>Week After</Link>
          </p>
          {rows.length === 0 ? <p className="text-muted">Nobody clocked in this week.</p> : (
            <table className="w-full text-left">
              <thead><tr><th>Name</th><th>Shifts</th><th>Hours</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.userId}><td>{r.name}</td><td>{r.shifts}</td><td>{hours(r.minutes)}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
