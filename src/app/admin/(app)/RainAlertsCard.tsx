import Link from "next/link";
import { shortDate } from "@/lib/dates";

/** W5 (rainAlert, Off): rain alerts for coming events, staff only. Off or none: nothing shows. */
export default async function RainAlertsCard() {
  let rows: Awaited<ReturnType<typeof import("@/lib/rain-alert").rainAlertsAhead>> = [];
  try {
    const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (s.rainAlert !== true) return null;
    rows = await (await import("@/lib/rain-alert")).rainAlertsAhead();
  } catch {
    return null;
  }
  if (!rows.length) return null;
  return (
    <div className="card mb-5 border-2 border-[#2F6FC8] p-5" data-rain-alerts>
      <div className="mb-2 text-lg font-bold">Rain in the Forecast ({rows.length})</div>
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={`${r.orderId}-${r.date}`}>
            <Link href={`/admin/orders/${r.orderId}`} className="font-semibold hover:underline">Order {r.orderId}</Link> · {shortDate(r.date)} · {r.chance}% chance of rain ·{" "}
            <span className="text-muted">{r.told ? `customer told by ${r.told}` : "customer not told"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
