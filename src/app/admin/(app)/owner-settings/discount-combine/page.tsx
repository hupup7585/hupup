import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { trustedMsg } from "@/lib/url-message";
import { DISCOUNT_KEYS, DISCOUNT_NAMES, parseCombine } from "@/lib/discount-combine";
import CombineForm from "./CombineForm";
import { saveCombineAction, undoCombineAction } from "./actions";
import ConfirmSubmit from "@/components/ConfirmSubmit";

export const metadata = { title: "Discount Combining | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * One discount per order, and which discounts may combine (Abraham, Dec 2, 2026, 12:04, 12:10 and 12:11 AM). Owner only.
 */
export default async function DiscountCombinePage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/discount-combine");
  const sp = await searchParams;
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as { discountCombine?: unknown; offersStacking?: unknown };
  const value = parseCombine(s.discountCombine || null, s.offersStacking);
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Offers
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Discount Combining</h1>
      <p className="mb-4 mt-1 text-muted">
        With every discount on No, an order gets only one discount: the one that saves the customer the most. Two discounts are used together only when each one says Yes and ticks the other. A discount on No always stands alone. Thursday to Sunday, the Mutze Shabbos price and the second day at half price are how such a booking is priced: they always apply, and another discount joins them only when both tick each other.
      </p>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]">{err}</p>}
      <CombineForm keys={[...DISCOUNT_KEYS]} names={DISCOUNT_NAMES} value={value} action={saveCombineAction} />
      <form action={undoCombineAction} className="mt-4" data-combine-undo><ConfirmSubmit message="Undo the last change on this page? Press again later to step back further." className="font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit></form>
      <p className="text-xs text-muted">Every change here is saved in <Link href="/admin/activity" className="underline">Activity</Link>.</p>
    </div>
  );
}
