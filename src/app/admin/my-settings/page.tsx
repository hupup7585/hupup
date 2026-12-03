import Link from "next/link";
import { requireStaff, homeFor } from "@/lib/auth";
import { getSettings, rawSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { keysFor } from "@/lib/setting-change-roles";
import { choiceLines, sameChoice, valueHint } from "@/lib/setting-choices";
import { trustedMsg } from "@/lib/url-message";
import { SubmitButton } from "@/components/staff/SubmitButton";
import Segmented from "@/components/Segmented";
import { saveMySettingAction } from "./actions";

export const metadata = { title: "My Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const show = (v: unknown) => (v === true ? "On" : v === false ? "Off" : String(v ?? "") === "" ? "(blank)" : String(v));

/** The settings the Owner let this person change (deep check addendum (6)); nothing by default. */
export default async function MySettingsPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string; err?: string; errs?: string }> }) {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const sp = await searchParams;
  const ok = trustedMsg(sp.m, sp.ms);
  const err = trustedMsg(sp.err, sp.errs);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const keys = await keysFor(staff, st);
  const defs = keys === "all" ? [] : [...keys].map((k) => configDef(k)).filter((d): d is NonNullable<typeof d> => Boolean(d));
  const cards = await Promise.all(
    defs.map(async (d) => {
      const saved = await rawSetting(d.key);
      const lines = choiceLines(d);
      return (
        <form key={d.key} action={saveMySettingAction} className="card grid gap-2 p-4" data-my-setting={d.key}>
          <div className="font-bold">{d.label}</div>
          {d.explain && <p className="text-sm text-muted">{d.explain.what}</p>}
          <p className="text-sm">Now: <b>{show(saved)}</b> · Default: <b>{show(d.default)}</b></p>
          {lines.length > 0 ? (
            <ul className="grid gap-1 text-sm">{lines.map((c) => <li key={c.value} data-my-choice={c.value}><b>{c.label}</b>{sameChoice(saved, c.value) ? " (On Now)" : ""}{sameChoice(d.default, c.value) ? " (Default)" : ""}: {c.note}</li>)}</ul>
          ) : (
            <p className="text-sm text-muted">{valueHint(d)}</p>
          )}
          <input type="hidden" name="key" value={d.key} />
          <input type="hidden" name="valueType" value={d.type} />
          {d.type === "bool" ? (
            <Segmented name="value" defaultOn={saved === true} ariaLabel={d.key} />
          ) : d.type === "choice" ? (
            <select aria-label="Value" name="value" defaultValue={String(saved ?? "")} className="input w-auto">{lines.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
          ) : (
            <input name="value" defaultValue={String(saved ?? "")} className="input" />
          )}
          <input name="reason" className="input" placeholder="Reason (kept in the history)" />
          <div><SubmitButton>Save</SubmitButton></div>
        </form>
      );
    }),
  );
  return (
    <div className="mx-auto w-full max-w-3xl p-4" data-my-settings>
      <p className="text-sm"><Link className="text-navy underline" href={homeFor(staff.role)}>Back</Link></p>
      <h1 className="text-2xl font-black sm:text-3xl">My Settings</h1>
      {ok && <p className="my-3 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status">{ok}</p>}
      {err && <p className="my-3 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{err}</p>}
      {keys === "all" ? (
        <p className="mt-2">You are the Owner: every setting is on <Link className="text-navy underline" href="/admin/config">All Settings</Link>.</p>
      ) : !defs.length ? (
        <p className="mt-2 text-muted" data-my-settings-none>The Owner has not given you any settings to change.</p>
      ) : (
        <div className="mt-3 grid gap-4">{cards}</div>
      )}
    </div>
  );
}
