import Link from "next/link";
import { asc } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { rawSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { db, schema } from "@/lib/db";
import { trustedMsg } from "@/lib/url-message";
import { CHANNELS, CHANNEL_LABEL, SHABBOS_CHOICES, SHABBOS_LABEL, parseOptionRules, type OptionRule } from "@/lib/setting-options";
import { eligibleDefs, ruleEligible, whyNoRules } from "@/lib/setting-options-check";
import { delegable, parseChangeRoles } from "@/lib/setting-change-roles";
import { choiceLines, isMoneySetting, sameChoice, valueHint } from "@/lib/setting-choices";
import { listRoles } from "@/lib/staff-perms";
import { orderNumber } from "@/lib/order-number";
import { SubmitButton } from "@/components/staff/SubmitButton";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { addRuleAction, deleteRuleAction, moveRuleAction, saveValueAction, saveWhoAction, toggleRuleAction } from "./actions";

export const metadata = { title: "Setting Options | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const show = (v: unknown) => (v === true ? "On" : v === false ? "Off" : String(v ?? "") === "" ? "(blank)" : String(v));
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Shabbos"];

/**
 * One setting's options screen (deep check addenda 1-3, Abraham, Dec 2, 2026, 10:45-10:50 PM ET), Owner only. Shows
 * every choice with a plain label and a one-line note, which one is on now and which is the default, the value field,
 * the rules for where and when another value applies (channel, category, item, customer, order, dates, weekdays,
 * Shabbos and Yom Tov), and who may change it. Nothing changes until the Owner saves something here.
 */
export default async function SettingOptionsPage({ searchParams }: { searchParams: Promise<{ key?: string; m?: string; ms?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/config/options");
  const sp = await searchParams;
  const ok = trustedMsg(sp.m, sp.ms);
  const err = trustedMsg(sp.err, sp.errs);
  const def = sp.key ? configDef(sp.key) : null;
  if (!def) {
    const list = eligibleDefs();
    return (
      <div className="w-full" data-setting-options>
        <h1 className="text-2xl font-black sm:text-3xl">Setting Options</h1>
        <p className="mb-4 mt-1 text-muted">Choose a setting to see all its choices, set where and when another value applies, and who may change it. Each setting on All Settings also has an Options link.</p>
        <form className="flex flex-wrap gap-2">
          <select aria-label="Setting" name="key" className="input w-auto max-w-full">{list.map((d) => <option key={d.key} value={d.key}>{d.group}: {d.label}</option>)}</select>
          <button className="btn-dark">Open</button>
        </form>
      </div>
    );
  }
  const saved = def.key in SETTING_DEFAULTS ? await rawSetting(def.key) : def.default;
  const lines = choiceLines(def);
  const rulesAll = parseOptionRules(await rawSetting("optionRules"));
  const rules = rulesAll.filter((r) => r.key === def.key);
  const canRule = ruleEligible(def);
  const canHand = delegable(def);
  const who = parseChangeRoles(await rawSetting("settingChangeRoles"))[def.key] ?? [];
  const roles = canHand ? await listRoles().catch(() => []) : [];
  const cats = canRule ? await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.name)) : [];
  const prods = canRule ? await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).orderBy(asc(schema.products.name)) : [];
  const money = isMoneySetting(def);
  const describe = (r: OptionRule) => {
    const parts: string[] = [];
    parts.push(r.channels ? `on ${r.channels.map((c) => CHANNEL_LABEL[c]).join(", ")}` : "on every channel");
    if (r.categoryIds) parts.push(`categories: ${r.categoryIds.map((id) => cats.find((c) => c.id === id)?.name ?? `number ${id}`).join(", ")}`);
    if (r.productIds) parts.push(`items: ${r.productIds.map((id) => prods.find((p) => p.id === id)?.name ?? `number ${id}`).join(", ")}`);
    if (r.customerIds) parts.push(`customers: ${r.customerIds.join(", ")}`);
    if (r.orderIds) parts.push(`orders: ${r.orderIds.map(orderNumber).join(", ")}`);
    parts.push(r.from || r.to ? `from ${r.from ?? "now"} to ${r.to ?? "no end"}` : "always");
    if (r.weekdays) parts.push(`on ${r.weekdays.map((d) => DAYS[d]).join(", ")}`);
    if (r.shabbos && r.shabbos !== "any") parts.push(SHABBOS_LABEL[r.shabbos].toLowerCase());
    return parts.join(" · ");
  };
  const valueField = (name: string, current: unknown) =>
    def.type === "bool" ? (
      <Segmented name={name} defaultOn={current === true} ariaLabel={`${def.key} value`} />
    ) : def.type === "choice" ? (
      <select aria-label="Value" name={name} defaultValue={String(current ?? "")} className="input w-auto">{lines.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
    ) : def.type === "list" || def.type === "text" ? (
      <textarea aria-label="Value" name={name} rows={2} defaultValue={String(current ?? "")} className="input min-w-[16rem] flex-1" />
    ) : (
      <input name={name} defaultValue={String(current ?? "")} className="input w-auto min-w-[8rem]" inputMode={def.type === "int" || def.type === "number" ? "decimal" : undefined} />
    );
  return (
    <div className="w-full" data-setting-options={def.key}>
      <p className="text-sm"><Link className="text-navy underline" href={{ pathname: "/admin/config", query: { q: def.key } }}>Back to All Settings</Link></p>
      <h1 className="text-2xl font-black sm:text-3xl">{def.label}</h1>
      <p className="mt-1 text-muted">{def.group}{def.explain ? ` · ${def.explain.what}` : ""}</p>
      {ok && <p className="my-3 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status">{ok}</p>}
      {err && <p className="my-3 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{err}</p>}
      {money && <p className="my-3 rounded-xl bg-[#FFF8E1] p-3 text-sm font-semibold text-[#5C4600]" data-owner-only-note>Owner only: this setting moves money or prices. Only the Owner can change it or make rules for it, and new options start Off.</p>}

      <section className="card my-4 p-5" data-option-choices>
        <h2 className="mb-2 text-xl font-black">Choices</h2>
        <p className="mb-2 text-sm">Now: <b data-option-now>{show(saved)}</b> · Default: <b data-option-default>{show(def.default)}</b></p>
        {lines.length ? (
          <ul className="grid gap-2">
            {lines.map((c) => (
              <li key={c.value} className="rounded-lg border border-line p-2" data-option-choice={c.value}>
                <span className="font-bold">{c.label}</span>
                {sameChoice(saved, c.value) && <span className="ml-2 rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]" data-option-on-now>On Now</span>}
                {sameChoice(def.default, c.value) && <span className="ml-2 rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy" data-option-is-default>Default</span>}
                <div className="text-sm text-muted">{c.note}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted" data-option-value-hint>{valueHint(def)}{def.min !== undefined ? ` Lowest ${def.min}.` : ""}{def.max !== undefined ? ` Highest ${def.max}.` : ""}</p>
        )}
        {def.mode === "edit" && !def.wording ? (
          <form action={saveValueAction} className="mt-3 flex flex-wrap items-end gap-2" data-option-set-value>
            <input type="hidden" name="key" value={def.key} />
            <input type="hidden" name="valueType" value={def.type} />
            {valueField("value", saved)}
            <input name="reason" className="input w-auto min-w-[12rem]" placeholder="Reason (kept in the history)" />
            <SubmitButton>Save</SubmitButton>
          </form>
        ) : (
          <p className="mt-3 text-sm" data-option-elsewhere>
            {def.wording ? "Customer words: change them on All Settings, where you approve the exact words." : def.page ? <>Changed on its own page: <Link className="text-navy underline" href={def.page}>open it</Link>.</> : def.locked ?? ""}
          </p>
        )}
      </section>

      <section className="card my-4 p-5" data-option-rules>
        <h2 className="mb-1 text-xl font-black">Where and When</h2>
        {!canRule ? (
          <p className="text-sm text-muted" data-option-no-rules>{whyNoRules(def)}</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">Everywhere and always, the value above is used. A rule gives another value only where and while it applies (a channel, category, item, customer or order; dates, weekdays; Shabbos and Yom Tov). When two rules apply, the lower one wins. Nothing here is used until you add a rule and switch it on.</p>
            {rules.length ? (
              <ul className="mb-4 grid gap-2">
                {rules.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2 text-sm" data-option-rule={r.id}>
                    <span className={`rounded-full px-2 text-xs font-bold ${r.on ? "bg-mint/20 text-[#13895C]" : "bg-[#F1F1F1] text-muted"}`}>{r.on ? "On" : "Off"}</span>
                    <span><b>{show(r.value)}</b> {describe(r)}{r.note ? ` · ${r.note}` : ""}</span>
                    <form action={toggleRuleAction}><input type="hidden" name="key" value={def.key} /><input type="hidden" name="id" value={r.id} /><button className="text-xs font-semibold text-navy underline">{r.on ? "Switch Off" : "Switch On"}</button></form>
                    <form action={moveRuleAction}><input type="hidden" name="key" value={def.key} /><input type="hidden" name="id" value={r.id} /><input type="hidden" name="dir" value="up" /><button className="text-xs font-semibold text-navy underline">Move Up</button></form>
                    <form action={moveRuleAction}><input type="hidden" name="key" value={def.key} /><input type="hidden" name="id" value={r.id} /><input type="hidden" name="dir" value="down" /><button className="text-xs font-semibold text-navy underline">Move Down</button></form>
                    <form action={deleteRuleAction}><input type="hidden" name="key" value={def.key} /><input type="hidden" name="id" value={r.id} /><ConfirmSubmit message="Remove this rule?" className="text-xs font-semibold text-[#C83A2F] underline">Remove</ConfirmSubmit></form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm font-semibold" data-option-no-rule-yet>No rules: the value above is used everywhere, always.</p>
            )}
            <form action={addRuleAction} className="grid gap-3 rounded-xl border border-line p-3 text-sm" data-option-add-rule>
              <h3 className="font-black">Add a Rule</h3>
              <input type="hidden" name="key" value={def.key} />
              <input type="hidden" name="valueType" value={def.type} />
              <label className="grid gap-1"><span className="font-semibold">Value While the Rule Applies</span>{valueField("value", def.type === "bool" ? !(saved === true) : saved)}</label>
              <fieldset className="flex flex-wrap gap-3"><legend className="font-semibold">Channels (none ticked = every channel)</legend>{CHANNELS.map((c) => <label key={c} className="flex items-center gap-1"><input type="checkbox" name="channels" value={c} /> {CHANNEL_LABEL[c]}</label>)}</fieldset>
              <label className="grid gap-1"><span className="font-semibold">Categories (none chosen = every category)</span><select name="categoryIds" multiple className="input h-24">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="grid gap-1"><span className="font-semibold">Items (none chosen = every item)</span><select name="productIds" multiple className="input h-24">{prods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label className="grid gap-1"><span className="font-semibold">Customer Numbers (empty = every customer)</span><input name="customers" className="input" placeholder="For example 12, 40" /></label>
              <label className="grid gap-1"><span className="font-semibold">Order Numbers (empty = every order)</span><input name="orders" className="input" placeholder="For example 11001, 11005" /></label>
              <div className="flex flex-wrap gap-3">
                <label className="grid gap-1"><span className="font-semibold">Start (New York Time, Empty = Now)</span><input name="from" type="datetime-local" className="input w-auto" /></label>
                <label className="grid gap-1"><span className="font-semibold">End (Empty = No End)</span><input name="to" type="datetime-local" className="input w-auto" /></label>
              </div>
              <fieldset className="flex flex-wrap gap-3"><legend className="font-semibold">Days of the Week (none ticked = every day)</legend>{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1"><input type="checkbox" name="weekdays" value={i} /> {d}</label>)}</fieldset>
              <label className="grid gap-1"><span className="font-semibold">Shabbos and Yom Tov</span><select name="shabbos" defaultValue="any" className="input w-auto">{SHABBOS_CHOICES.map((c) => <option key={c} value={c}>{SHABBOS_LABEL[c]}</option>)}</select></label>
              <label className="grid gap-1"><span className="font-semibold">Note (Staff Only)</span><input name="note" className="input" maxLength={200} /></label>
              <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="ruleOn" defaultChecked={!money} /> Rule On{money ? " (starts Off for money settings)" : ""}</label>
              <div><SubmitButton>Add Rule</SubmitButton></div>
            </form>
          </>
        )}
      </section>

      <section className="card my-4 p-5" data-option-who>
        <h2 className="mb-1 text-xl font-black">Who May Change It</h2>
        {!canHand ? (
          <p className="text-sm text-muted" data-option-owner-only>Owner only. {money ? "Money settings stay the Owner's alone." : def.wording ? "Customer and phone words stay the Owner's to approve." : "This setting cannot be handed to anyone else."}</p>
        ) : (
          <form action={saveWhoAction} className="grid gap-2 text-sm">
            <p className="text-muted">Default: the Owner only. A person allowed here changes it on My Settings; it goes live when you publish it, or at once if they have the Approve Settings tick.</p>
            <input type="hidden" name="key" value={def.key} />
            <label className="flex items-center gap-2"><input type="checkbox" name="who" value="secretary" defaultChecked={who.includes("secretary")} /> Secretary</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="who" value="delivery" defaultChecked={who.includes("delivery")} /> Delivery</label>
            {roles.filter((r) => !r.preset).map((r) => (
              <label key={r.id} className="flex items-center gap-2"><input type="checkbox" name="who" value={`role:${r.id}`} defaultChecked={who.includes(`role:${r.id}`)} /> {r.name}</label>
            ))}
            <div><SubmitButton>Save Who May Change It</SubmitButton></div>
          </form>
        )}
      </section>
    </div>
  );
}
