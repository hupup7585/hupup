import Link from "next/link";
import { todayOps, type TodayOps } from "@/lib/today-card";
import { dualDate } from "@/lib/dual-date";
import { orderNumber } from "@/lib/order-number";
import { orderPath } from "@/lib/order-path";

/** New plan CR-16-1 + CR-16-6 (Dec 3, 2026): the Today card (opt-in in Cards Shown). Read only; staff words only. */
export default async function TodayOpsCard({ today }: { today: string }) {
  let t: TodayOps;
  try {
    t = await todayOps(today);
  } catch {
    return null;
  }
  return (
    <div className={`card mb-5 p-5 ${t.noDriver.length ? "border-2 border-sun" : ""}`} data-today-ops>
      <div className="mb-2 flex items-center justify-between">
        <Link href="/admin/deliveries" className="text-lg font-bold text-navy hover:underline">Today</Link>
        <span className="text-xs text-muted">{dualDate(today, "short")}</span>
      </div>
      <p className="text-sm" data-today-counts>
        {t.deliveries.total} deliveries ({t.deliveries.done} done), {t.pickups.total} pickups ({t.pickups.done} done)
      </p>
      <p className="text-sm text-muted">Driving today: {t.drivers.length ? t.drivers.join(", ") : "no driver set yet"}</p>
      {t.noDriver.length > 0 && (
        <div className="mt-2" data-no-driver>
          <p className="text-sm font-bold">Stops Without a Driver (Today and Tomorrow)</p>
          <ul className="text-sm">
            {t.noDriver.slice(0, 10).map((s) => (
              <li key={`${s.orderId}-${s.stop}`}>
                <Link href={orderPath(s.orderId)} className="hover:underline">Order number {orderNumber(s.orderId)}</Link>: {s.stop === "delivery" ? "delivery" : "pickup"}, {dualDate(s.day, "short")}
              </li>
            ))}
          </ul>
          {t.noDriver.length > 10 && <p className="text-xs text-muted">and {t.noDriver.length - 10} more on Deliveries</p>}
        </div>
      )}
    </div>
  );
}
