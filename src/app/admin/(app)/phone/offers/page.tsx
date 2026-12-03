import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import Segmented from "@/components/Segmented";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { LASER_SETS_MAX, LASER_SETS_MIN, NEAREST_MAX, NEAREST_MIN, OFFER_SWITCHES, TAKEN_DATES_FIRST_WORDS, phoneOffers, takenKeys } from "@/lib/phone-offers";
import { loadPromptOverrides, promptText } from "@/lib/ivr/prompts";
import { heardWords } from "@/lib/menu-words";
import { saveOffersAction, undoOffersAction } from "./actions";
import { balloonCategoryProducts } from "@/lib/balloon-admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offers During the Call · Hup Up Attractions", robots: { index: false } };

/**
 * New plan 9C item 24 (Abraham, Dec 2, 2026): the offers the phone makes while a caller books. Owner only. Every
 * default is today's behavior; prices and the "only with a maze" rule stay where they are set (shown as locked).
 */
export default async function PhoneOffersPage({ searchParams }: { searchParams?: Promise<{ m?: string; ms?: string }> }) {
  await requireOwner("/admin/phone/offers");
  const sp = (await searchParams) ?? {};
  const msg = trustedMsg(sp.m, sp.ms);
  const s = (await getSettings()) as Record<string, unknown>;
  const o = phoneOffers(s);
  const balloons = await balloonCategoryProducts().catch(() => []);
  const prompts: Awaited<ReturnType<typeof loadPromptOverrides>> = await loadPromptOverrides().catch(() => ({}));
  const taken = takenKeys(o, heardWords(prompts.item_not_available, promptText(prompts, "item_not_available")));
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Offers During the Call</h1>
      <p className="mb-3 mt-1 text-muted">The offers the phone makes while a caller books. Each one plays its approved recordings; nothing here changes the wording or a price.</p>
      <form action={undoOffersAction}>
        <ConfirmSubmit message="Undo the last change on this page? Press again later to step back further." className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
      </form>
      {msg && <p role="status" className="mt-2 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{msg}</p>}

      <form action={saveOffersAction} className="card mt-5 grid gap-4 p-5" data-phone-offers>
        <h2 className="text-xl font-black">Offers</h2>
        {OFFER_SWITCHES.map(([k, label, help]) => (
          <div key={k} className="flex items-start gap-2">
            <Segmented name={k} defaultOn={s[k] !== false && s[k] !== "false"} ariaLabel={label} />
            <span>
              <span className="font-semibold">{label}</span>
              <span className="block text-sm text-muted">{help} Default on.</span>
            </span>
          </div>
        ))}
        <label className="block">
          <span className="label">How Often the Ocean Balls Offer Is Made</span>
          <select name="phoneOfferOceanRepeat" defaultValue={o.oceanRepeat} className="input w-96 max-w-full">
            <option value="once">Once, After the First Jumping Balloon of the Call (Default)</option>
            <option value="every">After Every Jumping Balloon</option>
          </select>
        </label>
        {balloons.length > 0 && (
          <fieldset className="block" data-ocean-items>
            <legend className="label">Jumping Balloons That Lead to the Ocean Balls Offer</legend>
            <input type="hidden" name="oceanItemsShown" value="1" />
            <div className="grid gap-1 sm:grid-cols-2">
              {balloons.map((b) => (
                <label key={b.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="phoneOfferOceanItems" value={b.id} defaultChecked={!o.oceanItems || o.oceanItems.includes(b.id)} />
                  {b.name}
                </label>
              ))}
            </div>
            <span className="mt-1 block text-xs text-muted">Default: all checked (every jumping balloon). An unchecked balloon is added without the offer.</span>
          </fieldset>
        )}
        <label className="block">
          <span className="label">Most Laser Sets on One Booking</span>
          <input name="phoneOfferLaserMaxSets" type="number" min={LASER_SETS_MIN} max={LASER_SETS_MAX} defaultValue={o.laserMaxSets} className="input w-28" />
          <span className="mt-1 block text-xs text-muted">From {LASER_SETS_MIN} to {LASER_SETS_MAX}. Default 3. With 1 the another-set offer is never made. The third set is offered only while the half-price switch is on.</span>
        </label>
        <label className="block" data-taken-order>
          <span className="label">Item Taken: Order of the Two Choices</span>
          <select name="phoneOfferTakenOrder" defaultValue={o.takenOrder} className="input w-96 max-w-full">
            <option value="sizes">Key 1 Closest Sizes, Key 2 Nearest Days (Default)</option>
            <option value="dates">Key 1 Nearest Days, Key 2 Closest Sizes</option>
          </select>
          <span className="mt-1 block text-xs text-muted">
            The keys are said by one recorded line (item_not_available in{" "}
            <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>), so nearest days first is used only once that line&apos;s
            approved words or recording say it.{" "}
            {o.takenOrder === "dates" && !taken.live ? (
              <>
                <span className="font-semibold text-coral">Waiting for Abraham:</span> suggested words: <i>{TAKEN_DATES_FIRST_WORDS}</i>
              </>
            ) : (
              <span className="font-semibold text-[#13895C]">In use on the phone.</span>
            )}
          </span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Item Taken: Days Searched Before the Date</span>
            <input name="phoneOfferNearestBefore" type="number" min={NEAREST_MIN} max={NEAREST_MAX} defaultValue={o.nearestBefore} className="input w-28" />
            <span className="mt-1 block text-xs text-muted">Default 60. Never before today.</span>
          </label>
          <label className="block">
            <span className="label">Item Taken: Days Searched After the Date</span>
            <input name="phoneOfferNearestAfter" type="number" min={NEAREST_MIN} max={NEAREST_MAX} defaultValue={o.nearestAfter} className="input w-28" />
            <span className="mt-1 block text-xs text-muted">Default 90. Never past the last date the phone books.</span>
          </label>
        </div>
        <button className="btn-dark w-fit">Save Offers</button>
      </form>

      <section className="card mt-5 grid gap-2 p-5 text-sm" data-offers-locked>
        <h2 className="text-xl font-black">Set Elsewhere</h2>
        <p><b>Second-day price:</b> half a day more (the full day on Chanukah and Chol Hamoed). Locked here: it is the price the booking charges, set by the price rules, so the phone always says the real price.</p>
        <p><b>Third laser set at half price:</b> the half-price switch on <Link className="font-semibold text-navy underline" href="/admin/offers">Offers</Link>.</p>
        <p><b>Extra gun packs only with a maze:</b> <Link className="font-semibold text-navy underline" href="/admin/catalog">Catalog</Link>, each add-on.</p>
        <p><b>Thursday to Sunday:</b> the Thursday to Sunday switch on <Link className="font-semibold text-navy underline" href="/admin/offers">Offers</Link>.</p>
        <p><b>Which items count as jumping balloons, laser sets and paddle boats:</b> <Link className="font-semibold text-navy underline" href="/admin/catalog/types">Catalog, Item Types</Link>.</p>
      </section>
    </div>
  );
}
