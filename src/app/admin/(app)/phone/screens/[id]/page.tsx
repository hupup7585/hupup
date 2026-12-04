import { liveHallSlots } from "@/lib/ivr/hall-slots";
import { NO_KEY_MOVES_ON } from "@/lib/ivr/no-key";
import { SCREEN_SETTINGS_LINKS } from "@/lib/screen-settings-links";
import { UNREACHED_SCREENS } from "@/lib/ivr/unreached.generated";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { allSlots } from "@/lib/recording-slots";
import { customSlots } from "@/lib/custom-slots";
import { catalogItems } from "@/lib/slot-status";
import { MENU_COMBOS, PROMPTS, loadPromptOverrides, promptArea, wholeCurrent } from "@/lib/ivr/prompts";
import { RING_KEYS, RING_KEY_LABELS } from "@/lib/ivr/routing";
import { LINE_PAUSES, LINE_WHENS, PAUSE_LABEL, WHEN_LABEL, KEY_ACTIONS, PROTECTED_REASON, applyLayout, defaultLayout, isProtectedScreen, protectedKeys, layoutIdFor, parseEditor, type KeyDef, type Line } from "@/lib/ivr/menu-editor";
import { ALSO_KEY_STEPS, GO_TO_SCREENS, SCREENS, screenArea, screenLabel } from "@/lib/ivr/screens";
import { SCREEN_EXPLANATIONS } from "@/lib/ivr/screen-explanations";
import { changedSteps, previewScreen } from "@/lib/ivr/screen-preview";
import { draftChanges, editingEditor } from "@/lib/screen-drafts";
import { screenHasDraft } from "@/lib/ivr/screen-order";
import { SCREEN_GRAPH } from "@/lib/ivr/screen-graph.generated";
import DraftBanner from "../DraftBanner";
import { addLineAction, moveLineAction, removeKeyAction, removeLineAction, setKeyAction, toggleLineAction, undoScreenChangeAction, setLinePauseAction, setLineWhenAction, setOwnScreenAction, setScreenTimingAction } from "../actions";
import Segmented from "@/components/Segmented";
import { SubmitButton } from "@/components/staff/SubmitButton";
// Deep check Nov 30 15:00 C21: written Shabbos on Admin screens (the spoken words stay as recorded)
import { writtenShabbos } from "@/lib/written-shabbos";
import { promptRecordingLink } from "@/lib/signed-link";
import { textChangedSinceRecording } from "@/lib/ivr/screen-order";

export const dynamic = "force-dynamic";

type Info = { name: string; text: string };

