import { requireAdmin } from "@/lib/auth";
import { blockedNumbers, phonePayLimits } from "@/lib/phonepay-watch";
import { getSettings } from "@/lib/settings";
import { blockHoursOf } from "@/lib/phonepay-safety";
import Link from "next/link";
import { formatPhone } from "@/lib/phone";
import { dualDateTime } from "@/lib/dual-date";
import { unlockCardBlockAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Card blocks · Hup Up Attractions", robots: { index: false } };

/**
 * Numbers blocked from card payment by phone (Abraham, Nov 17, 2026), after too many calls with card tries in 24 hours
 * (phone audit 8, Nov 24, 2026: the page says what is really counted). The Owner
 * and the secretary can unlock a number; until then that caller is offered the payment link instead.
 */
export default async function CardBlocksPage() {
  await requireAdmin();
  const rows = await blockedNumbers();
  const settings = (await getSettings()) as Record<string, unknown>;
  const limits = phonePayLimits(settings);
  const hours = blockHoursOf(settings); // payments audit: the card block window is editable (item 61)
  return (
    <div className="w-full" data-card-blocks>
      <h1 className="text-2xl font-black sm:text-3xl">Card Blocks</h1>
      <p className="mb-5 mt-1 text-muted">
        Phone numbers that can&rsquo;t pay by card on the phone after too many calls with card tries in {hours} hours (several tries in the same call count as one call). These callers are offered the payment link instead. Unlock a number after
        you&rsquo;ve spoken with the customer.
      </p>
      {/* Settings plan step 6: the limit in force now, and where to change it */}
      <p className="mb-5 text-sm" data-card-block-limit>
        Today&rsquo;s limit: a number is blocked after <b>{limits.callsPerDay}</b> calls with card tries in {hours} hours, with up to <b>{limits.triesPerCall}</b> card tries in each call. Change these on{" "}
        <Link href="/admin/phone/phonepay" className="font-semibold text-navy underline">Sola PhonePay</Link>.
      </p>
      <div className="card p-5">
        {rows.length === 0 && <p className="text-sm text-muted">No blocked numbers.</p>}
        {rows.map((r) => (
          <form key={r.id} action={unlockCardBlockAction} className="mb-2 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg p-3">
            <input type="hidden" name="id" value={r.id} />
            <span>
              <b>{formatPhone(r.phone)}</b>
              <span className="block text-sm text-muted">
                Blocked {dualDateTime(r.blockedAt)} · {r.declines} calls with card tries
              </span>
            </span>
            <button className="btn-dark">Unlock</button>
          </form>
        ))}
      </div>
    </div>
  );
}
