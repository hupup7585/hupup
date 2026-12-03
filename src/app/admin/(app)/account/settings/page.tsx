import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { configDef } from "@/lib/config-registry";
import { getBaseSettings } from "@/lib/settings";
import { mayChange, parseLayers } from "@/lib/option-layers";
import { trustedMsg } from "@/lib/url-message";
import { ChoiceList } from "../../config/SettingOptions";
import { staffChangeAction } from "../../config/options-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings I May Change | Hup Up Attractions" };

/**
 * DEEP CHECK addendum (who may change it): the settings the Owner gave a role. Each shows every choice, marked; a change
 * goes into the history with who made it. Customer words still wait for the Owner's approval.
 */
export default async function MySettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; errs?: string }> }) {
  const me = await requireStaff(["owner", "secretary", "delivery"]);
  const sp = await searchParams;
  const err = trustedMsg(sp.err, sp.errs);
  const live = (await getBaseSettings()) as Record<string, unknown>;
  const layers = parseLayers(live.optionLayers);
  const keys = me.role === "owner" ? [] : Object.keys(layers).filter((k) => mayChange(k, me.role, layers));
  const defs = keys.map((k) => configDef(k)).filter((d) => d && d.mode === "edit") as NonNullable<ReturnType<typeof configDef>>[];
  return (
    <div className="w-full" data-my-settings>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Settings I May Change</h1>
      {me.role === "owner" ? (
        <p className="text-muted">You may change every setting on <Link className="text-navy underline" href="/admin/config">All Settings</Link>, and choose there who else may change each one.</p>
      ) : (
        <p className="mb-4 text-muted">The Owner gave you these settings. Every change is kept with your name.</p>
      )}
      {sp.ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status">Saved.</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{err}</p>}
      {me.role !== "owner" && !defs.length && <p className="text-muted">None yet.</p>}
      {defs.map((d) => (
        <form key={d.key} id={d.key} action={staffChangeAction} className="card mb-4 grid gap-2 p-4" data-my-setting={d.key}>
          <input type="hidden" name="key" value={d.key} />
          <span className="font-bold">{d.label}</span>
          {d.explain && <p className="text-sm text-muted">{d.explain.what}</p>}
          {d.type === "bool" || d.type === "choice" ? (
            <ChoiceList d={d} live={live[d.key]} name="value" />
          ) : d.type === "text" || d.type === "list" ? (
            <textarea name="value" rows={3} defaultValue={String(live[d.key] ?? "")} className="input" />
          ) : (
            <input name="value" defaultValue={String(live[d.key] ?? "")} className="input w-40" />
          )}
          {d.wording && <p className="text-sm font-semibold text-[#5C4600]">Customer words: your change waits as a draft until the Owner approves the exact words.</p>}
          <input name="reason" required minLength={3} className="input" placeholder="Reason (kept in the history)" />
          <button className="btn-dark w-fit">Save</button>
        </form>
      ))}
    </div>
  );
}
