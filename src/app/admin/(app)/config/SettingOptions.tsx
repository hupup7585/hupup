import { choiceInfo } from "@/lib/choice-info";
import type { ConfigDef } from "@/lib/config-registry";
import { notesFor, type ChoiceNote } from "@/lib/choice-notes";
import { CHANNELS, isMoneyKey, type Layer } from "@/lib/option-layers";
import { addRuleAction, removeRuleAction, setRolesAction } from "./options-actions";

/**
 * DEEP CHECK addenda 1-3 (Abraham via Hark, Dec 2, 2026, 10:45-10:50 PM ET): when a setting is opened in Admin, every
 * choice shows with a plain label and a one-line note, the one on now and the default are marked, and the extra options
 * (where, when, custom value, who may change it) are right there. Money and Owner-only settings say so.
 */
const asChoice = (d: ConfigDef, v: unknown): string => (d.type === "bool" ? (v === true || v === "on" || v === "true" || v === "yes" ? "on" : "off") : String(v ?? ""));
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Shabbos"];
const CHANNEL_LABEL: Record<string, string> = { website: "Website", phone: "Phone Line", admin: "Staff and Admin" };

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

function ruleLine(r: NonNullable<Layer["rules"]>[number]): string {
  const w = r.when ?? {};
  const parts: string[] = [];
  if (w.channels) parts.push(w.channels.map((c) => CHANNEL_LABEL[c]).join(" or "));
  if (w.categories) parts.push(`categories ${w.categories.join(", ")}`);
  if (w.items) parts.push(`items ${w.items.join(", ")}`);
  if (w.customers) parts.push(`customers ${w.customers.join(", ")}`);
  if (w.orders) parts.push(`orders ${w.orders.join(", ")}`);
  if (w.from || w.to) parts.push(`${w.from ?? "any day"} to ${w.to ?? "any day"}`);
  if (w.days) parts.push(w.days.map((x) => DAYS[x]).join(", "));
  if (w.start && w.end) parts.push(`${w.start} to ${w.end}`);
  if (w.shabbos === "only") parts.push("only on Shabbos and Yom Tov");
  if (w.shabbos === "never") parts.push("never on Shabbos and Yom Tov");
  return `${parts.length ? parts.join("; ") : "Everywhere, always"}: ${typeof r.value === "boolean" ? (r.value ? "On" : "Off") : String(r.value)}`;
}

/** Where, when, custom value and who may change it. */
export function OptionsPanel({ d, layer }: { d: ConfigDef; layer: Layer | undefined }) {
  const money = isMoneyKey(d.key);
  const rules = layer?.rules ?? [];
  const list = choicesOf(d);
  const roles = layer?.editRoles;
  return (
    <details className="mt-2 rounded-lg bg-[#F6F8FB] p-2 text-sm" data-options-panel={d.key} open={rules.length > 0}>
      <summary className="cursor-pointer font-semibold">Extra Options: Where, When, Value and Who ({rules.length ? `${rules.length} rule${rules.length === 1 ? "" : "s"}` : "none, as today"})</summary>
      {money && <p className="mt-1 font-semibold text-[#5C4600]" data-owner-only>Owner only: this setting moves money or payments, so only the Owner may change it or its rules. New rules start off until you add them.</p>}
      <p className="mt-1 text-muted">The setting above stays as it is. A rule gives it another value only where and when you say; the first matching rule wins. No rules = today.</p>
      {rules.length > 0 && (
        <ol className="mt-2 grid gap-1" data-option-rules>
          {rules.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span>{i + 1}. {ruleLine(r)}{r.note ? ` (${r.note})` : ""}</span>
              <form action={removeRuleAction}>
                <input type="hidden" name="key" value={d.key} />
                <input type="hidden" name="index" value={i} />
                <button className="text-[#C83A2F] underline">Remove</button>
              </form>
            </li>
          ))}
        </ol>
      )}
      <form action={addRuleAction} className="mt-2 grid gap-2" data-add-rule={d.key}>
        <input type="hidden" name="key" value={d.key} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Value:</span>
          {list ? (
            <select aria-label="Value for This Rule" name="value" className="input w-auto">{list.map(([c, n]) => <option key={c} value={c}>{n.label}</option>)}</select>
          ) : d.type === "text" || d.type === "list" || d.type === "json" ? (
            <textarea aria-label="Value for This Rule" name="value" rows={2} className="input min-w-[16rem] flex-1" placeholder="The value for this rule" required />
          ) : (
            <input name="value" inputMode="decimal" className="input w-32" placeholder={d.type === "int" || d.type === "number" ? "Amount, minutes, days or percent" : "Value"} required />
          )}
        </div>
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="font-semibold">Where</legend>
          {CHANNELS.map((c) => <label key={c} className="flex items-center gap-1"><input type="checkbox" name="channels" value={c} /> {CHANNEL_LABEL[c]}</label>)}
          <input name="categories" className="input w-36" placeholder="Category numbers" />
          <input name="items" className="input w-32" placeholder="Item numbers" />
          <input name="customers" className="input w-36" placeholder="Customer numbers" />
          <input name="orders" className="input w-32" placeholder="Order numbers" />
        </fieldset>
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="font-semibold">When</legend>
          <label className="flex items-center gap-1">From <input type="date" name="from" className="input w-auto" /></label>
          <label className="flex items-center gap-1">To <input type="date" name="to" className="input w-auto" /></label>
          {DAYS.map((x, i) => <label key={x} className="flex items-center gap-1"><input type="checkbox" name="days" value={i} /> {x}</label>)}
          <label className="flex items-center gap-1">Start <input type="time" name="start" className="input w-auto" /></label>
          <label className="flex items-center gap-1">End <input type="time" name="end" className="input w-auto" /></label>
          <select name="shabbos" className="input w-auto" aria-label="Shabbos and Yom Tov">
            <option value="">Shabbos and Yom Tov: Any Time</option>
            <option value="only">Only on Shabbos and Yom Tov</option>
            <option value="never">Never on Shabbos and Yom Tov</option>
          </select>
        </fieldset>
        <input name="note" className="input" placeholder="Note for yourself (optional)" />
        {d.wording && <label className="flex items-center gap-2"><input type="checkbox" name="approveWords" /> I approve these exact words (without this the rule waits as a draft)</label>}
        <button className="btn-dark w-fit">Add Rule</button>
      </form>
      <form action={setRolesAction} className="mt-3 flex flex-wrap items-center gap-3" data-who={d.key}>
        <input type="hidden" name="key" value={d.key} />
        <span className="font-semibold">Who May Change It:</span>
        <label className="flex items-center gap-1"><input type="radio" name="who" value="today" defaultChecked={!roles} /> As Today (Owner){!roles && <span className="rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]">On Now</span>} <span className="rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy">Default</span></label>
        <label className="flex items-center gap-1"><input type="radio" name="who" value="owner" defaultChecked={roles?.length === 1} /> Owner Only</label>
        {!money && (
          <>
            <label className="flex items-center gap-1"><input type="radio" name="who" value="roles" defaultChecked={Boolean(roles && roles.length > 1)} /> Owner and:</label>
            <label className="flex items-center gap-1"><input type="checkbox" name="roles" value="secretary" defaultChecked={roles?.includes("secretary")} /> Secretary</label>
            <label className="flex items-center gap-1"><input type="checkbox" name="roles" value="delivery" defaultChecked={roles?.includes("delivery")} /> Delivery</label>
          </>
        )}
        <button className="rounded-full border border-line px-3 py-1 font-semibold">Save Who</button>
      </form>
    </details>
  );
}
