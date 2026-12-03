import { choiceInfo } from "@/lib/choice-info";
import type { ConfigDef } from "@/lib/config-registry";
import { notesFor, type ChoiceNote } from "@/lib/choice-notes";
import { isMoneyKey } from "@/lib/option-layers";

/**
 * DEEP CHECK addenda 1-3 (Abraham via Hark, Dec 2, 2026, 10:45-10:50 PM ET): when a setting is opened in Admin, every
 * choice shows with a plain label and a one-line note, the one on now and the default are marked, and the extra options
 * (where, when, custom value, who may change it) are right there. Money and Owner-only settings say so.
 */
const asChoice = (d: ConfigDef, v: unknown): string => (d.type === "bool" ? (v === true || v === "on" || v === "true" || v === "yes" ? "on" : "off") : String(v ?? ""));

export function choicesOf(d: ConfigDef): [string, ChoiceNote][] | null {
  if (d.type !== "bool" && d.type !== "choice") return null;
  const notes = notesFor(d.key);
  const list = d.type === "bool" ? ["on", "off"] : (d.choices ?? []);
  // selectors: the same words as the save form (CHOICE_INFO, which takes the website notes too)
  if (d.type === "choice") return list.map((c) => [c, choiceInfo(d.key, c)]);
  return list.map((c) => [c, notes?.[c] ?? { label: c === "on" ? "On" : c === "off" ? "Off" : c, note: "" }]);
}

/** Every choice, marked. With `name`, each is a radio button of the save form. */
export function ChoiceList({ d, live, draft, name }: { d: ConfigDef; live: unknown; draft?: unknown; name?: string }) {
  const list = choicesOf(d);
  if (!list) return null;
  const now = asChoice(d, live);
  const def = asChoice(d, d.default);
  const picked = draft !== undefined ? asChoice(d, draft) : now;
  return (
    <fieldset className="mt-2 grid gap-1" data-choice-list={d.key}>
      <legend className="sr-only">Choices</legend>
      {list.map(([c, n]) => (
        <label key={c} className="flex flex-wrap items-baseline gap-2 rounded-lg border border-line px-2 py-1 text-sm" data-choice={c}>
          {name ? <input type="radio" name={name} value={c} defaultChecked={picked === c} /> : null}
          <span className="font-semibold">{n.label}</span>
          {n.note && <span className="text-muted">{n.note}</span>}
          {now === c && <span className="rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]" data-choice-now>On Now</span>}
          {def === c && <span className="rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy" data-choice-default>Default</span>}
        </label>
      ))}
    </fieldset>
  );
}

/** Where, when, its own value and who may change it: on Admin's one Options screen (the website's own panel moved there, Dec 3, 2026). */
export function OptionsLink({ d }: { d: ConfigDef }) {
  return (
    <p className="mt-2 text-sm" data-options-panel={d.key}>
      <a className="font-semibold text-navy underline" href={`/admin/config/options?key=${encodeURIComponent(d.key)}`}>Extra Options: Where, When, Value and Who</a>
      {isMoneyKey(d.key) && <span className="ml-2 font-semibold text-[#5C4600]" data-owner-only>Owner only: this setting moves money or payments.</span>}
    </p>
  );
}
