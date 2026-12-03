import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { SCOPABLE, mayChange } from "@/lib/setting-scope";
import { configDef } from "@/lib/config-registry";
import { choiceNote } from "@/lib/choice-notes";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { saveMySwitchAction } from "./actions";

/** Deep check addendum (6): the switches the Owner lets this role change (All Settings > Where, When and Who). */
export default async function MySwitchesPage() {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const mine = SCOPABLE.filter((x) => mayChange(s, x.key, staff.role)).map((x) => ({ x, d: configDef(x.key)! })).filter((r) => r.d && !r.d.wording);
  return (
    <div className="w-full" data-my-switches>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">My Switches</h1>
      <p className="mb-5 text-muted">The switches the Owner lets you change. Every change is kept in the settings history with your name.</p>
      {mine.length === 0 ? (
        <p className="card p-5 text-sm text-muted">The Owner has not opened any switch to you.</p>
      ) : (
        mine.map(({ x, d }) => (
          <form key={x.key} action={saveMySwitchAction} className="card mb-3 space-y-1 p-5 text-sm" data-my-switch={x.key}>
            <input type="hidden" name="key" value={x.key} />
            <h2 className="font-bold">{x.label}</h2>
            {(d.type === "bool" ? ["true", "false"] : d.type === "choice" ? (d.choices ?? []) : null)?.map((c) => (
              <label key={c} className="flex items-start gap-2">
                <input type="radio" name="value" value={c} defaultChecked={String(s[x.key]) === c} className="mt-1" />
                <span>
                  <b>{c === "true" ? "On" : c === "false" ? "Off" : c.replace(/_/g, " ")}</b>
                  {String(s[x.key]) === c && <span className="ml-1 rounded-full bg-[#E3F4E8] px-2 text-xs font-bold text-[#1E6B3A]">On Now</span>}
                  {String(d.default) === c && <span className="ml-1 rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy">Default</span>}
                  <span className="block text-muted">{choiceNote(x.key, c, d.label)}</span>
                </span>
              </label>
            )) ?? <input name="value" defaultValue={String(s[x.key] ?? "")} className="input w-auto" aria-label={x.label} />}
            <SubmitButton>Save</SubmitButton>
          </form>
        ))
      )}
    </div>
  );
}
