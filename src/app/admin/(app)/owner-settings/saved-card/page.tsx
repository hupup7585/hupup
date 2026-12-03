import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { trustedMsg } from "@/lib/url-message";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SAVED_CARD_AGREE_PROPOSED, savedCardSetting } from "@/lib/saved-card";
import { savedCardSwitchAction } from "./actions";

export const metadata = { title: "Saved Card Charges | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Q23 (Hark for Abraham, Dec 1, 2026, 11:46 PM ET): "Charge saved card for Edit Order additions". Owner only, Off by
 * default. Off: items added in Edit Order get a new payment link for the added amount only.
 */
export default async function SavedCardPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/saved-card");
  const sp = await searchParams;
  const s = await savedCardSetting();
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Payments
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Saved Card Charges</h1>
      <p className="mb-4 mt-1 text-muted">
        Charge saved card for Edit Order additions. Off: when items are added in Edit Order, the customer gets a new payment link for the added amount only. On: a customer who ticks the box on the pay page has the card saved with Sola, and when items are added later you can charge that card for the added amount only, after you see the exact amount and press Confirm. Every charge needs your OK.
      </p>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]">{err}</p>}
      <section className="card mb-4 p-4" data-saved-card-switch={s.on ? "on" : "off"}>
        <h2 className="font-bold">Charge Saved Card for Edit Order Additions</h2>
        <p className="mt-1 text-sm">
          Now: <b>{s.on ? "On" : "Off"}</b>.
        </p>
        {!s.wordsApproved && (
          <p className="mt-1 text-sm text-muted" data-saved-card-waiting>
            Waiting for Abraham&apos;s approval of the agreement words on the pay page (proposed: &ldquo;{SAVED_CARD_AGREE_PROPOSED}&rdquo;). Until then it stays Off.
          </p>
        )}
        {!s.solaReady && <p className="mt-1 text-sm text-muted">SOLA_API_KEY isn&apos;t in Vercel yet.</p>}
        <form action={savedCardSwitchAction} className="mt-3">
          <input type="hidden" name="on" value={s.on ? "0" : "1"} />
          <ConfirmSubmit className="btn-primary" message={s.on ? "Turn saved card charges off?" : "Turn saved card charges on?"}>
            {s.on ? "Turn Off" : "Turn On"}
          </ConfirmSubmit>
        </form>
      </section>
    </div>
  );
}
