import { shortDate } from "@/lib/dates";

/** Ideas list Website #13 (siteWaitlistOn, Off): the website waitlist, freed days first. Off or none: nothing shows. */
export default async function WaitlistCard() {
  let rows: Awaited<ReturnType<typeof import("@/lib/web-ideas-4").openWaitlist>> = [];
  try {
    const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (s.siteWaitlistOn !== true) return null;
    rows = await (await import("@/lib/web-ideas-4")).openWaitlist();
  } catch {
    return null;
  }
  if (!rows.length) return null;
  return (
    <div className="card mb-5 p-5" data-waitlist-card>
      <div className="mb-2 text-lg font-bold">Website Waitlist ({rows.length})</div>
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="font-semibold">{r.item}</span> · {shortDate(r.date)} · {r.name} · <a href={`tel:${r.phone}`} className="hover:underline">{r.phone}</a> ·{" "}
            {r.freedAt ? <span className="font-bold text-[#1F7A3A]">free now{r.told ? `, told by ${r.told}` : ", call them"}</span> : <span className="text-muted">still booked</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