/** One screen (Abraham, Nov 26, 2026): its lines in play order, its combined recording, and its keys. */
export default async function ScreenPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  await requireOwner("/admin/phone/screens/x");
  const { id: raw } = await params;
  const id = decodeURIComponent(raw);
  // New plan 9C item 19: the Owner's own screens ("own:<id>") open here too, with their lines and keys
  const ownId = id.startsWith("own:") ? id.slice(4) : null;
  const ownScreen = ownId ? (await editingEditor()).own?.[ownId] ?? null : null;
  const s = SCREENS[id] ?? (ownScreen ? { choice: "own-screen-choice", lines: [] as readonly string[], keys: "", combos: [] as readonly string[] } : undefined);
  if (!s) notFound();
  const sp = await searchParams;
  const { draftEditor } = await import("@/lib/screen-drafts");
  const preview = await previewScreen(id, await draftEditor()).catch(() => null); // Test this screen: a preview call, nothing saved
  const diff = preview?.draft ? changedSteps(preview.steps, preview.draft.steps) : null;
  const e = await editingEditor(); // the draft when there is one (draft first, Phase 3)
  const overrides = await loadPromptOverrides(); // to tell whether a combined recording still fits its lines
  // Keys whose target no longer works (Hark's review item 4): an archived item, a removed recording ...
  const { brokenKeys, loadKeyTargets } = await import("@/lib/screen-keys");
  const broken = brokenKeys({ ...e, keys: { [id]: e.keys[id] ?? [] } }, await loadKeyTargets());
  // New plan 3A item 3d / 3G: this screen's waits and what no key or a wrong key does (Phone Line's settings, Phone: timing)
  const allSettings = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
  const { noKeyRules } = await import("@/lib/ivr/no-key");
  const { timerValues } = await import("@/lib/ivr/timers");
  const rules = noKeyRules(allSettings as never);
  const tv = timerValues(allSettings);
  const own = rules.screens[id] ?? (s.choice ? rules.screens[s.choice] : undefined);
  const endingWords: Record<string, string> = { hangup: "the goodbye line and the call ends", operator: "the call goes to the operator", voicemail: "the call goes to voicemail", menu: "the caller goes to the main menu" };
  const timing = {
    wait: own?.wait ?? (id === "menu" ? tv.timerMenuWait : tv.timerNoKey),
    end: own?.end ?? (id === "menu" ? tv.timerMenuMinSeconds : tv.timerNoKeyEnd),
    noKeyLine: own?.line ?? rules.noKeyLine,
    ending: own?.ending ?? (id === "menu" ? rules.menuEnding : rules.ending),
    own: Boolean(own),
  };
  const editorOn = Boolean(allSettings.phoneScreensEditorOn);
  // Keys a list menu (email endings, zip towns) really uses now, from the same functions as the phone line
  const liveKeys = id === "catalog-ending" || id === "addr-zip"
    ? (await import("@/lib/screen-live-keys")).liveListKeys(id, allSettings, await (await import("@/lib/ivr/prompts")).loadPromptOverrides().catch(() => ({})))
    : null;
  const switches = (await import("@/lib/config-registry")).configDefs().filter((d) => d.type === "bool" && d.mode === "edit");
  // New plan 3A item 6: this screen's published changes, each with Undo this change
  const { screenHistory } = await import("@/lib/screen-history");
  const history = await screenHistory(id).catch(() => []);
  const people = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  // New plan 3J item 3: warnings before a change would leave a caller stuck (Make Live refuses them too)
  const { stuckProblems, safetySplit, screenSafetyModeOf } = await import("@/lib/screen-stuck");
  const stuck = stuckProblems(e).filter((x) => x.screen === id || [...new Set(s.combos.map(layoutIdFor))].includes(x.screen));
  // MN-07: which problems Make Live refuses under the Owner's answer (all of them by default, as today)
  const safety = safetySplit({ ...e, keys: { [id]: e.keys[id] ?? [] } }, stuck, broken, screenSafetyModeOf(allSettings.screenSafetyMode));
  const slots = allSlots(await catalogItems(), {}, [...(await customSlots()), ...(await liveHallSlots())]).filter((x) => x.kind === "line");
  const recorded = new Set((await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts)).filter((r) => r.rec).map((r) => r.key));
  // New plan 3B item 1d-e: each line's recording (file name and size) and a play button
  const recFiles = new Map(
    (await db
      .select({ key: schema.voicePrompts.key, id: schema.promptRecordings.id, fileName: schema.promptRecordings.fileName, size: schema.promptRecordings.sizeBytes, wording: schema.promptRecordings.wording, text: schema.voicePrompts.text })
      .from(schema.voicePrompts)
      .innerJoin(schema.promptRecordings, eq(schema.promptRecordings.id, schema.voicePrompts.recordingId))).map((r) => [r.key, r]),
  );
  // New plan 3B item 4: a line used on several screens says so (changing its words or recording changes it on every one)
  const usedOn = (ref: string) => Object.keys(SCREENS).filter((x) => SCREENS[x].lines.includes(ref));
  const info = (ref: string): Info => {
    if (ref === "star") return { name: "Shared: go back", text: PROMPTS.book_back.text };
    if (ref === "hours_lines") return { name: "The hours, read from the Hours page", text: "Built from Settings > Hours each call." };
    const p = (PROMPTS as Record<string, { label: string; text: string }>)[ref];
    if (p) return { name: writtenShabbos(p.label), text: p.text };
    const c = slots.find((x) => x.key === ref);
    return c ? { name: c.label, text: c.text } : { name: ref, text: "" };
  };
  const layouts = [...new Set(s.combos.map(layoutIdFor))];
  const extra = e.extra[id] ?? [];
  const keys = e.keys[id] ?? [];
  const addedHere = [...layouts.flatMap((l) => (e.layouts[l] ?? []).map((x) => x.ref)), ...extra.map((x) => x.ref)].filter((r) => !(r in PROMPTS) && r !== "star" && r !== "hours_lines");
  const byArea = new Map<string, typeof slots>();
  for (const x of slots) {
    const a = x.key in PROMPTS ? promptArea(x.group) : x.group;
    byArea.set(a, [...(byArea.get(a) ?? []), x]);
  }
  const pickList = (name: string, multiple = false) => (
    <select name={name} className="input" multiple={multiple} size={multiple ? 6 : undefined} defaultValue={multiple ? [] : ""}>
      {!multiple && <option value="">Pick a Recording From the List</option>}
      {[...byArea.entries()].map(([a, list]) => (
        <optgroup key={a} label={a}>
          {list.map((x) => (
            <option key={x.key} value={x.key}>{`${writtenShabbos(x.label)}: "${x.text.slice(0, 70)}${x.text.length > 70 ? "..." : ""}"${recorded.has(x.key) ? " (recorded)" : ""}`}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
  const LineList = ({ lines, layout }: { lines: Line[]; layout?: string }) => (
    <ol className="mb-3 grid gap-2">
      {lines.map((l, i) => {
        const x = info(l.ref);
        const hidden = { screen: id, layout: layout ?? "", index: String(i) };
        const H = () => <>{Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
        return (
          <li key={`${l.ref}-${i}`} className={`flex flex-wrap items-start gap-3 rounded-xl border p-3 ${l.on ? "border-line" : "border-dashed border-line opacity-70"}`} data-screen-line={l.ref}>
            <span className="w-6 font-black">{i + 1}.</span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{x.name} {recorded.has(l.ref) ? <span className="text-xs text-[#13895C]">(recorded)</span> : <span className="text-xs text-muted">(Google voice reads the text)</span>}</span>
              <span className="block text-sm text-muted">&ldquo;{x.text}&rdquo;</span>
              {recFiles.get(l.ref) && (
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted" data-line-recording>
                  Recording: {recFiles.get(l.ref)!.fileName} ({Math.max(1, Math.round(recFiles.get(l.ref)!.size / 1024))} KB)
                  <audio controls preload="none" src={promptRecordingLink(recFiles.get(l.ref)!.id)} className="h-8 max-w-[14rem]" aria-label={`Play: ${x.name}`} />
                </span>
              )}
              {recFiles.get(l.ref) && textChangedSinceRecording(recFiles.get(l.ref)!.text ?? x.text, recFiles.get(l.ref)!.wording) && (
                <span className="mt-1 block text-xs font-bold text-[#C83A2F]" data-line-text-changed>The text changed after this recording. Make a new recording.</span>
              )}
              {usedOn(l.ref).length > 1 && (
                <span className="mt-1 block text-xs font-semibold text-navy" data-line-shared>
                  Shared, used on {usedOn(l.ref).length} screens: changing its words or recording changes it on every one (
                  {usedOn(l.ref).filter((x2) => x2 !== id).slice(0, 6).map((x2, j) => <span key={x2}>{j ? ", " : ""}<Link className="underline" href={`/admin/phone/screens/${encodeURIComponent(x2)}`}>{screenLabel(x2)}</Link></span>)}
                  {usedOn(l.ref).length > 7 ? " and more" : ""}).
                </span>
              )}
            </span>
            {layout && (
              <form action={setLineWhenAction} className="flex items-center gap-1" data-line-when>
                <H />
                <label className="text-xs font-semibold">When It Plays
                  <select name="when" defaultValue={l.when ?? ""} className="input ml-1 w-auto !py-1 text-sm">
                    <option value="">Every Time</option>
                    {LINE_WHENS.map((w) => <option key={w} value={w}>{WHEN_LABEL[w]}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Which Switch
                  <select name="switchKey" defaultValue={l.switchKey ?? ""} className="input ml-1 w-auto !py-1 text-sm">
                    <option value="">None</option>
                    {switches.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                  </select>
                </label>
                <SubmitButton className="btn-ghost !py-1 text-xs">Save</SubmitButton>
              </form>
            )}
            {layout && (
              <form action={setLinePauseAction} className="flex items-center gap-1" data-line-pause>
                <H />
                <label className="text-xs font-semibold">Pause After
                  <select name="pause" defaultValue={String(l.pause ?? 0)} className="input ml-1 w-auto !py-1 text-sm">
                    <option value="0">None</option>
                    {LINE_PAUSES.map((ms) => <option key={ms} value={ms}>{PAUSE_LABEL[ms]}</option>)}
                  </select>
                </label>
                <SubmitButton className="btn-ghost !py-1 text-xs">Save</SubmitButton>
              </form>
            )}
            <form action={toggleLineAction}><H /><input type="hidden" name="on" value={l.on ? "0" : "1"} /><SubmitButton className={l.on ? "btn-ghost !py-1 text-sm" : "btn-dark !py-1 text-sm"}>{l.on ? "On: Turn Off" : "Off: Turn On"}</SubmitButton></form>
            <form action={moveLineAction}><H /><input type="hidden" name="dir" value="up" /><SubmitButton className="btn-ghost !py-1 text-sm" disabled={i === 0}>Up</SubmitButton></form>
            <form action={moveLineAction}><H /><input type="hidden" name="dir" value="down" /><SubmitButton className="btn-ghost !py-1 text-sm" disabled={i === lines.length - 1}>Down</SubmitButton></form>
            {(!layout || addedHere.includes(l.ref)) && <form action={removeLineAction}><H /><SubmitButton className="text-sm font-bold text-[#C83A2F]">Remove</SubmitButton></form>}
          </li>
        );
      })}
    </ol>
  );
  const AddForm = ({ layout, count }: { layout?: string; count: number }) => (
    <form action={addLineAction} className="grid gap-2 rounded-xl bg-bg p-3 md:grid-cols-2">
      <input type="hidden" name="screen" value={id} />
      <input type="hidden" name="layout" value={layout ?? ""} />
      <label className="block md:col-span-2"><span className="label">Add a Recording From the List</span>{pickList("ref")}</label>
      <label className="block"><span className="label">Or a New Line: Its Name</span><input name="name" className="input" placeholder="e.g. Holiday note" /></label>
      <label className="block"><span className="label">Its Exact Words (The Google Voice Reads Them Until It Is Recorded)</span><input name="text" className="input" /><span className="text-xs text-muted">No contractions (say &ldquo;do not&rdquo;, not &ldquo;don&rsquo;t&rdquo;): a contraction is refused.</span></label>
      <label className="flex items-center gap-2 text-xs font-semibold md:col-span-2" data-allow-contraction><input type="checkbox" name="allowContraction" /> Approved Exception: Keep the Contraction (Only for Words Abraham Approved Exactly)</label>
      <label className="block"><span className="label">Where</span>
        <select name="at" className="input" defaultValue="">
          <option value="0">At the Start</option>
          {Array.from({ length: count }, (_, i) => <option key={i} value={String(i + 1)}>After Line {i + 1}</option>)}
          <option value="">At the End</option>
        </select>
      </label>
      <div className="flex items-end"><SubmitButton className="btn-dark">Add (Starts Off)</SubmitButton></div>
    </form>
  );
  const keyName = (k: KeyDef) => {
    const a = k.action;
    return a.type === "screen" ? `Go to ${a.target.startsWith("own:") ? `${e.own?.[a.target.slice(4)]?.name ?? a.target} (your own screen)` : screenLabel(a.target)}`
      : a.type === "ring" ? `Ring ${RING_KEY_LABELS[a.ext as keyof typeof RING_KEY_LABELS] ?? a.ext}`
      : a.type === "voicemail" ? `Voicemail box ${a.box === "9" ? "General Voicemail (key 9)" : RING_KEY_LABELS[a.box as keyof typeof RING_KEY_LABELS] ?? a.box}`
      : a.type === "play" ? `Play ${a.lines.map((r) => info(r).name).join(", ")}, then this menu again`
      : a.type === "text" ? `Text the caller: "${a.text}"${a.picture ? " with a picture" : ""}`
      : a.type === "forward" ? `Forward the call to ${a.phone}`
      : a.type === "item" ? `Add item number ${a.productId}`
      : a.type === "category" ? `Open the item list ${cats.find((c) => c.id === a.categoryId)?.name ?? `number ${a.categoryId}`} (only with the editor switch on)`
      : a.type === "hangup" ? `Hang up${a.line ? ` after ${info(a.line).name}` : ""} (only with the editor switch on)`
      : "Go back (the same as star)";
  };
  const products = await catalogItems();
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.active, true));
  return (
    <div className="w-full" data-screen-editor={id}>
      <p className="mb-2 text-sm"><Link className="text-navy underline" href="/admin/phone/screens">All Phone Screens</Link> · {screenArea(id)}</p>
      <h1 className="text-2xl font-black sm:text-3xl">{ownScreen ? `${ownScreen.name} (your own screen)` : screenLabel(id)}</h1>
      {ownScreen && (
        <form action={setOwnScreenAction} className="mt-2 flex flex-wrap items-end gap-2 rounded-xl bg-bg p-3 text-sm" data-own-screen-form>
          <input type="hidden" name="screen" value={id} />
          <label><span className="label">Name</span><input name="name" defaultValue={ownScreen.name} className="input" /></label>
          <label><span className="label">On or Off</span>
            <select name="on" defaultValue={ownScreen.on ? "1" : "0"} className="input w-auto">
              <option value="1">On</option>
              <option value="0">Off (Kept, Callers Do Not Reach It)</option>
            </select>
          </label>
          <SubmitButton className="btn-dark">Save</SubmitButton>
          <span className="w-full text-xs text-muted">Callers reach this screen only from a key set to go to it, after Make Live, and only with Use the Phone screens editor on. Star goes back to the main menu.</span>
        </form>
      )}
      {/* New plan 3A item 5: this screen's own state */}
      {screenHasDraft(id, await draftChanges()) ? (
        <p className="mt-1 inline-block rounded-full bg-[#FFF8E1] px-3 py-0.5 text-sm font-bold text-[#8A6A00]" data-screen-state="draft">Draft, Not on the Phone Line</p>
      ) : (
        <p className="mt-1 inline-block rounded-full bg-mint/15 px-3 py-0.5 text-sm font-bold text-[#13895C]" data-screen-state="live">Live</p>
      )}
      {SCREEN_EXPLANATIONS[id] && (
        <dl className="mt-2 grid gap-0.5 text-sm" data-screen-explain>
          <div><dt className="inline font-semibold">What It Does: </dt><dd className="inline text-muted">{SCREEN_EXPLANATIONS[id].what}</dd></div>
          <div><dt className="inline font-semibold">Where the Caller Meets It: </dt><dd className="inline text-muted">{SCREEN_EXPLANATIONS[id].where}</dd></div>
          <div><dt className="inline font-semibold">Now: </dt><dd className="inline text-muted">{s.lines.length} recorded lines; keys that work here: {s.keys ? s.keys.split("").join(", ") : "none (the caller types or speaks)"}.</dd></div>
          <div><dt className="inline font-semibold">If You Change It: </dt><dd className="inline text-muted">{SCREEN_EXPLANATIONS[id].ifChanged}</dd></div>
        </dl>
      )}
      <section className="card mt-3 p-4 text-sm" data-screen-timing>
        <h2 className="font-black">Waits and Timers</h2>
        <ul className="mt-1 grid gap-0.5">
          <li>Waits for a key: <b>{timing.wait} seconds</b> after the last line{timing.own ? " (this screen's own value)" : ""}.</li>
          {NO_KEY_MOVES_ON[id] ? (
            <li data-no-key-moves-on>No key: {NO_KEY_MOVES_ON[id]}</li>
          ) : (
            <li>No key: {timing.noKeyLine && timing.noKeyLine !== "none" ? <>plays <b>{info(timing.noKeyLine).name}</b> and the screen again</> : "the screen plays again"}{id === "menu" ? `; after ${tv.timerMenuPlays} plays and at least ${timing.end} seconds` : `; after ${timing.end} seconds with no key`}, {endingWords[timing.ending] ?? timing.ending}.</li>
          )}
          <li>Wrong key: {rules.wrongLine && rules.wrongLine !== "none" ? <>plays <b>{info(rules.wrongLine).name}</b> and the screen again</> : "the screen plays again"}{rules.wrongLimit ? `; after ${rules.wrongLimit} in a row, ${endingWords[rules.wrongEnding] ?? rules.wrongEnding}` : " (no limit)"}.</li>
        </ul>
        {s.keys.length > 0 && (
          <form action={setScreenTimingAction} className="mt-2 flex flex-wrap items-end gap-2" data-screen-timing-form>
            <input type="hidden" name="screen" value={id} />
            <label><span className="label">Wait for a Key (Seconds)</span><input name="wait" type="number" min={2} max={30} step={1} className="input w-24" defaultValue={own?.wait ?? ""} placeholder={String(timing.wait)} /></label>
            {id !== "menu" && <label><span className="label">End After No Key (Seconds)</span><input name="end" type="number" min={20} max={600} step={1} className="input w-24" defaultValue={own?.end ?? ""} placeholder={String(timing.end)} /></label>}
            <label className="flex items-center gap-1 pb-2"><input type="checkbox" name="all" value="1" /> Apply to All Screens of This Kind</label>
            <SubmitButton className="btn-dark">Save Timing</SubmitButton>
          </form>
        )}
        {s.keys.length > 0 && <p className="mt-1 text-xs text-muted">Saved timing is on the phone line at once (not a draft). Leave a box empty to use the value for all screens. &ldquo;Of this kind&rdquo; means every screen with keys in the same group on the Phone screens list.</p>}
        <p className="mt-1 text-xs text-muted">Change these on <Link className="text-navy underline" href="/admin/config">All Settings</Link> (Phone: timing; one screen&rsquo;s own values go in Phone screen timing, for example &ldquo;{id}: wait=8&rdquo;).</p>
      </section>
      {SCREEN_SETTINGS_LINKS[id] && (
        <section className="card mt-3 p-4 text-sm" data-screen-settings-links>
          <h2 className="font-black">Settings for This Screen</h2>
          <ul className="mt-1 grid gap-0.5">
            {SCREEN_SETTINGS_LINKS[id].map((l) => (
              <li key={l.href + l.what}><Link className="font-semibold text-navy underline" href={l.href}>{l.label}</Link>: <span className="text-muted">{l.what}</span></li>
            ))}
          </ul>
        </section>
      )}
      {liveKeys && (
        <section className="card mt-3 p-4 text-sm" data-screen-live-keys>
          <h2 className="font-black">Keys in Use Now</h2>
          <ul className="mt-1 grid gap-0.5">
            {liveKeys.rows.map((r) => <li key={r.key}><b>{r.key}</b>: {r.does}</li>)}
          </ul>
          {liveKeys.waiting && <p className="mt-1 text-xs font-semibold text-[#8A6A00]" data-live-keys-waiting>A changed list is saved, but callers still get the keys above until this screen&rsquo;s approved words name the new list (<Link className="text-navy underline" href={liveKeys.settingsHref}>See the List</Link>).</p>}
        </section>
      )}
      {Object.entries(ALSO_KEY_STEPS).some(([, a]) => a.screen === id) && (
        <section className="card mt-3 p-4 text-sm" data-also-key-steps>
          <h2 className="font-black">Also Waits for a Key Here</h2>
          <ul className="mt-1 grid gap-0.5">
            {Object.entries(ALSO_KEY_STEPS).filter(([, a]) => a.screen === id).map(([step, a]) => (
              <li key={step}><span className="font-mono text-xs">{step}</span>: {a.what}</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">This key step is part of this screen in the call flow. Its keys stay as built; keys you set above apply to this screen&rsquo;s main key step only.</p>
        </section>
      )}
      {/* New plan 3A item 3f: the screens that lead here and the screens it leads to, worked out from the call flow */}
      <div className="mt-3 grid gap-3 text-sm md:grid-cols-2" data-screen-links>
        {(["from", "next"] as const).map((dir) => {
          const list = (SCREEN_GRAPH[id]?.[dir] ?? []).filter((x) => x in SCREENS);
          return (
            <div key={dir} className="rounded-xl border border-line p-3" data-screen-links-dir={dir}>
              <p className="font-bold">{dir === "from" ? "Where Callers Come From" : "Where Callers Go Next"}</p>
              {list.length ? (
                <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  {list.map((x) => <li key={x}><Link className="text-navy underline" href={`/admin/phone/screens/${encodeURIComponent(x)}`}>{screenLabel(x)}</Link></li>)}
                </ul>
              ) : (
                <p className="mt-1 text-muted">{dir === "from" ? "Reached from the start of a call or from a step that picks it from a list." : "Rings a person, takes a payment, or ends the call (no other screen)."}</p>
              )}
            </div>
          );
        })}
        <p className="text-xs text-muted md:col-span-2">Worked out from the call flow. A step the phone picks from a list (an item, a category, a zip code) can be missing here.</p>
      </div>
      {UNREACHED_SCREENS.includes(id) && <p className="mb-4 rounded-xl bg-bg p-3 text-sm font-semibold" data-not-reached>Not reached (kept so old routes do not break): no call comes to this screen any more. Changes here do nothing until a step sends callers to it.</p>}
      <DraftBanner screen={id} />
      {!editorOn && (
        <p className="mb-3 rounded-xl bg-bg p-3 text-sm" data-editor-switch-off>
          <b>Use the Phone screens editor is off.</b> New choices such as a pause after a line are saved and shown in Test This Screen only when it is on; callers hear the phone line exactly as today. Turn it on in <Link className="text-navy underline" href="/admin/config">All Settings</Link> (Phone: booking), first on the preview site.
        </p>
      )}
      {stuck.length > 0 && (
        <div className="mb-3 rounded-xl border-2 border-[#C83A2F] bg-[#FFE6E4] p-3 text-sm font-semibold text-[#5C1A14]" role="alert" data-stuck-caller>
          {safety.warnStuck.length === 0 ? "A caller could get stuck on this screen. Make Live is refused until this is fixed:" : safety.blockStuck.length ? "A caller could get stuck on this screen. Make Live is refused until the problems marked Blocks Make Live are fixed; please fix the others too:" : "A caller could get stuck on this screen. Make Live is allowed by your setting, but please fix this first:"}
          <ul className="mt-1 list-disc pl-5">{stuck.map((x, i) => <li key={i}>{x.problem}{safety.warnStuck.length > 0 && safety.blockStuck.includes(x) ? <b> (Blocks Make Live)</b> : null}</li>)}</ul>
        </div>
      )}
      <details className="card my-3 p-4" data-screen-test>
        <summary className="cursor-pointer font-bold">Test This Screen</summary>
        {preview ? (
          <>
            <p className="mt-2 text-sm text-muted">Exactly what a caller gets on this screen right now, with the live recordings, Admin keys and timing. Run as a preview: nothing is saved and nothing shows in the call log.</p>
            {preview.draft && diff ? (
              <div className="mt-2 grid gap-3 md:grid-cols-2" data-screen-test-compare>
                <div>
                  <h3 className="text-sm font-bold">Live (What Callers Hear Now)</h3>
                  <ol className="mt-1 grid gap-1 text-sm" data-screen-test-steps>
                    {preview.steps.map((x, i) => <li key={i} className={`whitespace-pre-wrap ${diff.onlyA.has(i) ? "rounded bg-[#FFE6E4] line-through" : ""}`}>{x.text}</li>)}
                  </ol>
                </div>
                <div>
                  <h3 className="text-sm font-bold">Draft (After You Publish)</h3>
                  <ol className="mt-1 grid gap-1 text-sm" data-screen-test-draft>
                    {preview.draft.steps.map((x, i) => <li key={i} className={`whitespace-pre-wrap ${diff.onlyB.has(i) ? "rounded bg-[#E3F6EC] font-semibold" : ""}`}>{x.text}</li>)}
                  </ol>
                </div>
                <p className="text-xs text-muted md:col-span-2">Red, crossed out: only in Live (gone after publishing). Green: new in the Draft.</p>
              </div>
            ) : (
              <ol className="mt-2 grid gap-1 text-sm" data-screen-test-steps>
                {preview.steps.map((x, i) => <li key={i} className="whitespace-pre-wrap">{x.text}</li>)}
              </ol>
            )}
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted">The Phone Instructions Sent to Twilio (For Checking)</summary>
              {preview.draft ? (
                <div className="mt-1 grid gap-2 md:grid-cols-2" data-screen-test-xml>
                  <div><p className="font-semibold">Live</p><pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-bg p-2">{preview.xml}</pre></div>
                  <div><p className="font-semibold">Draft</p><pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-bg p-2" data-screen-test-draft-xml>{preview.draft.xml}</pre></div>
                </div>
              ) : (
                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-bg p-2">{preview.xml}</pre>
              )}
            </details>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">
            This screen depends on what the caller did before (a cart, an order or an earlier answer), so it cannot be run on its own here. Its lines, in play order, are listed
            below with their keys; the wait is on Phone timing. A test call on the preview site shows it in full.
          </p>
        )}
      </details>
      {/* New plan 3A item 7: green Saved after the server confirms; red Not saved, with nothing changed */}
      {sp.ok && <p className="my-3 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status" data-save-ok>{sp.ok === "1" ? "Saved. It is in the draft; press Make Live to put it on the phone line." : sp.ok}</p>}
      {sp.err && <p className="my-3 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert" data-save-err>{/^Not saved/.test(sp.err) ? sp.err : `Not saved. Please try again. ${sp.err}`}</p>}

      {layouts.length === 0 && (
        <section className="card my-5 p-5">
          <h2 className="mb-2 text-lg font-black">What This Screen Plays Now (As Built)</h2>
          <p className="mb-2 text-sm text-muted">These lines are built into this step (some only in certain calls, with the changing parts filled in). Change their recordings on Phone recordings; add lines at the end below.</p>
          <ol className="grid gap-1 text-sm">{s.lines.map((r, i) => <li key={r}>{i + 1}. <b>{info(r).name}</b>: &ldquo;{info(r).text}&rdquo;</li>)}</ol>
        </section>
      )}

      {layouts.map((l) => {
        const lines = e.layouts[l] ?? defaultLayout(l);
        const combos = s.combos.filter((c) => layoutIdFor(c) === l);
        return (
          <section key={l} className="card my-5 p-5" data-screen-layout={l}>
            <h2 className="mb-1 text-lg font-black">Lines in Play Order</h2>
            <p className="mb-3 text-sm text-muted">Turn lines on or off, move them, or add a line anywhere. Changing parts (dates, prices, names, totals) still come from the system. A key press is not added by a line; set keys below.</p>
            <LineList lines={lines} layout={l} />
            <AddForm layout={l} count={lines.length} />
            <div className="mt-3 text-sm">
              Combined recording:{" "}
              {combos.map((c) => (
                <span key={c} className="mr-3">
                  <Link className="text-navy underline" href={`/admin/phone/prompts?q=whole_${c}`}>{(PROMPTS as Record<string, { label: string }>)[`whole_${c}`]?.label ?? `whole_${c}`}</Link>{" "}
                  {!recorded.has(`whole_${c}`) ? (
                    <span className="text-muted">not in use</span>
                  ) : applyLayout(e.layouts[l], MENU_COMBOS[c] ?? []).join("|") === (MENU_COMBOS[c] ?? []).join("|") && wholeCurrent(c, overrides) ? (
                    <b className="text-[#13895C]">in use (plays instead of the lines above)</b>
                  ) : (
                    <b className="text-[#C83A2F]" data-combo-outdated>The combined recording no longer matches this screen. Make a new combined recording.</b>
                  )}
                  {/* New plan 3C item 2: the lines this combined recording is meant to cover, in order */}
                  <span className="mt-1 block text-xs text-muted" data-combo-covers={c}>
                    Covers: {(MENU_COMBOS[c] ?? []).filter((x) => x !== "pause").map((x) => info(x).name).join(", then ")}.
                  </span>
                </span>
              ))}
            </div>
          </section>
        );
      })}

      {s.choice && (
        <section className="card my-5 p-5" data-screen-extra>
          <h2 className="mb-1 text-lg font-black">Lines at the End of This Screen</h2>
          <p className="mb-3 text-sm text-muted">Played after this screen&rsquo;s own lines, while it waits for a key. Use these for a new key&rsquo;s line.</p>
          <LineList lines={extra} />
          <AddForm count={extra.length} />
        </section>
      )}

      {s.choice && (
        <section className="card my-5 p-5" data-screen-keys>
          <h2 className="mb-1 text-lg font-black">Keys</h2>
          {broken.length > 0 && (
            <div className="mb-3 rounded-xl border-2 border-[#C83A2F] bg-[#FFE6E4] p-3 text-sm font-semibold text-[#5C1A14]" data-broken-keys>
              {safety.warnKeys.length === 0 ? "These keys do not work and stop the screens from being published until fixed:" : "These keys do not work. Your setting lets the screens be published with a key to a missing screen (that key goes to the main menu); please fix them:"}
              <ul className="mt-1 list-disc pl-5">{broken.map((b) => <li key={b.key}>Key {b.key}: {b.problem}{safety.warnKeys.length > 0 && safety.blockKeys.includes(b) ? <b> (Blocks Make Live)</b> : null}</li>)}</ul>
            </div>
          )}
          <p className="mb-3 text-sm text-muted">Star (go back) and pound (skip) stay as built. A key this screen does not use yet works only once its line is added and turned on.</p>
          <table className="mb-4 w-full text-sm">
            <thead><tr><th className="th">Key</th><th className="th">Now</th><th className="th"></th></tr></thead>
            <tbody>
              {"1234567890".split("").map((d) => {
                const own = keys.find((k) => k.key === d);
                return (
                  <tr key={d}>
                    <td className="td font-black">{d}</td>
                    <td className="td">
                      {protectedKeys(id).includes(d) ? <b className="text-navy" data-key-protected>Protected{s.keys.includes(d) ? " (as built)" : ""}</b> : own ? <>{keyName(own)} {own.on ? <b className="text-[#13895C]">(on)</b> : <span className="text-muted">(off)</span>}{own.line ? <span className="text-muted"> · line: {info(own.line).name}</span> : null}</> : s.keys.includes(d) ? "As built" : <span className="text-muted">Not used</span>}
                    </td>
                    <td className="td">{own && <form action={removeKeyAction}><input type="hidden" name="screen" value={id} /><input type="hidden" name="key" value={d} /><SubmitButton className="text-xs font-bold text-[#C83A2F]">Back to as Built</SubmitButton></form>}</td>
                  </tr>
                );
              })}
              {/* New plan 3D item 8: on lists of 10 or more choices, keys 10, 11, 12 ... pick the item with that number */}
              {["category", "balloons", "balloon-key", "remove"].includes(id) &&
                ["10", "11", "12"].map((d) => (
                  <tr key={d} data-key-two-digit={d}>
                    <td className="td font-black">{d}</td>
                    <td className="td"><b className="text-navy">As built:</b> the choice numbered {d} in the list, when the list has that many (the caller presses {d.split("").join(" then ")}; the phone waits {tv.timerTwoDigit} seconds for the second key).</td>
                    <td className="td" />
                  </tr>
                ))}
              {/* New plan 3D item 3: star and pound stay as built and cannot be changed here */}
              <tr data-key-locked="star">
                <td className="td font-black">*</td>
                <td className="td"><b className="text-navy">Locked:</b> goes back one step{id === "menu" || id === "pay-approved" ? " (on this screen it repeats it)" : ""}, as today.</td>
                <td className="td" />
              </tr>
              <tr data-key-locked="pound">
                <td className="td font-black">#</td>
                <td className="td"><b className="text-navy">Locked:</b> skips, only where a skip is allowed, or ends a typed entry, as today.</td>
                <td className="td" />
              </tr>
            </tbody>
          </table>
          {isProtectedScreen(id) ? (
            <p className="rounded-xl bg-bg p-3 text-sm font-semibold" data-keys-protected>{PROTECTED_REASON}</p>
          ) : (
          <form action={setKeyAction} className="grid gap-3 rounded-xl bg-bg p-3 md:grid-cols-3">
            <input type="hidden" name="screen" value={id} />
            <label className="block"><span className="label">Key</span><select name="key" className="input">{"1234567890".split("").filter((d) => !protectedKeys(id).includes(d)).map((d) => <option key={d} value={d}>{d}{s.keys.includes(d) ? " (used now: this changes it)" : ""}</option>)}</select></label>
            <label className="block"><span className="label">What It Does</span><select name="type" className="input">{Object.entries(KEY_ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="block"><span className="label">Its Line (For a New Key)</span><select name="line" className="input" defaultValue=""><option value="">None</option>{addedHere.map((r) => <option key={r} value={r}>{info(r).name}</option>)}</select></label>
            <label className="block"><span className="label">Go to (Menu or Step)</span><select name="target" className="input">{GO_TO_SCREENS.map((x) => <option key={x} value={x}>{x in SCREENS ? screenLabel(x) : x === "menu" ? "Main menu" : x}</option>)}{Object.entries(e.own ?? {}).filter(([o]) => `own:${o}` !== id).map(([o, v]) => <option key={o} value={`own:${o}`}>{v.name} (your own screen{v.on ? "" : ", off"})</option>)}</select></label>
            <label className="block"><span className="label">Ring (Extension)</span><select name="ext" className="input">{RING_KEYS.map((k) => <option key={k} value={k}>{RING_KEY_LABELS[k]}</option>)}</select></label>
            <label className="block"><span className="label">Voicemail Box</span><select name="box" className="input">{RING_KEYS.map((k) => <option key={k} value={k}>{RING_KEY_LABELS[k]}</option>)}<option value="9">General Voicemail (Key 9)</option></select></label>
            <label className="block md:col-span-2"><span className="label">Play These Recordings (Hold Ctrl to Pick Several)</span>{pickList("lines", true)}</label>
            <label className="block"><span className="label">Add This Item</span><select name="productId" className="input">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="block md:col-span-2"><span className="label">Text to Send</span><input name="text" className="input" /></label>
            <label className="block"><span className="label">Picture Link for a Picture Text (Optional)</span><input name="picture" className="input" placeholder="https://..." /></label>
            <label className="block"><span className="label">Forward to Phone Number</span><input name="phone" className="input" placeholder="845-555-0123" /></label>
            <label className="block"><span className="label">Open This Item List</span><select name="categoryId" className="input">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="block md:col-span-2"><span className="label">Goodbye Line Before Hanging up (Optional)</span>{pickList("byeLine")}</label>
            <div className="flex items-center gap-2 font-semibold"><Segmented name="on" ariaLabel="Key on" /></div>
            <label className="flex items-center gap-2 text-sm font-semibold md:col-span-2" data-key-confirm>
              <input type="checkbox" name="confirmChange" /> Yes, change this key (needed for a key that works today: callers who press it will get the new action)
            </label>
            <div className="flex items-end"><SubmitButton className="btn-dark">Save Key</SubmitButton></div>
          </form>
          )}
          {!isProtectedScreen(id) && <p className="mt-2 text-xs text-muted">Only the box that matches &ldquo;What it does&rdquo; is used.</p>}
        </section>
      )}
      <section className="card my-5 p-5" data-screen-history>
        <h2 className="mb-1 text-lg font-black">History</h2>
        <p className="mb-3 text-sm text-muted">Every change made live on this screen. Undo This Change puts the screen back as it was before that change, as a draft; press Make Live to put it on the phone line.</p>
        {history.length ? (
          <ol className="grid gap-2 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3" data-screen-history-row={h.id}>
                <span>
                  <span className="font-semibold">{h.at ? h.at.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET" : "Date not saved"}</span>
                  {h.by ? <span className="text-muted"> · {people.get(h.by) ?? "Staff"}</span> : null}
                  {h.current ? <span className="ml-1 rounded-full bg-mint/15 px-2 text-xs font-bold text-[#13895C]">Live Now</span> : null}
                  <span className="block text-muted">{h.what}{h.reason ? ` Reason: ${h.reason}` : ""}</span>
                </span>
                <form action={undoScreenChangeAction}>
                  <input type="hidden" name="screen" value={id} />
                  <input type="hidden" name="version" value={h.id} />
                  <SubmitButton className="btn-ghost !py-1 text-sm">Undo This Change</SubmitButton>
                </form>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">No change has been made live on this screen yet: it plays as built.</p>
        )}
      </section>
    </div>
  );
}

