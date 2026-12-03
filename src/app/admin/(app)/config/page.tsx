import { trustedMsg } from "@/lib/url-message";
import Link from "next/link";
import { desc, inArray, lte, sql } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { ACCOUNTANT_NOTE } from "@/lib/config-explanations";
import { db, schema } from "@/lib/db";
import { featureSwitches } from "@/lib/feature-switches";
import { unwrap } from "@/lib/config-versions";
import { discardAction, publishAction, resetAction, saveDraftAction, undoAction } from "./actions";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { OK_MESSAGES } from "./messages";
import Segmented from "@/components/Segmented";
import { saveCodeSwitchesAction } from "./code-switch-actions";
import { codeSwitchRows } from "@/lib/code-switch-save";
import { CODE_SWITCHES_ELSEWHERE } from "@/lib/code-switches";
import { choiceNote } from "@/lib/choice-notes";
import { CHANNELS, SCOPABLE, parseScopes } from "@/lib/setting-scope";
import { saveScopesAction } from "./scope-actions";
import { MODE_WORDS } from "@/lib/feature-switches";
import { SwitchConfirm } from "@/components/staff/SwitchConfirm";
import { SENSITIVE_SWITCHES } from "@/lib/switch-guard";

export const metadata = { title: "All settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const show = (v: unknown) => (v === true ? "On" : v === false ? "Off" : String(v ?? "") === "" ? "(blank)" : String(v));

/**
 * All settings (Admin handoff Phase 2, Abraham, Nov 26, 2026), Owner only: every Admin setting in one place with its
 * live value, default, explanation and where it is used. Changes are drafts until published; every change is kept
 * (history and Undo). Structured values link to their own pages. Feature switches show what is still set in code.
 */
export default async function ConfigPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; errs?: string; q?: string; k?: string; v?: string; r?: string }> }) {
  await requireOwner();
  const sp0 = await searchParams;
  // Hark's review L11: a "Not saved" line shows only when our own Save wrote it (signed), never typed text
  const sp = { ...sp0, err: trustedMsg(sp0.err, sp0.errs) ?? undefined };
  const live = (await getSettings()) as Record<string, unknown>;
  const scopes = parseScopes(live.settingScopes);
  // "Shabbes" and "Shabbos" find the same settings (Admin is written "Shabbos", Abraham, Nov 30, 2026, 12:42 AM)
  const spell = (t: string) => t.toLowerCase().replace(/shabbes/g, "shabbos");
  const q = spell((sp.q ?? "").trim());
  const defs = configDefs().filter((d) => !q || spell(`${d.key} ${d.label} ${d.help} ${d.group}`).includes(q));
  // Only the newest 10 versions of each setting (Hark's review L7); the page shows 10 and the history stays complete
  const ranked = db
    .select({ id: schema.configVersions.id, rn: sql<number>`row_number() over (partition by ${schema.configVersions.key} order by ${schema.configVersions.id} desc)`.as("rn") })
    .from(schema.configVersions)
    .where(inArray(schema.configVersions.key, defs.length ? defs.map((d) => d.key) : [""]))
    .as("ranked");
  const newest = defs.length ? (await db.select({ id: ranked.id }).from(ranked).where(lte(ranked.rn, 10))).map((r) => r.id) : [];
  const versions = newest.length ? await db.select().from(schema.configVersions).where(inArray(schema.configVersions.id, newest)).orderBy(desc(schema.configVersions.id)) : [];
  const byKey = new Map<string, typeof versions>();
  for (const v of versions) byKey.set(v.key, [...(byKey.get(v.key) ?? []), v]);
  const groups = [...new Set(defs.map((d) => d.group))].sort();
  return (
    <div className="w-full" data-config-page>
      <h1 className="text-2xl font-black sm:text-3xl">All Settings</h1>
      <p className="mb-4 mt-1 text-muted">Every setting in one place. A change is saved as a draft first; customers see nothing until you publish it. Every change is kept, with who changed it and when, and can be undone.</p>
      {sp.ok && sp.ok in OK_MESSAGES && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status">{OK_MESSAGES[sp.ok as keyof typeof OK_MESSAGES]}</p>}
      {sp.err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{sp.err}</p>}
      <form className="mb-5 flex gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} className="input max-w-md" placeholder="Search settings, for example hold, tax, ring" />
        <button className="btn-dark">Search</button>
      </form>
      {groups.map((g) => (
        <section key={g} className="card mb-5 p-5" data-config-group={g}>
          <h2 className="mb-3 text-xl font-black">{g}</h2>
          <div className="grid gap-4">
            {defs
              .filter((d) => d.group === g)
              .map((d) => {
                const hist = byKey.get(d.key) ?? [];
                const draft = hist.find((v) => v.status === "draft");
                const lastLive = hist.find((v) => v.status === "live");
                // A value that was just rejected stays in the box so it can be fixed (Hark's review L2)
                const rejected = sp.err && sp.k === d.key && sp.v !== undefined ? sp.v : null;
                const current = rejected ?? String((draft ? unwrap(draft.value) : live[d.key]) ?? "");
                return (
                  <div key={d.key} id={d.key} className={`scroll-mt-24 rounded-xl border p-3 ${rejected !== null ? "border-[#C83A2F]" : "border-line"}`} data-config-key={d.key}>
                    {rejected !== null && <p className="mb-2 text-sm font-semibold text-[#C83A2F]" role="alert" data-config-error>{sp.err}</p>}
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-bold">{d.label}</span>
                      <span className="rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]">Live: {show(live[d.key])}</span>
                      {draft && <span className="rounded-full bg-[#FFF8E1] px-2 text-xs font-bold text-[#5C4600]" data-config-draft>Draft: {show(unwrap(draft.value))}</span>}
                      {d.wording && <span className="rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy">Customer words</span>}
                    </div>
                    {d.explain ? (
                      <dl className="mt-1 grid gap-0.5 text-sm" data-config-explain>
                        <div><dt className="inline font-semibold">What It Does: </dt><dd className="inline text-muted">{d.explain.what}</dd></div>
                        <div><dt className="inline font-semibold">Where It Is Used: </dt><dd className="inline text-muted">{d.explain.where}</dd></div>
                        <div><dt className="inline font-semibold">Now: </dt><dd className="inline text-muted">{show(live[d.key])}</dd></div>
                        {d.explain.source && <div><dt className="inline font-semibold">Where the Number Comes From: </dt><dd className="inline text-muted">{d.explain.source}</dd></div>}
                        {d.explain.calculation && <div><dt className="inline font-semibold">How It Is Worked Out: </dt><dd className="inline text-muted">{d.explain.calculation}</dd></div>}
                        {d.explain.example && <div><dt className="inline font-semibold">Example: </dt><dd className="inline text-muted">{d.explain.example}</dd></div>}
                        <div><dt className="inline font-semibold">If You Change It: </dt><dd className="inline text-muted">{d.explain.ifChanged}</dd></div>
                        {d.explain.askAccountant && <div className="font-semibold text-[#5C4600]">{ACCOUNTANT_NOTE}</div>}
                      </dl>
                    ) : (
                      d.help && <p className="text-sm text-muted">{d.help}</p>
                    )}
                    <p className="text-xs text-muted">
                      Default: {show(d.default)}
                      {d.min !== undefined ? ` · lowest ${d.min}` : ""}
                      {d.max !== undefined ? ` · highest ${d.max}` : ""}
                      {d.usedBy.length ? ` · used in ${d.usedBy.length} place${d.usedBy.length === 1 ? "" : "s"}: ${d.usedBy.slice(0, 4).join(", ")}${d.usedBy.length > 4 ? "…" : ""}` : ""}
                    </p>
                    {d.mode === "locked" ? (
                      <p className="mt-2 text-sm font-semibold text-[#5C4600]" data-config-locked>Locked: {d.locked}{d.page ? <> <Link className="text-navy underline" href={d.page}>Open its page</Link></> : null}</p>
                    ) : d.mode === "page" ? (
                      <p className="mt-2 text-sm" data-config-page-link>
                        Changed and checked on its own page: <Link className="text-navy underline" href={d.page!}>open it</Link>. Every change there is kept in the history below.
                      </p>
                    ) : (
                      <form action={saveDraftAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="key" value={d.key} />
                        <input type="hidden" name="type" value={d.type} />
                        {d.type === "bool" ? (
                          <div className="flex flex-wrap items-center gap-2 text-sm" data-config-choices={d.key}>
                            <Segmented name="value" defaultOn={Boolean(draft ? unwrap(draft.value) : live[d.key])} ariaLabel={d.key} />
                            <span className="text-xs text-muted" data-config-choice-notes>
                              On: {choiceNote(d.key, "true", d.label)} Off: {choiceNote(d.key, "false", d.label)} · On now: {live[d.key] === true ? "On" : "Off"} · Default: {d.default === true ? "On" : "Off"}
                            </span>
                          </div>
                        ) : d.type === "choice" ? (
                          // Addenda 2 and 3: every choice shows with its note; the one on now and the default are marked
                          <fieldset className="w-full space-y-1 text-sm" data-config-choices={d.key}>
                            <legend className="sr-only">{d.label}</legend>
                            {d.choices?.map((c) => (
                              <label key={c} className="flex items-start gap-2" data-config-choice={c}>
                                <input type="radio" name="value" value={c} defaultChecked={c === current} className="mt-1" />
                                <span>
                                  <b>{c.replace(/_/g, " ")}</b>
                                  {String(live[d.key]) === c && <span className="ml-1 rounded-full bg-[#E3F4E8] px-2 text-xs font-bold text-[#1E6B3A]">On Now</span>}
                                  {String(d.default) === c && <span className="ml-1 rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy">Default</span>}
                                  <span className="block text-muted">{choiceNote(d.key, c, d.label)}</span>
                                </span>
                              </label>
                            ))}
                          </fieldset>
                        ) : d.type === "list" || d.type === "text" ? (
                          <textarea name="value" rows={3} defaultValue={current} className="input min-w-[18rem] flex-1" />
                        ) : (
                          <input name="value" defaultValue={current} className="input w-auto min-w-[10rem]" inputMode={d.type === "int" || d.type === "number" ? "decimal" : undefined} />
                        )}
                        <input name="reason" required minLength={3} defaultValue={rejected !== null ? (sp.r ?? "") : ""} className="input w-auto min-w-[12rem]" placeholder="Reason (kept in the history)" />
                        <SubmitButton>Save Draft</SubmitButton>
                      </form>
                    )}
                    {draft && d.mode !== "edit" && (
                      // Hark's review item 15: a draft saved here before this setting moved to its own page can never be
                      // published from here; only Discard is offered, with the reason
                      <div className="mt-2 flex flex-wrap items-center gap-2" data-config-stale-draft>
                        <span className="text-sm text-muted">This draft was saved here before the setting moved to its own page, so it cannot be published from here.</span>
                        <form action={discardAction}><input type="hidden" name="key" value={d.key} /><input type="hidden" name="version" value={draft.id} /><button className="rounded-full px-3 py-1 text-sm font-semibold text-[#C83A2F] underline">Discard (Now Changed on Its Own Page)</button></form>
                      </div>
                    )}
                    {draft && d.mode === "edit" && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <form action={publishAction} className="flex items-center gap-2">
                          <input type="hidden" name="key" value={d.key} />
                          <input type="hidden" name="version" value={draft.id} />
                          {d.wording && <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="approveWords" /> I approve these exact words</label>}
                          <SubmitButton pendingLabel="Publishing...">Publish (Make Live)</SubmitButton>
                        </form>
                        <form action={discardAction}><input type="hidden" name="key" value={d.key} /><input type="hidden" name="version" value={draft.id} /><button className="rounded-full px-3 py-1 text-sm font-semibold text-[#C83A2F] underline">Discard Draft</button></form>
                      </div>
                    )}
                    {d.mode === "page" && hist[0] && (
                      // Hark's review item 10: settings changed on their own page are undone there, so its checks still run
                      <p className="mt-1 text-xs" data-config-page-undo>
                        Undo the last change: it was <b>{show(unwrap(hist[0].previous))}</b> before. <Link className="font-semibold text-navy underline" href={d.page!}>Open its page</Link> and set it back to that.
                      </p>
                    )}
                    {/* Abraham, Nov 28, 2026, 11:41 PM: two resets, each asks first; the result is a draft to publish */}
                    {d.mode === "edit" && !draft && (
                      <div className="mt-1 flex flex-wrap gap-3" data-config-resets>
                        {lastLive && (
                          <form action={undoAction}><input type="hidden" name="key" value={d.key} /><ConfirmSubmit message="Undo the last change? The value from before it becomes a draft for you to publish. Press again later to step back further." className="text-xs font-semibold text-navy underline">Undo Last Change</ConfirmSubmit></form>
                        )}
                        {d.key in SETTING_DEFAULTS && show((SETTING_DEFAULTS as Record<string, unknown>)[d.key]) !== show(live[d.key]) && (
                          <form action={resetAction}><input type="hidden" name="key" value={d.key} /><ConfirmSubmit message={`Reset to the original value (${show((SETTING_DEFAULTS as Record<string, unknown>)[d.key])})? It becomes a draft for you to publish.`} className="text-xs font-semibold text-navy underline">Reset to Original</ConfirmSubmit></form>
                        )}
                      </div>
                    )}
                    {hist.length > 0 && (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-muted">History ({hist.length})</summary>
                        <ul className="mt-1 grid gap-1">
                          {hist.slice(0, 10).map((v) => (
                            <li key={v.id} className="flex flex-wrap items-center gap-2">
                              <span>{new Date(v.createdAt).toLocaleString("en-US", { timeZone: "America/New_York" })}: {v.status} · {show(unwrap(v.previous))} → {show(unwrap(v.value))}{v.reason ? ` · ${v.reason}` : ""}</span>
                              {/* Hark's review item 10: put an older version back (as a draft, then publish) */}
                              {d.mode === "edit" && !draft && v.status !== "draft" && JSON.stringify(unwrap(v.value)) !== JSON.stringify(live[d.key]) && (
                                <form action={saveDraftAction} className="inline">
                                  <input type="hidden" name="key" value={d.key} />
                                  <input type="hidden" name="type" value={d.type} />
                                  {d.type === "bool" ? (unwrap(v.value) ? <input type="hidden" name="value" value="on" /> : null) : <input type="hidden" name="value" value={String(unwrap(v.value) ?? "")} />}
                                  <input type="hidden" name="reason" value={`Put back the version from ${new Date(v.createdAt).toLocaleDateString("en-US", { timeZone: "America/New_York" })}`} />
                                  <button className="font-semibold text-navy underline" data-config-restore={v.id}>Use This Version</button>
                                </form>
                              )}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                );
              })}
          </div>
        </section>
      ))}
      <section className="card mb-5 p-5" data-feature-switches>
        <h2 className="mb-1 text-xl font-black">Feature Switches</h2>
        <p className="mb-3 text-sm text-muted">Features that are on, off or preview only. Those that were set in code are switched in the next box.</p>
        <table className="w-full text-sm">
          <thead><tr><th className="th">Feature</th><th className="th">Now</th><th className="th">Switch Here</th><th className="th">Waits For</th></tr></thead>
          <tbody>
            {featureSwitches(live).map((f) => (
              <tr key={f.id} data-switch={f.id}>
                <td className="td font-semibold">{f.label}</td>
                <td className="td">{f.state}</td>
                <td className="td">{f.settingKey ? <Link className="text-navy underline" href={{ pathname: "/admin/config", query: { q: f.settingKey } }}>Switch It</Link> : f.codeSwitchId ? <a className="text-navy underline" href={"\u0023code-switches"}>Switch It Below</a> : <span className="text-muted">Needs Claude to connect</span>}</td>
                <td className="td text-muted">{f.waitsFor}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card mb-5 p-5" id="setting-scopes" data-setting-scopes>
        <h2 className="mb-1 text-xl font-black">Where, When and Who</h2>
        <p className="mb-3 text-sm text-muted">For each switch below, you can limit where its choice works (channels), when (dates, and not on Shabbos or Yom Tov), and who besides you may change it (on My Switches). Left empty, a switch works everywhere and always, exactly as today. Outside its dates, channels or on Shabbos and Yom Tov, a switch works as its default. Owner only.</p>
        <form action={saveScopesAction} className="space-y-3">
          {SCOPABLE.map((x) => {
            const sc = scopes[x.key] ?? {};
            return (
              <fieldset key={x.key} className="rounded-lg border border-line p-3 text-sm" data-scope={x.key}>
                <legend className="px-1 font-semibold">{x.label}</legend>
                <div className="flex flex-wrap items-center gap-3">
                  <label>Start <input type="date" name={`sc_${x.key}_from`} defaultValue={sc.from ?? ""} className="input w-auto" /></label>
                  <label>End <input type="date" name={`sc_${x.key}_to`} defaultValue={sc.to ?? ""} className="input w-auto" /></label>
                  <label><input type="checkbox" name={`sc_${x.key}_rest`} defaultChecked={sc.notOnRest === true} /> Not on Shabbos or Yom Tov</label>
                </div>
                {x.channels.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-3" data-scope-channels>
                    <span className="text-muted">Works on:</span>
                    {CHANNELS.filter((c) => x.channels.includes(c.id)).map((c) => (
                      <label key={c.id}><input type="checkbox" name={`sc_${x.key}_ch_${c.id}`} defaultChecked={!sc.channels?.length || sc.channels.includes(c.id)} /> {c.label}</label>
                    ))}
                  </div>
                )}
                <div className="mt-1 flex flex-wrap gap-3" data-scope-roles>
                  <span className="text-muted">Also may change it:</span>
                  <label><input type="checkbox" name={`sc_${x.key}_role_secretary`} defaultChecked={sc.roles?.includes("secretary")} /> Secretary</label>
                  <label><input type="checkbox" name={`sc_${x.key}_role_delivery`} defaultChecked={sc.roles?.includes("delivery")} /> Delivery</label>
                </div>
              </fieldset>
            );
          })}
          <SubmitButton>Save</SubmitButton>
        </form>
      </section>
      <section className="card mb-5 p-5" id="code-switches" data-code-switches>
        <h2 className="mb-1 text-xl font-black">Switches That Were in the Code</h2>
        <p className="mb-3 text-sm text-muted">Each one keeps today&apos;s value until you change it here. A change works within 15 seconds, with no new build. Turning on one that texts customers, costs money or changes texting consent needs a code and the typed words; turning off never does.</p>
        <form action={saveCodeSwitchesAction} className="space-y-2">
          {codeSwitchRows(live).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2" data-code-switch={r.id}>
              <label htmlFor={`cs_${r.id}`} className="min-w-64 flex-1 font-semibold">{r.label}{r.sensitive ? " (needs a code to turn on)" : ""}</label>
              <select id={`cs_${r.id}`} name={`cs_${r.id}`} defaultValue={r.chosen} className="input w-auto">
                <option value="today">Today&apos;s value ({typeof r.today === "boolean" ? (r.today ? "On" : "Off") : MODE_WORDS[String(r.today)] ?? String(r.today)})</option>
                {r.modes ? r.modes.map((m) => <option key={m} value={m}>{MODE_WORDS[m] ?? m}</option>) : [<option key="on" value="on">On</option>, <option key="off" value="off">Off</option>]}
              </select>
              <span className="text-xs text-muted">Now: {typeof r.now === "boolean" ? (r.now ? "On" : "Off") : MODE_WORDS[String(r.now)] ?? String(r.now)}</span>
            </div>
          ))}
          {Boolean(live.sensitiveSwitchGuard) && <SwitchConfirm sw="codeSwitchOn" label={SENSITIVE_SWITCHES.codeSwitchOn.label} phrase={SENSITIVE_SWITCHES.codeSwitchOn.phrase} />}
          <SubmitButton>Save</SubmitButton>
        </form>
        <ul className="mt-3 list-disc pl-5 text-xs text-muted">
          {CODE_SWITCHES_ELSEWHERE.map((e) => <li key={e.id}>{e.where}</li>)}
        </ul>
      </section>
    </div>
  );
}
