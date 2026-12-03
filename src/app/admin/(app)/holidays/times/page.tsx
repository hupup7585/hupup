import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { localISO } from "@/lib/jewish-calendar";
import { dateWords, holyRuns, timeWords } from "@/lib/holy-times";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shabbos and Yom Tov Times | Hup Up Attractions" };

/** O-22 (deep check, Dec 2, 2026): read-only; the times every closing uses, to compare with the luach. */
export default async function HolyTimesPage() {
  await requireOwner("/admin/holidays/times");
  const s = await getSettings();
  const runs = holyRuns(localISO(new Date()), 12, s as never);
  return (
    <div className="w-full" data-holy-times>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Shabbos and Yom Tov Times</h1>
      <p className="mb-5 text-muted">
        The next 12 weeks, as the phone, payment links, website checkout, emails and promotions use them (Eastern time, at the calendar&rsquo;s place). Please compare them with your luach. To correct a day, use{" "}
        <Link href="/admin/holidays" className="text-navy underline">Business Hours &amp; Holidays</Link>. Nothing on this page changes anything.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Erev</th><th className="th">Shabbos / Yom Tov</th><th className="th">Candle Lighting</th><th className="th">Shkiah</th><th className="th">Phone Stops Bookings</th><th className="th">Ends (Rabbeinu Tam)</th><th className="th">Phone Opens Again</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.erev} data-holy-run={r.erev}>
                <td className="td font-semibold">{dateWords(r.erev)}</td>
                <td className="td">{r.names.join(", ") || "Shabbos"}{r.days.length > 1 ? ` (${r.days.length} days)` : ""}</td>
                <td className="td">{timeWords(r.candles)}</td>
                <td className="td">{timeWords(r.shkiah)}</td>
                <td className="td">{timeWords(r.cutoff)}</td>
                <td className="td">{r.ends ? `${dateWords(r.days[r.days.length - 1])}, ${timeWords(r.ends)}` : "-"}</td>
                <td className="td">{timeWords(r.reopens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
