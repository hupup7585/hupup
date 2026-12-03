import { trustedMsg } from "@/lib/url-message";
import { choiceInfo } from "@/lib/choice-info";
import Link from "next/link";
import { desc, inArray, lte, sql } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { getBaseSettings as getSettings } from "@/lib/settings"; // the saved values, without option rules
import { configDefs } from "@/lib/config-registry";
import { ACCOUNTANT_NOTE } from "@/lib/config-explanations";
import { db, schema } from "@/lib/db";
import { featureRows } from "@/lib/feature-switches";
import { unwrap } from "@/lib/config-versions";
import { wordDiff } from "@/lib/word-diff";
import { discardAction, publishAction, resetAction, saveDraftAction, undoAction } from "./actions";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { OK_MESSAGES } from "./messages";
import Segmented from "@/components/Segmented";
import { ChoiceList, OptionsLink } from "./SettingOptions";
import { copyWebsiteRulesAction } from "./options-actions";
import { layerAllowed, parseLayers } from "@/lib/option-layers";
import { SMS_TERMS_CONFIRM, SMS_TERMS_KEYS } from "@/lib/sms-terms-lock";
import { PAGE_TEMPLATES, withTemplatePage, type PageTemplate } from "@/lib/page-templates";

export const metadata = { title: "All settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const show = (v: unknown) => (v === true ? "On" : v === false ? "Off" : String(v ?? "") === "" ? "(blank)" : String(v));

/**
 * All settings (Admin handoff Phase 2, Abraham, Nov 26, 2026), Owner only: every Admin setting in one place with its
 * live value, default, explanation and where it is used. Changes are drafts until published; every change is kept
 * (history and Undo). Structured values link to their own pages. Feature switches show what is still set in code.
 */
export default async function ConfigPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; errs?: string; q?: string; k?: string; v?: string; r?: string }> }) {
  const me = await requireOwner("/admin/config");
  const sp0 = await searchParams;
  // Hark's review L11: a "Not saved" line shows only when our own Save wrote it (signed), never typed text
  const sp = { ...sp0, err: trustedMsg(sp0.err, sp0.errs) ?? undefined };
  const live = (await getSettings()) as Record<string, unknown>;
  // the website's own extra-option rules not yet copied onto the one Options screen (Dec 3, 2026)
  const { uncopiedLayers } = await import("@/lib/option-layers-convert");
  const { parseOptionRules } = await import("@/lib/setting-options");
  const toCopy = Object.values(uncopiedLayers(parseLayers(live.optionLayers), new Set(parseOptionRules(live.optionRules).map((r) => r.id)))).reduce((n, l) => n + (l.rules?.length ?? 0), 0);
  const smsTermsConfirm = (await import("@/lib/sms-terms-lock")).smsTermsLock(live) === "confirm"; // WB-50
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
  // decided item A6 (Nov 26-29, 2026): short, simple explanations (the decision); the alternative, a detailed view
  // (configDetailedView, Off), also shows each setting's own name and the screens and files that read it
  const detailed = live.configDetailedView === true;
  const compareOn = live.configCompareOn === true; // decided item A2 (Off): Compare with Now in each history
  const usage = detailed ? (await import("@/lib/config-usage.generated")).CONFIG_USAGE : {};
  return (
    <div className="w-full" data-config-page>
      <h1 className="text-2xl font-black sm:text-3xl">All Settings</h1>
      {/* decided item A3: the Secretary's read-only view (the Owner's switch); every button here is refused for them */}
      {me.role !== "owner" && <p className="mt-2 rounded-xl bg-[#FFF8E1] p-3 text-sm font-semibold text-[#5C4600]" data-config-view-only>View only: you can look at every setting here, but only the Owner can change them.</p>}
      <p className="mb-4 mt-1 text-muted">Every setting in one place. A change is saved as a draft first; customers see nothing until you publish it. Every change is kept, with who changed it and when, and can be undone.</p>
      {toCopy > 0 && (
        <form action={copyWebsiteRulesAction} className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-[#FFF6D6] p-3" data-copy-website-rules>
          <span className="font-semibold">{toCopy} website rule{toCopy === 1 ? "" : "s"} from the old Extra Options box still to move to the Options screen. They keep working until then; nothing is deleted.</span>
          <button className="btn-dark">Copy to the Options Screen</button>
        </form>
      )}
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
                        {detailed && (
                          <>
                            <div data-config-detail-name><dt className="inline font-semibold">Setting Name: </dt><dd className="inline text-muted">{d.key}</dd></div>
                            <div data-config-detail-used><dt className="inline font-semibold">Read By: </dt><dd className="inline text-muted">{(usage[d.key] ?? []).length ? (usage[d.key] ?? []).join(", ") : "Not read by any screen yet"}</dd></div>
                          </>
                        )}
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
                    {d.type === "bool" || d.mode !== "edit" ? <ChoiceList d={d} live={live[d.key]} /> : null /* edit choices: the fieldset below */}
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
                          <div className="flex flex-wrap items-center gap-2 text-sm" data-config-bool={d.key}>
                            <Segmented name="value" defaultOn={Boolean(draft ? unwrap(draft.value) : live[d.key])} ariaLabel={d.key} />
                            {/* Addendum 2: both choices shown, the one on now and the default marked */}
                            <span className="rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]" data-choice-now>On Now: {live[d.key] === true || live[d.key] === "true" ? "On" : "Off"}</span>
                            <span className="rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy" data-choice-default>Default: {d.default === true || d.default === "true" ? "On" : "Off"}</span>
                          </div>
                        ) : d.type === "choice" ? (
                          // Addendum 2 (Abraham, Dec 2, 2026): every choice shown with its label and note; on now and default marked
                          <fieldset className="grid w-full gap-1" data-config-choices={d.key} data-choice-list={d.key}>
                            <legend className="sr-only">{d.label}</legend>
                            {d.choices?.map((c) => {
                              const info = choiceInfo(d.key, c);
                              return (
                                <label key={c} className="flex flex-wrap items-baseline gap-2 rounded-lg border border-line px-2 py-1 text-sm" data-config-choice={c} data-choice={c}>
                                  <input type="radio" name="value" value={c} defaultChecked={current === c} />
                                  <span className="font-semibold">{info.label}</span>
                                  {String(live[d.key] ?? "") === c && <span className="rounded-full bg-mint/20 px-2 text-xs font-bold text-[#13895C]" data-choice-now>On Now</span>}
                                  {String(d.default ?? "") === c && <span className="rounded-full bg-[#E8F0FB] px-2 text-xs font-bold text-navy" data-choice-default>Default</span>}
                                  {info.note && <span className="w-full pl-6 text-muted">{info.note}</span>}
                                </label>
                              );
                            })}
                          </fieldset>
                        ) : d.type === "list" || d.type === "text" ? (
                          <textarea aria-label="Value" name="value" rows={3} defaultValue={current} className="input min-w-[18rem] flex-1" />
                        ) : (
                          <input name="value" defaultValue={current} className="input w-auto min-w-[10rem]" inputMode={d.type === "int" || d.type === "number" ? "decimal" : undefined} />
                        )}
                        <input name="reason" required minLength={3} defaultValue={rejected !== null ? (sp.r ?? "") : ""} className="input w-auto min-w-[12rem]" placeholder="Reason (kept in the history)" />
                        <SubmitButton>Save Draft</SubmitButton>
                      </form>
                    )}
                    {d.key === "sitePages" && d.mode === "edit" && (
                      // New plan P1-18: start a new page from a template (saved as a draft, page off, out of the menu)
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-page-templates>
                        <span className="font-semibold">Start a New Page From a Template:</span>
                        {(Object.keys(PAGE_TEMPLATES) as PageTemplate[]).map((t) => {
                          const next = withTemplatePage(current, t);
                          return next === null ? null : (
                            <form key={t} action={saveDraftAction} className="inline">
                              <input type="hidden" name="key" value="sitePages" />
                              <input type="hidden" name="type" value={d.type} />
                              <input type="hidden" name="value" value={next} />
                              <input type="hidden" name="reason" value={`New page from the ${PAGE_TEMPLATES[t].label} template`} />
                              <button className="rounded-full border border-line px-3 py-1 font-semibold" data-page-template={t}>{PAGE_TEMPLATES[t].label}</button>
                            </form>
                          );
                        })}
                        <span className="text-muted">Saved as a draft; the new page is off until you write its words and turn it on.</span>
                      </div>
                    )}
                    {layerAllowed(d.key, d) && <OptionsLink d={d} />}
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
                          {smsTermsConfirm && (SMS_TERMS_KEYS as readonly string[]).includes(d.key) && (
                            <label className="flex items-center gap-1 text-sm" data-sms-terms-confirm>
                              Type &ldquo;{SMS_TERMS_CONFIRM}&rdquo;: <input name="confirmPhrase" autoComplete="off" className="rounded border border-line px-2 py-1" />
                            </label>
                          )}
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
                              {compareOn && d.type !== "bool" && JSON.stringify(unwrap(v.value)) !== JSON.stringify(live[d.key]) && (
                                <details className="w-full" data-config-compare={v.id}>
                                  <summary className="cursor-pointer font-semibold text-navy">Compare with Now</summary>
                                  <p className="mt-1 whitespace-pre-wrap rounded-lg bg-bg p-2">
                                    {wordDiff(show(unwrap(v.value)), show(live[d.key])).map((p, i) =>
                                      p.kind === "same" ? <span key={i}>{p.text}</span> : p.kind === "removed" ? <del key={i} className="bg-[#FDE2E0] text-[#8A1C14]">{p.text}</del> : <ins key={i} className="bg-[#DDF5E8] text-[#0B5C3A] no-underline">{p.text}</ins>,
                                    )}
                                  </p>
                                  <p className="text-muted">Red: only in this version. Green: only in the live value now.</p>
                                </details>
                              )}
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
        <p className="mb-3 text-sm text-muted">Features that are on, off or preview only. Those set in code show &ldquo;Needs Claude to connect&rdquo; until they can be switched here.</p>
        <table className="w-full text-sm">
          <thead><tr><th className="th">Feature</th><th className="th">Now</th><th className="th">Stage</th><th className="th">Switch Here</th><th className="th">Waits For</th><th className="th">Depends On</th><th className="th">Cost</th><th className="th">Approved</th></tr></thead>
          <tbody>
            {featureRows(live as unknown as Record<string, unknown>).map((f) => (
              <tr key={f.id} data-switch={f.id}>
                <td className="td font-semibold">{f.label}</td>
                <td className="td">{f.state}</td>
                <td className="td" data-stage>{f.stage}</td>
                <td className="td">{f.settingKey ? <Link className="text-navy underline" href={{ pathname: "/admin/config", query: { q: f.settingKey } }}>Switch It</Link> : <span className="text-muted">Needs Claude to connect</span>}</td>
                <td className="td text-muted">{f.waitsFor}</td>
                <td className="td text-muted">{f.dependsOn.join(", ")}</td>
                <td className="td" data-cost>{f.cost}</td>
                <td className="td text-muted" data-approved>{f.approvedOn}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
