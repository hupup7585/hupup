import Link from "next/link";
import { formatPhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import NotActive from "@/components/NotActive";
import { config } from "@/lib/config";
import { requireOwner } from "@/lib/auth";
import FeedbackNameForm from "../../settings/FeedbackNameForm";
import RoutingForm from "../../settings/RoutingForm";
import { saveExtraLinesAction } from "../../settings/routing-actions";
import { trustedMsg } from "@/lib/url-message";
import BlockingForm from "../../settings/BlockingForm";
import RecordingForm from "../../settings/RecordingForm";
import TextingForm from "../../settings/TextingForm";
import { PROMPTS, loadPromptOverrides, promptText } from "@/lib/ivr/prompts";
import { ENDINGS_MAX, endingKeys, endingMenuHeard, endingMenuWords } from "@/lib/email-endings";
import { saveEmailEndingsAction, undoEmailEndingsAction } from "./endings-actions";
import { zipMenuHeard, zipMenuKeys, zipMenuWords, zipTown } from "@/lib/zip-menu";
import { ZIP_CODES } from "@/lib/streets";
import { RING_KEYS, parseExtraRoutes, afterHoursWindow, extensionNumber, lineLabel, parseExtraLines, RING_KEY_LABELS, isLoopNumber, last4, ringListFor, routeSummary, routeTargets } from "@/lib/ivr/routing";
import { toE164 } from "@/lib/phone";
import { phonePayStatus } from "@/lib/phone-pay";
import { saveAfterPayAction } from "./after-pay-actions";
import { saveBalloonListAction, undoBalloonListAction } from "./balloon-actions";
import { saveStarNowHouseUnitAction, saveStreetMatchesAction, saveZipMenuAction, undoStarNowHouseUnitAction, undoStreetMatchesAction, undoZipMenuAction } from "./street-actions";
import { saveAttractionLinesAction, saveAttractionTypesAction, undoAttractionLinesAction, undoAttractionTypesAction } from "./attraction-actions";
import { saveWelcomeBackAction, undoWelcomeBackAction } from "./welcome-actions";
import { saveCheckoutStepsAction, undoCheckoutStepsAction } from "./checkout-actions";
import { saveHotlineVoiceAction, undoHotlineVoiceAction } from "./voice-actions";
import { saveErrorStepsAction, undoErrorStepsAction } from "./error-actions";
import { saveBlockedCallersAction, undoBlockedCallersAction } from "./withheld-actions";
import { saveExtraRoutesAction, undoExtraRoutesAction } from "./extension-actions";
import { blockedCallerRule, withheldWords } from "@/lib/ivr/caller-filter";
import { ERROR_ACTIONS, ERROR_ACTION_LABELS, errorSteps } from "@/lib/error-steps";
import { TWILIO_CHIRP3_HD, safeVoice } from "@/lib/config";
import { checkoutSteps } from "@/lib/checkout-steps";
import { WELCOME_CALLS_MAX, WELCOME_DAYS_MAX, welcomeBack } from "@/lib/welcome-back";
import { ATTRACTION_TYPES, attractionLines, attractionMenuKeys, attractionMenuWords, attractionName } from "@/lib/attraction-lines";
import { heardWords } from "@/lib/menu-words";
import { balloonSlots, parseBalloonList, slotRecorded } from "@/lib/ivr/balloon-menu";
import { activeCategories, balloonCategoryProducts } from "@/lib/balloon-admin";
import { QTY_MAX, parseQtyAsk } from "@/lib/qty-ask";
import { saveCatsMoreAction, saveQtyAskAction, undoCatsMoreAction, undoQtyAskAction } from "./qty-actions";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";

export const metadata = { title: "Phone settings · Hup Up Attractions", robots: { index: false } };

/** Phone System → Phone settings: ring lists (extensions, call routing, ring times), recording, caller blocking, Twilio setup. Owner only. */
export default async function PhoneSettingsPage({ searchParams }: { searchParams?: Promise<{ ap?: string; m?: string; ms?: string; bm?: string; bms?: string; sm?: string; sms?: string; am?: string; ams?: string; wm?: string; wms?: string; cm?: string; cms?: string; vm?: string; vms?: string; em?: string; ems?: string; km?: string; kms?: string; xm?: string; xms?: string; qm?: string; qms?: string }> }) {
  await requireOwner("/admin/phone/settings");
  const ap = (await searchParams)?.ap;
  const extraMsg = trustedMsg((await searchParams)?.m, (await searchParams)?.ms);
  const voiceMsg = trustedMsg((await searchParams)?.vm, (await searchParams)?.vms);
  const errorMsg = trustedMsg((await searchParams)?.em, (await searchParams)?.ems);
  const blockedMsg = trustedMsg((await searchParams)?.km, (await searchParams)?.kms);
  const endingsMsg = trustedMsg((await searchParams)?.xm, (await searchParams)?.xms);
  const checkoutMsg = trustedMsg((await searchParams)?.cm, (await searchParams)?.cms);
  const welcomeMsg = trustedMsg((await searchParams)?.wm, (await searchParams)?.wms);
  const attractionMsg = trustedMsg((await searchParams)?.am, (await searchParams)?.ams);
  const streetMsg = trustedMsg((await searchParams)?.sm, (await searchParams)?.sms);
  const qtyMsg = trustedMsg((await searchParams)?.qm, (await searchParams)?.qms);
  const balloonMsg = trustedMsg((await searchParams)?.bm, (await searchParams)?.bms);
  const base = config.baseUrl();
  const settings = await getSettings();
  const balloonProducts = await balloonCategoryProducts().catch(() => []);
  const qtyCats = await activeCategories().catch(() => []);
  const promptsNow: Awaited<ReturnType<typeof loadPromptOverrides>> = await loadPromptOverrides().catch(() => ({}));
  const attrNames = Object.fromEntries(qtyCats.map((c) => [`c${c.id}`, c.name.toLowerCase()]));
  const attrI = attractionMenuKeys(settings as Record<string, unknown>, "i", heardWords(promptsNow.instr_menu, promptText(promptsNow, "instr_menu")), attrNames);
  const attrL = attractionMenuKeys(settings as Record<string, unknown>, "l", heardWords(promptsNow.attraction_choice, promptText(promptsNow, "attraction_choice")), attrNames);
  const attrAdded = attrI.list.filter((k) => k.startsWith("c")).map((key) => ({ key, label: attractionName(key, "l", attrNames), instr: [] as string[], learn: "" }));
  const moreCats = qtyCats.filter((c) => !(c.ivrDigit != null && c.ivrDigit >= 1 && c.ivrDigit <= 7));
  const qtyNow = parseQtyAsk(settings.phoneQtyAsk);
  const endingsNow = endingKeys(settings as Record<string, unknown>, endingMenuHeard(await loadPromptOverrides().catch(() => ({}))));
  const zipNow = zipMenuKeys(settings as Record<string, unknown>, zipMenuHeard(await loadPromptOverrides().catch(() => ({}))));
  // Google speech (Abraham, Dec 3, 2026): the choice and this month's Google minutes (our own count; starts again on the 1st)
  const speech = await (async () => {
    const se = await import("@/lib/speech-engine");
    const s = settings as unknown as Record<string, unknown>;
    const used = await se.googleSecondsThisMonth().catch(() => 0);
    return { mode: se.speechMode(s), free: se.googleFreeMinutes(s), usedMin: Math.round((used / 60) * 10) / 10, ready: se.googleSpeechReady() };
  })();
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Phone Settings</h1>
      <p className="mb-5 text-muted">Who rings for each main-menu key, how long each phone rings, call recording and caller blocking. Voicemail boxes (keys, greetings, alerts): <Link className="font-semibold text-navy underline" href="/admin/phone/settings/voicemail-boxes">Voicemail Boxes</Link>.</p>
      {(() => {
        const fwd = toE164(config.forwardPhone());
        return fwd && isLoopNumber(fwd) && !routeTargets(settings).length ? (
          <div data-ring-warning className="mb-5 rounded-xl border border-[#E8B4AE] bg-[#FDF1EF] p-4 text-sm text-[#7A2318]">
            <b>No one to ring yet.</b> The old default rang &ldquo;Office&rdquo; at {last4(fwd)}, but that number forwards back to the hotline, so calls looped and went to
            voicemail within seconds. It is no longer rung. Add a staff member&rsquo;s own mobile number to the Key 0 (Operator) list below; the other keys use it
            until they get their own list.
          </div>
        ) : null;
      })()}
      <section className="card mb-5 p-5 text-sm" id="speech-recognition" data-speech-recognition>
        <h2 className="text-lg font-extrabold">Speech Recognition</h2>
        <p className="mt-1">
          Now: <b>{speech.mode === "google" ? "Google Only" : speech.mode === "google_then_twilio" ? "Google, Then Twilio" : "Twilio (Today)"}</b>. Google minutes used this month: <b data-google-minutes>{speech.usedMin}</b> of {speech.free} free (starts again on the 1st).
        </p>
        {!speech.ready && speech.mode !== "twilio" ? <p className="mt-1 text-muted">Google is not set up yet (GOOGLE_STT_API_KEY and STT_STREAM_URL), so every call uses Twilio.</p> : null}
        <p className="mt-1 text-muted">
          Change it in <Link className="underline" href="/admin/config?q=speech">All Settings, Speech Recognition</Link> (also the free minutes and the wait before Twilio&rsquo;s words).
        </p>
      </section>
      {(() => {
        const pay = phonePayStatus();
        return (
          <section className="card mb-5 p-5" data-phone-pay-status>
            <h2 className="text-lg font-extrabold">Phone Payments by Stripe (Backup Only)</h2>
            {/* Phone audit 7 (Nov 24, 2026): the live choice for card payments on the phone is Sola PhonePay */}
            <p className="mt-1 text-sm text-muted">The live choice for card payments on the phone is <a className="underline" href="/admin/phone/phonepay">Sola PhonePay</a>. Stripe is kept as a backup for Owner test calls only.</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="font-semibold">Status</dt>
              <dd>
                <b>{pay.mode}</b>
                {pay.mode === "Owner test" && " (only calls from your own phone pay by keypad; everyone else gets the payment link)"}
              </dd>
              <dt className="font-semibold">Stripe</dt>
              <dd>{pay.stripe}</dd>
              <dt className="font-semibold">Payment Subaccount</dt>
              <dd>{pay.configured ? "Set up" : <>Not active yet: add {pay.missing.join(", ")} in Vercel</>}</dd>
            </dl>
          </section>
        );
      })()}
      <NotActive k="sms" />
      <NotActive k="recording" />
      <section className="card mb-6 p-5" id="routing">
        <h2 className="mb-1 text-lg font-extrabold">Live Employee Ring Lists (Extensions 2, 3, 4, 5 and 0, and Bookings Menu Key 9: Schools)</h2>
        <p className="mb-4 text-sm text-muted">Key 9 goes straight to the feedback and comments voicemail, no ringing.</p>
        <div className="grid gap-8">
          {RING_KEYS.map((k) => {
            const list = ringListFor(settings, k);
            const own = k === "0" ? { targets: settings.operatorTargets, mode: settings.operatorMode, accept: settings.operatorAcceptPrompt } : { targets: settings[`ringTargets${k}`], mode: settings[`ringMode${k}`], accept: settings[`ringAccept${k}`] };
            return (
              <div key={k}>
                <h3 className="mb-2 font-extrabold">{lineLabel(settings, k)}</h3>
                <RoutingForm
                  ringKey={k}
                  initial={{ ...own, name: settings[`ringName${k}`], attempts: settings[`ringAttempts${k}`], afterHours: settings[`ringAfterHours${k}`], announce: settings[`ringAnnounce${k}`], number: extensionNumber(settings, k), lineOn: settings[`ringOn${k}`] !== false, fallback: k === "0" ? undefined : settings[`ringFallback${k}`], showHotline: settings[`ringShowHotline${k}`] === true, ...(() => { const w = afterHoursWindow(k, settings); return { afterFrom: w.from, afterTo: w.to, erevTo: w.erevTo, erevToSummer: w.erevToSummer, erevBefore: w.erevBefore }; })() }}
                  summary={`${list.usesOperatorList ? "No numbers yet, so it uses the operator list: " : ""}${routeSummary(list.targets, list.mode)}`}
                />
              </div>
            );
          })}
          {/* New plan 9C item 21 (Abraham, Dec 2, 2026): extensions the Owner adds; they need Claude to connect them to a key */}
          <div data-extra-lines id="extra-lines">
            {extraMsg && <p role="status" className="mb-2 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{extraMsg}</p>}
            <h3 className="mb-2 font-extrabold">Add an Extension</h3>
            <form action={saveExtraLinesAction} className="grid gap-2">
              <label className="block">
                <span className="label">New Extensions, One per Line: Number | Name</span>
                <textarea name="lines" rows={2} defaultValue={String(settings.ringExtraLines ?? "")} className="input font-mono text-sm" placeholder="6 | Party Planning" />
              </label>
              {parseExtraLines(settings.ringExtraLines).lines.map((l) => (
                <p key={l.number} className="text-sm"><b>Extension {l.number}: {l.name}</b> <span className="font-semibold text-coral">Needs Claude to Connect</span> (its ring list, key and voicemail box are set up when Claude connects it)</p>
              ))}
              <button className="btn-ghost w-fit px-3 py-1 text-sm">Save Extensions</button>
            </form>
            {parseExtraLines(settings.ringExtraLines).lines.length > 0 && (
              <>
                <h3 className="mb-1 mt-4 font-extrabold">Which Phones Each Added Extension Rings</h3>
                <p className="mb-2 text-sm text-muted">
                  The same ring list, ring times and voicemail box as the line chosen. <span className="font-semibold text-coral">Waiting for Abraham:</span> how callers reach an
                  added extension (a main-menu key, or typing its number). Until then no caller reaches one.
                </p>
                <form action={saveExtraRoutesAction} className="grid gap-2 text-sm">
                  {parseExtraLines(settings.ringExtraLines).lines.map((l) => (
                    <label key={l.number} className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">Extension {l.number}: {l.name}</span>
                      <select name={`route_${l.number}`} defaultValue={parseExtraRoutes(settings.ringExtraRoutes)[l.number] ?? ""} className="input w-72 max-w-full">
                        <option value="">Not Connected (Default)</option>
                        {RING_KEYS.map((k) => (
                          <option key={k} value={k}>Rings Like {lineLabel(settings as never, k)}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <button className="btn-dark w-fit">Save</button>
                </form>
                <form action={undoExtraRoutesAction} className="mt-2">
                  <ConfirmSubmit message="Undo the last change to the added extensions?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
                </form>
              </>
            )}
          </div>
          <div>
            <h3 className="mb-2 font-extrabold">Key 9: Feedback and Comments (Voicemail Only)</h3>
            <FeedbackNameForm initial={settings.ringName9} />
          </div>
        </div>
      </section>
      {/* New plan 9C item 22 and Hotline item 47 (Abraham, Dec 2, 2026): the jumping balloons on the phone, from Catalog */}
      {(() => {
        const list = parseBalloonList(settings.phoneBalloonList);
        const slots = balloonSlots(settings as Record<string, unknown>, balloonProducts);
        return (
          <section className="card mb-6 p-5" id="balloons" data-balloon-list>
            <h2 className="mb-1 text-lg font-extrabold">Jumping Balloons on the Phone</h2>
            <p className="mb-3 text-sm text-muted">
              Every jumping balloon in <Link className="font-semibold text-navy underline" href="/admin/catalog">Catalog</Link> is on the phone list: add, remove or switch one
              off there. Here: their order and which of them are read. The key is the place in the order. A balloon that is off here or no longer in Catalog is
              not read, and the keys after it stay. The 12 recorded balloons at keys 1 to 12 play their recorded name, item number and key; any other balloon is
              said by the hotline voice in the same words (&ldquo;For the Castle, press 13.&rdquo;). Default: today&apos;s list (Soft Hop is key 1 to Bounce Blast key 12,
              then balloons added in Catalog in Catalog order).
            </p>
            {balloonMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{balloonMsg}</p>}
            <form action={saveBalloonListAction} className="grid gap-2 text-sm">
              {slots.map((x) => (
                <div key={x.id} className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2">
                    <span className="font-semibold">Place</span>
                    <input name={`pos-${x.id}`} type="number" min={1} max={slots.length} defaultValue={x.key} className="input w-20" aria-label={`Place of ${x.name}`} />
                  </label>
                  <Segmented name={`on-${x.id}`} defaultOn={!list.off.includes(x.id)} ariaLabel={`${x.name} on the phone`} />
                  <span>
                    {x.name}
                    {x.number ? ` (item ${x.number})` : " (added in Catalog)"}
                    {x.productId === null ? ": not in Catalog" : x.off ? ": off" : `: key ${x.key}${slotRecorded(x) ? ", recorded" : ", hotline voice"}`}
                  </span>
                </div>
              ))}
              <button className="btn-dark w-fit">Save Balloon List</button>
            </form>
            <form action={undoBalloonListAction} className="mt-2">
              <ConfirmSubmit message="Undo the last change to the balloon list?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
            </form>
          </section>
        );
      })()}
      {/* New plan 9C item 26 (Abraham, Dec 2, 2026): the address steps on the phone */}
      {/* New plan 9C item 23 (Abraham, Dec 2, 2026): key 2 and key 6 recordings per attraction type */}
      {/* New plan 9C item 30 (Abraham, Dec 2, 2026): the hotline voice for lines with no recording */}
      <section className="card mb-6 p-5" id="hotline-voice" data-hotline-voice>
        <h2 className="mb-1 text-lg font-extrabold">Hotline Voice</h2>
        <p className="mb-3 text-sm text-muted">
          The computer voice for every line that has no recording yet. Recorded lines keep their recordings (made in Puck). Only voices Twilio accepts are offered,
          the same kind as Puck. Listen to samples on <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>. Now:{" "}
          <b>{(settings.hotlineVoice ? safeVoice(String(settings.hotlineVoice)) : config.voice()).replace(/^Google\.en-US-Chirp3-HD-/, "").replace(/^Google\./, "")}</b>.
        </p>
        {voiceMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{voiceMsg}</p>}
        <form action={saveHotlineVoiceAction} className="grid gap-2 text-sm">
          <label className="grid gap-1">
            <span className="font-semibold">Voice</span>
            <select name="hotlineVoice" defaultValue={String(settings.hotlineVoice ?? "")} className="input w-72">
              <option value="">Today&apos;s Voice (Default)</option>
              {TWILIO_CHIRP3_HD.map((n) => <option key={n} value={`Google.en-US-Chirp3-HD-${n}`}>{n}</option>)}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="font-semibold">Speed</span>
            <input name="hotlineVoiceRate" type="number" min={0.75} max={1.5} step={0.05} defaultValue={String(settings.hotlineVoiceRate ?? "1")} className="input w-28" />
            <span className="text-xs text-muted">From 0.75 (slower) to 1.5 (faster). Default 1: normal, as today. Household names keep their own speed (Speed for Spoken Names).</span>
          </label>
          <p className="text-xs text-muted">
            A separate voice for names and the live parts made by Google (switched off; it costs money): <span className="font-semibold text-coral">Needs Claude to Connect</span>.
          </p>
          <button className="btn-dark w-fit">Save Voice</button>
        </form>
        <form action={undoHotlineVoiceAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to the hotline voice?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
      </section>
      {/* New plan 9C item 27 (Abraham, Dec 2, 2026): the keypad email endings (catalog by email) */}
      <section className="card mb-6 p-5" id="email-endings" data-email-endings>
        <h2 className="mb-1 text-lg font-extrabold">Email Endings on the Keypad</h2>
        <p className="mb-3 text-sm text-muted">
          Main-menu key 8, catalog by email: the first ending is key 1 and so on; the next key types another ending. The ending menu is one line (catalog_ending in{" "}
          <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>) that says each ending and its key, so a changed list is
          used only once that line&apos;s approved words (or its recording&apos;s words) name exactly these endings and keys. Until then today&apos;s keys stay.
        </p>
        {endingsMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{endingsMsg}</p>}
        <p className="mb-3 text-sm" data-endings-status>
          {endingsNow.live ? (
            <span className="font-semibold text-[#13895C]">In use on the phone.</span>
          ) : (
            <>
              <span className="font-semibold text-coral">Waiting for Abraham:</span> the ending menu does not say this list yet. Suggested words for catalog_ending:{" "}
              <i>{endingMenuWords(endingsNow.list)}</i>
            </>
          )}
        </p>
        <form action={saveEmailEndingsAction} className="grid gap-2 text-sm">
          <label className="grid gap-1">
            <span className="font-semibold">Endings, in Key Order</span>
            <textarea name="phoneEmailEndings" rows={5} defaultValue={endingsNow.list.join("\n")} className="input w-72 font-mono" />
            <span className="text-xs text-muted">One per line, up to {ENDINGS_MAX}. Default: gmail.com, outlook.com, yahoo.com, icloud.com.</span>
          </label>
          <button className="btn-dark w-fit">Save Endings</button>
        </form>
        <form action={undoEmailEndingsAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to the email endings?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
      </section>
      {/* New plan 9C item 31 (Abraham, Dec 2, 2026): what the phone does on a system error */}
      {(() => {
        const e = errorSteps(settings as Record<string, unknown>);
        const rows = [
          ["phoneErrorLine", "phoneErrorAction", e.line, e.action, "A Step Fails (Server or Database Problem)", "tech_error", "Hang Up", "Default: tech_error, the goodbye lines, then hang up."],
          ["phoneUnknownStepLine", "phoneUnknownStepAction", e.unknownLine, e.unknownAction, "An Unknown Step (an Old Link)", "went_wrong", "Main Menu", "Default: went_wrong, then the main menu."],
        ] as const;
        return (
          <section className="card mb-6 p-5" id="errors" data-error-steps>
            <h2 className="mb-1 text-lg font-extrabold">Errors</h2>
            <p className="mb-3 text-sm text-muted">
              What a caller hears and where the call goes when something fails on our side. The line is a recording slot from{" "}
              <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>, where its words are drafted and approved; pick one whose words fit
              the place it goes (tech_error asks the caller to call back later). If the place it goes fails again in the same call, the call ends with the line and the goodbye.
            </p>
            {errorMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{errorMsg}</p>}
            <form action={saveErrorStepsAction} className="grid gap-3 text-sm">
              {rows.map(([lk, ak, line, action, label, dLine, dAction, help]) => (
                <fieldset key={lk} className="grid gap-2 sm:grid-cols-2">
                  <legend className="font-extrabold">{label}</legend>
                  <label className="grid gap-1">
                    <span className="font-semibold">Line</span>
                    <input name={lk} defaultValue={line} placeholder={dLine} className="input font-mono" />
                  </label>
                  <label className="grid gap-1">
                    <span className="font-semibold">Then</span>
                    <select name={ak} defaultValue={action} className="input">
                      {ERROR_ACTIONS.map((a) => <option key={a} value={a}>{ERROR_ACTION_LABELS[a]}{ERROR_ACTION_LABELS[a] === dAction ? " (Default)" : ""}</option>)}
                    </select>
                  </label>
                  <span className="text-xs text-muted sm:col-span-2">{help}</span>
                </fieldset>
              ))}
              <button className="btn-dark w-fit">Save</button>
            </form>
            <form action={undoErrorStepsAction} className="mt-2">
              <ConfirmSubmit message="Undo the last change to errors?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
            </form>
          </section>
        );
      })()}
      {/* New plan 9C item 25 (Abraham, Dec 2, 2026): checkout steps on the phone */}
      {(() => {
        const c = checkoutSteps(settings as Record<string, unknown>);
        const rows = [
          ["phoneCheckoutDirectionsOn", c.directions, "Delivery Instructions Question (Box 34)", "Off: skipped, as when no key is pressed. While box 34 offers the Setup service it always plays."],
          ["phoneCheckoutBreakdownOn", c.breakdown, "What the Total Includes (Box 56)", "Off: the total only, without the breakdown that follows it."],
          ["phoneAddressLookupOn", c.lookup, "Address Lookup by Phone Number", "Off: the address starts with the house number. It runs only where the directory lookup is allowed (today: preview)."],
          ["phoneUnitRequiredOn", c.unitRequired, "Unit Required When the Directory Lists Units", "Off: those addresses get the approved question instead (has a unit number, press 1; if not, press 2), and no unit marks the order Unit not verified."],
          ["phoneCheckoutSmsFirst", c.smsFirst, "Order Texts Question Before the Delivery Instructions (Default Off)", "Off: Box 34, then Box 49, as today. On: Box 49 first. The words do not change; star and silence follow the order in use. Which other steps may move is waiting for Abraham."],
        ] as const;
        return (
          <section className="card mb-6 p-5" id="checkout-steps" data-checkout-steps>
            <h2 className="mb-1 text-lg font-extrabold">Checkout Steps on the Phone</h2>
            <p className="mb-3 text-sm text-muted">Steps that can be switched off. Every one is on by default, as today.</p>
            {checkoutMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{checkoutMsg}</p>}
            <form action={saveCheckoutStepsAction} className="grid gap-3 text-sm">
              {rows.map(([k, now, label, help]) => (
                <div key={k} className="flex items-start gap-2">
                  <Segmented name={k} defaultOn={now} ariaLabel={label} />
                  <span>
                    <span className="font-semibold">{label}</span>
                    <span className="block text-xs text-muted">{help}</span>
                  </span>
                </div>
              ))}
              <button className="btn-dark w-fit">Save Checkout Steps</button>
            </form>
            <form action={undoCheckoutStepsAction} className="mt-2">
              <ConfirmSubmit message="Undo the last change to the checkout steps?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
            </form>
            <div className="mt-3 grid gap-1 text-xs text-muted" data-checkout-locked>
              <p><b>Kept as they are:</b> the tax note, the name, the address and its read-back, the delivery price, the totals, the Terms, the texting number and consent, the payment and the goodbye. The order needs them, and the Terms, texting consent, tax and prices follow the law and the price rules.</p>
              <p><b>The confirmation and receipt offer after payment (Line 5):</b> kept: it tells the caller how they get their confirmation.</p>
              <p><b>The order of the other steps:</b> <span className="font-semibold text-coral">Waiting for Abraham</span> (which steps may move). Each step&apos;s star and recordings lead to the step before it.</p>
            </div>
          </section>
        );
      })()}
      {/* New plan 9C item 28 (Abraham, Dec 2, 2026): welcome back (an unfinished cart from an earlier call) */}
      {(() => {
        const w = welcomeBack(settings as Record<string, unknown>);
        return (
          <section className="card mb-6 p-5" id="welcome-back" data-welcome-back>
            <h2 className="mb-1 text-lg font-extrabold">Welcome Back (Unfinished Cart)</h2>
            <p className="mb-3 text-sm text-muted">
              A caller whose earlier call ended with items still in the cart is offered them again, once per call, with the approved welcome back lines. Never for a
              placed order, and never for dates that have passed or can no longer be booked.
            </p>
            {welcomeMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{welcomeMsg}</p>}
            <form action={saveWelcomeBackAction} className="grid gap-3 text-sm">
              <div className="flex items-center gap-2">
                <Segmented name="phoneWelcomeBackOn" defaultOn={w.on} ariaLabel="Welcome back on" />
                <span className="font-semibold">Welcome Back On (Default On)</span>
              </div>
              <label className="grid gap-1">
                <span className="font-semibold">Earlier Calls Counted</span>
                <input name="phoneWelcomeBackCalls" type="number" min={1} max={WELCOME_CALLS_MAX} defaultValue={w.calls} className="input w-28" />
                <span className="text-xs text-muted">From 1 to {WELCOME_CALLS_MAX}. Default 1: only this number&apos;s last call. With more, the items left in each of those calls are offered together.</span>
              </label>
              <label className="grid gap-1">
                <span className="font-semibold">Days Back</span>
                <input name="phoneWelcomeBackDays" type="number" min={0} max={WELCOME_DAYS_MAX} defaultValue={w.days} className="input w-28" />
                <span className="text-xs text-muted">From 0 to {WELCOME_DAYS_MAX}. Default 0: no limit.</span>
              </label>
              <button className="btn-dark w-fit">Save</button>
            </form>
            <form action={undoWelcomeBackAction} className="mt-2">
              <ConfirmSubmit message="Undo the last change to welcome back?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
            </form>
          </section>
        );
      })()}
      <section className="card mb-6 p-5" id="attractions" data-attraction-lines>
        <h2 className="mb-1 text-lg font-extrabold">Key 2 and Key 6: Recordings per Attraction</h2>
        <p className="mb-3 text-sm text-muted">
          Which recordings play for each attraction: the instructions on main-menu key 2 (one or more slots, played in order) and the line about it on key 6.
          Use recording slot names from <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>, where their words are drafted and approved. Blank keeps today&apos;s line.
          The attractions and their keys are set below; the recorded key 2 and key 6 menus must say them before a change is used.
          Which category each one is: <Link className="font-semibold text-navy underline" href="/admin/catalog/types">Catalog, Item Types</Link>.
        </p>
        {attractionMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{attractionMsg}</p>}
        <form action={saveAttractionLinesAction} className="grid gap-3 text-sm">
          {[...ATTRACTION_TYPES, ...attrAdded].map((t) => {
            const now = attractionLines(settings as Record<string, unknown>, t.key);
            return (
              <fieldset key={t.key} className="grid gap-2 sm:grid-cols-2">
                <legend className="font-extrabold">{t.key.startsWith("c") ? "Added" : `Key ${t.key}`}: {t.label}</legend>
                <label className="grid gap-1">
                  <span className="font-semibold">Instructions (Key 2)</span>
                  <input name={`instr-${t.key}`} defaultValue={now.instr.join(", ")} placeholder={t.instr.join(", ")} className="input font-mono" />
                  <span className="text-xs text-muted">Today: {t.instr.join(", ") || "none (rings customer service)"}</span>
                </label>
                <label className="grid gap-1">
                  <span className="font-semibold">About It (Key 6)</span>
                  <input name={`learn-${t.key}`} defaultValue={now.learn} placeholder={t.learn} className="input font-mono" />
                  <span className="text-xs text-muted">Today: {t.learn || "none (its items only)"}</span>
                </label>
              </fieldset>
            );
          })}
          <button className="btn-dark w-fit">Save Recordings</button>
        </form>
        <form action={undoAttractionLinesAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to these recordings?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
        {/* 9C item 23: add, remove and reorder the attractions; each menu follows the list once its words say it */}
        <h3 className="mb-1 mt-5 font-extrabold" id="attraction-types">Attractions on Keys 2 and 6</h3>
        <p className="mb-2 text-sm text-muted">
          The first is key 1 and so on: 1 jumping balloons, 2 laser tag, 3 paddle boats, or an added attraction by its category (c and its number):{" "}
          {qtyCats.map((c) => `c${c.id} ${c.name}`).join(", ") || "none"}. Each menu is one line (instr_menu for key 2, attraction_choice for key 6, in{" "}
          <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>) that says every attraction and its key, so a changed list is
          used on a menu only once that line&apos;s approved words (or its recording&apos;s words) say exactly this list. Until then today&apos;s three keys stay.
        </p>
        {([["Key 2", attrI, "i"], ["Key 6", attrL, "l"]] as const).map(([name, now, m]) => (
          <p key={m} className="mb-2 text-sm" data-attraction-status={m}>
            {name}:{" "}
            {now.live ? (
              <span className="font-semibold text-[#13895C]">In use on the phone.</span>
            ) : (
              <>
                <span className="font-semibold text-coral">Waiting for Abraham:</span> the menu does not say this list yet. Suggested words:{" "}
                <i>{attractionMenuWords(now.list, m, attrNames)}</i>
              </>
            )}
          </p>
        ))}
        <form action={saveAttractionTypesAction} className="grid gap-2 text-sm">
          <label className="grid gap-1">
            <span className="font-semibold">Attractions, in Key Order</span>
            <textarea name="phoneAttractionTypes" rows={4} defaultValue={attrI.list.join("\n")} className="input w-40 font-mono" />
            <span className="text-xs text-muted">One per line. Default: 1, 2, 3.</span>
          </label>
          <button className="btn-dark w-fit">Save Attractions</button>
        </form>
        <form action={undoAttractionTypesAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to the attractions on keys 2 and 6?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
      </section>
      <section className="card mb-6 p-5" id="address-steps" data-address-steps>
        <h2 className="mb-1 text-lg font-extrabold">Address Steps on the Phone</h2>
        <p className="mb-3 text-sm text-muted">
          The keypad street search compares the first letters of the street name (set below).
        </p>
        {streetMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{streetMsg}</p>}
        <form action={saveStreetMatchesAction} className="grid gap-2 text-sm">
          <label className="grid gap-1">
            <span className="font-semibold">Most Streets Read After a Keypad Street Search</span>
            <input name="phoneStreetMatchesMax" type="number" min={1} max={9} defaultValue={String(settings.phoneStreetMatchesMax ?? "9")} className="input w-28" />
            <span className="text-xs text-muted">From 1 to 9, each with its own key. Default 9. More matches than this: the first ones in A to Z order.</span>
          </label>
          <label className="grid gap-1">
            <span className="font-semibold">Letters Compared in the Keypad Street Search</span>
            <input name="phoneStreetLetters" type="number" min={2} max={8} defaultValue={String(settings.phoneStreetLetters ?? "4")} className="input w-28" />
            <span className="text-xs text-muted">
              From 2 to 8. Default 4. When the line asking for the letters (street_keys_intro, a draft played on preview only) plays and says a number, that
              number is used, so callers always hear the right one.
            </span>
          </label>
          <button className="btn-dark w-fit">Save</button>
        </form>
        <form action={undoStreetMatchesAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to the most streets read?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
        {/* Hotline item 44 (Abraham, Dec 2, 2026): star at once on the house number and unit steps; off by default */}
        <h3 className="mb-1 mt-5 font-extrabold" id="star-house-unit">Star on the House Number and Unit Steps</h3>
        <p className="mb-2 text-sm text-muted">
          The phone can end a typed entry on one key only. Off (default, today): pound ends the house number or unit at once, and star (go back) waits the typing
          time. On: star goes back at once, and pound counts like a digit, so after a short number and pound the caller waits the typing time. The zip, phone
          number and date steps already go back at once on star. <span className="font-semibold text-coral">Waiting for Abraham&apos;s choice.</span>
        </p>
        <form action={saveStarNowHouseUnitAction} className="flex flex-wrap items-center gap-3 text-sm">
          <Segmented name="phoneStarNowHouseUnit" defaultOn={settings.phoneStarNowHouseUnit === true} ariaLabel="Star at once on the house number and unit steps" />
          <span className="font-semibold">Star at Once (Default Off)</span>
          <button className="btn-dark w-fit">Save</button>
        </form>
        <form action={undoStarNowHouseUnitAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to star on the house number and unit steps?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
        {/* New plan 9C item 26: the zip menu's towns */}
        <h3 className="mb-1 mt-5 font-extrabold" id="zip-menu">Zip Menu Towns</h3>
        <p className="mb-2 text-sm text-muted">
          The first zip is key 1 and so on; the next key types another zip. The zip menu is one line (addr_zip in{" "}
          <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>) that says each town, its zip and its key, so a changed
          list is used only once that line&apos;s approved words (or its recording&apos;s words) name exactly this list. Until then today&apos;s keys stay. Only zip codes
          with a street list: {ZIP_CODES.map((z) => `${zipTown(z)} ${z}`).join(", ")}. Another zip code needs its street list first:{" "}
          <span className="font-semibold text-coral">Needs Claude to Connect</span>.
        </p>
        <p className="mb-2 text-sm" data-zip-status>
          {zipNow.live ? (
            <span className="font-semibold text-[#13895C]">In use on the phone.</span>
          ) : (
            <>
              <span className="font-semibold text-coral">Waiting for Abraham:</span> the zip menu does not say this list yet. Suggested words for addr_zip:{" "}
              <i>{zipMenuWords(zipNow.list)}</i>
            </>
          )}
        </p>
        <form action={saveZipMenuAction} className="grid gap-2 text-sm">
          <label className="grid gap-1">
            <span className="font-semibold">Zip Codes, in Key Order</span>
            <textarea name="phoneZipMenu" rows={6} defaultValue={zipNow.list.join("\n")} className="input w-40 font-mono" />
            <span className="text-xs text-muted">One per line. Default: 10950, 10930, 10918, 10992, 10917, 10926.</span>
          </label>
          <button className="btn-dark w-fit">Save Zip Menu</button>
        </form>
        <form action={undoZipMenuAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to the zip menu?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
      </section>
      {/* New plan 9C item 22 (Abraham, Dec 2, 2026): categories that ask the quantity on the phone; off by default */}
      <section className="card mb-6 p-5" id="quantity">
        <h2 className="mb-1 text-lg font-extrabold">Quantity Question</h2>
        <p className="mb-3 text-sm text-muted">
          Blank (default, today): every item goes into the cart as one. A number from 2 to {QTY_MAX}: after the item and its date, the caller is asked how many,
          from 1 to that number, never more than are free that day; one free item is added as one without asking. The question is the qty_ask line in{" "}
          <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>.{" "}
          <span className="font-semibold text-coral">Waiting for Abraham&apos;s words:</span> until he approves that line, only the preview line asks; the live line
          adds one as today.
        </p>
        {qtyMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{qtyMsg}</p>}
        <form action={saveQtyAskAction} className="grid gap-2 text-sm">
          {qtyCats.map((c) => (
            <label key={c.id} className="flex items-center gap-3">
              <input name={`qty_${c.id}`} type="number" min={2} max={QTY_MAX} defaultValue={qtyNow[String(c.id)] ?? ""} className="input w-20" aria-label={`Highest number for ${c.name}`} />
              <span className="font-semibold">{c.name}</span>
            </label>
          ))}
          {!qtyCats.length && <p className="text-muted">No active categories yet.</p>}
          <button className="btn-dark w-fit">Save</button>
        </form>
        <form action={undoQtyAskAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to the quantity question?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
        {/* 9C item 22: key 9 on the categories menu; off by default */}
        <h3 className="mb-1 mt-5 font-extrabold" id="more-categories">More Categories on Key 9</h3>
        <p className="mb-2 text-sm text-muted">
          The categories menu offers keys 1 to 7 (each category&apos;s phone key in{" "}
          <Link className="font-semibold text-navy underline" href="/admin/catalog">Catalog</Link>). On: key 9 lists the active categories with no key from 1 to 7, up to
          nine, each &ldquo;For (category), press (key).&rdquo; Off (default, today): those categories are not on the phone. Now without a key 1 to 7:{" "}
          {moreCats.length ? moreCats.map((c) => c.name).join(", ") : "none"}. <span className="font-semibold text-coral">Waiting for Abraham&apos;s words</span>{" "}
          (cats_more and cats_more_item in Hotline Prompts): until he approves them, only the preview line offers key 9.
        </p>
        <form action={saveCatsMoreAction} className="flex flex-wrap items-center gap-3 text-sm">
          <Segmented name="phoneCatsMore" defaultOn={settings.phoneCatsMore === true} ariaLabel="More categories on key 9" />
          <span className="font-semibold">Key 9 for More Categories (Default Off)</span>
          <button className="btn-dark w-fit">Save</button>
        </form>
        <form action={undoCatsMoreAction} className="mt-2">
          <ConfirmSubmit message="Undo the last change to more categories on key 9?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
        </form>
      </section>
      <section className="card mb-6 p-5" id="texting">
        <h2 className="mb-3 text-lg font-extrabold">Customer Texts</h2>
        <TextingForm everyone={!settings.smsTestOnly} testNumbers={String(settings.smsTestNumbers ?? "").split(/[\n,;]+/).filter(Boolean).map((n) => formatPhone(n)).join("\n")} forwardOn={Boolean(settings.smsForwardEnabled)} forwardPhone={settings.smsForwardPhone ? formatPhone(settings.smsForwardPhone) : ""} />
      </section>
      <section className="card mb-6 p-5" id="after-payment" data-after-payment>
        <h2 className="mb-1 text-lg font-extrabold">After Payment and the Disconnect Check</h2>
        <p className="mb-3 text-sm text-muted">
          After a card payment the caller hears Lines 1 to 5, then the offers question (Line 8), then the goodbye (Line 7), and the call ends. A caller with
          items in the cart who presses nothing for the minutes below hears &ldquo;It sounds like we got disconnected. To continue, press any key.&rdquo; Any key
          returns them to the same step; with no key in the seconds below, the disconnect line plays and the call ends. An empty cart keeps the usual timing.
        </p>
        {ap && <p className={`mb-3 rounded-xl p-3 text-sm font-semibold ${ap.startsWith("Saved") ? "bg-mint/15 text-[#13895C]" : "bg-[#FFE6E4] text-[#C83A2F]"}`} role="status">{ap}</p>}
        <form action={saveAfterPayAction} className="grid gap-3 text-sm">
          <div className="flex items-start gap-2">
            <Segmented name="paidPromoSkipOptedIn" defaultOn={Boolean(settings.paidPromoSkipOptedIn)} ariaLabel="Skip the offers question (Line 8)" />
            <span>Skip the offers question (Line 8) for callers who already get promotional texts. Now: {settings.paidPromoSkipOptedIn ? "on" : "off"}.</span>
          </div>
          <label className="grid gap-1">
            <span className="font-semibold">Minutes of silence with items in the cart before the disconnect check (now {settings.disconnectSilenceMinutes})</span>
            <input name="disconnectSilenceMinutes" defaultValue={settings.disconnectSilenceMinutes} inputMode="numeric" className="input w-28" />
          </label>
          <label className="grid gap-1">
            <span className="font-semibold">Seconds to wait for a key after the disconnect check (now {settings.disconnectCheckSeconds})</span>
            <input name="disconnectCheckSeconds" defaultValue={settings.disconnectCheckSeconds} inputMode="numeric" className="input w-28" />
          </label>
          <button className="btn-dark w-fit">Save</button>
        </form>
      </section>
      <section className="card mb-6 p-5" id="recording">
        <h2 className="mb-3 text-lg font-extrabold">Call Recording</h2>
        <RecordingForm on={settings.callRecording} notice={PROMPTS.recording_notice.text} guard={settings.sensitiveSwitchGuard} phrase={(await import("@/lib/switch-phrase")).shownPhrase("TURN ON CALL RECORDING", (settings as Record<string, unknown>).guardPhraseStyle)} />
      </section>

      <section className="card mb-6 p-5" id="blocking">
        <h2 className="mb-3 text-lg font-extrabold">Caller Blocking</h2>
        <BlockingForm initial={settings.blockedCallers} />
      </section>
      {/* New plan 9C item 32 (Abraham, Dec 2, 2026): withheld caller IDs and what blocked callers get */}
      {(() => {
        const r = blockedCallerRule(settings as Record<string, unknown>);
        return (
          <section className="card mb-6 p-5" id="blocked-callers" data-blocked-callers>
            <h2 className="mb-1 text-lg font-extrabold">Blocked and Withheld Callers</h2>
            <p className="mb-3 text-sm text-muted">
              A withheld line in the block list above blocks every caller whose caller ID is on this list. A blank caller ID always counts as withheld.
            </p>
            {blockedMsg && <p role="status" className="mb-3 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]">{blockedMsg}</p>}
            <form action={saveBlockedCallersAction} className="grid gap-3 text-sm">
              <label className="grid gap-1">
                <span className="font-semibold">Withheld Caller IDs</span>
                <textarea name="phoneWithheldList" rows={6} defaultValue={withheldWords(settings as Record<string, unknown>).join("\n")} className="input w-72 font-mono" />
                <span className="text-xs text-muted">One per line: a word Twilio sends for a hidden number, or a number that stands for one. Default: anonymous, restricted, unknown, unavailable, private and 3 spam numbers.</span>
              </label>
              <label className="grid gap-1">
                <span className="font-semibold">What Blocked Callers Get</span>
                <select name="phoneBlockedAction" defaultValue={r.action} className="input w-72">
                  <option value="busy">Busy Signal (Default)</option>
                  <option value="line">A Line, Then the End of the Call</option>
                  <option value="voicemail">Voicemail</option>
                </select>
                <span className="text-xs text-muted">A busy signal never answers the call. A line and the voicemail answer it.</span>
              </label>
              <label className="grid gap-1">
                <span className="font-semibold">Line for Blocked Callers</span>
                <input name="phoneBlockedLine" defaultValue={r.line} placeholder="recording slot" className="input w-72 font-mono" />
                <span className="text-xs text-muted">
                  A recording slot from <Link className="font-semibold text-navy underline" href="/admin/phone/prompts">Hotline Prompts</Link>, where its words are drafted and approved. Used only with a line.
                </span>
              </label>
              <button className="btn-dark w-fit">Save</button>
            </form>
            <form action={undoBlockedCallersAction} className="mt-2">
              <ConfirmSubmit message="Undo the last change to blocked and withheld callers?" className="btn-ghost px-3 py-1 text-sm">Undo Last Change</ConfirmSubmit>
            </form>
          </section>
        );
      })()}
      <details className="card p-5" data-developer-notes>
        <summary className="cursor-pointer font-bold">Developer Notes: Twilio Phone Number Setup</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">
          <li>Voice → “A call comes in”: <b>Webhook</b>, <code className="rounded bg-bg px-1">{base}/api/voice/incoming</code>, HTTP POST</li>
          <li>Voice → “Call status changes”: <code className="rounded bg-bg px-1">{base}/api/voice/status</code> (releases cart holds when callers hang up)</li>
          <li>Hotline voice: <b>{settings.hotlineVoice ? safeVoice(String(settings.hotlineVoice)) : config.voice()}</b> (Hotline Voice above; blank uses IVR_VOICE)</li>
          <li>“Press 0” rings: <b>{routeSummary(routeTargets(settings), settings.operatorMode)}</b> (edit above)</li>
        </ol>
      </details>
    </div>
  );
}
