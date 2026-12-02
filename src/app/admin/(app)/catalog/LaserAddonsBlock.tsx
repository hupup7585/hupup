import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import type { Product } from "@/lib/db/schema";
import { formatMoney } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { parseAddonRules } from "@/lib/laser-addon-rules";
import { saveLaserAddonsAction, undoLaserAddonsAction } from "./actions";

const dollars = (c: number | undefined) => (c === undefined ? "" : (c / 100).toFixed(2));

/**
 * New plan item 52 (Abraham, Dec 2, 2026): in the laser tag add-ons category, "Only with a maze" On/Off and each
 * add-on's price with a maze and without one. Blank = as before.
 */
export default async function LaserAddonsBlock({ items }: { items: Product[] }) {
  const s = await getSettings();
  const rules = parseAddonRules(s.laserAddonPriceRules);
  const mazeOnly = !(s.laserAddonsMazeOnly === false || (s.laserAddonsMazeOnly as unknown) === "false");
  return (
    <details className="mt-3 rounded-xl border border-line p-3" id="laser-addons" data-laser-addons>
      <summary className="cursor-pointer text-sm font-bold text-navy">Add-on Prices and the Maze Rule</summary>
      <form action={saveLaserAddonsAction} className="mt-3 grid gap-3">
        <div className="flex items-start gap-2">
          <Segmented name="laserAddonsMazeOnly" defaultOn={mazeOnly} ariaLabel="Add-on packs only with a maze" />
          <span><b>Only with a maze.</b> On: an add-on pack can only be booked together with an inflatable maze (as today). Off: it can be booked without one, at its price without a maze. The phone keeps its own rule until it is connected (Needs Claude to connect).</span>
        </div>
        <p className="text-sm text-muted">Blank = as today: with a maze, the item&rsquo;s catalog price; without one, the price of the guns-only set of the same size. The every-3rd-pack discount (Offers) is worked out on top.</p>
        {items.map((p) => (
          <fieldset key={p.id} className="grid gap-2 rounded-xl bg-bg p-3 sm:grid-cols-[1fr_10rem_10rem] sm:items-end">
            <input type="hidden" name="addonId" value={p.id} />
            <input type="hidden" name={`name_${p.id}`} value={p.name} />
            <legend className="px-1 font-bold">{p.name} <span className="font-normal text-muted">(catalog {formatMoney(p.priceCents)})</span></legend>
            <span className="text-sm text-muted">Each pack&rsquo;s price before tax.</span>
            <label className="block"><span className="label">With a Maze ($)</span><input name={`withMaze_${p.id}`} inputMode="decimal" defaultValue={dollars(rules[String(p.id)]?.withMaze)} className="input" /></label>
            <label className="block"><span className="label">Without a Maze ($)</span><input name={`noMaze_${p.id}`} inputMode="decimal" defaultValue={dollars(rules[String(p.id)]?.noMaze)} className="input" /></label>
          </fieldset>
        ))}
        <button className="btn-dark w-fit">Save Add-on Prices</button>
      </form>
      <form action={undoLaserAddonsAction} className="mt-3"><ConfirmSubmit message="Undo the last change to the add-on prices and the maze rule? Press again later to step back further." className="text-sm font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit></form>
    </details>
  );
}
