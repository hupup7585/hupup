import { codeSwitch } from "@/lib/code-switches";
import { AsyncLocalStorage } from "node:async_hooks";
import { ORDER_NUMBER_OFFSET } from "@/lib/order-number-settings";
import type { CallData } from "@/lib/db/schema";
import twilio from "twilio";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, notInArray, notLike, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config, safeVoice } from "@/lib/config";
import { TZ, addDays, ordinalWord, spokenLongDate, todayISO } from "@/lib/dates";
import { spokenMoney } from "@/lib/money";
import { phoneChargeCents, phoneDepositWords, phonePaidEnough } from "@/lib/phone-deposit";
import { closedDayOffer, friMutzeDays, friMutzeOffered, friMutzePickup, perDayRules } from "@/lib/holiday-rentals";
import { BALLOON_MENU, BALLOON_SECOND_DIGIT_SECONDS, balloonEntry, balloonSlots, balloonSizes, balloonKeyWords, digitWords, slotForKey, slotRecorded } from "@/lib/ivr/balloon-menu";
import { formatPhone, last4, spokenDigits, toE164, usPhone } from "@/lib/phone";
import { logStamp, phonePromoMode, phonePromoOn, readBack, tenDigitNumber } from "@/lib/phone-promo";
import { checkBookable, laserPoolsFor, pickupDateFor } from "@/lib/availability";
import { checkEventDate, dayInfo } from "@/lib/jewish-calendar";
import { customerServiceHours, officeOpenNow, websiteHoursLines } from "@/lib/business-hours";
import { ZIP_CHECK_LINES, zipAnswerLine, zipCheck } from "@/lib/ivr/zip-check";
import { holidayGreetingLine } from "@/lib/ivr/holiday-greeting";
import { isTestCall, testAnnounce, testRingSkip } from "@/lib/ivr/test-call";
import { alertStaff, canReschedule, moveOrder, RS_LINES, rescheduleCheck, rescheduleMode } from "@/lib/ivr/reschedule";
import { vipRoute } from "@/lib/ivr/vip-callers";
import { addSpeech, speakMode, spokenKey as saidKey } from "@/lib/ivr/speak-keys";
import { addRepeat, repeatKey, repeatKeyWords, repeatTarget } from "@/lib/ivr/repeat-key";
import { HOURS_TODAY_LINES, hoursToday, hoursTodayLine, hoursTodayParts } from "@/lib/ivr/hours-today";
import {
  PAYMENT_HOLD_MINUTES,
  phoneHoldMinutes,
  cancelHold,
  editOrderItems,
  getOrderWithItems,
  orderTextPhone,
  getPaymentGroup,
  minutesFromNow,
  orderNumber,
  refreshOrderTotals,
  reserveItem,
  dropOrphanPacks,
  upsertCustomer,
} from "@/lib/orders";
import { payPageLink } from "@/lib/rental-terms";
import { sendEmail, sendSms } from "@/lib/notify";
import { getSettings as getSettingsBase, unwrapValue } from "@/lib/settings";
import { applyOptionRules } from "@/lib/setting-options";
import { withSafeSwitches } from "@/lib/ivr/settings-bools";
/** Phone Line audit (Dec 3, 2026): every switch read on the phone counts "false" and "0" as Off (settings-bools.ts). */
// deep check addendum (Dec 2, 2026): the Owner's option rules for the Phone Line channel apply to every call step (none = as today)
const getSettingsRaw = async () => {
  const base = await getSettingsBase();
  return applyOptionRules(base as unknown as Record<string, unknown>, { channel: "phone" }) as unknown as typeof base;
};
const getSettings = async () => withSafeSwitches(await getSettingsRaw());
import { totalsWithFee } from "@/lib/pricing";
import { deliveryQuote, fallbackQuote, type DeliveryQuote } from "@/lib/delivery-areas";
import { DEFAULT_ZIP, townForZip } from "@/lib/orange-zips";

/** Zip menu (Abraham, Nov 24, 2026): 1 Monroe, 2 Highland Mills, 3 Chester, 4 Washingtonville, 5 Central Valley, 6 Harriman; 7 = type another zip. */
export const ZIP_MENU_KEYS: Record<string, string> = { "1": "10950", "2": "10930", "3": "10918", "4": "10992", "5": "10917", "6": "10926" };
import { placeTracks } from "@/lib/music";
import { placeRule } from "@/lib/music-places";
import { GREETING_FIELDS, boxGreeting, boxRule, parseVmBoxRules, type VmBoxRules } from "@/lib/vm-box-rules";
import { recordTermsAcceptance } from "@/lib/rental-terms";
import { sendMessage } from "@/lib/sms";
import { STEP_LABELS, track, trackStep } from "@/lib/call-journey";
import { alertMissedCall } from "@/lib/owner-alerts";
import { alertSharedPhoneOrder, isSharedNumber } from "@/lib/shared-phones";
import { addressParts, townPhrase } from "@/lib/spoken-address";
import { lookupByPhone, type DirectoryEntry } from "@/lib/directory";
import { makeVmHandlers } from "./vmail";
import { findStreet, streetSlotKey, unitSlotKey } from "@/lib/streets";
import { closestStreet, exactStreet, streetLetterCount, streetsByPrefix, streetsForZip } from "@/lib/street-search";
import { promoConfirmRequestSms, smsTermsV2Active } from "@/lib/sms-terms-v2";
import { requestPromoConfirmation } from "@/lib/sms-reenroll";
import {
  MARKETING_CONFIRMATION_SMS,
  TRANSACTIONAL_FOOTER,
  consentState,
  parseConsentAnswer,
  recordConsent,
  shouldAskMarketing,
  wordingVersion,
  ConsentBlockedError,
  numberStopped,
} from "@/lib/sms-consent";
import { orderPath } from "@/lib/order-path";
import { ensureSession, getSession, updateSession, type CallSession } from "./session";
import { stripePhonePayMode, keypadPayFor, keypadPayOn, paySipUri } from "@/lib/phone-pay";
import { failEmailOnNow } from "@/lib/phonepay-safety";
import { blockIfTooManyCalls, isPhonePayBlocked, phonePayLimits, startPayWatch, startSolaListen, listenOn } from "@/lib/phonepay-watch";
import { PHONEPAY_NOT_REACHED, buildSendDigits, checkPhonePayTry, claimOneTimeDigits, oneTimeDigitsParams, verifyOneTimeDigits, customChargeMadeBy, endMainPayLeg, matchCustomCharge, payQueueName, phonePayDirectDial, phonePayOffered, startPayLegWithMusic, startAttempt, triesSoFar } from "@/lib/sola-phonepay";
import { recentPhoneNotices, solaWaitOn } from "@/lib/sola-wait";
import { pauseRecording, resumeRecording } from "@/lib/call-recording";

/** Pay prompts that must all be approved before keypad payment goes live for every caller. */
/** A card try that never reached Sola (no answer, SIP failure, the queue left): not counted as a try (Dec 1, 2026). */
const NOT_CONNECTED = "not_connected";

/** This call's card tries for the order that reached Sola (counted against the tries per call). */
async function connectedTries(callSid: string, orderId: number): Promise<number> {
  const rows = await db.select({ result: schema.phonepayAttempts.result }).from(schema.phonepayAttempts).where(and(eq(schema.phonepayAttempts.callSid, callSid), eq(schema.phonepayAttempts.orderId, orderId)));
  return rows.filter((r) => r.result !== NOT_CONNECTED).length;
}

const PHONEPAY_PROMPTS = ["pay_hold_secure", "phonepay_paid", "phonepay_retry", "phonepay_retry_last", "phonepay_failed", "phonepay_unclear"] as const;
const PAY_PROMPTS = ["pay_start", "pay_card_number", "pay_expiration", "pay_security_code", "pay_postal_code", "pay_processing", "pay_success", "pay_declined"] as const;
import { countedName, laserSetName, pluralName } from "@/lib/spoken-words";
import { chanukahDayNumber } from "@/lib/hup-calendar/day-names";
import { lastPhoneDate, setPhoneWindow, normalizeSpokenAddress, normalizeSpokenEmail, normalizeSpokenName, parseDateInput } from "./parse";
import { parseMenuPauses } from "@/lib/ivr/menu-pauses";
import { PUCK_VOICE, parseSlotVoices, slotVoiceNow } from "@/lib/slot-voices";
import { liveVoiceLink, nameVoiceLink, voicemailPlayLink } from "@/lib/signed-link";
import { FIRST_TIME_ONLY, menuOrder, type MenuId } from "./menu-order";
import { isPreviewCall } from "./preview";
import { noKeyRules, type EndAction, type NoKeyRules } from "./no-key";
import { silencePath } from "./silence";
import { EMPTY_EDITOR, activeKey, applyLayout, wholeFits, layoutIdFor, parseEditor, onlyNewPlan, stripPauses, type Editor, type KeyDef, type WhenFacts } from "./menu-editor";
import { GO_TO_SCREENS, SCREENS, screenForChoice } from "./screens";
import { infoCatalogAutoreplyOn, catalogText, recordCatalogRequest, sendCatalogEmail } from "@/lib/catalog-send";
import { spellOut, splitSpokenEmail, spokenEmail, spokenLetters, validDomain, validLocal } from "./catalog-keys";
import { boxById, boxForKey, finalizeCallRecordings, mainBox, recordingFinished, saveRecording, saveTranscription, setRecordingState } from "@/lib/voicemail";
import { dndPhones, holdMusicLine, extKeyLive, extraRoute, parseExtraLines, RING_KEYS, ringStepPhones, ringStepsPerRound, extensionNumber, extensionName, lineRingsNow, ringAttempts, ringListFor, staffAnnouncement, type RingKey } from "./routing";
import { newExtLive } from "./new-ext-reach";
import { calendarNow } from "@/lib/clock";
import { CALLBACK_LINES, callbackLines, callbackOfferSeconds } from "@/lib/callback-list";
import { fullListText, hallAddressKey, hallAddressText, hallLetterKey, letterOf, listKeyWords, nameForms, pickHalls, shortListText, WHOLE_HALL_LIST } from "@/lib/ivr/hall-slots";
import { ORDER_STATUS_LINES, callerStatusOrderIds, orderStatusFacts, orderStatusKey, spokenKey } from "@/lib/ivr/order-status";
import { SHABBES_EXTRA_MINUTES, bookingCutoff, bookingLock, erevCandleLighting, isShabbosOrYomTov, localISO, sameDayOpen } from "@/lib/jewish-calendar";
import { blockedCallerRule, matchBlock, parseBlockList, withheldWords } from "./caller-filter";
import { BYE_FOR_NOW_KEY, BYE_FULL_RECORDINGS, MENU_COMBOS, PROMPTS, byeLead, byeLeadKey, clipUrlFor, clipUrls, composeClips, composeMixed, fill, flagPieces, textPieces, type LinePiece, googleLiveOn, liveClips, loadPromptOverrides, promptAudio, promptText, promptWaiting, wholeAtPrice, type PromptKey, type PromptOverrides } from "./prompts";
import { decodeMultitap, titleCase } from "./multitap";
import { startRecording } from "@/lib/call-recording";
import { categoryProducts, itemFreeOn, nearestFreeDay, nearestSize } from "@/lib/alternatives";
import { takenKeys, takenPlan, phoneOffers } from "@/lib/phone-offers";
import { attractionLines, attractionMenuGate, parseAttractionTypes } from "@/lib/attraction-lines";
import { heardWords } from "@/lib/menu-words";
import { effectiveVoiceMode, voiceModeOf, type VoiceMode } from "@/lib/voice-mode";
import { takenOldModeOf, takenSlotToPlay, type TakenOldSlot } from "@/lib/taken-old-slots";
import { welcomeBack } from "@/lib/welcome-back";
import { errorSteps, type ErrorAction } from "@/lib/error-steps";
import { endingKeys, endingMenuHeard } from "@/lib/email-endings";
import { zipMenuHeard, zipMenuKeys } from "@/lib/zip-menu";
import { QTY_MAX, qtyMax } from "@/lib/qty-ask";
import { checkoutOrder, checkoutSteps, type MovableStep } from "@/lib/checkout-steps";
import { DEFAULT_PRONUNCIATIONS, applyPronunciations, pronunciationList, type Pronunciation } from "@/lib/pronunciation";
import { CALLBACK_CALLER_ID, callOutActive, callOutNumber, vmAccessActive, vmAccessCode } from "@/lib/vm-access";
import { STT_HOLD_FILE, googleReadback, runLater, sttActive, transcribeAnswer } from "@/lib/speech-to-text";
import { linkHoldMinutes } from "@/lib/settings";
import { flatPrices as flatPricesOf } from "@/lib/delivery-flat";
import { PHONE_TIMERS, timerValues, type TimerKey } from "@/lib/ivr/timers";

const { categories, products, orders, orderItems } = schema;
type VR = InstanceType<typeof twilio.twiml.VoiceResponse>;
type Gather = ReturnType<VR["gather"]>;

export type Ctx = {
  action: string;
  query: URLSearchParams;
  body: Record<string, string>;
  callSid: string;
  from: string | null;
  session: CallSession | null;
  prompts: PromptOverrides;
};

/* ------------------------------------------------------------------ helpers */


/**
 * 9C item 30: the hotline voice the Owner chose on Phone settings (blank: IVR_VOICE, today Puck) and the speaking speed
 * for lines with no recording (1 = normal). Deep check Dec 2 item 7: kept per reply (keyed by its TwiML response), not
 * in one shared variable, so two calls answered at the same moment never take each other's voice or speed.
 */
const VOICE_OF = new WeakMap<object, { voice: string | null; rate: number }>();
function voiceSet(target: VR | Gather): { voice: string | null; rate: number } {
  return VOICE_OF.get(target) ?? VOICE_OF.get(GATHER_OF.get(target) ?? {}) ?? { voice: null, rate: 1 };
}
/** MN-08: the Owner's voice answer for this request's prompts (as today when not set). */
const VOICE_MODE = new WeakMap<PromptOverrides, VoiceMode>();
const voiceModeNow = (prompts: PromptOverrides): VoiceMode => effectiveVoiceMode(VOICE_MODE.get(prompts) ?? "puck_until_all", googleLiveOn(prompts));
/** M4 alternative: the Owner's voice per slot (slotVoices; no entry = today's). */
const SLOT_VOICE = new WeakMap<PromptOverrides, Record<string, "puck" | "achird">>();
/** 0.75 to 1.5 in steps of 0.05; anything else is normal speed (1). */
export function voiceRate(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0.75 && n <= 1.5 ? Math.round(n * 20) / 20 : 1;
}
function voice(target: VR | Gather) {
  return { voice: (voiceSet(target).voice ?? config.voice()) as never, language: "en-US" as never };
}

export function url(action: string, params: Record<string, string | number | undefined> = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const q = qs.toString();
  return `${config.baseUrl()}/api/voice/${action}${q ? `?${q}` : ""}`;
}

/** Google's spoken spelling (Abraham, Nov 22, 2026): written "Chanukah" / "Chol Hamoed" stay; the voice says these. */
/** Deep check A-25 (Dec 3, 2026): the pronunciation list from Admin (Hotline prompts > Pronunciation), read once per
 *  call; with nothing saved it is today's two words (Chanukah said "Hanukkah", Chol Hamoed said "Hola moed"). */
let PRONOUNCE_NOW: Pronunciation[] = DEFAULT_PRONUNCIATIONS;
export const spokenSpelling = (text: string) => applyPronunciations(text, PRONOUNCE_NOW);

function say(target: VR | Gather, text: string) {
  const t = text.replace(/[ \t]{2,}/g, " ").trim(); // an empty part (box 155 with no description, an add-on with no count) leaves no gap
  if (!t) return;
  const rate = voiceSet(target).rate;
  if (rate === 1) target.say(voice(target), spokenSpelling(t));
  else target.say(voice(target), "").prosody({ rate: `${Math.round(rate * 100)}%` }, spokenSpelling(t));
}

/**
 * A household name said live (Abraham, Nov 25, 2026, 12:36): at the Owner's "Speed for spoken names" (default 1.1, 10
 * percent faster). Only names use this speed. Google makes it in the hotline voice (Puck) through our signed link;
 * without the Google key, the live voice says it with the same speed as SSML.
 */
async function sayName(target: VR | Gather, text: string) {
  const t = text.trim();
  if (!t) return;
  const raw = Number((await getSettings()).nameSpeakingRate);
  const rate = raw >= 0.5 && raw <= 2 ? raw : 1.1;
  // Hotline A item 7: the name's Google audio is made here first (a short limit); Google failed or slow = the computer
  // voice says the name (it was silence: the audio was made only when Twilio fetched the link, and a failure played nothing)
  if (process.env.GOOGLE_TTS_API_KEY) {
    const { nameVoiceReady } = await import("@/lib/name-voice");
    if (await nameVoiceReady(t, rate)) return void target.play(nameVoiceLink(t, rate));
  }
  // deep check Dec 2 item 27: an Admin fallback voice for names ("none" = the hotline voice, today)
  const fb = (await import("@/lib/phone-health")).ttsFallbackVoice((await getSettings()) as Record<string, unknown>);
  target.say(fb ? { voice: fb as never, language: "en-US" as never } : voice(target), "").prosody({ rate: `${Math.round(rate * 100)}%` }, spokenSpelling(t));
}

/** Speak a catalog prompt: uploaded recording if there is one, otherwise the (editable) text. */
/**
 * Item 26 (Abraham, Nov 29, 2026, 10:38 PM; Hark, 12:11 AM, final): "Please make sure someone is home to receive it."
 * plays ONCE per call, right after the booking flow confirms the delivery date (the added line, box25_added), never
 * again after payment. Phone bookings are delivery bookings. The flag is saved on the call after the step.
 */
const SOMEONE_HOME = new WeakMap<PromptOverrides, true>();
function sp(target: VR | Gather, ctx: { prompts: PromptOverrides; session?: { data?: { someoneHomeSaid?: boolean } } | null }, key: PromptKey, vars?: Record<string, string | number>, opts: { draftOk?: boolean } = {}) {
  // New plan 9A item 3 (Abraham, Dec 2, 2026): a wrong key is counted, and plays the line chosen in Admin (or none)
  if (key === "not_valid") {
    WRONG_KEY.add(ctx.prompts);
    const rules = NO_KEY.get(ctx.prompts);
    if (rules) {
      if (!rules.wrongLine) return;
      key = rules.wrongLine as PromptKey;
    }
  }
  spLine(target, ctx, key, vars, opts);
  // Abraham, Nov 30, 2026, 12:56 PM ET (final): the someone-home line no longer plays after the added line; it plays
  // once, at the end of a paid delivery call (the goodbye step)
}
/**
 * Deep check Nov 30, X6: the someone-home line inside a key menu could be cut off by a key (and still count as said).
 * The first time in a call, the added line and the someone-home line play before the keys start (nothing cuts them
 * off); later added lines stay inside the menu as before. True = the added line was said here.
 */
function addedBeforeKeys(_vr: VR, _ctx: Ctx, _a: Parameters<typeof addedVars>[0] | null | undefined): boolean {
  // Abraham, Nov 30, 2026, 12:56 PM ET: the someone-home line moved to the end of a paid call, so nothing has to play
  // before the keys any more; the added line stays inside its menu as before X6
  return false;
}
function spLine(target: VR | Gather, ctx: { prompts: PromptOverrides }, key: PromptKey, vars?: Record<string, string | number>, opts: { draftOk?: boolean } = {}) {
  // Abraham (Phone Recordings): a line waiting for his OK never plays. draftOk: steps only the Owner's own test calls
  // reach (keypad payment in owner_test mode), so he hears the drafts he is reviewing.
  // TTS fallback (Abraham, Dec 2, 2026, 11:54 PM ET): draft wording plays by TTS only with the Owner's switch on (off)
  if (promptWaiting(ctx.prompts, key) && !(opts.draftOk && !keypadPayOn()) && !DRAFT_TTS.has(ctx.prompts)) return;
  if (RETIRED.get(ctx.prompts)?.has(key)) return; // PH-09: retired by the Owner
  // Abraham, Nov 29, 2026, 3:40 PM: a line whose words a changed Admin setting made wrong plays the Owner's choice
  // (new computer voice clip, or split recordings with the value filled in) until its new recording is uploaded
  const flagged = flagPieces(ctx.prompts, key);
  if (flagged) {
    logVoice(ctx.prompts, `${key} (words changed in Admin)`, flagged);
    return void flagged.forEach((p) => ("url" in p ? target.play(p.url) : say(target, p.say)));
  }
  const audio = promptAudio(ctx.prompts, key);
  // "Bye for now!" (Abraham, Nov 29, 2026): one shared recording every time (prompts.ts byeLead)
  // Deep check Nov 29 14:58 V39-7: only Hark's own upload of those three lines has the shared "Bye for now!" inside; a
  // Google voice recording of their words (with Google's own "Bye for now!") is split like every other line
  const googleOnly = !ctx.prompts[key]?.recordingId && Boolean(ctx.prompts[key]?.googleRecordingId);
  if (key !== BYE_FOR_NOW_KEY && !(audio && !googleOnly && BYE_FULL_RECORDINGS.includes(key))) {
    const lead = byeLead(promptText(ctx.prompts, key, vars));
    if (lead !== null) return byeSplit(target, ctx, key, lead);
  }
  if (audio) return void target.play(audio);
  // M4 alternative (Dec 3, 2026): the Owner's voice for this slot (no entry, the starting value: today's below)
  const slotVoice = slotVoiceNow(SLOT_VOICE.get(ctx.prompts)?.[key], googleLiveOn(ctx.prompts));
  if (slotVoice === "achird") {
    liveLine(ctx.prompts, key);
    return void target.play(liveVoiceLink(spokenSpelling(promptText(ctx.prompts, key, vars))));
  }
  if (slotVoice === "puck") {
    liveLine(ctx.prompts, key);
    // this line in Puck, kept on this reply only (deep check Dec 2 item 7: never a shared variable)
    const was = VOICE_OF.get(target);
    VOICE_OF.set(target, { ...voiceSet(target), voice: PUCK_VOICE });
    try {
      if (isGather(target) && process.env.IVR_OPTION_PAUSES !== "off") return sayOptions(target, promptText(ctx.prompts, key, vars));
      return say(target, promptText(ctx.prompts, key, vars));
    } finally {
      if (was) VOICE_OF.set(target, was);
      else VOICE_OF.delete(target);
    }
  }
  // MN-08: the Owner's voice answer (today's unless changed; achird_everywhere only with the paid Google voice on)
  const vm = voiceModeNow(ctx.prompts);
  // Achird for the whole line (Owner switch): put together from Hark's recordings when every part is recorded
  const clips = vars && vm !== "achird_fixed_puck_live" ? composeClips(ctx.prompts, key, vars) : null;
  if (clips) return void clips.forEach((u) => target.play(u));
  // Nov 23, 2026 (Abraham): every recorded piece plays; the live voice only says a piece with no recording yet
  const mixed = composeMixed(ctx.prompts, key, vars ?? {}, { liveValues: vm === "achird_fixed_puck_live" });
  if (mixed) {
    if (vars) logVoice(ctx.prompts, key, mixed);
    return void mixed.forEach((p) => ("url" in p ? target.play(p.url) : vm === "achird_everywhere" ? target.play(liveVoiceLink(spokenSpelling(p.say))) : say(target, p.say)));
  }
  // Option B (Owner switch, off): Google speaks the line in Achird; otherwise the live voice (Puck)
  if (vars && googleLiveOn(ctx.prompts) && vm !== "achird_fixed_puck_live") return void target.play(liveVoiceLink(spokenSpelling(promptText(ctx.prompts, key, vars))));
  // MN-08 achird_everywhere (paid Google voice already on): a fixed line with no recording in Achird too
  if (vm === "achird_everywhere") {
    liveLine(ctx.prompts, key);
    return void target.play(liveVoiceLink(spokenSpelling(promptText(ctx.prompts, key, vars))));
  }
  // Abraham's test calls, Nov 26, 2026, 8:41 PM: every line the computer voice reads is named in the call log, so
  // Admin shows exactly which slots still have no recording on the line (approved and chosen with "Use this one")
  liveLine(ctx.prompts, key);
  // Abraham, Nov 19, 2026: in a menu, a plain half-second pause after each option (Hark's recordings have it)
  if (isGather(target) && process.env.IVR_OPTION_PAUSES !== "off") return sayOptions(target, promptText(ctx.prompts, key, vars));
  say(target, promptText(ctx.prompts, key, vars));
}

/**
 * A laser or ocean balls price line (Abraham, Nov 30, 2026, 10:19 and 10:24 PM ET): "...for only" + price + "press 9."
 * when the price is a discount (half price, the maze price, the 50% second day), "...for" + price (the "<line>_full"
 * line) when the item is charged its full price (a whole number of its full price: one day, or two full days). With
 * his 10:17 PM rule the line's whole old recording plays while the price equals the price it was recorded with.
 * `unitCents` null: always a discount (the maze price).
 */
function spPrice(target: VR | Gather, ctx: { prompts: PromptOverrides }, key: PromptKey, cents: number, unitCents: number | null) {
  // Deep check Nov 30 (06:15 merge check): a third set is always at half price ("...for half price, only"); on a booking
  // priced as two full days its price (2 x half) is a whole number of the one-day price, which picked the full-price line
  const halfPrice = /_third_/.test(key);
  const full = !halfPrice && unitCents !== null && unitCents > 0 && cents > 0 && cents % unitCents === 0;
  const line = (full && `${key}_full` in PROMPTS ? `${key}_full` : key) as PromptKey;
  const whole = wholeAtPrice(ctx.prompts, key, cents);
  if (whole) {
    logVoice(ctx.prompts, `${key} (whole recording, same price)`, [{ url: whole }]);
    return void target.play(whole);
  }
  sp(target, ctx, line, { price: spokenMoney(cents) });
}

const isGather = (t: VR | Gather): t is Gather => t.constructor?.name === "Gather";
/** For tests: the line player. */
export const _speakForTests = (target: VR | Gather, prompts: PromptOverrides, key: PromptKey, vars?: Record<string, string | number>) => sp(target, { prompts }, key, vars);
/** For tests: the Owner's voice answer (MN-08) for these prompts, as handleVoice sets it from the settings. */
export const _setVoiceModeForTests = (prompts: PromptOverrides, mode: VoiceMode) => void VOICE_MODE.set(prompts, mode);
/** For tests: the Owner's voice per slot (M4), as handleVoice sets it from the settings. */
export const _setSlotVoicesForTests = (prompts: PromptOverrides, raw: unknown) => void SLOT_VOICE.set(prompts, parseSlotVoices(raw));

/** A line ending with "Bye for now!": its lead (recording, else the computer voice), a 0.3 s gap, the shared piece. */
export const BYE_GAP_FILE = "/audio/pause-300ms.wav";
function byeSplit(target: VR | Gather, ctx: { prompts: PromptOverrides }, key: string, lead: string) {
  if (lead) {
    const rec = clipUrls(ctx.prompts, [byeLeadKey(key)]);
    if (rec) target.play(rec[0]);
    else {
      liveLine(ctx.prompts, byeLeadKey(key));
      say(target, lead);
    }
    target.play(`${config.baseUrl()}${pauseFile(target, "timerByeGapMs", BYE_GAP_FILE)}`);
  }
  sp(target, ctx, BYE_FOR_NOW_KEY);
}
/** A whole-menu recording that ends with "Bye for now!" plays only once its lead is re-recorded (else its lines play). */
function wholeByeReady(ctx: { prompts: PromptOverrides }, whole: PromptKey): boolean {
  return byeLead(promptText(ctx.prompts, whole)) === null || Boolean(clipUrls(ctx.prompts, [byeLeadKey(whole)]));
}

/**
 * Which parts of a line with changing parts played from a recording and which in the live voice (Abraham, Nov 24, 2026:
 * shown in the call log for every step). Kept per request; handleVoice writes it to the call journey.
 */
const VOICE_LOG = new WeakMap<PromptOverrides, string[]>();
function liveLine(prompts: PromptOverrides, key: string) {
  const list = VOICE_LOG.get(prompts) ?? [];
  list.push(`${key}: computer voice (no recording on the line)`);
  VOICE_LOG.set(prompts, list);
}
function logVoice(prompts: PromptOverrides, key: string, pieces: LinePiece[]) {
  const rec = pieces.filter((p) => "url" in p).length;
  const live = pieces.flatMap((p) => ("say" in p ? [`"${p.say.trim()}"`] : []));
  const list = VOICE_LOG.get(prompts) ?? [];
  list.push(`${key}: ${rec} recorded${live.length ? `, live voice: ${live.join(", ")}` : ", nothing live"}`);
  VOICE_LOG.set(prompts, list);
}

/**
 * "You typed: {value}." / "I heard: {value}." for a street or a unit (Abraham, Nov 24, 2026, bug 5): the street plays its
 * street recording when it is on our list, the unit its unit recording, else its digits and letters one by one, the same
 * parts as the address read-back. Other answers: the usual line.
 */
function readBackLine(g: Gather, ctx: Ctx, key: "typed_back" | "heard", f: Field, value: string) {
  if (f !== "street" && f !== "unit") return sp(g, ctx, key, { value: FIELDS[f].readBack(value) });
  const prefix = promptText(ctx.prompts, key, { value: "" }).replace(/[\s.]+$/, "");
  const pre = clipUrls(ctx.prompts, [`${key}#1`]);
  const listed = f === "street" ? findStreet(value) : null;
  const options: string[][] =
    f === "street"
      ? [[streetSlotKey(listed?.spoken ?? value)]]
      : [[unitSlotKey(value)], value.replace(/[^0-9A-Za-z]/g, "").split("").map((c) => (/\d/.test(c) ? `word:${["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][Number(c)]}` : `letter:${c.toLowerCase()}`))];
  const urls = options.map((k) => clipUrls(ctx.prompts, k)).find(Boolean);
  const pieces: LinePiece[] = [pre ? { url: pre[0] } : { say: prefix }, ...(urls ? urls.map((url) => ({ url })) : [{ say: listed?.spoken ?? value }])];
  logVoice(ctx.prompts, key, pieces);
  pieces.forEach((p) => ("url" in p ? g.play(p.url) : say(g, p.say)));
}

/** Text with numbers, days and times (Key 7 hours): word by word from the recordings, only missing words live. */
function playText(target: VR | Gather, ctx: { prompts: PromptOverrides }, text: string, label = "text") {
  const pieces = textPieces(ctx.prompts, text);
  if (!pieces) {
    logVoice(ctx.prompts, label, [{ say: text }]);
    return say(target, text);
  }
  logVoice(ctx.prompts, label, pieces);
  pieces.forEach((p) => ("url" in p ? target.play(p.url) : say(target, p.say)));
}

/** Splits a menu line after each "press ..." option and puts a half-second pause between them (computer voice). */
export function optionParts(text: string): string[] {
  return text.split(/(?<=\bpress (?:\d+(?: \d)?|star|pound|the star key|the pound key)[.!])\s+/i).map((x) => x.trim()).filter(Boolean);
}

function sayOptions(g: Gather, text: string) {
  optionParts(text).forEach((part, i) => {
    if (i) halfPause(g);
    say(g, part);
  });
}

/** A part said live between recordings (digits, a key): Hark's word clips, else Google Achird, else the live voice. */
function sayLive(target: VR | Gather, ctx: { prompts: PromptOverrides }, text: string) {
  // MN-08 achird_fixed_puck_live: a changing part is always the computer voice (Puck)
  if (voiceModeNow(ctx.prompts) === "achird_fixed_puck_live") return say(target, text);
  const clips = liveClips(ctx.prompts, text);
  if (clips) return void clips.forEach((u) => target.play(u));
  if (googleLiveOn(ctx.prompts)) return void target.play(liveVoiceLink(spokenSpelling(text)));
  say(target, text);
}

/**
 * The one shared back line (Abraham, Nov 20, 2026): after every prompt that asks for a key press, a half-second
 * pause, then "To go back, press star." Star goes back one step. Not on the main menu, typing, address steps, the
 * voicemail offer, the staff voicemail box or the hear-again lines.
 */
/** The shared Confirm ending after a confirm or read-back line (Abraham, Nov 23, 2026): 1 confirms, 2 tries again. */
function confirmEnd(g: Gather, ctx: { prompts: PromptOverrides }) {
  sp(g, ctx, "confirm_ending");
}

function backLine(g: Gather, ctx: { prompts: PromptOverrides }) {
  halfPause(g);
  sp(g, ctx, "book_back");
}

/* The screen editor (Abraham, Nov 26, 2026; src/lib/ivr/menu-editor.ts): loaded once per call step with the prompts. */
const EDITOR = new WeakMap<PromptOverrides, { e: Editor; texts: Record<string, string> }>();
const editorOf = (ctx: { prompts: PromptOverrides }) => EDITOR.get(ctx.prompts) ?? { e: EMPTY_EDITOR, texts: {} };

async function loadEditor(): Promise<{ e: Editor; texts: Record<string, string>; on?: boolean }> {
  try {
    const rows = await db.select().from(schema.appSettings).where(inArray(schema.appSettings.key, ["screenEditor", "customRecordingSlots", "phoneScreensEditorOn", "phoneScreensEditorScope", "phoneScreensOldChangesOn"]));
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    const custom = Array.isArray(get("customRecordingSlots")) ? (get("customRecordingSlots") as { key: string; text: string }[]) : [];
    // New plan 3J item 2: the editor's new controls (a pause after a line) reach callers only with the Owner's switch on
    const sw = unwrapValue(get("phoneScreensEditorOn"));
    const on = sw === true || sw === "true";
    const e = parseEditor(get("screenEditor"));
    // Open question built both ways (Dec 2, 2026): scope "all" + switch off = the phone exactly as built
    const scope = unwrapValue(get("phoneScreensEditorScope"));
    const scopeAll = scope === "all";
    // Deep check MN-02 option c: "split" = two switches, the Nov 26 changes (phoneScreensOldChangesOn, on by default) and
    // the new-plan controls (phoneScreensEditorOn), each on its own
    const oldSw = unwrapValue(get("phoneScreensOldChangesOn"));
    const oldOn = oldSw === undefined || oldSw === null || oldSw === true || oldSw === "true";
    const chosen = scope === "split" ? (on && oldOn ? e : on ? onlyNewPlan(e) : oldOn ? stripPauses(e) : EMPTY_EDITOR) : on ? e : scopeAll ? EMPTY_EDITOR : stripPauses(e);
    return { on, e: chosen, texts: Object.fromEntries(custom.filter((c) => c && c.key && !(c as { retired?: string }).retired).map((c) => [c.key, String(c.text ?? "")])) };
  } catch {
    return { e: EMPTY_EDITOR, texts: {} };
  }
}

/**
 * Any line from the recordings list: a phone line slot plays as everywhere; a line added in Admin plays its chosen
 * recording, else Google voice reads the text typed for it.
 */
function playRef(target: VR | Gather, ctx: { prompts: PromptOverrides }, ref: string) {
  if (ref in PROMPTS) return void sp(target, ctx, ref as PromptKey);
  const rec = clipUrls(ctx.prompts, [ref]);
  if (rec) return void rec.forEach((u) => target.play(u));
  const text = editorOf(ctx).texts[ref];
  if (!text) return;
  if (googleLiveOn(ctx.prompts)) target.play(liveVoiceLink(text));
  else say(target, text);
}

/** The answers to the Owner's "when it plays" choices for this call step (new plan 3B item 1g). */
const WHEN = new WeakMap<PromptOverrides, WhenFacts>();
const whenOf = (ctx: { prompts: PromptOverrides }) => WHEN.get(ctx.prompts);
async function loadWhenFacts(ctx: Ctx) {
  const e = editorOf(ctx).e;
  const asked = new Set(Object.values(e.layouts).flatMap((l) => l.flatMap((x) => (x.when ? [x.when] : []))));
  if (!asked.size) return;
  const facts: WhenFacts = {};
  if (asked.has("cartItems") || asked.has("cartEmpty")) {
    const items = (await cartLines(ctx).catch(() => [])).length > 0;
    facts.cartItems = items;
    facts.cartEmpty = !items;
  }
  if (asked.has("officeOpen") || asked.has("officeClosed")) {
    const open = officeOpenNow(new Date(), await getSettings());
    facts.officeOpen = open;
    facts.officeClosed = !open;
  }
  if (asked.has("knownCaller") || asked.has("newCaller")) {
    // New plan B5 (RS #14): the caller ID matches a saved customer (a hidden number is never known)
    const from = usPhone(ctx.session?.fromNumber ?? ctx.from);
    const known = Boolean(from && (await customerByPhone(from).catch(() => null)));
    facts.knownCaller = known;
    facts.newCaller = !known;
  }
  if (asked.has("firstTime")) facts.seen = ctx.session?.data?.seenScreens ?? [];
  if (asked.has("switchOn")) {
    const st = (await getSettings()) as Record<string, unknown>;
    const keys = Object.values(e.layouts).flatMap((l) => l.flatMap((x) => (x.when === "switchOn" && x.switchKey ? [x.switchKey] : [])));
    facts.switches = Object.fromEntries(keys.map((k) => [k, st[k] === true || st[k] === "true"]));
  }
  WHEN.set(ctx.prompts, facts);
}

/** Menus played this step that have a "first time on this screen only" line (saved to the call after the step). */
const SEEN_NOW = new WeakMap<PromptOverrides, Set<string>>();
function markSeen(ctx: { prompts: PromptOverrides }, layoutId: string) {
  if (!editorOf(ctx).e.layouts[layoutId]?.some((l) => l.when === "firstTime")) return;
  const s = SEEN_NOW.get(ctx.prompts) ?? new Set<string>();
  s.add(layoutId);
  SEEN_NOW.set(ctx.prompts, s);
}

/** The last key wait each step made, so lines added in Admin can play at the end of that screen. */
const LAST_GATHER = new WeakMap<VR, Gather>();

/**
 * A menu's fixed lines (Abraham, Nov 26, 2026): the whole-menu recording (slot whole_<id>) when one is chosen in
 * Admin and these are exactly its lines; else each line on its own, as before ("star" = the shared go-back line with
 * its half pause, "pause" = a half pause).
 */
function menuRun(g: Gather, ctx: { prompts: PromptOverrides }, id: string, parts: readonly string[]) {
  // M8 alternative (Dec 3, 2026): this menu's own pause length, when the Owner set one (none: today's half pause)
  const was = MENU_PAUSE_NOW;
  MENU_PAUSE_NOW = MENU_PAUSE.get(ctx.prompts)?.[id] ?? null;
  try {
    menuRunInner(g, ctx, id, parts);
  } finally {
    MENU_PAUSE_NOW = was;
  }
}
/** M8 alternative: the Owner's pause length per menu (menuPauseMs), and the one of the menu playing now. */
const MENU_PAUSE = new WeakMap<PromptOverrides, Record<string, number>>();
let MENU_PAUSE_NOW: number | null = null;
/** For tests: the Owner's pause per menu (M8), as handleVoice sets it from the settings. */
export const _setMenuPausesForTests = (prompts: PromptOverrides, raw: unknown) => void MENU_PAUSE.set(prompts, parseMenuPauses(raw));
/** For tests: a menu run (M8). */
export const _menuRunForTests = (g: Gather, prompts: PromptOverrides, id: string, parts: readonly string[]) => menuRun(g, { prompts }, id, parts);
function menuRunInner(g: Gather, ctx: { prompts: PromptOverrides }, id: string, parts: readonly string[]) {
  const whole = `whole_${id}` as PromptKey;
  const combo = MENU_COMBOS[id];
  // The Owner's order, on/off and added lines for this menu (Admin > Phone > Screens), else exactly as built
  const run = applyLayout(editorOf(ctx).e.layouts[layoutIdFor(id)], parts, whenOf(ctx), layoutIdFor(id));
  markSeen(ctx, layoutIdFor(id));
  // Hark's review 2, item 1: the combined recording only when what would play is exactly its lines (every line on,
  // none moved or added) and those lines still have the words and recordings it was made for
  if (combo && wholeFits(id, parts, editorOf(ctx).e.layouts[layoutIdFor(id)], ctx.prompts) && wholeByeReady(ctx, whole)) return void sp(g, ctx, whole);
  for (const part of run) {
    if (part === "star") backLine(g, ctx);
    else if (part === "pause") halfPause(g);
    else if (part.startsWith("pause:")) linePause(g, part);
    else playRef(g, ctx, part);
  }
}

/**
 * The customer service hours line (book_r3c, Abraham, Nov 26, 2026): in the bookings menu only. TTS fallback (Abraham,
 * Dec 2, 2026, 11:54 PM ET, replacing "only from its upload"): approved, it plays in the live voice until its recording
 * is uploaded; still waiting for his OK, it is skipped.
 */
function bookHoursOn(ctx: { prompts: PromptOverrides }) {
  if (promptWaiting(ctx.prompts, "book_r3c") && !DRAFT_TTS.has(ctx.prompts)) return false;
  const o = ctx.prompts.book_r3c;
  if (o?.recordingId || o?.audioUrl) return true; // its own upload
  // TTS only: never in place of an uploaded whole bookings-menu recording (its words have no hours line), so that
  // recording keeps playing as today
  return !(ctx.prompts.whole_book?.recordingId || ctx.prompts.whole_book_again?.recordingId);
}
/** Box 148's dates line (Nov 25, 2026, 4:43 PM): off until Abraham approves the exact words (5:50 PM). */
export const PAY_DATES_LIVE = true; // Abraham approved the exact words (Nov 26, 2026, 01:25 ET)
/** After payment: about 3 seconds for a key after Lines 4, 5 and 8 (Abraham, Nov 26, 2026). */
export const PAID_WAIT_SECONDS = 3;

/** A menu made of several recordings, in the order the Owner set in Admin (src/lib/ivr/menu-order.ts). */
async function playMenu(g: Gather, ctx: Ctx, menu: MenuId, items?: (g: Gather) => void | Promise<void>, opts: { firstTime?: boolean } = {}) {
  const order = menuOrder(menu, (await getSettings()).menuOrders).filter((part) => !(FIRST_TIME_ONLY.has(part) && opts.firstTime === false) && !(part === "book_r3c" && !bookHoursOn(ctx)));
  // The bookings menu as one recording (Nov 26, 2026), when chosen and the lines are its lines in its order
  if (menu === "book") {
    const parts = order.map((x) => (x === "book_back" ? "star" : x));
    // the line 1b now plays every time (Nov 26, 2026), so the first-visit combined recording fits coming back too
    for (const id of opts.firstTime === false ? ["book_again", "book"] : ["book"]) {
      if (wholeFits(id, parts, editorOf(ctx).e.layouts.book, ctx.prompts)) return menuRun(g, ctx, id, parts);
    }
  }
  // The bookings menu's order, on/off and added lines from Admin > Phone > Screens (nothing saved: as built)
  const lay = menu === "book" ? editorOf(ctx).e.layouts.book : undefined;
  const run = lay ? applyLayout(lay, order.map((x) => (x === "book_back" ? "star" : x)), whenOf(ctx), "book").map((x) => (x === "star" ? "book_back" : x)) : order;
  if (lay) markSeen(ctx, "book");
  for (const part of run) {
    if (part.startsWith("pause:")) linePause(g, part);
    else if (part === "balloon_items") await items?.(g);
    else if (part === "book_back") backLine(g, ctx);
    else if (!(part in PROMPTS)) playRef(g, ctx, part);
    else sp(g, ctx, part as PromptKey);
  }
}

function pause(target: VR | Gather, seconds = 1) {
  target.pause({ length: seconds });
}

/** New plan 9A item 5: a question set to keypad only in Admin (phoneKeypadOnly), once its keypad line may play here. */
function keypadOnly(ctx: Ctx, f: "name" | "email") {
  if (!(NO_KEY.get(ctx.prompts)?.keypadOnly ?? []).includes(f)) return false;
  const line = f === "name" ? "ask_name_keypad" : "ask_email_keypad";
  return !(process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, line));
}

/** Phone timing (Admin handoff Phase 3): the waits for this request, from Admin; defaults equal the old constants. */
const TIMING = new WeakMap<object, Record<TimerKey, number>>();
/** New plan 9C item 20: this request's voicemail box choices (Admin > Phone > Voicemail Boxes). */
const VM_RULES = new WeakMap<object, VmBoxRules>();
/** New plan 9A item 10: the staff voicemail access code for this request (Admin, star 7 4). */
const ACCESS_CODE = new WeakMap<object, string>();
const accessCodeOf = (ctx: { prompts: PromptOverrides }) => ACCESS_CODE.get(ctx.prompts) ?? "*74";
/** Item 8: the response each key wait belongs to (so a pause inside a menu reads this request's Admin lengths). */
const GATHER_OF = new WeakMap<object, VR>();
/** New plan 9A items 1 to 3: the no-key and wrong-key rules for this request (keyed by its prompts). */
const NO_KEY = new WeakMap<object, NoKeyRules>();
/** PH-09: the lines the Owner retired (Admin "retiredSlots"); they never play. */
const RETIRED = new WeakMap<object, Set<string>>();
/** "Play Draft Wording by TTS" (ttsDraftWording, off): this request's prompts, when the Owner turned it on. */
const DRAFT_TTS = new WeakSet<object>();
/** For tests: as handleVoice sets it from the settings. */
export const _setDraftTtsForTests = (prompts: PromptOverrides, on: boolean) => void (on ? DRAFT_TTS.add(prompts) : DRAFT_TTS.delete(prompts));
/** This request played the wrong-key line (counted after the step, item 3). */
const WRONG_KEY = new WeakSet<object>();
const knownSlot = (k: string) => k in PROMPTS;

/**
 * The ending after no key or too many wrong keys (items 1 to 3): the chosen line first (or none), then hang up, ring the
 * operator (key 0's ring list), a voicemail box, or the main menu.
 */
async function endingAfter(vr: VR, ctx: Ctx, action: EndAction, line: string | null, why: string) {
  if (line) sp(vr, ctx, line as PromptKey);
  const box = NO_KEY.get(ctx.prompts)?.box ?? "main";
  await track(ctx.callSid, "step", `${why}: ${action === "voicemail" ? `voicemail (${box === "main" ? "Main" : `box ${box}`})` : action === "operator" ? "ring the operator" : action === "menu" ? "the main menu" : "call ended"}`).catch(() => undefined);
  if (action === "operator") vr.redirect({ method: "POST" }, url("ring", { k: "0" }));
  else if (action === "voicemail") vr.redirect({ method: "POST" }, url("voicemail", box === "main" ? {} : { x: box }));
  else if (action === "menu") vr.redirect({ method: "POST" }, url("menu"));
  else vr.hangup();
  return vr;
}
function T(vr: VR, key: TimerKey): number {
  return TIMING.get(vr)?.[key] ?? PHONE_TIMERS.find((t) => t.key === key)!.default;
}
/** Deep audit (Timing page, "the quiet that ends a spoken answer, set for each question"): the name and the street
    have their own quiet; 0 (default) = the shared spoken answers quiet, as before. */
function spokenQuiet(vr: VR, f: string): number {
  const own = f === "name" ? T(vr, "timerSpokenSilenceName") : f === "street" ? T(vr, "timerSpokenSilenceStreet") : 0;
  return own || T(vr, "timerSpokenSilence");
}
/** New plan 9A item 6: a checkout question's own wait, or (0) the checkout questions' wait. */
function TC(vr: VR, key: "timerTermsWait" | "timerSmsConsentWait" | "timerPayConsentWait" | "timerPayChoiceWait" | "timerCardRetryWait"): number {
  return T(vr, key) || T(vr, "timerCheckoutAnswer");
}

/**
 * Hotline item 44 (Abraham, Dec 2, 2026): on the fixed-length typing screens (zip, phone numbers) star ends the entry at
 * once. Twilio ends a key wait on one key only, so these screens end on star; pound is still the last of the counted
 * keys (10 digits and pound = 11), so pound still ends the entry at once too. ks=1 marks them: the step always answers,
 * star reaches the screen's own star rule, and no key at all follows the screen's own no-key step (nk, see starKeys).
 */
const STAR_NOW = { finishOnKey: "*", actionOnEmptyResult: true, starNow: true } as const;

/**
 * PH-10 (Dec 2, 2026): star on the house number and unit screens, per screen (Admin "phoneStarHouseMode" and
 * "phoneStarUnitMode"). "default" follows the item 44 switch (phoneStarNowHouseUnit; off = "pound", today). "pound":
 * pound ends the entry, star works after it. "star": star ends and goes back at once, pound counts like a digit.
 * "star_clears": star with nothing typed goes back at once; after digits, star clears them and the question plays again.
 */
export function starModeFor(st: Record<string, unknown>, screen: "house" | "unit"): "pound" | "star" | "star_clears" {
  const v = String(st[screen === "house" ? "phoneStarHouseMode" : "phoneStarUnitMode"] ?? "default");
  if (v === "pound" || v === "star" || v === "star_clears") return v;
  return st.phoneStarNowHouseUnit === true ? "star" : "pound";
}
function keypad(vr: VR, action: string, opts: { numDigits?: number; timeout?: number; finishOnKey?: string; actionOnEmptyResult?: boolean; starNow?: boolean } = {}) {
  if (opts.starNow) action = `${action}${action.includes("?") ? "&" : "?"}ks=1`;
  const g = vr.gather({
    input: ["dtmf"],
    numDigits: opts.numDigits ?? 1,
    timeout: opts.timeout ?? T(vr, "timerNoKey"),
    finishOnKey: opts.finishOnKey ?? "",
    ...(opts.actionOnEmptyResult ? { actionOnEmptyResult: true } : {}),
    action,
    method: "POST",
    // On timeout Twilio falls through to the next verb (our noInput redirect).
  });
  LAST_GATHER.set(vr, g);
  return g;
}

/** "Sunday, November twenty-second": every date the phone reads (Abraham, Nov 18, 2026: the day as an ordinal). */
export function spokenDate(iso: string): string {
  const base = spokenLongDate(iso);
  // P14 (Admin "spokenDateYear", off: Abraham's decided weekday, month and day): the year for a date in a later year
  const year = CALL_OPTS.getStore()?.dateYear === "next_year" && iso.slice(0, 4) > localISO(calendarNow()).slice(0, 4) ? `, ${iso.slice(0, 4)}` : "";
  // P43 (Abraham, Nov 21, 2026, decided): "Sunday, December sixth, the second day of Chanukah" (said "Hanukkah" by the
  // pronunciation list); Admin "phoneSayChanukahDay", off until Abraham confirms
  const n = CALL_OPTS.getStore()?.chanukahDay !== true ? null : chanukahDayNumber(iso);
  return `${base}${year}${n ? `, the ${ordinalWord(n)} day of Chanukah` : ""}`;
}
/** Per-call options read once per step (P14): AsyncLocalStorage, so calls handled at the same time never mix. */
type CallOpts = { dateYear: string; chanukahDay?: boolean };
const CALL_OPTS = new AsyncLocalStorage<CallOpts>();
export const withCallOpts = <T>(opts: CallOpts, fn: () => T): T => CALL_OPTS.run(opts, fn);

/** Booking steps (Abraham, Nov 11): no key pressed -> the same step again; 9 minutes idle the warning, 10 minutes end. */
/** P22: the line numbers (one per line or comma) that ring with no "One moment, please" line first. */
/**
 * New plan F6: the order waits for a staff call back only with "staff_confirm" on, its line approved (or played by
 * text-to-speech on preview), and a caller number staff can call (audit: a hidden or blocked number gets the payment
 * link as today, or nobody could ever reach the caller).
 */
export function staffCallBackFirst(mode: string, lineOk: boolean, from: string | null | undefined): boolean {
  return mode === "staff_confirm" && lineOk && Boolean(usPhone(from ?? ""));
}

export function silentTransferLine(s: Record<string, unknown>, k: string | number): boolean {
  return String(s.transferLineSilentLines ?? "").split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).includes(String(k));
}

function bookNoInput(vr: VR, ctx: Ctx, retryAction: string, retryParams: Record<string, string | number | undefined> = {}) {
  return idleNoKey(vr, ctx, retryAction, retryParams);
}

/** The item is free on that day, and the day is open (not past, not Shabbes/Yom Tov/closed, pickup rules applied). */
/**
 * A line still waiting for Abraham's OK: plays on preview for his test, and on the live line only once approved
 * (unlike draftOk, which also plays on the live line in the Owner-only payment steps).
 */
function spPreviewDraft(target: VR | Gather, ctx: { prompts: PromptOverrides }, key: PromptKey, vars?: Record<string, string | number>) {
  if (process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, key)) return;
  if (promptWaiting(ctx.prompts, key)) say(target, promptText(ctx.prompts, key, vars));
  else sp(target, ctx, key, vars);
}

/**
 * A line waiting for Abraham's OK that must still work now (item taken offers, Nov 25, 2026, 8:08 PM): its exact text in
 * the live voice until approved, then the slot (and its recording) like every line.
 */
function heldLine(target: VR | Gather, ctx: { prompts: PromptOverrides }, key: PromptKey, vars?: Record<string, string | number>) {
  if (promptWaiting(ctx.prompts, key)) say(target, promptText(ctx.prompts, key, vars));
  else sp(target, ctx, key, vars);
}

/** The open day next to a date (closed days skipped), within today and the 3-month limit; null past the limits. */
function openDayNear(date: string, dir: 1 | -1, cal: Awaited<ReturnType<typeof getSettings>>): string | null {
  const today = todayISO();
  const last = lastPhoneDate(today);
  for (let i = 1; i <= 10; i++) {
    const x = addDays(date, dir * i);
    if (x < today || x > last) return null;
    if (checkEventDate(x, cal).ok && sameDayOpen(x, calendarNow(), cal as never)) return x;
  }
  return null;
}

/** Item taken, key 2: the open day before and after if free; else the nearest free dates before and after. */
async function takenDays(p: { id: number; quantity: number }, date: string, cal: Awaited<ReturnType<typeof getSettings>>) {
  const today = todayISO();
  const last = lastPhoneDate(today);
  const b = openDayNear(date, -1, cal);
  const a = openDayNear(date, 1, cal);
  const [okB, okA] = await Promise.all([b ? itemFreeOn(p, b, cal) : false, a ? itemFreeOn(p, a, cal) : false]);
  if (okB || okA) return { near: true, before: okB ? b : null, after: okA ? a : null };
  const inRange = (x: string | null) => (x && x >= today && x <= last ? x : null);
  const o = phoneOffers(cal as Record<string, unknown>); // 9C item 24: days searched before and after (default 60 and 90)
  const [before, after] = await Promise.all([nearestFreeDay(p, date, -1, cal, 1, o.nearestBefore), nearestFreeDay(p, date, 1, cal, 1, o.nearestAfter)]);
  return { near: false, before: inRange(before), after: inRange(after) };
}

/** Speech (plus optional keypad) gather tuned for phone audio. */
function speech(vr: VR, action: string, hints: string, opts: { dtmf?: boolean; numDigits?: number; finishOnKey?: string; partial?: string } = {}) {
  return vr.gather({
    ...(opts.partial ? { partialResultCallback: opts.partial, partialResultCallbackMethod: "POST" } : {}),
    input: opts.dtmf ? ["speech", "dtmf"] : ["speech"],
    action,
    method: "POST",
    language: "en-US",
    speechModel: "phone_call",
    enhanced: true,
    speechTimeout: "auto",
    timeout: T(vr, "timerSpeechWait"),
    hints,
    profanityFilter: false,
    actionOnEmptyResult: true,
    ...(opts.dtmf ? { finishOnKey: opts.finishOnKey ?? "#", numDigits: opts.numDigits } : {}),
  });
}

/** Inside a booking (Abraham, Nov 11): no key -> "Sorry, I didn't catch that..." and the same step again (idle rule). */
function noInput(vr: VR, ctx: Ctx, retryAction: string, retryParams: Record<string, string | number | undefined> = {}) {
  return idleNoKey(vr, ctx, retryAction, retryParams);
}

/*
 * No key pressed (Abraham, Nov 11, 2026).
 * Menus (main menu, information menus, voicemail options, the bookings menu before a booking starts): the whole menu
 * plays again. The call ends only after 3 full plays with no key AND at least 20 seconds since the first play began.
 * Inside a booking (items, between items, details, cart, payment): no 3-play hang-up. After 9 minutes with no key the
 * warning plays; after 10 minutes the call ends. Hanging up in voicemail still keeps the message.
 */
export const MENU_PLAYS_BEFORE_END = 3;
/** System-wide no key (Abraham, Nov 22, 2026): 5 seconds, then the no-choice line and the same screen again. */
export const NO_KEY_SECONDS = 5;
/** The call ends only after 1 full minute with no key, counted from when the screen finished playing. */
export const NO_KEY_END_MS = 60_000;
export const MENU_MIN_SECONDS = 20;
export const IDLE_WARN_MS = 9 * 60_000;
export const IDLE_END_MS = 10 * 60_000;

const encodeTo = (action: string, params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  return { to: action, q: q.toString() || undefined };
};

/** Menus: the fallthrough after a play with no key. np = plays finished, t0 = when the first play started. */
function repeatMenu(vr: VR, ctx: Ctx, action: string, params: Record<string, string | number | undefined> = {}, mainMenuRule = false) {
  // Nov 22, 2026: only the main menu keeps its 3 plays (P23: and the key 5 order options, Hark for Abraham, Dec 4)
  if (action !== "menu" && !mainMenuRule) return idleNoKey(vr, ctx, action, params);
  const np = Number(ctx.query.get("np") || 0) + 1;
  const t0 = Number(ctx.query.get("t0")) || Date.now();
  vr.redirect({ method: "POST" }, url("no-key", { ...encodeTo(action, params), np, t0 }));
  return vr;
}

/**
 * Box 30, the cart's hold ran out on a caller who stopped responding (Abraham, Nov 26, 2026, 13:11 ET; replaces "just
 * hang up"): "It sounds like we got disconnected. To keep the items in your cart, press any key to continue." and the
 * Admin wait (3 seconds). Any key: the items are held again and the caller is back on the exact step (an item taken
 * meanwhile goes to the usual item-taken screen). No key: the items are released, then "The items in your cart will
 * now be released. You can call us back at any time." "Thank you for calling Hup Up Attractions" "Bye for now!" and
 * the call ends. No cart at all: the disconnect line, then the call ends.
 */
async function cartGone(vr: VR, ctx: Ctx) {
  const ids = callCartIds(ctx);
  if (!(await holdableCart(ids))) {
    await track(ctx.callSid, "step", "Cart hold ran out (nothing left to keep): call ended");
    sp(vr, ctx, "no_input_final");
    vr.hangup();
    return vr;
  }
  await track(ctx.callSid, "step", "Cart hold ran out: asked to press a key to keep the items");
  const q = new URLSearchParams(ctx.query);
  const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerCartHoldCheck"), finishOnKey: "", action: url("cart-hold-key", { to: ctx.action, q: q.toString() || undefined }), method: "POST" });
  sp(g, ctx, "cart_hold_check");
  vr.redirect({ method: "POST" }, url("cart-hold-release"));
  return vr;
}

/**
 * 15:00 deep check C23 (Nov 30, 2026): a cancelled order counts as "its hold simply ran out" only when its LAST status
 * change was the timeout release (no staff member, no other reason). The note "Expired hold released" stays on an
 * order for good, so an order released once, held again and then cancelled by staff was offered to be held again.
 * Orders older than the status history keep the note rule.
 */
async function releasedByTimeout(orderIds: number[], ex: { execute: typeof db.execute } = db): Promise<Set<number>> {
  if (!orderIds.length) return new Set();
  const rows = (
    await ex.execute(sql`SELECT DISTINCT ON (order_id) order_id, to_status, user_id, reason FROM order_status_history WHERE order_id IN (${sql.join(orderIds.map((i) => sql`${i}`), sql`, `)}) ORDER BY order_id, id DESC`)
  ).rows as { order_id: number; to_status: string; user_id: number | null; reason: string | null }[];
  const last = new Map(rows.map((r) => [Number(r.order_id), r]));
  return new Set(orderIds.filter((id) => {
    const r = last.get(id);
    return !r || (r.to_status === "CANCELLED" && r.user_id == null && (r.reason == null || r.reason.startsWith("Hold ended")));
  }));
}
const timedOut = (o: { status: string; notes: string | null }) => o.status === "CANCELLED" && /Expired hold released/.test(o.notes ?? "");

/** Something the hold check could keep: an order of this call with items whose hold simply ran out. */
async function holdableCart(ids: number[]): Promise<boolean> {
  for (const id of ids) {
    const full = await getOrderWithItems(id);
    if (!full?.items.length) continue;
    if (full.order.status === "HOLD") return true;
    if (timedOut(full.order) && (await releasedByTimeout([id])).has(id)) return true;
  }
  return false;
}

/** The order ids in this call's cart (every rental day), whatever their status. */
function callCartIds(ctx: Ctx): number[] {
  return [...new Set([...(ctx.session?.data.dayOrderIds ?? []), ...(ctx.session?.orderId ? [ctx.session.orderId] : [])])];
}

/**
 * Hold the cart again after its time ran out (Box 30): every item still free is held for the normal phone hold; an
 * item someone else booked meanwhile comes out of the cart (the first one is returned, for the item-taken screen).
 * Only this call's orders whose hold simply ran out (still HOLD, or released by the hourly tidy-up) are held again.
 */
async function reholdCart(ctx: Ctx): Promise<{ p: number; d: string } | null> {
  const { phoneHoldMinutes, refreshOrderTotals } = await import("@/lib/orders");
  const ids = callCartIds(ctx);
  if (!ids.length) return null;
  const holdMinutes = await phoneHoldMinutes(); // read before the transaction (item 11)
  // Deep check 06:00 M53 (Nov 27, 2026): the whole cart is checked as ONE, in one locked step (items, groups and laser
  // pools locked in id order, like checkout), so two items sharing a unit (the maze group, a laser pool, the same item
  // on two days) can never both be held again when only one is free, and another caller can't take it in between.
  const { lockStock } = await import("@/lib/stock-lock");
  const { recheckOrderLines } = await import("@/lib/recheck-lines");
  const r = await db.transaction(async (tx) => {
    const all = await tx.select().from(orders).where(inArray(orders.id, ids));
    const byTimeout = await releasedByTimeout(all.filter(timedOut).map((o) => o.id), tx as never); // in the same transaction
    const ords = all
      .filter((o) => o.status === "HOLD" || (timedOut(o) && byTimeout.has(o.id)))
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
    if (!ords.length) return { taken: null as { p: number; d: string } | null, kept: [] as number[] };
    const lines = await tx.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, ords.map((o) => o.id)));
    await lockStock(tx, lines.map((l) => l.productId));
    // Out of the count while checked, then each day back in, its items put back one at a time with the ones before counted
    await tx.update(orders).set({ status: "HOLD", holdExpiresAt: sql`now() - interval '1 second'` }).where(inArray(orders.id, ords.map((o) => o.id)));
    let taken: { p: number; d: string } | null = null;
    const kept: number[] = [];
    for (const o of ords) {
      await tx.update(orders).set({ holdExpiresAt: new Date(Date.now() + holdMinutes * 60_000), updatedAt: new Date() }).where(eq(orders.id, o.id));
      const gone = await recheckOrderLines(tx as never, o);
      if (gone.length) taken ??= { p: gone[0].productId, d: o.eventDate };
      const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
      if (Number(left?.n ?? 0) > 0) kept.push(o.id);
      else await tx.update(orders).set({ status: "CANCELLED", holdExpiresAt: null, updatedAt: new Date() }).where(eq(orders.id, o.id));
    }
    return { taken, kept };
  });
  for (const id of r.kept) await refreshOrderTotals(id);
  return r.taken;
}

/** Release this call's cart (Box 30, no key): every order still on hold for this call is released. */
async function releaseCart(ctx: Ctx) {
  const ids = callCartIds(ctx);
  if (!ids.length) return 0;
  const res = await db
    .update(orders)
    .set({ status: "CANCELLED", updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || 'Cart released: the caller did not answer the hold check. '` })
    .where(and(inArray(orders.id, ids), eq(orders.status, "HOLD")))
    .returning({ id: orders.id });
  return res.length;
}

/**
 * Box 48 (Abraham, Nov 25, 2026): "We have {number}." with the digits one at a time, then the existing box 144 ending
 * "If that is correct, press 1. To enter a different number, press 2." (its recording), then the star line.
 */
function box48(g: Gather, ctx: Ctx, e164: string) {
  sp(g, ctx, "phone_heard", { number: spokenPhone(e164) });
  const ending = clipUrls(ctx.prompts, ["text_heard#2"]);
  if (ending) ending.forEach((u) => g.play(u));
  else say(g, (promptText(ctx.prompts, "text_heard", { number: "\u0000" }).split("\u0000")[1] ?? "").replace(/^[\s.]+/, ""));
  backLine(g, ctx);
}

/**
 * Name rules (Abraham, Nov 25, 2026): an address found in the directory uses that household's name (even when another
 * family member calls); not found = the name the caller gave. The caller's own answer is kept to fall back to.
 */
/** PH-29: the Owner's unit rule for a house in the Directory skips the unit question here (never today). */
async function unitAskSkipped(a: { house?: string; street?: string; zip?: string }, units: "units" | "none" | "mixed" | null): Promise<boolean> {
  if (units === null || units === "units" || !a.house || !a.street) return false;
  const how = String(((await getSettings()) as Record<string, unknown>).dirUnitAsk ?? "today");
  if (how === "never") return true; // an entry here has no unit
  if (how === "multi") return (await (await import("@/lib/directory")).directoryUnitCount({ house: a.house, street: a.street, zip: a.zip })) < 2;
  return false;
}

async function applyDirectoryMatch(ctx: Ctx, a: { house: string; street: string; unit: string | null; zip: string }): Promise<"ask" | null> {
  const { matchDirectoryAddress, householdName, directoryHouseholdsAt } = await import("@/lib/directory");
  const data = ctx.session?.data ?? {};
  const callerName = data.dirMatchId ? data.callerName : data.name;
  // PH-29: two households at this very address and unit: the Owner's choice (no match today, ask, or the newest)
  let same = String(((await getSettings()) as Record<string, unknown>).dirSameAddress ?? "none");
  if (same === "ask" && promptWaiting(ctx.prompts, "dir_same_none")) same = "none";
  if (same === "ask") {
    const all = await directoryHouseholdsAt(a);
    if (all.length > 1) {
      await updateSession(ctx.callSid, { data: { dirSame: all.map((e) => e.id), ...(data.dirMatchId ? { name: callerName ?? undefined, nameFromDirectory: undefined, dirMatchId: undefined, callerName: undefined } : {}) } }, ctx.session);
      return "ask";
    }
  }
  const hit = await matchDirectoryAddress({ ...a, same });
  const name = hit ? householdName(hit) : "";
  if (hit && name) {
    await updateSession(ctx.callSid, { data: { name, nameFromDirectory: true, dirMatchId: hit.id, callerName: callerName ?? undefined } }, ctx.session);
    await track(ctx.callSid, "step", `Directory address match: household ${name}${callerName ? ` (the caller said ${callerName})` : ""}`);
  } else if (data.dirMatchId) {
    // The address changed and no longer matches: back to the caller's own name
    await updateSession(ctx.callSid, { data: { name: callerName ?? undefined, nameFromDirectory: undefined, dirMatchId: undefined, callerName: undefined } }, ctx.session);
  }
  return null;
}

/**
 * Box 56 (Abraham, Nov 24, 2026, 21:02): "Your order number is {number}." "Your total is {total}." "That includes
 * {amount} {type}, ... {delivery} for delivery, and {tax} sales tax." One amount and type clip per rental kind (its own
 * subtotal; plural clip for more than one), no quantity. Every recorded piece plays; until the pieces and type clips
 * are recorded, the line is said whole in the live voice.
 */
async function box56(vr: VR, ctx: Ctx, orderId: number, days: { order: { id: number }; items: { productId: number; qty: number; unitPriceCents: number; name: string }[] }[], subtotals: number[], totals: { deliveryFeeCents: number; taxCents: number; totalCents: number }, services: { name: string; amountCents: number }[] = []) {
  const { box56Groups, typeClip, typeSlotKey } = await import("@/lib/box56");
  const ids = [...new Set(days.flatMap((d) => d.items.map((i) => i.productId)))];
  const cats = ids.length ? await db.select({ id: products.id, cat: categories.name, catId: categories.id }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(inArray(products.id, ids)) : [];
  const catOf = new Map(cats.map((c) => [c.id, c.cat]));
  const types = await phoneItemTypes(); // Phase 4: the Owner's category kinds, when set
  const kindOf = new Map(cats.map((c) => [c.id, types.categories[String(c.catId)]]));
  const groups = box56Groups(days.map((d, i) => ({ subtotalCents: subtotals[i] ?? 0, lines: d.items.map((it) => ({ categoryName: catOf.get(it.productId) ?? "", productName: it.name, qty: it.qty, cents: it.qty * it.unitPriceCents, setKind: kindOf.get(it.productId) })) })));
  // The order number is spoken only after the payment is approved (Abraham, Nov 26, 2026): not here, before payment
  void orderId;
  // One discount per order (Abraham, Dec 2, 2026, 12:04 AM): right before the total, only when a discount was left out
  const one = await (await import("@/lib/discount-combine")).oneDiscountNotice(days.map((d) => d.order.id), totals.totalCents);
  if (one) sp(vr, ctx, one.kind === "fourthSunday" ? "one_discount_free_sunday" : "one_discount_personal", { total: spokenMoney(totals.totalCents) });
  sp(vr, ctx, "checkout_total", { total: spokenMoney(totals.totalCents) });
  // 9C item 25: "That includes ..." switched off (Phone settings, Checkout Steps): the total only
  if (!checkoutSteps((await getSettings()) as Record<string, unknown>).breakdown) return void (await track(ctx.callSid, "step", "Box 56: total only (breakdown off)"));
  const piece = (n: number) => clipUrls(ctx.prompts, [`checkout_includes#${n}`]);
  // Hotline A item 36: staff-added services are in the total, so they are in the breakdown too, each as its amount and
  // its own name ("{amount} for {name}", as "for delivery"; no recording, said in the live voice)
  const parts = [
    ...groups.map((g) => ({ amount: spokenMoney(g.cents), clip: typeClip(g), urls: clipUrls(ctx.prompts, [typeSlotKey(g.kind, g.count > 1)]) })),
    ...services.filter((x) => x.amountCents).map((x) => ({ amount: spokenMoney(x.amountCents), clip: `for ${x.name}`, urls: null as string[] | null })),
  ];
  const whole = `${promptText(ctx.prompts, "checkout_includes", { amount: "\u0000", type: "\u0001", delivery: spokenMoney(totals.deliveryFeeCents), tax: spokenMoney(totals.taxCents) })}`.replace("\u0000 \u0001", parts.map((p) => `${p.amount} ${p.clip}`).join(", "));
  await track(ctx.callSid, "step", `Box 56: ${whole}`);
  if (![1, 2, 3].some((n) => piece(n)) && !parts.some((p) => p.urls)) return say(vr, whole);
  // Piece by piece: "That includes", each amount + type clip, the delivery amount, "for delivery, and", the tax, "sales tax."
  const play = (urls: string[] | null, text: string) => (urls ? urls.forEach((u) => vr.play(u)) : say(vr, text));
  const texts = promptText(ctx.prompts, "checkout_includes").split(/\{[a-z0-9_]+\}/i).map((t) => t.trim()).filter((t) => /[a-z]/i.test(t));
  play(piece(1), texts[0] ?? "");
  for (const p of parts) {
    playText(vr, ctx, p.amount, "box 56 amount");
    play(p.urls, p.clip);
  }
  playText(vr, ctx, spokenMoney(totals.deliveryFeeCents), "box 56 delivery");
  play(piece(2), texts[1] ?? "");
  playText(vr, ctx, spokenMoney(totals.taxCents), "box 56 tax");
  play(piece(3), texts[2] ?? "");
}

/** The call to Sola can be placed (Twilio and the hotline number are set). */
async function payLegPossible() {
  const { getTwilio } = await import("@/lib/twilio-client");
  return Boolean(getTwilio() && process.env.TWILIO_PHONE_NUMBER);
}

/**
 * Did this caller agree to order texts (Abraham, Nov 25, 2026)? The order's text number (or the customer's phone, or
 * the number given on this call) has an order-text consent.
 */
async function orderTextsAgreed(ctx: Ctx, orderId: number): Promise<boolean> {
  const full = orderId ? await getOrderWithItems(orderId) : null;
  const phone = (full ? orderTextPhone(full.order, full.customer) : null) ?? ctx.session?.data.phone ?? usPhone(ctx.from);
  if (!phone) return false;
  if ((ctx.session?.data.smsConsent === "yes" || ctx.session?.data.smsConsent === "existing") && (!ctx.session?.data.phone || ctx.session.data.phone === phone)) return true;
  return (await consentState(phone)).transactional?.action === "opt_in";
}

/** The number every text for this order (and its other rental days) goes to from now on. */
async function setOrderTextPhone(orderId: number, phone: string) {
  const [o] = await db.select({ group: orders.paymentGroupId }).from(orders).where(eq(orders.id, orderId)).limit(1);
  const ids = o?.group ? (await db.select({ id: orders.id }).from(orders).where(eq(orders.paymentGroupId, o.group))).map((x) => x.id) : [orderId];
  await db.update(orders).set({ textPhone: phone, updatedAt: new Date() }).where(inArray(orders.id, [...new Set([orderId, ...ids])]));
}

/** A +1 number read in three groups, the same way as the phone read-back ("eight four five, ..."). */
/** PH-25 (b): "Caller ..." for staff before the extension: the caller's number, or name and number (draft words). */
async function callerForStaff(ctx: Ctx, settings: Record<string, unknown>, c: string): Promise<string | null> {
  const how = String(settings.staffWhisperCaller ?? "off");
  if ((how !== "number" && how !== "name_number") || promptWaiting(ctx.prompts, "staff_whisper_caller") || !c) return null;
  const caller = await getSession(c).catch(() => null);
  const from = caller?.fromNumber ?? "";
  if (!/^\+1\d{10}$/.test(from)) return null;
  const name = how === "name_number" ? String((caller?.data as { callerName?: string } | null)?.callerName ?? "").trim() : "";
  const words = name ? `${name}, ${spokenPhone(from)}` : spokenPhone(from);
  return promptText(ctx.prompts, "staff_whisper_caller").replace(/\{caller\}/g, words);
}

function spokenPhone(e164: string) {
  const d = e164.replace(/\D/g, "").slice(-10);
  return `${spokenDigits(d.slice(0, 3))}, ${spokenDigits(d.slice(3, 6))}, ${spokenDigits(d.slice(6))}`;
}

/** Inside a booking: the fallthrough after a step with no key (the idle clock decides). */
function idleNoKey(vr: VR, ctx: Ctx, action: string, params: Record<string, string | number | undefined> = {}) {
  // nk = when the screen first finished with no key (kept while the caller keeps not pressing; a key press drops it)
  vr.redirect({ method: "POST" }, url("idle", { ...encodeTo(action, params), nk: ctx.query.get("nk") ?? undefined }));
  return vr;
}

/** Milliseconds since the caller last pressed a key (or said something), or since the call started. */
function idleMs(ctx: Ctx, now = Date.now()) {
  const last = Number(ctx.session?.data.lastKeyAt) || (ctx.session?.startedAt ? new Date(ctx.session.startedAt).getTime() : now);
  return now - last;
}

/** Back to a step, carrying the menu's no-key count. */
function toStep(vr: VR, ctx: Ctx, extra: Record<string, string | number | undefined> = {}) {
  const to = ctx.query.get("to") || "menu";
  const params = Object.fromEntries(new URLSearchParams(ctx.query.get("q") || ""));
  vr.redirect({ method: "POST" }, url(to, { ...params, ...extra }));
  return vr;
}

/*
 * Disconnect ending (Abraham, Nov 26, 2026, 08:56 to 09:49 ET): a caller with items in the cart who presses nothing for
 * the Admin silence time (3 minutes) hears "It sounds like we got disconnected. To continue, press any key." Any key:
 * back to the exact step. No key within the Admin wait (3 seconds): the disconnect line and the call ends. An empty
 * cart keeps the usual no-key timing. Line 7 plays only at the end of a paid call (Abraham, Nov 26, 2026, 12:27 ET).
 */
async function cartSilence(ctx: Ctx) {
  return (await callOrders(ctx)).length > 0;
}
async function disconnectCheckDue(since: number) {
  const s = await getSettings();
  const m = Number(s.disconnectSilenceMinutes);
  const minutes = Number.isInteger(m) && m >= 1 && m <= 10 ? m : 3; // the same limits as Admin (Hark's review H4)
  return Date.now() - since >= minutes * 60_000;
}
async function disconnectCheck(vr: VR, ctx: Ctx, target?: { to: string; q: string }) {
  const s = await getSettings();
  const w = Number(s.disconnectCheckSeconds);
  const wait = Number.isInteger(w) && w >= 1 && w <= 15 ? w : 3; // the same limits as Admin (Hark's review H4)
  await track(ctx.callSid, "step", "Disconnect check: no key with items in the cart");
  const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: wait, finishOnKey: "", action: url("disconnect-key", { to: target?.to ?? (ctx.query.get("to") || "menu"), q: (target ? target.q : ctx.query.get("q")) || undefined }), method: "POST" });
  sp(g, ctx, "disconnect_check");
  sp(vr, ctx, "no_input_final"); // no key: the disconnect line only, then the call ends (Abraham, 12:27 ET)
  vr.hangup();
  return vr;
}

/** Main menu (Abraham): seconds to wait for a choice after the last menu line. */
export const MENU_WAIT_SECONDS = 3;

/** No choice after the main menu: the main menu prompt again, without the greeting (3 plays and 20 seconds rule). */
function menuNoChoice(vr: VR, ctx: Ctx) {
  return repeatMenu(vr, ctx, "menu");
}

/**
 * A prompt of several lines (the main menu): an uploaded recording plays as one file; spoken from the text, each
 * sentence is said on its own with a half-second pause between them.
 */
function spLines(target: VR | Gather, ctx: { prompts: PromptOverrides }, key: PromptKey) {
  if (promptWaiting(ctx.prompts, key)) return;
  const audio = promptAudio(ctx.prompts, key);
  if (audio) return void target.play(audio);
  const lines = promptText(ctx.prompts, key).split(/(?<=[.!?])\s+|\n+/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((l, i) => {
    say(target, l);
    if (i < lines.length - 1) halfPause(target);
  });
}

/**
 * The day the hotline opens again, as spoken in the closed greeting. Abraham, Nov 30, 2026, 1:00 PM ET: "Saturday night"
 * (the evening after Shabbos) is "Mutze Shabbes" when spoken; Hark's check (5:10 PM ET): on Shabbes callers heard "we
 * will be open again on Saturday at 8:15 PM". An opening on a Saturday evening is always after Shabbos.
 */
export function reopenDay(opens: Date, afterYomTov = false): string {
  const day = opens.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" });
  // ICU can give "24" for midnight: hour 24 is 0
  const hour = Number(opens.toLocaleTimeString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" })) % 24;
  if (day === "Saturday" && hour >= 12) return "Mutze Shabbes";
  // Deep check Dec 2 item 10: the evening a weekday Yom Tov ends is "Mutze Yom Tov" when the Owner chose it
  return afterYomTov && hour >= 12 ? "Mutze Yom Tov" : day;
}
/** "December fifth" (Eastern) for a spoken date after the day name. */
function spokenMonthDay(d: Date): string {
  const long = spokenLongDate(d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
  return long.slice(long.indexOf(",") + 1).trim();
}

/**
 * Shabbes and Yom Tov (Abraham, Nov 14, 2026, choice A): the whole hotline is closed. The closed greeting with the day
 * and time we open again, then the tone; the message goes to the general voicemail (key 9's box). Draft wording: on
 * preview now, on the live line once Abraham approves it. Returns null when the hotline is open (or the greeting waits).
 */
async function hotlineClosed(ctx: Ctx, vr: VR, n = 0, over?: { locked: boolean; reason: "Shabbes" | "Yom Tov" | null; opensAt: Date | null }): Promise<VR | null> {
  const lock = over ?? bookingLock(calendarNow(), await getSettings());
  const st = (await getSettings()) as Record<string, unknown>;
  // Deep check Dec 2 item 10: the closed greeting with the date (draft until Abraham approves it; off by default)
  const datedKey = lock.reason === "Yom Tov" ? "closed_yomtov_greeting_dated" : "closed_shabbos_greeting_dated";
  const dated = st.closedGreetingSaysDate === true && !(process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, datedKey));
  const closedKey = dated ? datedKey : lock.reason === "Yom Tov" ? "closed_yomtov_greeting" : "closed_shabbos_greeting";
  if (!lock.locked) return null;
  if (process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, closedKey)) {
    // Deep check Dec 2 item 9: the closed greeting still waits for Abraham's OK: the Owner's choice (Phone settings):
    // "menu" (today: the call goes on to the menus) or "voicemail" (the general voicemail's own approved greeting and
    // the tone, so nobody browses the menus on Shabbes or Yom Tov)
    if (String((await getSettings()).closedGreetingFallback ?? "menu") !== "voicemail") return null;
    await updateSession(ctx.callSid, { data: { missed: "closed" } }, ctx.session);
    await track(ctx.callSid, "step", `${lock.reason ?? "Shabbes"}: the closed greeting waits for approval, so the general voicemail`).catch(() => undefined);
    return back(vr, "voicemail", { x: "9" });
  }
  const opens = lock.opensAt ?? new Date();
  const vars = {
    day: reopenDay(opens, lock.reason === "Yom Tov" && String(st.reopenNameAfterYomTov ?? "weekday") === "mutzeYomTov"),
    date: spokenMonthDay(opens),
    time: opens.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }),
  };
  await updateSession(ctx.callSid, { outcome: "voicemail", data: { missed: "closed" } }, ctx.session);
  // Shabbes (candle lighting until 2 minutes after Rabbeinu Tam) and Yom Tov: the closed message, the tone, the general
  // voicemail; no key works (pound skips the message to the tone, as in every voicemail greeting)
  const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerClosedKey"), finishOnKey: "#", actionOnEmptyResult: true, action: url("closed-key", { n: n || undefined }), method: "POST" });
  sp(g, ctx, closedKey, vars, { draftOk: true });
  const live = await vmBoxLive("9"); // S18: a switched-off box 9 uses Main
  // Deep check Nov 29 03:00 T17: box 9 and Main both switched off: the safety line and the end of the call, as the
  // voicemail step does, never a message into a switched-off box
  if (!live.box.enabled) return vmOffLine(ctx, vr);
  return vmRecord(vr, live.box, "closed");
}

/** Every voicemail that could take the message is switched off: the safety line ("voicemail_off"), then hang up. */
async function vmOffLine(ctx: Ctx, vr: VR): Promise<VR> {
  await track(ctx.callSid, "step", "Voicemail switched off (and the main voicemail too): safety line, call ended").catch(() => undefined);
  sp(vr, ctx, "voicemail_off");
  vr.hangup();
  return vr;
}

/**
 * Address tries (Abraham, Nov 27, 2026, 12:47 AM): each failed street search or map lookup counts. After the number of
 * tries set in Admin (5), the caller goes back to the address-method menu (lookup by phone number or by hand) to choose
 * again, never to customer service; the count starts over. Unlimited rounds. A failed lookup is never saved on the
 * order as "address not found". Returns the redirect when the limit is reached, otherwise null.
 */
async function addressTryFailed(ctx: Ctx, vr: VR, why: string): Promise<VR | null> {
  const s = await getSettings();
  const limit = Math.max(1, Number(s.addressTriesBeforeMenu) || 5);
  const n = Number(ctx.session?.data.addrFails ?? 0) + 1;
  await track(ctx.callSid, "step", `Address try ${n} of ${limit} failed (${why})`).catch(() => undefined);
  if (n < limit) {
    await updateSession(ctx.callSid, { data: { addrFails: n } }, ctx.session);
    return null;
  }
  await updateSession(ctx.callSid, { data: { addrFails: 0, lookupDone: undefined, street: undefined, house: undefined, unit: undefined, zip: undefined, town: undefined, address: undefined } }, ctx.session);
  return (await lookupOn()) ? back(vr, "addr-lookup") : back(vr, "addr-house");
}

/** Typed phone numbers that are not valid before the caller goes one step back (Hotline A item 57). */
export const TYPED_NUMBER_TRIES = 3;

/** Customer service, as bookings key 0: its line rings in its own hours; otherwise the customer service closed steps. */
async function toCustomerService(vr: VR) {
  return (await lineRingsNowFor("4", await getSettings(), new Date(), { hoursOnly: true })) ? back(vr, "ring", { k: "4" }) : back(vr, "cs-closed");
}

/** Out-of-area answers in a row before the caller is put through to customer service (Hotline A item 52). */
export const OUTSIDE_AREA_TRIES = 3;

/**
 * Hotline A item 52 (Dec 2026): "We do not deliver to this area" had no limit and no person to ask. Each out-of-area
 * address counts; the third goes to customer service (bookings key 0's rule). The step itself offers key 0 too.
 */
async function outsideArea(ctx: Ctx, vr: VR) {
  const n = Number(ctx.session?.data.outsideTries ?? 0) + 1;
  await updateSession(ctx.callSid, { data: { outsideTries: n } }, ctx.session);
  const most = T(vr, "timerOutsideAreaTries"); // long list C: Admin (3 to start)
  await track(ctx.callSid, "step", `Address outside the area (${n} of ${most})`).catch(() => undefined);
  if (n >= most) {
    await updateSession(ctx.callSid, { data: { outsideTries: 0 } }, ctx.session);
    return toCustomerService(vr);
  }
  return back(vr, "addr-outside");
}

/** "Almost done!" then box 56 (the order total), right after Box 49 (Nov 25 and 27, 2026). */
function toFinalize(vr: VR, ctx: Ctx) {
  sp(vr, ctx, "almost_done");
  return back(vr, "finalize");
}

/*
 * Audit (item 25, "the order of the steps"; which steps may move is a question for Abraham): the Owner can ask the
 * order texts question (Box 49) before the delivery instructions question (Box 34). Off (default): Box 34, then Box 49,
 * as today. Neither line names the other, so no words change; star, silence and skips follow the order in use.
 */
async function smsFirst() {
  const o = checkoutOrder((await getSettings()) as Record<string, unknown>);
  return o.indexOf("sms") < o.indexOf("directions");
}
/* PH-16: the steps after the address, in the order in use (checkoutOrder; "fixed" = today). */
async function orderInUse(ctx: Ctx, opts: { keepAccepted?: boolean } = {}): Promise<MovableStep[]> {
  const o = checkoutOrder((await getSettings()) as Record<string, unknown>);
  // the Terms move only while the Terms flow is on and not yet accepted on this call; otherwise inside the total step
  const termsOn = o.includes("terms") && (await (await import("@/lib/terms-scope")).termsOnFor("phone")); // WB-49
  return o.filter((x) => x !== "terms" || (termsOn && (opts.keepAccepted || !ctx.session?.data.termsAccepted)));
}
function goStep(vr: VR, ctx: Ctx, step: MovableStep | undefined) {
  if (step === "directions") return back(vr, "directions");
  if (step === "sms") return back(vr, "sms-consent");
  if (step === "terms") return back(vr, "terms");
  return toFinalize(vr, ctx);
}
/** The step after "step" in the order in use (the total next after the last). */
async function stepAfter(vr: VR, ctx: Ctx, step: MovableStep) {
  const o = await orderInUse(ctx, { keepAccepted: true });
  const i = o.indexOf(step);
  const next = i < 0 ? undefined : o.slice(i + 1).find((x) => x !== "terms" || !ctx.session?.data.termsAccepted);
  // New plan F12 (RS 10.3): the site questions (surface, power) before the total, once a call (off; draft words)
  if (!next && !ctx.session?.data.siteAsked && (await siteQuestionsOn(ctx))) return back(vr, "site-surface");
  return goStep(vr, ctx, next);
}
/** New plan F12: Admin "phoneSiteQuestions" on and both questions' words approved (or drafts played by TTS). */
async function siteQuestionsOn(ctx: Ctx) {
  if (((await getSettings()) as Record<string, unknown>).phoneSiteQuestions !== true) return false;
  return DRAFT_TTS.has(ctx.prompts) || (!promptWaiting(ctx.prompts, "site_surface") && !promptWaiting(ctx.prompts, "site_power"));
}
const SITE_SURFACE: Record<string, string> = { "1": "grass", "2": "concrete, asphalt or pavers", "3": "indoors", "4": "not sure" };
const SITE_POWER: Record<string, string> = { "1": "yes", "2": "no", "3": "not sure" };
/** New plan F12: the caller's site answers on each held order of this call (the order's notes, for staff). */
async function saveSiteNotes(ctx: Ctx, surface: string | undefined, power: string | undefined) {
  const line = `Site (phone): surface ${surface ?? "no answer"}; power nearby ${power ?? "no answer"}.`;
  for (const o of await callOrders(ctx)) {
    // audit: a repeated step (a Twilio retry) replaces the call's earlier site line instead of adding a second one
    const kept = String(o.order.notes ?? "").split("\n").filter((l) => !l.startsWith("Site (phone):")).join("\n").trim();
    await db.update(orders).set({ notes: kept ? `${kept}\n${line}` : line }).where(eq(orders.id, o.order.id));
  }
}
/** Star: the step before "step" in the order in use (the address read-back before the first). */
async function stepBefore(vr: VR, ctx: Ctx, step: MovableStep) {
  const o = await orderInUse(ctx);
  const i = o.indexOf(step);
  const prev = i > 0 ? o[i - 1] : undefined;
  if (!prev) return back(vr, "addr-readback");
  if (prev === "sms") return back(vr, "sms-consent", { n: 1 });
  return goStep(vr, ctx, prev);
}
/** Star on Box 34: the step before it; Box 49 only when it was answered on this call (as before). */
async function directionsStar(vr: VR, ctx: Ctx) {
  const o = await orderInUse(ctx);
  const prev = o[o.indexOf("directions") - 1];
  const asked = ctx.session?.data.smsConsent === "yes" || ctx.session?.data.smsConsent === "no";
  if (prev === "sms" && !asked) return back(vr, "addr-readback");
  return stepBefore(vr, ctx, "directions");
}
/** The first of the steps, right after the address is saved. */
async function toPairStart(vr: VR, ctx: Ctx) {
  return goStep(vr, ctx, (await orderInUse(ctx))[0]);
}
/** After Box 34 (answered, skipped or switched off). */
async function afterDirections(vr: VR, ctx: Ctx) {
  return stepAfter(vr, ctx, "directions");
}
/** After Box 49 (answered, skipped or no number). */
async function afterSms(vr: VR, ctx: Ctx) {
  return stepAfter(vr, ctx, "sms");
}

/* ---- Hold music while staff are rung (Abraham, Nov 27, 2026, 1:20 AM) ---- */

const staffQueueName = (callerSid: string) => `staff-${callerSid}`;

/** Music is chosen for staff waits (Music page), or the default song "2 Phone Holding Music" is uploaded. */
async function staffHoldReady(): Promise<boolean> {
  const { placeTracks } = await import("@/lib/music");
  return (await placeTracks("staff")).length > 0;
}

/**
 * P29 (Abraham through Hark, Dec 3, 2026, 11:37 PM ET; 20 seconds per the correction): with hold music on and Admin
 * "staffWaitP29" on, the music starts at once (never a ringing sound), staff phones are tried one at a time in the
 * staff order, each for timerStaffP29Ring seconds even when rejected, then timerStaffP29Gap seconds, then the next;
 * after the last phone's full time the caller goes to voicemail.
 */
function staffWaitP29On(settings: Record<string, unknown>): boolean {
  return Boolean(settings.staffHoldMusicOn) && settings.staffWaitP29 !== false;
}
export const P29_CLOCK = { sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };
/**
 * Phone audit (Dec 4, 2026): the staff phones of this call, in order, saved when its first phone rang, so a change to
 * the list during the call (Do Not Disturb, an Admin edit) never skips or repeats a phone; until saved, today's list.
 */
function p29Phones(data: unknown, settings: Awaited<ReturnType<typeof getSettings>>, k: RingKey, from: string | null | undefined): string[] {
  const saved = (data as { p29Phones?: string[] } | undefined)?.p29Phones;
  if (Array.isArray(saved) && saved.length) return saved;
  return ringableTargets(ringListFor(settings, k, (data as { ringFirst?: string } | undefined)?.ringFirst), from).map((t) => t.phone);
}

/** P33 option 3: a whole extension number typed at the main menu rings it; a single key goes on as today. */
async function ext33Typed(ctx: Ctx, vr: VR, raw: string | undefined): Promise<{ vr?: VR; d: string | undefined }> {
  if (!raw || newExtLive((await getSettings()) as Record<string, unknown>, ctx.prompts) !== "typed") return { d: raw };
  const d = raw.replace(/#$/, "");
  if (d.length <= 1) return { d };
  // phone audit (Dec 4, 2026): only an extension with a line to ring; anything else is the first key pressed, as the
  // main menu takes it today (a fast caller pressing 1 twice still reaches bookings)
  const n = extraRoute((await getSettings()) as Record<string, unknown>, d) ? d : undefined;
  await track(ctx.callSid, "step", n ? `Main menu: typed extension ${n}` : `Main menu: typed ${d}, not an extension: key ${d[0]}`, { key: d }, "menu-choice");
  if (n) return { vr: back(vr, "ext", { n }), d };
  return { d: d[0] };
}

/** P29: once phone i's time (and the gap) is over, phone i + 1, or voicemail after the last. Claimed once per phone. */
async function p29Next(callerSid: string, k: RingKey, i: number) {
  const claimed = await db.transaction(async (tx) => {
    const r = await tx.execute(sql`SELECT data, status FROM call_sessions WHERE call_sid = ${callerSid} FOR UPDATE`);
    const row = r.rows[0] as { data?: CallData; status?: string } | undefined;
    const data = (row?.data ?? {}) as CallData & { p29Done?: number[] };
    if (data.staffBridged || data.callerLeftQueue || data.staffQueueDone || row?.status === "completed") return false;
    if ((data.p29Done ?? []).includes(i)) return false;
    await tx.execute(sql`UPDATE call_sessions SET data = ${JSON.stringify({ ...data, p29Done: [...(data.p29Done ?? []), i] })}::jsonb WHERE call_sid = ${callerSid}`);
    return true;
  });
  if (!claimed) return;
  const s = await getSession(callerSid);
  if (s?.data?.staffBridged || s?.data?.callerLeftQueue || s?.data?.staffQueueDone) return;
  const settings = await getSettings();
  const count = p29Phones(s?.data, settings, k, s?.fromNumber).length;
  // Phone audit (Dec 4, 2026): a phone that cannot be rung (a bad number) is skipped; the next one is tried, and
  // voicemail only once no phone is left
  if (i + 1 < count && (await lineRingsNowFor(k, settings))) {
    for (let j = i + 1; j < count; j++) if (await startStaffLegs(callerSid, k, j, settings, true)) return;
  }
  await updateSession(callerSid, { data: { missed: "no_answer" } });
  const { getTwilio } = await import("@/lib/twilio-client");
  await getTwilio()?.calls(callerSid).update({ url: url("voicemail", { x: k }), method: "POST" }).catch((e) => console.error("[staff hold] voicemail", e));
}

/** P29: when phone i's leg ends (answered and done, rejected, no answer), wait out its full time and the gap first. */
async function p29AfterLeg(callerSid: string, k: RingKey, i: number) {
  const settings = (await getSettings()) as Record<string, unknown>;
  const tv = timerValues(settings);
  const s = await getSession(callerSid);
  const at = Number((s?.data as { p29At?: number } | undefined)?.p29At ?? Date.now());
  const count = p29Phones(s?.data, settings as never, k, s?.fromNumber).length;
  const last = i + 1 >= count;
  // Phone audit (Dec 4, 2026): a phone that answered past its ring time (the announcement and press-1 waits) still gets
  // the full gap before the next phone
  const wait = Math.max(at + tv.timerStaffP29Ring * 1000, Date.now()) + (last ? 0 : tv.timerStaffP29Gap * 1000) - Date.now();
  if (wait <= 0) return p29Next(callerSid, k, i);
  const { runLater } = await import("@/lib/speech-to-text");
  runLater(async () => {
    await P29_CLOCK.sleep(wait);
    await p29Next(callerSid, k, i);
  });
}

/** Ring step i of line k for a caller waiting in the staff queue: one REST call per number (all of them at once in
 *  "ring all" mode). Returns false when nothing could be started (then the usual direct ring is used). */
async function startStaffLegs(callerSid: string, k: RingKey, i: number, settings: Awaited<ReturnType<typeof getSettings>>, p29Opt?: boolean): Promise<boolean> {
  const { getTwilio } = await import("@/lib/twilio-client");
  const client = getTwilio();
  const from = process.env.TWILIO_PHONE_NUMBER;
  if (!client || !from) return false;
  if ((await import("@/lib/preview-write-guard")).previewRefuses("outgoing staff ring call")) return false; // WF-4
  const s = await getSession(callerSid);
  const list = ringListFor(settings, k, s?.data?.ringFirst);
  const targets = ringableTargets(list, s?.fromNumber);
  if (!targets.length) return false;
  // Phone audit (Dec 4, 2026): P29 is decided once per call, on the hold-music path only (a line without hold music
  // keeps its ringing; turning the switch on or off mid-call does not change a call already waiting)
  const p29 = p29Opt ?? Boolean((s?.data as { p29Mode?: boolean } | undefined)?.p29Mode);
  const phones = p29 ? p29Phones(s?.data, settings, k, s?.fromNumber) : [];
  if (p29 && i >= phones.length) return false;
  // P29: one staff phone at a time, in the call's saved order, each for the Admin seconds; a phone taken off the list
  // since (Do Not Disturb) is skipped like a phone that cannot be rung
  const p29Target = p29 ? targets.find((t) => t.phone === phones[i]) : undefined;
  if (p29 && !p29Target) return false;
  const ring = p29 ? [{ ...p29Target!, ringSeconds: timerValues(settings as Record<string, unknown>).timerStaffP29Ring }] : ringStepPhones(list.mode, targets, i, false);
  const legs: string[] = [];
  for (const t of ring) {
    try {
      const leg = await client.calls.create({
        to: t.phone,
        from,
        url: url("staff-leg", { c: callerSid, k }),
        method: "POST",
        statusCallback: url("staff-leg-status", { c: callerSid, k, i }),
        statusCallbackMethod: "POST",
        statusCallbackEvent: ["completed"],
        timeout: t.ringSeconds,
      });
      legs.push(leg.sid);
    } catch (e) {
      console.error("[staff hold] could not ring", e);
    }
  }
  if (!legs.length) return false;
  if (!s) return true;
  // Deep check 06:00 M42 (Nov 27, 2026): the new round's legs are saved under the row lock, never from the copy read
  // before ringing, and a leg that already ended while the calls were being placed (a wrong number fails in a second)
  // is left out; when every leg of the round already ended, the next round starts here (it never stalls)
  let gone = false;
  const live = await db.transaction(async (tx) => {
    const r = await tx.execute(sql`SELECT data, status FROM call_sessions WHERE call_sid = ${callerSid} FOR UPDATE`);
    const row = r.rows[0] as { data?: CallData; status?: string } | undefined;
    const data = (row?.data ?? {}) as CallData;
    // Phone audit (Dec 4, 2026): the caller hung up while these phones were being called: they are stopped at once
    if (data.callerLeftQueue || data.staffQueueDone || row?.status === "completed") {
      gone = true;
      return [] as string[];
    }
    const ended = new Set(data.endedLegs ?? []);
    const keep = legs.filter((x) => !ended.has(x));
    const { staffBridged: _b, ...rest } = data;
    await tx.execute(sql`UPDATE call_sessions SET data = ${JSON.stringify({ ...rest, staffLegs: keep, ringStart: Date.now(), p29Mode: p29, ...(p29 ? { p29I: i, p29At: Date.now(), p29Phones: (data as { p29Phones?: string[] }).p29Phones?.length ? (data as { p29Phones?: string[] }).p29Phones : phones } : {}) })}::jsonb WHERE call_sid = ${callerSid}`);
    return keep;
  });
  if (gone) {
    for (const sid of legs) await client.calls(sid).update({ status: "completed" }).catch(() => undefined);
    return true; // nothing more to do for a caller who left
  }
  if (s.data) {
    s.data.staffLegs = live;
    delete s.data.staffBridged;
    Object.assign(s.data, { p29Mode: p29 }, p29 ? { p29I: i, p29At: Date.now(), p29Phones: (s.data as { p29Phones?: string[] }).p29Phones?.length ? (s.data as { p29Phones?: string[] }).p29Phones : phones } : {});
  }
  if (!live.length) await (p29 ? p29AfterLeg(callerSid, k, i) : nextStaffRound(callerSid, k, i));
  return true;
}

/** Item 28: Twilio says the caller's call has ended (completed, canceled, busy, failed, no-answer). Unknown = false. */
async function callerGone(callerSid: string): Promise<boolean> {
  try {
    const { getTwilio } = await import("@/lib/twilio-client");
    const client = getTwilio() as unknown as { calls?: (sid: string) => { fetch?: () => Promise<{ status?: string }> } } | null;
    const call = client?.calls?.(callerSid);
    if (!call?.fetch) return false;
    const c = await call.fetch();
    return ["completed", "canceled", "busy", "failed", "no-answer"].includes(String(c?.status ?? ""));
  } catch {
    return false;
  }
}

/** The staff member takes the call: joined to the waiting caller; every other ringing staff phone stops. */
async function bridgeStaff(vr: VR, callerSid: string, legSid: string): Promise<VR> {
  // Deep check 06:00 M43 (Nov 27, 2026): one database step claims the call, so when two staff press 1 at the same
  // moment exactly one is joined (before, both could claim it and each hung up the other's phone)
  // Hotline A item 28: a caller who already hung up (or left the queue) is never "joined": staff pressing 1 just after
  // the hang-up got an empty queue. The queue exit's marks are checked in the same step, and Twilio is asked whether
  // the caller's call is still live (a free look-up; if Twilio can't be asked, the marks decide, as before)
  const gone = await callerGone(callerSid);
  const r = gone
    ? { rows: [] }
    : await db.execute(sql`
    UPDATE call_sessions SET data = jsonb_set(COALESCE(data, '{}'::jsonb), '{staffBridged}', to_jsonb(${legSid}::text))
    WHERE call_sid = ${callerSid} AND COALESCE(data->>'staffBridged', '') = '' AND status <> 'completed'
      AND COALESCE(data->>'callerLeftQueue', '') <> 'true' AND COALESCE(data->>'staffQueueDone', '') <> 'true' RETURNING call_sid`);
  if (!r.rows.length) {
    vr.hangup(); // someone else already took it, or the caller is gone
    return vr;
  }
  await endStaffLegs(callerSid, legSid).catch(() => undefined);
  vr.dial().queue(staffQueueName(callerSid));
  return vr;
}

/** Stop the staff phones still ringing for this caller (all but `keep`). */
async function endStaffLegs(callerSid: string, keep?: string) {
  const s = await getSession(callerSid);
  const legs = (s?.data?.staffLegs ?? []).filter((x) => x !== keep);
  if (!legs.length) return;
  const { getTwilio } = await import("@/lib/twilio-client");
  const client = getTwilio();
  for (const sid of legs) await client?.calls(sid).update({ status: "completed" }).catch(() => undefined);
}

/** One staff leg ended. Nobody took the call and no leg of this round is left: the next round, or the voicemail path. */
async function staffLegEnded(callerSid: string, k: RingKey, i: number, legSid: string) {
  const s = await getSession(callerSid);
  if (!s || s.data?.staffBridged || s.data?.callerLeftQueue || s.data?.staffQueueDone || s.status === "completed") return; // S10: caller gone; item 19: queue done
  // Deep check Nov 27 (item 25): the leg is taken out of the list in one database step, so two legs ending at the
  // same moment both come off (a read-then-write could put the other one back, and the next round never started)
  // Deep check 06:00 M42: the ended leg is also remembered, and a leg that is not (yet) in the list never starts the
  // next round (its round is still being saved, which leaves it out and moves on itself)
  const left = await db.transaction(async (tx) => {
    const r = await tx.execute(sql`SELECT data FROM call_sessions WHERE call_sid = ${callerSid} FOR UPDATE`);
    const data = ((r.rows[0] as { data?: CallData } | undefined)?.data ?? {}) as CallData;
    const legs = data.staffLegs ?? [];
    const ended = [...new Set([...(data.endedLegs ?? []), legSid])];
    await tx.execute(sql`UPDATE call_sessions SET data = ${JSON.stringify({ ...data, staffLegs: legs.filter((x) => x !== legSid), endedLegs: ended })}::jsonb WHERE call_sid = ${callerSid}`);
    return legs.includes(legSid) ? legs.length - 1 : -1;
  });
  if (left !== 0) return;
  if ((s.data as { p29Mode?: boolean } | undefined)?.p29Mode) return p29AfterLeg(callerSid, k, i);
  await nextStaffRound(callerSid, k, i);
}

/** Every leg of round i ended and nobody took the call: the next round, or the extension's voicemail. */
async function nextStaffRound(callerSid: string, k: RingKey, i: number) {
  const settings = await getSettings();
  const cs = await getSession(callerSid);
  const steps = ringSteps(settings, k, cs?.fromNumber, cs?.data?.ringFirst);
  if (i + 1 < steps && (await lineRingsNowFor(k, settings)) && (await startStaffLegs(callerSid, k, i + 1, settings))) return;
  // nobody answered on any number or round: the caller leaves the queue to the extension's voicemail, as today
  await updateSession(callerSid, { data: { missed: "no_answer" } }); // read fresh (the leg list changed above)
  const { getTwilio } = await import("@/lib/twilio-client");
  await getTwilio()?.calls(callerSid).update({ url: url("voicemail", { x: k }), method: "POST" }).catch((e) => console.error("[staff hold] voicemail", e));
}

/** The phone's booking cut-off now (Abraham, Nov 26, 2026, 11:51 PM): 15 minutes before candle lighting (Admin). */
async function phoneCutoff() {
  const st = await getSettings();
  // Closing line (Abraham, Dec 1, 2026, 11:35 PM ET): from `phoneClosingMinutes` before shkiah (16 = 1 minute before
  // candle lighting), src/lib/closing-line.ts
  const { cutoffMinutesBeforeCandles } = await import("@/lib/closing-line");
  return { st, cut: bookingCutoff(calendarNow(), st as never, cutoffMinutesBeforeCandles(st as never)) };
}

/**
 * Shabbes or Yom Tov is about to start in the middle of a booking (Abraham, Nov 26, 2026, 11:51 PM): from 15 minutes
 * before candle lighting no booking is finished and nothing is paid. A caller with items in the cart: the items stay
 * saved (held, not back to stock) until 1 hour after the phone opens again after Shabbes / Yom Tov (Admin, Jewish
 * calendar), the "items saved" line with that day and time, "Thank you for calling Hup Up Attractions.", and the call
 * ends; calling back from the same number, welcome back offers the saved cart. Nothing in the cart: the closed
 * greeting and the general voicemail, as today (or, while that greeting waits on the live line, the main menu).
 */
async function shabbesStop(ctx: Ctx, vr: VR, where: string): Promise<VR | null> {
  // Closing line key 1 (Abraham, Dec 1, 2026, 11:35 PM ET): the payment-link steps go on (never a new item)
  if (ctx.session?.data.closingLink && !CART_ADD_ACTIONS.has(ctx.action)) return null;
  const { st, cut } = await phoneCutoff();
  if (!cut.cut) return null;
  // Deep check Nov 30 11:58 B33: on welcome back, the old items still held but not yet added (resumeLines "free") were
  // left out, so hanging up released them although the caller was told the items are saved. They go into the cart
  // first (as leaving the old-cart screens with a key does, Hark's bug 4), so all are saved together.
  if (ctx.session?.data.resumeLines?.some((l) => l.state === "free" && l.holdId)) {
    await addRemainingResume(ctx);
    ctx = { ...ctx, session: await getSession(ctx.callSid) };
  }
  const ids = [...new Set([...(ctx.session?.data.dayOrderIds ?? []), ...(ctx.session?.orderId ? [ctx.session.orderId] : [])])];
  const now = new Date();
  const held = ids.length
    ? (await db.select().from(orders).where(and(inArray(orders.id, ids), inArray(orders.status, ["HOLD", "PENDING_PAYMENT"])))).filter((o) => o.paidCents === 0 && (!o.holdExpiresAt || o.holdExpiresAt > now))
    : [];
  const withItems = held.length ? new Set((await db.selectDistinct({ id: orderItems.orderId }).from(orderItems).where(inArray(orderItems.orderId, held.map((o) => o.id)))).map((r) => r.id)) : new Set<number>();
  // Deep check Nov 30 11:58 B1: a day with a card try on this call that could not be confirmed (box 147, a failed check,
  // or Sola silent) may already be charged. Saving it as a plain cart (HOLD) would let the tidy-up cancel it later
  // without asking Sola (only Payment pending is checked there), so it goes to Needs attention instead, as the
  // same-day cut-off does (V2), and the Owner is emailed. The other days are saved as before.
  const unsure = held.length ? await unconfirmedTryOrders(held.map((o) => o.id)) : new Set<number>();
  const unsureHeld = held.filter((o) => unsure.has(o.id) || (o.paymentGroupId != null && held.some((r) => r.paymentGroupId === o.paymentGroupId && unsure.has(r.id))));
  if (unsureHeld.length) {
    const kept = await db
      .update(orders)
      .set({ status: "NEEDS_ATTENTION", holdExpiresAt: null, updatedAt: now, notes: sql`COALESCE(${orders.notes}, '') || 'Shabbos / Yom Tov cut-off with a card payment by phone that could not be confirmed: kept for staff to check in Sola (not cancelled). '` })
      .where(and(inArray(orders.id, unsureHeld.map((o) => o.id)), eq(orders.paidCents, 0)))
      .returning({ id: orders.id });
    if (kept.length) {
      const { alertOwner } = await import("@/lib/ops-alerts");
      const list = kept.map((o) => `#${orderNumber(o.id)}`).join(", ");
      await alertOwner(
        "Booking cut-off with an unconfirmed card payment",
        `The caller reached the Shabbos / Yom Tov booking cut-off while a card payment by phone could not be confirmed. Booking ${list} was not saved as a cart or cancelled: it is in Needs attention. Please check Sola for the charge and either confirm the booking or void the charge and cancel it.`,
        { type: "order", id: String(kept[0].id) },
      ).catch(() => undefined);
    }
  }
  const saved = held.filter((o) => withItems.has(o.id) && !unsureHeld.includes(o));
  if (saved.length) {
    // Closing line (Abraham, Dec 1, 2026, 11:35 PM to 11:46 PM ET): wherever the caller is, the order stays reserved
    // until the end time (the zman + 2 hours 1 minute, the end of the last closed day; src/lib/closing-line.ts), the
    // closing line plays (1 = a payment link, star = once more) and the call ends. It replaces the saved-items lines.
    const { closingEnd } = await import("@/lib/closing-line");
    const { reopenWindowMinutes } = await import("@/lib/payments-closed");
    const reason = cut.reason === "Yom Tov" ? "Yom Tov" : "Shabbes";
    // P18 (Abraham, Dec 3, 2026): with Admin "Yom Tov Cut-Off Line" on "saved", a Yom Tov cut-off saves the items until
    // one hour after the closed days end and plays that line (the real weekday and time); today: the closing line
    const cl = await import("@/lib/closing-line");
    const ytSaved = reason === "Yom Tov" && cl.yomTovCutoffMode(st as never) === "saved" ? cl.yomTovSavedUntil(cut.opensAt ?? now, st as never) : null;
    const until = ytSaved ? ytSaved.until : closingEnd(cut.opensAt ?? now, st as never, reopenWindowMinutes(st as never)).end;
    // Deep check Dec 2 item 2 (H): only days still unpaid and still in the cart or waiting payment at this moment (a
    // payment that came in a moment ago is never turned back into a cart)
    const ids = (
      await db
        .update(orders)
        .set({ status: "HOLD", holdExpiresAt: until, updatedAt: now })
        .where(and(inArray(orders.id, saved.map((o) => o.id)), inArray(orders.status, ["HOLD", "PENDING_PAYMENT"]), eq(orders.paidCents, 0)))
        .returning({ id: orders.id })
    ).map((r) => r.id);
    if (!ids.length) {
      // every day was paid meanwhile: the paid line (box 148), never the closing line
      const group = await getPaymentGroup(saved[0].id).catch(() => null);
      return group?.paid ? back(vr, "pay-approved", { o: saved[0].id }) : null;
    }
    await db.insert(schema.auditLog).values(ids.map((id) => ({ action: CLOSING_HOLD, entityType: "order", entityId: String(id), after: { until: until.toISOString(), reason, callSid: ctx.callSid } })));
    await updateSession(ctx.callSid, { data: { shabbesSaved: until.toISOString(), closingLine: { reason, until: until.toISOString(), ids } } }, ctx.session);
    await track(ctx.callSid, "step", `${reason} closing at ${where}: ${ids.length} rental day(s) reserved until ${until.toLocaleString("en-US", { timeZone: "America/New_York" })}; the closing line`).catch(() => undefined);
    if (ytSaved) {
      sp(vr, ctx, `yomtov_cutoff_saved_${ytSaved.weekday}` as PromptKey, { time: ytSaved.time });
      vr.hangup();
      return vr;
    }
    closingLine(vr, ctx, reason, until, 0, await closingNwd(ctx, reason));
    return vr;
  }
  await track(ctx.callSid, "step", `Booking closed (${cut.reason ?? "Shabbes"} cut-off): stopped at ${where}`).catch(() => undefined);
  const closed = await hotlineClosed(ctx, vr, 0, { locked: true, reason: cut.reason, opensAt: cut.opensAt });
  if (closed) return closed;
  // Hotline Deep Check A item 60 (Dec 2026): the caller pressed nothing wrong, so never "not a valid selection" here
  // (the closed greeting could not play): straight to the main menu
  return back(vr, "menu");
}

/** The audit line of a day the closing line reserved (the call-back line finds it). */
const CLOSING_HOLD = "order.closing_line_hold";

/** "Saturday, December fifth" for the closing line's end; an evening after Shabbes is "Mutze Shabbes, December fifth". */
function closingDate(end: Date): string {
  const long = spokenLongDate(end.toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
  return `${reopenDay(end)}${long.slice(long.indexOf(","))}`;
}

/**
 * The closing line (Abraham, Dec 1, 2026, 11:35 PM to 11:46 PM ET): parts 1 to 4 with the date and the end time, a
 * 2-second wait for a key (Admin timer), part 5 ("A good Shabbes!") and the call ends. Key 1: the payment-link steps;
 * star: the whole line once more (`replay` 1), then the call ends.
 */
function closingLine(vr: VR, ctx: Ctx, reason: "Shabbes" | "Yom Tov", end: Date, replay: number, nwd = false) {
  const yt = reason === "Yom Tov";
  const g = keypad(vr, url("closing-key", { r: replay }), { timeout: T(vr, "timerClosingPause") });
  const time = end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  // Item 10: with the next working day rule, its own line (never "right after Shabbes"), once approved
  const key = yt ? (nwd ? "yt_closing_line_nwd" : "yt_closing_line") : nwd ? "closing_line_nwd" : "closing_line";
  sp(g, ctx, key, { date: closingDate(end), time, end: time });
  sp(vr, ctx, yt ? "yt_closing_p5" : "closing_p5");
  vr.hangup();
}

/** The call-back line's key 1: this call takes over the held order (after the identity check, when one is on). */
async function callbackTakeOver(ctx: Ctx, vr: VR, held: NonNullable<Awaited<ReturnType<typeof closingHeldOrders>>>) {
  // this call takes over the held days (still held, so they never count as taken for this caller) and the details
  // given on the call before; then the usual checkout: the order total read back and the payment
  await db.update(orders).set({ status: "HOLD", updatedAt: new Date() }).where(and(inArray(orders.id, held.ids), eq(orders.paidCents, 0)));
  const keep = ["name", "address", "street", "town", "email", "phone", "dirPhone", "dirPick", "dirArea", "unitUnverified", "termsAccepted", "smsConsent", "directions"] as const;
  const copied = Object.fromEntries(keep.filter((k) => held.data[k] !== undefined).map((k) => [k, held.data[k]]));
  await updateSession(ctx.callSid, { orderId: held.ids[0], data: { ...copied, dayOrderIds: held.ids, resumeAsked: 1, closingLine: { reason: held.reason, until: held.until.toISOString(), ids: held.ids } } }, ctx.session);
  await track(ctx.callSid, "step", `${held.reason} call-back line: key 1, finishing the order held before ${held.reason} (order #${orderNumber(held.ids[0])})`, { orderIds: held.ids }).catch(() => undefined);
  return back(vr, "finalize");
}

/**
 * New plan (WF p.5, RS 10.2): the identity check on the call-back line. "none" (today), "order" (last four digits of
 * the order number) or "house" (the house number of the delivery address). Its spoken line is a draft: until Abraham
 * approves it, the call goes on as today.
 */
export function callbackVerifyMode(st: Record<string, unknown>, prompts: PromptOverrides): "none" | "order" | "house" {
  const m = String(st.callbackVerify ?? "none");
  if (m === "order" && !promptWaiting(prompts, "callback_verify_order")) return "order";
  if (m === "house" && !promptWaiting(prompts, "callback_verify_house")) return "house";
  return "none";
}
export function callbackVerifyMatch(how: "order" | "house", typed: string, orderNum: string, address: string): boolean {
  if (how === "order") return typed === orderNum.replace(/\D/g, "").slice(-4);
  const house = /^\s*(\d+)/.exec(address)?.[1];
  return Boolean(house) && typed === house;
}

/** Item 10: the next working day closing line is used (Admin rule on, and its line approved for this reason). */
async function closingNwd(ctx: Ctx, reason: "Shabbes" | "Yom Tov"): Promise<boolean> {
  if (String(((await getSettings()) as Record<string, unknown>).payLinkReopenRule ?? "q21").trim() !== "next_working_day") return false;
  return !promptWaiting(ctx.prompts, reason === "Yom Tov" ? "yt_closing_line_nwd" : "closing_line_nwd");
}

/**
 * The call-back line (Abraham, Dec 1, 2026, 11:46 PM ET): this number's days the closing line reserved that are still
 * held and unpaid (any call from this number), with the line's reason. Null when none.
 */
async function closingHeldOrders(ctx: Ctx): Promise<{ ids: number[]; reason: "Shabbes" | "Yom Tov"; until: Date; data: Record<string, unknown> } | null> {
  const from = usPhone(ctx.session?.fromNumber ?? ctx.from); // a hidden caller ID never shares an order
  if (!from) return null;
  const calls = await db.select({ callSid: schema.callSessions.callSid, data: schema.callSessions.data }).from(schema.callSessions).where(and(eq(schema.callSessions.fromNumber, from), sql`${schema.callSessions.callSid} <> ${ctx.callSid}`)).orderBy(desc(schema.callSessions.startedAt)).limit(10);
  const now = new Date();
  for (const c of calls) {
    const line = (c.data as { closingLine?: { reason?: string; ids?: number[] } } | null)?.closingLine;
    if (!line?.ids?.length) continue;
    const rows = await db.select().from(orders).where(and(inArray(orders.id, line.ids), inArray(orders.status, ["HOLD", "PENDING_PAYMENT"]), eq(orders.paidCents, 0)));
    const live = rows.filter((o) => o.holdExpiresAt && o.holdExpiresAt > now);
    if (!live.length) continue;
    const until = new Date(Math.max(...live.map((o) => o.holdExpiresAt!.getTime())));
    return { ids: live.map((o) => o.id), reason: line.reason === "Yom Tov" ? "Yom Tov" : "Shabbes", until, data: (c.data ?? {}) as Record<string, unknown> };
  }
  return null;
}

/** Steps the cut-off never interrupts: the call's start, voicemail, ringing staff, and a payment already going on. */
// Deep check Nov 27 (item 13): staff-* (the hold-music wait for staff, its queue exit and the staff legs) are cut-off free
// like ring and operator: a caller already waiting for customer service is never hung up mid-wait, and no Record
// lands inside a queue wait URL
const CUTOFF_FREE = new Set(["music", "incoming", "record-start", "call-recording", "closed-key", "goodbye", "ring", "hours", "operator", "operator-done", "whisper", "whisper-accept", "phonepay-done", "pay-done", "disconnect-key", "cart-hold-release", "receipt-email", "receipt-email-choice", "closing-key", "callback", "callback-choice", "pay-digits"]);
/** The steps where the same-day cut-off is checked again (deep check 06:00 M66): adding an item, keep shopping,
 *  checkout and the payment steps. */
const SAME_DAY_RECHECK = new Set(["add", "packs-choice", "ocean-choice", "cats", "finalize", "paylink-choice", "phonepay-go", "pay-keypad"]);

/**
 * Same-day cut-off later in the call (Abraham y, Nov 27, 2026, 10:10 AM ET): once today is past the cut-off (3:30 PM,
 * chatzos on Friday and Erev Yom Tov), a step that adds for today, or a cart with today's items not yet paid, plays
 * "Sorry, it is too late to book for today. Please choose another day." Only today's items come out (their hold is
 * released); the rest of the cart is kept; the caller is back at the date step.
 */
async function sameDayRecheck(ctx: Ctx, vr: VR): Promise<VR | null> {
  const today = todayISO();
  const cal = await getSettings();
  if (sameDayOpen(today, calendarNow(), cal as never)) return null;
  const ids = callCartIds(ctx);
  const rows = ids.length ? await db.select().from(orders).where(inArray(orders.id, ids)) : [];
  const todays = rows.filter((o) => o.eventDate === today && o.paidCents === 0 && ["HOLD", "PENDING_PAYMENT"].includes(o.status));
  const addsToday = ctx.query.get("d") === today && (ctx.action === "add" || ctx.action === "packs-choice" || ctx.action === "ocean-choice");
  if (!todays.length && !addsToday) return null;
  // Deep check Nov 29 14:58 V2: a day with a card try on this call's cart that could not be confirmed (box 147, a
  // failed check, or Sola silent) may already be charged: it is never cancelled (nothing would void that charge once the
  // caller books another day). It goes to Needs attention (keeps its items) and the Owner is emailed; the caller hears
  // the same line and is out of it like the other days.
  // Deep check Nov 30 17:58 D1: the other unpaid days of a booking whose card try could not be confirmed (the try may
  // have been for the whole booking) are never put back in the cart either (they could be paid a second time, or be
  // cancelled at hang-up): they go to Needs attention with today's day, in the same Owner email.
  const unsure = await unconfirmedTryOrders(rows.map((o) => o.id));
  const isUnsure = (o: (typeof rows)[number]) => unsure.has(o.id) || (o.paymentGroupId != null && rows.some((r) => r.paymentGroupId === o.paymentGroupId && unsure.has(r.id)));
  const unsureOther = rows.filter((o) => !todays.includes(o) && o.status === "PENDING_PAYMENT" && o.paidCents === 0 && isUnsure(o));
  const unsureToday = [...todays.filter(isUnsure), ...unsureOther];
  const cancelToday = todays.filter((o) => !unsureToday.includes(o));
  if (cancelToday.length) {
    await db
      .update(orders)
      .set({ status: "CANCELLED", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || 'Same-day cut-off: today''s items were taken out of the phone cart. '` })
      .where(and(inArray(orders.id, cancelToday.map((o) => o.id)), eq(orders.paidCents, 0)));
  }
  if (unsureToday.length) {
    const held = await db
      .update(orders)
      .set({ status: "NEEDS_ATTENTION", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || 'Same-day cut-off with a card payment by phone that could not be confirmed: kept for staff to check in Sola (not cancelled). '` })
      .where(and(inArray(orders.id, unsureToday.map((o) => o.id)), eq(orders.paidCents, 0)))
      .returning({ id: orders.id });
    if (held.length) {
      const { alertOwner } = await import("@/lib/ops-alerts");
      const { orderNumber } = await import("@/lib/order-number");
      const list = held.map((o) => `#${orderNumber(o.id)}`).join(", ");
      await alertOwner(
        "Same-day booking with an unconfirmed card payment",
        `The caller passed the same-day cut-off while a card payment by phone could not be confirmed. Booking ${list} was not cancelled: it is in Needs attention. Please check Sola for the charge and either confirm the booking or void the charge and cancel it.`,
        { type: "order", id: String(held[0].id) },
      ).catch(() => undefined);
    }
  }
  const gone = new Set([...todays, ...unsureOther].map((o) => o.id));
  // Deep check Nov 29 05:58 (M66 NOT FIXED for a checked-out cart): the other days of a booking already checked out
  // (Payment pending, unpaid) go back to the cart, so the caller hears them, checkout prices them again and they can be
  // paid on this call. An ended hold comes back only if its items are still free (locked check, as S45); one taken
  // meanwhile stays out of the cart and ends with its hold.
  const pendingLeft = rows.filter((o) => !gone.has(o.id) && o.status === "PENDING_PAYMENT" && o.paidCents === 0).map((o) => o.id);
  const takenLeft = new Set(pendingLeft.length ? await renewPaymentHold(pendingLeft, await phoneHoldMinutes()) : []);
  const backToCart = pendingLeft.filter((id) => !takenLeft.has(id));
  if (backToCart.length) {
    await db
      .update(orders)
      .set({ status: "HOLD", paymentGroupId: null, holdExpiresAt: minutesFromNow(await phoneHoldMinutes()), updatedAt: new Date() })
      .where(and(inArray(orders.id, backToCart), eq(orders.status, "PENDING_PAYMENT"), eq(orders.paidCents, 0)));
  }
  const left = ids.filter((id) => !gone.has(id) && !takenLeft.has(id) && rows.some((o) => o.id === id && o.status !== "CANCELLED"));
  if (ctx.session && gone.size) {
    const orderId = ctx.session.orderId && gone.has(ctx.session.orderId) ? (left[0] ?? null) : ctx.session.orderId;
    // Deep check Nov 30 15:00 C11: today is no longer the chosen day, so the next item asks the date again (it skipped
    // the date step and asked the quantity for today, then "too late for today" again, round and round)
    await updateSession(ctx.callSid, { orderId, data: { dayOrderIds: (ctx.session.data.dayOrderIds ?? []).filter((id) => !gone.has(id)), ...(ctx.session.data.day === today ? { day: undefined } : {}) } }, ctx.session);
  } else if (ctx.session && ctx.session.data.day === today) {
    await updateSession(ctx.callSid, { data: { day: undefined } }, ctx.session);
  }
  await track(ctx.callSid, "date_closed", `Same-day cut-off at ${ctx.action}: ${gone.size} rental day(s) for today taken out of the cart`, { date: today, reason: "same-day cut-off" }).catch(() => undefined);
  sp(vr, ctx, "same_day_closed");
  const p = ctx.action === "add" ? (ctx.query.get("p") ?? undefined) : undefined;
  return back(vr, "date", { p, a: left.length && !p ? 1 : undefined });
}

/**
 * Deep check Nov 30 11:58 B35: after card tries that were all clearly declined, the booking's unpaid days go back to the
 * caller's cart (Hold, no payment group), so hanging up releases them like any cart and welcome back offers them on the
 * call back. Never when a try on them could not be confirmed (a charge may have gone through: they stay Payment pending).
 */
async function declinedBackToCart(ctx: Ctx, orderId: number): Promise<boolean> {
  const group = await getPaymentGroup(orderId);
  const days = (group?.orders ?? []).map((d) => d.order).filter((x) => x.status === "PENDING_PAYMENT" && x.paidCents === 0);
  if (!days.length) return false;
  if ((await unconfirmedTryOrders(days.map((x) => x.id))).size) return false;
  const moved = await db
    .update(orders)
    .set({ status: "HOLD", paymentGroupId: null, updatedAt: new Date() })
    .where(and(inArray(orders.id, days.map((x) => x.id)), eq(orders.status, "PENDING_PAYMENT"), eq(orders.paidCents, 0)))
    .returning({ id: orders.id });
  if (!moved.length) return false;
  const ids = [...new Set([...(ctx.session?.data.dayOrderIds ?? []), ...moved.map((x) => x.id)])];
  await updateSession(ctx.callSid, { data: { dayOrderIds: ids } }, ctx.session);
  await track(ctx.callSid, "step", `Card tries all declined: ${moved.length} rental day(s) back to the cart (welcome back offers them on the call back)`).catch(() => undefined);
  return true;
}

/** Orders (of these) with a card try by phone in the last 48 hours that could not be confirmed (as the pay link's re-check). */
async function unconfirmedTryOrders(orderIds: number[]): Promise<Set<number>> {
  if (!orderIds.length) return new Set();
  const tries = await db
    .select({ orderId: schema.phonepayAttempts.orderId, result: schema.phonepayAttempts.result, solaSeen: schema.phonepayAttempts.solaSeen })
    .from(schema.phonepayAttempts)
    .where(and(inArray(schema.phonepayAttempts.orderId, orderIds), gte(schema.phonepayAttempts.startedAt, new Date(Date.now() - 48 * 3600_000))));
  return new Set(tries.filter((a) => a.orderId != null && (a.result === "unclear" || a.result === "check_failed" || (a.solaSeen === "silence" && a.result !== "paid"))).map((a) => a.orderId!));
}

/**
 * Staff alert for "card payment not confirmed" (Abraham y, Nov 29, 2026): the caller's number, the cart, the total and
 * "card payment not confirmed", so staff call back. A text to the Owner's phone (staff texts wait out Shabbes and Yom
 * Tov, as every staff text does) and an email. Never any card detail.
 */
async function alertUnconfirmed(ctx: Ctx, group: NonNullable<Awaited<ReturnType<typeof getPaymentGroup>>>, someTaken = false) {
  const caller = callerPhoneOf(ctx);
  const num = orderNumber(group.primary.order.id);
  const items = group.orders.flatMap((d) => d.items.map((i) => `${i.qty} ${i.name} (${d.order.eventDate})`)).join(", ");
  const text = `Card payment not confirmed, order #${num}: caller ${caller ? formatPhone(caller) : "unknown"}, ${items || "no items"}, total $${(group.due / 100).toFixed(2)}. ${someTaken ? "The hold ran out during the call and an item was booked by someone else meanwhile: check what is still free (and Sola for this amount) before calling back." : "The items are held; please call back."}`;
  await track(ctx.callSid, "step", "Card payment not confirmed: staff alerted to call back").catch(() => undefined);
  if (process.env.ADMIN_PHONE) await sendSms(process.env.ADMIN_PHONE, text, { kind: "system", event: "owner_alert" }).catch(() => null);
  // over Shabbes and Yom Tov the alert waits: the text above is held and sent right after; no email meanwhile
  const { restNow } = await import("@/lib/sms");
  if (restNow()) return;
  const to = config.adminEmail();
  if (to) await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("phone_payment_check", to, `Hup Up Attractions: card payment not confirmed, order #${num}`, `${text}\n\nCheck Sola for this amount before calling the customer back.\n\n${config.baseUrl()}${orderPath(group.primary.order.id)}`).catch(() => null);
}

/** The steps that put an item on hold (deep check 06:00 M45). */
const CART_ADD_ACTIONS = new Set(["add", "resume-choice", "packs-choice", "ocean-choice"]);
const cutoffFree = (action: string) => CUTOFF_FREE.has(action) || /^(vm|vma|voicemail|pay-unconfirmed|pay-leg|pay-approved|pay-confirm-how|promo-|staff-)/.test(action);

/** Item lists with 10 or more items: seconds to wait for a second key after the first (Abraham, Nov 17, 2026). */
export const MULTI_KEY_WAIT_SECONDS = 2;

/**
 * Phone bug 5 (HU7, Dec 1, 2026): in a list of 10 or more choices, only a first key that starts a two-digit choice
 * (1 for 10-19, 2 for 20-29 when there are that many) waits for a second digit, the jumping-balloon way (balloon-key):
 * a short wait, pound skips it, nothing = the first key alone. Any other key acts at once. True when the wait was set.
 */
function waitSecondDigit(vr: VR, d: string, count: number, action: (k: string) => string): boolean {
  if (!/^[1-9]$/.test(d) || Number(d) * 10 > count) return false;
  vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerTwoDigit"), finishOnKey: "#", action: action(d), method: "POST", actionOnEmptyResult: true });
  vr.redirect({ method: "POST" }, action(d));
  return true;
}

/**
 * Admin handoff Phase 4, phone part (Nov 28, 2026): the Owner's Catalog > Item types. Only what the Owner set
 * explicitly is returned; anything not set (undefined) keeps each phone step's own name rule below, unchanged.
 */
async function phoneItemTypes() {
  const { parseItemTypes } = await import("@/lib/item-types");
  return parseItemTypes((await getSettings()).itemTypes);
}
/** The category kind the Owner set, or undefined (then the name rule). */
async function setKind(categoryId: number | null | undefined) {
  return categoryId == null ? undefined : (await phoneItemTypes()).categories[String(categoryId)];
}
/** The laser role the Owner set for an item, or undefined (then the name rule). */
async function setRole(productId: number) {
  return (await phoneItemTypes()).products[String(productId)];
}
const ROLE_SIZE = { maze_six: 6, maze_four: 4, six_guns: 6, four_guns: 4, maze: null, none: null } as const;

/** Items in a hidden add-on group (ocean balls, laser tag extra packs), in size order. */
async function addOnProducts(categoryName: string, withInactive = false) {
  // Phase 4: a category the Owner set as this kind of add-on is that group; one set as another kind is not, even with
  // the name. Nothing set: the category with exactly this name, as before.
  const kind = categoryName === OCEAN_BALLS_CATEGORY ? "ocean_balls" : categoryName === LASER_ADDONS_CATEGORY ? "laser_addons" : null;
  const types = kind ? await phoneItemTypes() : null;
  const typed = types ? Object.entries(types.categories) : [];
  const ids = typed.filter(([, k]) => k === kind).map(([id]) => Number(id));
  const others = typed.filter(([, k]) => k !== kind).map(([id]) => Number(id));
  const which = ids.length ? or(inArray(categories.id, ids), and(eq(categories.name, categoryName), others.length ? notInArray(categories.id, others) : undefined)) : and(eq(categories.name, categoryName), others.length ? notInArray(categories.id, others) : undefined);
  return db
    .select({ id: products.id, name: products.name, active: products.active })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(which, withInactive ? undefined : eq(products.active, true)))
    .orderBy(asc(products.sizeOrder), asc(products.id));
}
/**
 * Deep check Nov 30 06:00 A12: key 1, 2, 3 are always the 200, 500 and 700 sets (the set whose name has that number of
 * balls, else its place in size order counting the sets turned off too). With one set turned off its line is left out
 * and its key does nothing; before, the keys followed the list, so with 200 off "200 balls for 15 dollars, press 1"
 * added the 500 set. Null = that set is off or missing.
 */
async function oceanBallSlots(): Promise<({ id: number; name: string } | null)[]> {
  const all = await addOnProducts(OCEAN_BALLS_CATEGORY, true);
  return ([200, 500, 700] as const).map((balls, i) => {
    const set = all.find((p) => new RegExp(`\\b${balls}\\b`).test(p.name)) ?? (all.some((p) => /\b(200|500|700)\b/.test(p.name)) ? undefined : all[i]);
    return set && set.active ? { id: set.id, name: set.name } : null;
  });
}
export const OCEAN_BALLS_CATEGORY = "Ocean balls";
export const LASER_ADDONS_CATEGORY = "Laser tag add-ons";

/** A maze or laser guns (the laser tag category, not its hidden extra packs). */
async function isLaserBase(categoryId: number) {
  const k = await setKind(categoryId);
  if (k) return k === "laser_tag"; // Phase 4: the Owner's type
  const [cat] = await db.select({ name: categories.name }).from(categories).where(eq(categories.id, categoryId));
  return Boolean(cat && /laser/i.test(cat.name) && cat.name !== LASER_ADDONS_CATEGORY);
}

/** Directory lookup by caller ID: preview only until Abraham approves its lines (Nov 23, 2026). */
export const directoryLookupOn = (env: Record<string, string | undefined> = process.env) => env.VERCEL_ENV === "preview" || env.DIRECTORY_LOOKUP === "on";
/** 9C item 25: the lookup where it may run (above) and the Owner has not switched it off (Phone settings, Checkout Steps). */
const lookupOn = async () => directoryLookupOn() && checkoutSteps((await getSettings()) as Record<string, unknown>).lookup;

/** Box 25's live parts: "{Qnt} {item}" (singular for 1) and the date, or both dates after box 18 key 2. */
export function addedVars(a: { name: string; qty: number; date: string; date2?: string }) {
  // Abraham, Nov 25, 2026, 2:02 PM: the quantity and item name only; never the date (already confirmed) or the item number
  // An add-on named with its own count ("500 ocean balls") is said as named, with no count in front (Batch 3 item 4)
  if (laserSetName(a.name, a.qty)) return { qty: a.qty, item: countedName(a.qty, a.name) }; // decision 36: "2 sets of 6 laser guns"
  if (/^\d/.test(a.name.trim())) return { qty: "" as const, item: a.name };
  return { qty: a.qty, item: a.qty === 1 ? a.name : pluralName(a.name) };
}

/**
 * Box 18's second day (Abraham, Nov 22, 2026): the next day, only when it is open and the item is free through its
 * pickup; "{price} more" = half the one-day price (the full one-day price on Chanukah and Chol Hamoed).
 */
async function secondDay(p: { id: number; quantity: number; priceCents: number; categoryId?: number }, date: string, ctx?: Ctx) {
  const cal = await getSettings();
  if (!phoneOffers(cal as Record<string, unknown>).secondDay) return null; // 9C item 24: the Owner switched the offer off
  const next = addDays(date, 1);
  if (dayInfo(next, cal).closed) return null;
  // Deep check Nov 30 11:58 B40: never past the last date the phone books (entering that date is refused)
  if (next > lastPhoneDate(todayISO())) return null;
  const after = pickupDateFor(next, cal as never);
  if ((await checkBookable(p.id, p.quantity, date, db, after)) <= 0) return null;
  const days = perDayRules(date, cal as never) || perDayRules(next, cal as never) ? 2 : 1.5;
  // Deep check Nov 30 11:58 B36 / B37: two days are their own price, never with an offer (Abraham, Nov 20, 2026), so for
  // a caller whose one day gets the free 4th Sunday or their customer discount, "{price} more" was far less than the
  // real difference. Key 2 is not offered then (box 18 plays as when the next day cannot be added); the price said is
  // always the price charged.
  if (ctx && (await oneDayHasOffer(ctx, p, date, cal))) return null;
  return { next, after, days, moreCents: Math.round(p.priceCents * (days - 1)) };
}

/** Thursday to Sunday on the phone: offered once its two lines may play (preview, or live once Abraham approves them). */
const thuSunPhoneOn = (ctx: { prompts: PromptOverrides }, weekendWords = false) =>
  !(process.env.VERCEL_ENV === "production" && (promptWaiting(ctx.prompts, "box18_thusun") || (!weekendWords && promptWaiting(ctx.prompts, "thusun_price"))));
/** P21 (Abraham, Dec 3, 2026, 10:59 PM ET, exact words): Admin "thuSunWeekendWords" on = the weekend special line after key 4. */
const thuSunWeekendOn = async () => (await getSettings()).thuSunWeekendWords === true;

/**
 * Thursday to Sunday on the phone (Abraham, Dec 1, 2026, A31 / #16): a rental booked for a Thursday can be kept to
 * Sunday and picked up Monday, at 1.5 times the rental: the same offer as the website and New booking (offers.ts:
 * the Owner's Thursday to Sunday switch, never in Chanukah or Chol Hamoed weeks, the Monday pickup on an open day).
 * Rentals only (jumping balloons, laser tag, paddle boats), the ones the offer charges half a day more. Null when not.
 */
async function thuSunOffer(p: { id: number; quantity: number; priceCents: number; categoryId?: number | null }, date: string): Promise<{ pickup: string; cents: number } | null> {
  if (new Date(`${date}T12:00:00Z`).getUTCDay() !== 4) return null;
  const cal = await getSettings();
  if (!(cal.offerThuSunOn === true || (cal.offerThuSunOn as unknown) === "true")) return null; // as offers.ts on()
  // PH-18: the phone's own switch (on = follows the Offers switch, today); off = website and staff only
  if ((cal as Record<string, unknown>).phoneThuSunOn === false || (cal as Record<string, unknown>).phoneThuSunOn === "false") return null;
  // PH-18: the approved words say "one and a half days", so the phone offers it only while Admin's times is 1.5
  const { thuSunTimesOf } = await import("@/lib/offers");
  if (thuSunTimesOf(cal as never) !== 1.5) return null;
  const { thuSunBlocked } = await import("@/lib/holiday-rentals");
  if (thuSunBlocked(date, cal as never, (iso) => dayInfo(iso, cal).closed)) return null; // Chanukah / Chol Hamoed weeks, a closed Monday
  const pickup = addDays(date, 4);
  if (pickup > lastPhoneDate(todayISO())) return null;
  const [cat] = p.categoryId ? await db.select().from(categories).where(eq(categories.id, p.categoryId)) : [];
  const kind = await setKind(p.categoryId);
  const rental = kind ? ["jumping_balloon", "laser_tag", "laser_addons", "paddle_boat"].includes(kind) : /balloon|bounce|jump|inflatable|laser|paddle|boat/i.test(cat?.name ?? "") && !/ocean/i.test(cat?.name ?? "");
  if (!rental) return null;
  if ((await checkBookable(p.id, p.quantity, date, db, pickup)) <= 0) return null;
  return { pickup, cents: p.priceCents + Math.round(p.priceCents / 2) };
}

/** B36 / B37: would this caller's one-day booking of the item get the 4th Sunday or their customer discount? */
async function oneDayHasOffer(ctx: Ctx, p: { id: number; priceCents: number; categoryId?: number }, date: string, cal: Awaited<ReturnType<typeof getSettings>>): Promise<boolean> {
  const { noPromosOn } = await import("@/lib/holiday-rentals");
  if (noPromosOn(date, cal as never)) return false;
  const phone = callerPhoneOf(ctx);
  if (!phone) return false;
  const { discountForPhone, discountCents } = await import("@/lib/customer-discounts");
  const cd = await discountForPhone(db, phone, todayISO());
  if (cd && discountCents(cd, p.priceCents) > 0) return true;
  if (!(cal.offerFourthSundayOn === true || (cal.offerFourthSundayOn as unknown) === "true")) return false; // as offers.ts on()
  const [cust] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (!cust) return false;
  const [cat] = p.categoryId ? await db.select({ name: categories.name }).from(categories).where(eq(categories.id, p.categoryId)) : [];
  const { fourthSundayDiscount } = await import("@/lib/offers");
  return (await fourthSundayDiscount(db, { id: 0, customerId: cust.id, eventDate: date }, [{ id: 0, productId: p.id, qty: 1, unitPriceCents: p.priceCents, category: cat?.name ?? "" }])) > 0;
}

/** PH-05: how a laser item with no known set size is offered more (today = by its name, as before). */
export function laserOfferChoice(st: Record<string, unknown>, productId: number): "today" | "key9" | "another" | "none" {
  const mode = String(st.laserOfferMode ?? "name");
  if (mode === "item_type") return "key9";
  if (mode !== "per_item") return "today";
  try {
    const m = (typeof st.laserOfferPerItem === "string" ? JSON.parse(st.laserOfferPerItem || "{}") : st.laserOfferPerItem ?? {}) as Record<string, string>;
    const v = m[String(productId)];
    return v === "key9" || v === "another" || v === "none" ? v : "today";
  } catch {
    return "today";
  }
}

/**
 * PH-11 (Dec 2, 2026): balloons added in Catalog past the 12 recorded ones. Admin "extraBalloonsMode": "list" (today,
 * Hotline item 47: read in the list as key 13 and on by the hotline voice, then the date), "off" (not on the phone),
 * "describe" (as "list", then a short screen with the name, once its words are approved), "free_list" (only in the
 * list of balloons free on the chosen date).
 */
function extraBalloonsMode(st: Record<string, unknown>): "list" | "off" | "describe" | "free_list" {
  const v = String(st.extraBalloonsMode ?? "list");
  return v === "off" || v === "describe" || v === "free_list" ? v : "list";
}
function extraBalloonListed(mode: ReturnType<typeof extraBalloonsMode>, f: string | null | undefined): boolean {
  if (mode === "off") return false;
  if (mode === "free_list") return Boolean(f);
  return true;
}

/** Laser tag sets and paddle boat packages get a second one offered in box 25 (Abraham, Nov 22, 2026). */
async function secondOneKind(categoryId: number): Promise<"laser" | "paddle" | null> {
  if (await isLaserBase(categoryId)) return "laser";
  const k = await setKind(categoryId);
  if (k) return k === "paddle_boat" ? "paddle" : null; // Phase 4: the Owner's type
  const [cat] = await db.select({ name: categories.name }).from(categories).where(eq(categories.id, categoryId));
  return cat && /paddle/i.test(cat.name) ? "paddle" : null;
}

/** An inflatable maze (Abraham, Nov 19, 2026: the laser guns add-on plays ONLY right after a maze is added). */
async function isMaze(p: { id?: number; name: string; categoryId: number }) {
  const r = p.id ? await setRole(p.id) : undefined;
  if (r) return isMazeRoleName(r) && (await isLaserBase(p.categoryId)); // Phase 4: the Owner's type
  return /maze/i.test(p.name) && (await isLaserBase(p.categoryId));
}

type ResumeLine = NonNullable<CallSession["data"]["resumeLines"]>[number];

const RESUME_PROMPTS = ["resume_offer"] as const;

/**
 * One old-cart item into the cart (its hold moves into the day's cart order with the same pickup and span, if there is
 * one). Marks the line "added" in `lines` and saves it on the call.
 */
async function addResumeLine(ctx: Ctx, lines: ResumeLine[], i: number) {
  const l = lines[i];
  const session = ctx.session ?? (await ensureSession(ctx.callSid, ctx.from));
  const day = (await callOrders(ctx)).find(
    (o) => o.order.eventDate === l.d && (!l.pk || o.order.pickupDate === l.pk) && (o.order.spanDays ?? null) === (l.span ?? null),
  );
  let cartOrder = l.holdId!;
  // Hark's bug check, bug 2: never move an order onto itself and then cancel it (the resumed item would vanish)
  if (day && day.order.id !== l.holdId) {
    await db.update(orderItems).set({ orderId: day.order.id }).where(eq(orderItems.orderId, l.holdId!));
    await cancelHold(l.holdId!);
    await refreshOrderTotals(day.order.id);
    cartOrder = day.order.id;
  }
  await db.update(orders).set({ holdExpiresAt: minutesFromNow(await phoneHoldMinutes()) }).where(eq(orders.id, cartOrder));
  lines[i] = { ...l, state: "added" };
  const ids = [...new Set([...(session.data?.dayOrderIds ?? []), cartOrder])];
  await updateSession(ctx.callSid, { orderId: cartOrder, outcome: "carted", data: { day: l.d, dayOrderIds: ids, resumeLines: lines, lastAdded: { name: l.name, qty: l.qty, date: l.d } } }, session);
  await track(ctx.callSid, "item_added", `Added ${itemPhrase(l.qty, l.name)} for ${spokenDate(l.d)} from the last call`, { item: l.name, productId: l.p, qty: l.qty, date: l.d, orderId: cartOrder });
}

/**
 * Hark's bug 4 (Nov 26, 2026): the caller leaves the old-cart screens with a key (cart, keep shopping, another day,
 * star). Every old item that is still free goes into the cart first, so none is dropped; the cart lists them.
 */
async function addRemainingResume(ctx: Ctx) {
  const lines = [...(ctx.session?.data.resumeLines ?? [])];
  for (let i = 0; i < lines.length; i++) if (lines[i].state === "free" && lines[i].holdId) await addResumeLine(ctx, lines, i);
}

/**
 * PH-04 (Dec 2, 2026), Admin "resumeTakenMeanwhile": the caller leaves the welcome back screens with a key while other
 * old items were no longer free. "skip" (default, today): they are skipped silently and the key goes where it leads.
 * "name": the approved just_booked line names each, then the key goes on. "one_line": one line names them all (draft,
 * resume_taken_all; today's until approved). "offer": the item taken menu for the first (sizes or nearest days), as
 * when only taken items are left. Each taken item is then done, so nothing is said twice.
 */
async function resumeTakenMeanwhile(ctx: Ctx, vr: VR): Promise<VR | null> {
  const mode = String(((await getSettings()) as Record<string, unknown>).resumeTakenMeanwhile ?? "skip");
  if (mode === "skip") return null;
  const lines = [...((await getSession(ctx.callSid))?.data.resumeLines ?? ctx.session?.data.resumeLines ?? [])];
  const taken = lines.map((x, j) => ({ x, j })).filter(({ x }) => x.state === "taken");
  if (!taken.length) return null;
  if (mode === "one_line" && promptWaiting(ctx.prompts, "resume_taken_all")) return null;
  for (const { j } of taken) lines[j] = { ...lines[j], state: "done" };
  await updateSession(ctx.callSid, { data: { resumeLines: lines } }, ctx.session);
  await track(ctx.callSid, "unavailable", `Welcome back: ${taken.length === 1 ? "an old item was" : `${taken.length} old items were`} no longer free`, { mode, items: taken.map(({ x }) => x.name) });
  if (mode === "name" || (mode === "one_line" && taken.length === 1)) for (const { x } of taken) sp(vr, ctx, "just_booked", { item: x.name });
  else if (mode === "one_line") sp(vr, ctx, "resume_taken_all", { items: taken.map(({ x }) => `the ${x.name}`).join(taken.length > 2 ? ", " : " and ").replace(/, (the [^,]+)$/, ", and $1") });
  else if (mode === "offer") return back(vr, "booked", { p: taken[0].x.p, d: taken[0].x.d });
  return null;
}

/** Unfinished-cart offer: once Abraham approves its two lines; on preview it runs for his test. */
function resumeActive(ctx: Ctx, env: Record<string, string | undefined> = process.env) {
  return env.VERCEL_ENV !== "production" || RESUME_PROMPTS.every((k) => !promptWaiting(ctx.prompts, k));
}

/** The cart the Shabbes cut-off saved on this number's last call goes back to stock (welcome back takes it over). */
async function releaseSavedCart(ctx: Ctx) {
  const from = usPhone(ctx.session?.fromNumber ?? ctx.from); // item 15: hidden caller IDs never share a cart
  if (!from) return;
  for (const last of await welcomeBackCalls(ctx, from)) {
    // New plan 9A item 11: a cart kept held after hang-up (Admin) makes way the same way as a cart saved over Shabbes
    if (!last?.data?.shabbesSaved && !last?.data?.keptAfterHangup) continue;
    for (const id of last.data.cartLeft ?? []) await cancelHold(id);
  }
}

/**
 * New plan 9C item 28 (Abraham, Dec 2, 2026): the earlier calls welcome back looks at, by the Owner's choices on Phone
 * settings: off = none; how many earlier calls count (default 1: this number's last call, as today, with a cart the
 * Shabbes cut-off saved); how many days back that call may be (default 0: no limit, as today).
 */
async function welcomeBackCalls(ctx: Ctx, from: string): Promise<NonNullable<Awaited<ReturnType<typeof cartSession>>>[]> {
  const w = welcomeBack((await getSettings()) as Record<string, unknown>);
  if (!w.on) return [];
  const since = w.days ? new Date(Date.now() - w.days * 86_400_000) : null;
  const recent = async (callSid: string) => {
    if (!since) return true;
    const [r] = await db.select({ at: schema.callSessions.startedAt }).from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)).limit(1);
    return Boolean(r && r.at >= since);
  };
  const last = await cartSession(ctx, from);
  const out = last && (await recent(last.callSid)) ? [last] : [];
  if (w.calls > 1) {
    const older = await db
      .select({ callSid: schema.callSessions.callSid, data: schema.callSessions.data, at: schema.callSessions.startedAt })
      .from(schema.callSessions)
      .where(and(eq(schema.callSessions.fromNumber, from), sql`${schema.callSessions.callSid} <> ${ctx.callSid}`))
      .orderBy(desc(schema.callSessions.startedAt))
      .limit(w.calls);
    for (const c of older) if (!out.some((x) => x.callSid === c.callSid) && (!since || c.at >= since)) out.push({ callSid: c.callSid, data: c.data });
  }
  return out;
}

/**
 * Welcome back (Abraham, Nov 23, 2026): only when this number's LAST call ended with at least one item still in the
 * cart (the caller hung up with it). Not when that call ended with an empty cart (nothing added, everything removed,
 * or the cart cleared), never for a paid order, and only items whose dates have not passed.
 */
async function unfinishedCart(ctx: Ctx): Promise<{ productId: number; name: string; qty: number; date: string; pickup: string; span: number | null }[]> {
  const from = usPhone(ctx.session?.fromNumber ?? ctx.from); // item 15: hidden caller IDs never share a cart
  if (!from) return [];
  // 9C item 28: the calls counted (default: the last call, as before); each is checked on its own
  const left: number[] = [];
  const callOf = new Map<number, number>(); // order id -> which earlier call (0 = the last)
  for (const [ci, last] of (await welcomeBackCalls(ctx, from)).entries()) {
    const ids = (last.data?.cartLeft ?? []).filter((n) => Number.isInteger(n));
    if (!ids.length) continue;
    // that call placed an order (paid or waiting for payment): no welcome back
    // (a cart the Shabbes cut-off saved is still HOLD: it is not a placed order)
    const [placed] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.callSid, last.callSid), sql`${orders.status} NOT IN ('CANCELLED', 'HOLD')`)).limit(1);
    if (placed) continue;
    // Q18 (Abraham, Dec 1, 2026, 10:58 PM ET): a payment link held over Shabbos that then expired: no welcome back for it
    const shabbosLink = await db.execute(sql`SELECT 1 FROM audit_log a JOIN orders o ON a.entity_id = o.id::text WHERE a.action = 'pay.link_refused_shabbes' AND a.entity_type = 'order' AND o.call_sid = ${last.callSid} LIMIT 1`);
    if (shabbosLink.rows.length) continue;
    for (const id of ids) if (!callOf.has(id)) callOf.set(id, ci);
    left.push(...ids);
  }
  if (!left.length) return [];
  const rows = await db
    .select({ productId: orderItems.productId, qty: orderItems.qty, date: orders.eventDate, pickup: orders.pickupDate, span: orders.spanDays, name: products.name, paid: orders.paidCents, orderId: orders.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(products, eq(products.id, orderItems.productId))
    // released carts, and carts the Shabbes cut-off saved that are still held (Abraham, Nov 26, 2026, 11:51 PM)
    // Extra check HU5 (Nov 28, 2026): an item switched off or put in Garbage since is left out, like a day that passed
    .where(and(inArray(orders.id, left), eq(products.active, true), isNull(products.trashedAt), sql`(${orders.status} = 'CANCELLED' OR (${orders.status} = 'HOLD' AND ${orders.holdExpiresAt} > now()))`));
  const today = todayISO();
  // Deep check Nov 27 (item 8): a day that can no longer be booked (closed, or today after the same-day cut-off) is
  // left out, like a day that has passed
  const cal = await getSettings();
  // Main session, Nov 30: a Mutze Shabbos Saturday the phone books (saturday_mutze_notice) is closed by day but bookable
  // at night, so its cart comes back like any open day (it was always left out)
  const { phoneMutzeSaturday } = await import("@/lib/mutze-price");
  const bookable = (d: string) => checkEventDate(d, cal).ok || phoneMutzeSaturday(d, cal as never, (iso) => dayInfo(iso, cal).closed);
  // 9C item 28: the same item for the same date left on two different earlier calls is offered once (the newer call's);
  // several of it left on one call stay as they are
  const firstCall = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.productId}:${r.date}`;
    const c = callOf.get(r.orderId) ?? 0;
    if (!firstCall.has(k) || c < firstCall.get(k)!) firstCall.set(k, c);
  }
  return rows
    .filter((r) => !r.paid && r.date >= today && bookable(r.date) && sameDayOpen(r.date, calendarNow(), cal as never))
    .filter((r) => (callOf.get(r.orderId) ?? 0) === firstCall.get(`${r.productId}:${r.date}`))
    .map(({ paid: _p, orderId: _o, ...r }) => r)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The call whose cart "welcome back" looks at: this number's last other call. Deep check Nov 27 (item 6): when that
 * call ended with no cart (for example a call on Shabbes that heard the closed greeting), a cart the Shabbes cut-off
 * saved and that is still held is used instead, so it is offered (or given back to stock) after reopening.
 */
async function cartSession(ctx: Ctx, from: string) {
  const others = and(eq(schema.callSessions.fromNumber, from), sql`${schema.callSessions.callSid} <> ${ctx.callSid}`);
  const [last] = await db.select({ callSid: schema.callSessions.callSid, data: schema.callSessions.data }).from(schema.callSessions).where(others).orderBy(desc(schema.callSessions.startedAt)).limit(1);
  if (!last || last.data?.shabbesSaved) return last;
  const lastLeft = (last.data?.cartLeft ?? []).filter((n) => Number.isInteger(n));
  const [saved] = await db
    .select({ callSid: schema.callSessions.callSid, data: schema.callSessions.data })
    .from(schema.callSessions)
    .where(and(others, sql`${schema.callSessions.data}->>'shabbesSaved' IS NOT NULL AND (${schema.callSessions.data}->>'shabbesSaved')::timestamptz > now()`))
    .orderBy(desc(schema.callSessions.startedAt))
    .limit(1);
  const ids = (saved?.data?.cartLeft ?? []).filter((n) => Number.isInteger(n));
  if (!saved || !ids.length) return last;
  const [held] = await db.select({ id: orders.id }).from(orders).where(and(inArray(orders.id, ids), eq(orders.status, "HOLD"), sql`${orders.holdExpiresAt} > now()`)).limit(1);
  if (!held) return last;
  if (!lastLeft.length) return saved;
  // Deep check Nov 30 5:58 PM D16: a later call from this number left its own cart. The saved cart was skipped, so its
  // items stayed held until their saved time and were never offered. Now both carts are offered together (and given
  // back to stock together if the caller does not take them), as the cut-off line promised ("we will save your items")
  return { callSid: last.callSid, data: { ...last.data, cartLeft: [...new Set([...lastLeft, ...ids])], shabbesSaved: saved.data?.shabbesSaved } };
}


/** The address in steps (Abraham, Nov 17, 2026): on preview now; on the live line once every draft step is approved. */
export const ADDRESS_STEP_DRAFTS: PromptKey[] = ["addr_house", "addr_unit", "addr_zip", "addr_zip_enter", "addr_zip_bad", "addr_outside", "addr_not_found", "addr_rb_intro", "addr_saved_price"];
function addrStepsActive(ctx: Ctx, env: Record<string, string | undefined> = process.env) {
  return env.VERCEL_ENV !== "production" || ADDRESS_STEP_DRAFTS.every((k) => !promptWaiting(ctx.prompts, k));
}

/**
 * Enter the address manually (or nobody found): the name first, with its tone and retry (box 31), then the house
 * number; when the name is already given, straight to the house number (Nov 23, 2026).
 */
/** P20 (Dec 3, 2026): the approved street keypad search lines (Admin "streetSearchP20", on). */
async function streetP20On() {
  return ((await getSettings()) as Record<string, unknown>).streetSearchP20 !== false;
}

/** PH-28: the words each key 4 way needs (customer service needs none). */
const HALL_WORDS: Record<string, PromptKey[]> = {
  speech: ["hall_say", "hall_you_chose", "hall_confirm_end", "hall_none"],
  list: ["hall_press", "hall_none"],
  letters: ["hall_letters", "hall_you_chose", "hall_confirm_end", "hall_press", "hall_none"],
  cs: [],
};
/** PH-28: key 4 on lookup screen 1, or null when it is off (today) or its words are still drafts. */
function hallKeyMode(ctx: Ctx, s: Record<string, unknown>): "speech" | "list" | "letters" | "cs" | null {
  const m = String(s.lookupHallKey ?? "off");
  if (!(m in HALL_WORDS) || promptWaiting(ctx.prompts, "lookup_hall")) return null;
  return HALL_WORDS[m].some((k) => promptWaiting(ctx.prompts, k)) ? null : (m as "speech" | "list" | "letters" | "cs");
}
/*
 * P28 (Abraham, Dec 3, 2026, 11:32 PM to 11:45 PM ET): the hall search ways after key 4 (Admin "hallSearchWays", in
 * the order given; empty = today). name: say the hall name. letters: the first letter (Admin "hallLetterMethod": one
 * press per letter or multi-tap), then a short list with one-digit keys (over nine: the next letter). list: every hall,
 * alphabetical, two-digit keys. phone: the hall's phone number (a shared number lists its halls). Every new line is a
 * draft: a way is offered only once its words are approved.
 */
type HallWay = "name" | "letters" | "list" | "phone";
const HALL_WAY_WORDS: Record<HallWay, PromptKey[]> = {
  name: ["hall_say", "hall_you_chose", "hall_confirm_end", "hall_none"],
  letters: ["hall_letter_next", "hall_press", "hall_you_chose", "hall_confirm_end", "hall_none"],
  list: ["hall_press", "hall_you_chose", "hall_confirm_end"],
  phone: ["hall_phone_enter", "hall_press", "hall_you_chose", "hall_confirm_end", "hall_none"],
};
const HALL_WAY_LINE: Record<HallWay, PromptKey> = { name: "hall_way_name", letters: "hall_way_letters", list: "hall_way_list", phone: "hall_way_phone" };
export function hallWaysOf(s: Record<string, unknown>): HallWay[] {
  const out: HallWay[] = [];
  for (const w of String(s.hallSearchWays ?? "").toLowerCase().split(/[\s,]+/)) if (w in HALL_WAY_WORDS && !out.includes(w as HallWay)) out.push(w as HallWay);
  return out;
}
/** P28: the ways offered on this call (empty: today's key 4). Only ways whose words (and the choice lines) are approved. */
function hallWaysLive(ctx: Ctx, s: Record<string, unknown>): HallWay[] {
  if (promptWaiting(ctx.prompts, "lookup_hall")) return [];
  const ways = hallWaysOf(s);
  const letterLine: PromptKey = s.hallLetterMethod === "multi_tap" ? "hall_letter_tap" : "hall_letter_one";
  const ok = ways.filter((w) => [...HALL_WAY_WORDS[w], ...(w === "letters" ? [letterLine] : [])].every((k) => !promptWaiting(ctx.prompts, k)));
  if (ok.length > 1 && ok.some((w) => promptWaiting(ctx.prompts, HALL_WAY_LINE[w]))) return ok.filter((w) => !promptWaiting(ctx.prompts, HALL_WAY_LINE[w])).slice(0, 1);
  return ok;
}
const MULTI_TAP: Record<string, string> = { "2": "abc", "3": "def", "4": "ghi", "5": "jkl", "6": "mno", "7": "pqrs", "8": "tuv", "9": "wxyz" };
/** P28 multi-tap: one letter from a run of the same key ("22" = b); anything else is not a letter. */
export function multiTapLetter(digits: string): string | null {
  const d = digits.replace(/#$/, "");
  if (!d || !/^([2-9])\1*$/.test(d)) return null;
  const set = MULTI_TAP[d[0]];
  return set[(d.length - 1) % set.length];
}
/** P28: halls whose name starts with these letters (letters only, any case). */
export function hallsByLetters<T extends { lastName: string }>(letters: string, halls: T[]): T[] {
  const want = letters.toLowerCase();
  return halls.filter((h) => nameForms(h.lastName).some((n) => n.startsWith(want))); // "The Palm Hall": T and P (Dec 4)
}
/** P28: halls with this phone number (digits compared; the Directory hall entries, with or without a phone). */
async function hallsByPhone(s: Record<string, unknown>, typed: string) {
  const ten = typed.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (ten.length !== 10) return [];
  const ids = String(s.lookupHallIds ?? "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x)).map(Number);
  const rows = await db.select().from(schema.directoryEntries);
  const halls = ids.length ? rows.filter((r) => ids.includes(r.id)) : rows.filter((r) => !r.firstName.trim());
  return halls.filter((r) => String(r.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") === ten).sort((a, b) => a.lastName.localeCompare(b.lastName));
}
/** PH-28 / P28: say the hall name (the Directory halls are the speech hints). */
async function hallSay(ctx: Ctx, vr: VR) {
  const halls = await hallEntries((await getSettings()) as Record<string, unknown>);
  const g = speech(vr, url("hall-heard"), halls.map((h) => h.lastName).join(", "));
  sp(g, ctx, "hall_say");
  return vr;
}
const HALL_WAY_STEP: Record<HallWay, string> ={ name: "hall-name", letters: "hall-letter", list: "hall-list", phone: "hall-phone" };

/** PH-28: the Directory entries that are halls (the listed entry numbers, or entries with no first name and no phone). */
export async function hallEntries(s: Record<string, unknown>) {
  // P28: with the hall search ways set, a hall with a phone number counts too (6 halls share 845-783-5800); the rule
  // lives in hall-slots.ts so the recording slots list the same halls
  return pickHalls(await db.select().from(schema.directoryEntries), s);
}

/**
 * Hall recording slots (Abraham, Dec 4, 2026, his words): "Please select the hall for your event.", then the list. The
 * full list (two-digit keys) plays whole_hall_list and a letter's list (one-digit keys) its whole_hall_letter_<letter>
 * recording when one was made for exactly these words; otherwise "For {hall}, press {zero one}." line by line.
 */
async function sayHallList(g: Gather, ctx: Ctx, halls: HallListRow[], full: boolean) {
  if (!promptWaiting(ctx.prompts, "hall_list_intro")) sp(g, ctx, "hall_list_intro");
  const words = ctx.prompts.hall_press?.text?.trim() || undefined;
  let whole: string | null = null;
  if (full) whole = clipUrlFor(ctx.prompts, WHOLE_HALL_LIST, fullListText(halls, words));
  else {
    const letter = letterOf(halls, await hallEntries((await getSettings()) as Record<string, unknown>));
    if (letter) whole = clipUrlFor(ctx.prompts, hallLetterKey(letter), shortListText(halls, words));
  }
  if (whole) return void g.play(whole);
  halls.forEach((h, i) => sp(g, ctx, "hall_press", { hall: h.lastName, key: listKeyWords(i, full) }));
}
type HallListRow = { id: number; firstName: string; lastName: string };
/** PH-28: the closest hall name to what was said, or null. */
function closestHall<T extends { lastName: string }>(heard: string, halls: T[]): T | null {
  const name = closestStreet(heard, halls.map((h) => h.lastName));
  return name ? (halls.find((h) => h.lastName === name) ?? null) : null;
}
/** PH-28: halls whose name starts with the letters typed (keypad letters, the street search way). */
function hallsByKeys<T extends { lastName: string }>(digits: string, halls: T[]): T[] {
  const KEYS: Record<string, string> = { a: "2", b: "2", c: "2", d: "3", e: "3", f: "3", g: "4", h: "4", i: "4", j: "5", k: "5", l: "5", m: "6", n: "6", o: "6", p: "7", q: "7", r: "7", s: "7", t: "8", u: "8", v: "8", w: "9", x: "9", y: "9", z: "9" };
  const d = digits.replace(/\D/g, "");
  if (!d) return [];
  return halls.filter((h) => nameForms(h.lastName).some((n) => [...n].map((c) => KEYS[c]).join("").startsWith(d))); // "The Palm Hall": 8 and 7
}

/** The caller picked a Directory entry (a family or a hall): its address and name, then the area check. */
async function useDirectoryEntry(ctx: Ctx, vr: VR, pick: DirectoryEntry, note: string) {
  const street = findStreet(pick.street)?.spoken ?? pick.street;
  // The order name from the directory: last name, then first name (Nov 23, 2026); no name question
  const dirName = [pick.lastName, pick.firstName].filter(Boolean).join(", ");
  await updateSession(ctx.callSid, { data: { lookupDone: true, ...(dirName ? { name: dirName, nameFromDirectory: true } : {}), house: pick.house, street: pick.street, unit: pick.unit ?? undefined, unitUnverified: undefined /* bug 8: the directory's own address */, zip: pick.zip, town: pick.town, dirArea: pick.areaPrinted ?? undefined, dirPick: `${pick.house} ${street}${pick.unit ? `, unit ${pick.unit}` : ""}` } }, ctx.session);
  await track(ctx.callSid, "step", note);
  return back(vr, "addr-check", { dir: 1 });
}

async function manualAddress(ctx: Ctx, vr: VR) {
  const data = ctx.session?.data ?? {};
  await updateSession(ctx.callSid, { data: { lookupDone: true, ...(data.nameFromDirectory ? { name: undefined, nameFromDirectory: undefined } : {}) } }, ctx.session);
  return data.name && !data.nameFromDirectory ? back(vr, "addr-house") : back(vr, "ask", { f: "name" });
}

/** A line's wording with its changing parts still in braces (Admin edits included). */
function lineTemplate(ctx: Ctx, key: PromptKey) {
  return ctx.prompts[key]?.text?.trim() || PROMPTS[key].text;
}

/** A spoken answer typed up on THIS call (never another caller's). */
async function callSpokenAnswer(ctx: Ctx, id: number) {
  if (!Number.isInteger(id) || id <= 0) return undefined;
  const [row] = await db.select().from(schema.spokenAnswers).where(and(eq(schema.spokenAnswers.id, id), eq(schema.spokenAnswers.callSid, ctx.callSid))).limit(1);
  return row;
}

/** Spoken letters for the catalog email: hints so Google hears single letters and the symbol words. */
const CATALOG_LETTER_HINTS = "a b c d e f g h i j k l m n o p q r s t u v w x y z dot underscore dash".split(" ");

/** Idea #7 (Admin "phonePayBalance" order_status, off): this order is still waiting for payment and can be paid now. */
async function payBalanceLive(ctx: Ctx, orderId: number): Promise<boolean> {
  const sx = (await getSettings()) as Record<string, unknown>;
  if (String(sx.phonePayBalance ?? "off") !== "order_status" || promptWaiting(ctx.prompts, "order_status_pay_option")) return false;
  const group = await getPaymentGroup(orderId).catch(() => null);
  return Boolean(group && group.due > 0 && !group.paid);
}

/** Idea #5 (Admin "phoneReschedule", off): this order can be moved by phone now, and every line is approved. */
async function rescheduleLive(ctx: Ctx, orderId: number): Promise<boolean> {
  const sx = (await getSettings()) as Record<string, unknown>;
  if (rescheduleMode(sx) === "off" || RS_LINES.some((k) => promptWaiting(ctx.prompts, k))) return false;
  const [o] = await db.select({ status: orders.status, eventDate: orders.eventDate }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return Boolean(o && canReschedule(o, sx));
}

/** Idea #6 (Admin "phoneAddToOrder", off): this booked order (not delivered yet) can get an added item by phone. */
async function addToOrderLive(ctx: Ctx, orderId: number): Promise<boolean> {
  const sx = (await getSettings()) as Record<string, unknown>;
  if (String(sx.phoneAddToOrder ?? "off") !== "customer_service" || ["add_option", "add_connect"].some((k) => promptWaiting(ctx.prompts, k as PromptKey))) return false;
  const [o] = await db.select({ status: orders.status, eventDate: orders.eventDate }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return Boolean(o && ["CONFIRMED", "PENDING_PAYMENT"].includes(o.status) && o.eventDate >= todayISO());
}

/** Key 7's ending: with idea #4 on (Admin "phoneZipCheck" key7) and its lines approved, the ZIP check offer first. */
async function hoursEnd(vr: VR, ctx: Ctx) {
  shortPause(vr);
  const sx = (await getSettings()) as Record<string, unknown>;
  if (String(sx.phoneZipCheck ?? "off") === "key7" && ZIP_CHECK_LINES.every((k) => !promptWaiting(ctx.prompts, k))) {
    const g = keypad(vr, url("zip-check-key"));
    sp(g, ctx, "zipchk_offer");
  }
  return back(vr, "menu");
}

function back(vr: VR, action: string, params: Record<string, string | number | undefined> = {}) {
  vr.redirect({ method: "POST" }, url(action, params));
  return vr;
}

async function phoneCategories() {
  return db
    .select()
    .from(categories)
    .where(and(eq(categories.active, true), isNotNull(categories.ivrDigit)))
    .orderBy(asc(categories.ivrDigit));
}

/**
 * New plan 9C item 22 (Dec 2, 2026): active categories with no phone key 1 to 7 (none, or 8), in menu order, at most
 * nine, offered on key 9 of the categories menu. Empty unless the Owner turned it on (phoneCatsMore) and, on the live
 * line, until Abraham approves the cats_more line.
 */
async function moreCategories(ctx: { prompts: PromptOverrides }) {
  const st = await getSettings();
  if (st.phoneCatsMore !== true) return [];
  const line = catsMoreKey(st as Record<string, unknown>) === "8" ? "cats_more_8" : "cats_more"; // PH-12
  if (process.env.VERCEL_ENV === "production" && (promptWaiting(ctx.prompts, line) || promptWaiting(ctx.prompts, "cats_more_item"))) return [];
  const all = await db.select().from(categories).where(eq(categories.active, true)).orderBy(asc(categories.sortOrder), asc(categories.id));
  const out = [];
  for (const c of all) if (!(c.ivrDigit != null && c.ivrDigit >= 1 && c.ivrDigit <= 7) && (await phoneProducts(c.id)).length) out.push(c);
  return out.slice(0, 9);
}

/** PH-12 (Dec 2, 2026): the categories menu key for more categories (Admin "phoneCatsMoreKey"; "9" today). */
const catsMoreKey = (st: Record<string, unknown>) => (String(st.phoneCatsMoreKey ?? "9") === "8" ? "8" : "9");

/** PH-12 (c): categories whose items offer "To add another, press 1." after each one (Admin "phoneAddAnotherCats"). */
function addAnotherCats(st: Record<string, unknown>): Set<number> {
  return new Set(String(st.phoneAddAnotherCats ?? "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x)).map(Number));
}

async function phoneProducts(categoryId: number) {
  // Every item (Abraham, Nov 17, 2026): item 10 is "press 10" (two keys); lists of 10 or more wait briefly for a second key
  return (await categoryProducts(categoryId)).slice(0, 99);
}

/** PH-17: the item taken menu for this item (today's unless the Owner chose a category's own approved line). */
async function takenPlanFor(ctx: Ctx, p: { id: number; categoryId: number }) {
  const s = (await getSettings()) as Record<string, unknown>;
  const others = await db.select({ id: products.id }).from(products).where(and(eq(products.categoryId, p.categoryId), eq(products.active, true)));
  return takenPlan(s, { categoryId: p.categoryId, single: !others.some((o) => o.id !== p.id) }, heardWords(ctx.prompts.item_not_available, promptText(ctx.prompts, "item_not_available")), (k) => promptWaiting(ctx.prompts, k));
}

/**
 * PH-20 (Admin "catalogGotKeys"): the email read-back's keys. "today" (default): pound continues, 1 starts over, 2 adds
 * more. "confirm_ending": "We got ..." + the shared confirm ending (1 correct, 2 try again) + "To add more, press 3."
 * (both drafts; today's until approved). "custom": the keys the catalog_got words say (Abraham's own words on Hotline
 * prompts); today's when the words do not name each job once.
 */
async function catalogGotPlan(ctx: Ctx): Promise<{ mode: "today" | "confirm_ending" | "custom"; keys: { cont: string; restart: string; add: string | null } }> {
  const TODAY = { cont: "#", restart: "1", add: "2" };
  const mode = String((await getSettings()).catalogGotKeys ?? "today");
  if (mode === "confirm_ending" && !promptWaiting(ctx.prompts, "catalog_got_heard") && !promptWaiting(ctx.prompts, "catalog_add_more_3")) return { mode, keys: { cont: "1", restart: "2", add: "3" } };
  if (mode === "custom") {
    const { readbackKeys } = await import("@/lib/menu-words");
    const k = readbackKeys(promptText(ctx.prompts, "catalog_got", { letters: "" }));
    if (k) return { mode, keys: k };
  }
  return { mode: "today", keys: TODAY };
}

async function getProduct(id: number) {
  if (!(Number.isInteger(id) && id > 0 && id < 2 ** 31)) return null; // phone audit: not an item number
  const [p] = await db.select().from(products).where(eq(products.id, id));
  return p ?? null;
}

/** The caller's live held order, if any. */
async function currentOrder(ctx: Ctx) {
  const id = ctx.session?.orderId;
  if (!id) return null;
  const full = await getOrderWithItems(id);
  if (!full || full.order.status !== "HOLD") return null;
  return full;
}

/** Every held order on this call (one per rental day), earliest day first. */
/**
 * P23 (Hark for Abraham, Dec 4, 2026): the caller's nearest upcoming order by caller ID (delivery day today or later,
 * booked: confirmed, waiting for payment or delivered; never a cart, a staff hold or a cancelled order), with its
 * order line, or null: a hidden number, no such order, or its order line still a draft (never plays unapproved).
 */
const KEY5_STATUSES = ["CONFIRMED", "PENDING_PAYMENT", "DELIVERED"] as const;
/** P23: the nearest upcoming order of the customer with this phone number (Confirmed, Payment pending or Delivered). */
async function nearestOrderId(phone: string | null): Promise<number | null> {
  if (!phone) return null;
  const c = await customerByPhone(phone);
  if (!c) return null;
  const today = localISO(calendarNow());
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders)
    .where(and(eq(schema.orders.customerId, c.id), gte(schema.orders.eventDate, today), inArray(schema.orders.status, [...KEY5_STATUSES])))
    .orderBy(asc(schema.orders.eventDate), asc(schema.orders.id)).limit(1);
  return o?.id ?? null;
}

async function key5Order(ctx: Ctx, opts: { callerOnly?: boolean } = {}): Promise<{ line: "key5_order_paid" | "key5_order_balance"; vars: Record<string, string>; balanceCents: number; orderId: number } | null> {
  // P36: an order the caller check found from another phone or a house number comes first
  const forced = opts.callerOnly ? undefined : ctx.session?.data.key5OrderId;
  const id = forced ?? (await nearestOrderId(usPhone(ctx.session?.fromNumber ?? ctx.from)));
  const full = id ? await getOrderWithItems(id) : null;
  if (!full || !full.items.length) return null;
  const { balanceDueCents } = await import("@/lib/balance-due");
  const balanceCents = Math.max(0, balanceDueCents(full.order));
  const line = balanceCents > 0 ? "key5_order_balance" : "key5_order_paid";
  if (promptWaiting(ctx.prompts, line)) return null;
  // Dec 3, 2026, 10:57 PM ET: "and" before the last item; the balance in dollars and cents
  const items = itemsAnd(full.items);
  return { line, balanceCents, orderId: full.order.id, vars: { items, balance: spokenMoney(balanceCents), delivery: spokenDate(full.order.eventDate), pickup: spokenDate(full.order.pickupDate) } };
}

/** "1 Castle Combo and 2 paddle boats"; three or more: commas and "and" before the last (Dec 3, 2026, 10:57 PM ET). */
function itemsAnd(items: { qty: number; name: string }[]) {
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.name, (merged.get(i.name) ?? 0) + i.qty);
  const names = [...merged].map(([name, qty]) => itemPhrase(qty, name));
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

/** P-B: the call back is saved with the time the wait started (the caller keeps their place), then goodbye. */
async function callbackSave(ctx: Ctx, vr: VR, phone: string, k: string) {
  const d = ctx.session?.data;
  const since = Number(d?.firstRingAt ?? d?.ringStart ?? Date.now());
  await updateSession(ctx.callSid, { outcome: "forwarded", data: { cbLeaving: undefined, cbPhone: undefined, missed: undefined, callbackReq: { phone, at: Date.now(), since, line: k } } }, ctx.session);
  await track(ctx.callSid, "step", `Call back saved for ${last4(phone)}`, { line: k }, "cb-saved");
  sp(vr, ctx, "cb_saved");
  vr.hangup();
  return vr;
}

/**
 * P-A (Abraham approved Dec 4, 2026, 11:00 AM ET): the order status key, or null while it is not live: Admin
 * "phoneOrderStatus" off, any of its lines still waiting for words, or pound chosen while added extensions use pound.
 */
async function orderStatusLive(ctx: Ctx): Promise<"5" | "#" | null> {
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.phoneOrderStatus !== true || ORDER_STATUS_LINES.some((k) => promptWaiting(ctx.prompts, k))) return null;
  const key = orderStatusKey(s);
  if (key === "#" && (newExtLive(s, ctx.prompts) !== "operator" || extKeyLive(s, (k) => promptWaiting(ctx.prompts, k)))) return null;
  return key;
}

/*
 * P36 (Abraham, Dec 3, 2026, 11:16 PM to 11:23 PM ET, final): the caller check before an existing order is heard (Admin
 * "callerIdCheck": none = today; house). From the order's own phone: the house number first. From another phone: the
 * order's phone number or the delivery house number (home addresses only, never a hall); a house number with more than
 * one upcoming order asks for the phone number. Every line is a draft: the check runs only once its words are approved.
 */
const ID_WORDS: PromptKey[] = ["id_house_enter", "id_other_enter", "id_phone_needed", "id_not_found"];
async function callerCheckOn(ctx: Ctx): Promise<boolean> {
  if (((await getSettings()) as Record<string, unknown>).callerIdCheck !== "house") return false;
  return ID_WORDS.every((k) => !promptWaiting(ctx.prompts, k));
}
/** The house number at the start of an order's delivery address ("55 Forest Rd, Monroe" = "55"). */
export function houseOf(address: string | null | undefined): string | null {
  const m = String(address ?? "").trim().match(/^(\d+[A-Za-z]?)\b/);
  return m ? m[1].toLowerCase() : null;
}
/** A delivery address that is a hall in the Directory (same house number and street). */
async function isHallAddress(address: string | null | undefined): Promise<boolean> {
  const a = String(address ?? "").toLowerCase();
  const halls = await hallEntries((await getSettings()) as Record<string, unknown>);
  return halls.some((h) => houseOf(a) === String(h.house).toLowerCase() && a.includes(String(h.street).toLowerCase().split(" ")[0]));
}
/** Upcoming orders (Confirmed, Payment pending or Delivered) delivered to a home with this house number. */
async function ordersByHouse(house: string): Promise<{ id: number; customerId: number | null }[]> {
  const today = localISO(calendarNow());
  const rows = await db.select({ id: schema.orders.id, customerId: schema.orders.customerId, deliveryAddress: schema.orders.deliveryAddress }).from(schema.orders)
    .where(and(gte(schema.orders.eventDate, today), inArray(schema.orders.status, [...KEY5_STATUSES])))
    .orderBy(asc(schema.orders.eventDate), asc(schema.orders.id));
  const out: { id: number; customerId: number | null }[] = [];
  for (const r of rows) if (houseOf(r.deliveryAddress) === house.toLowerCase() && !(await isHallAddress(r.deliveryAddress))) out.push({ id: r.id, customerId: r.customerId });
  return out;
}

async function callOrders(ctx: Ctx) {
  const ids = [...new Set([...(ctx.session?.data.dayOrderIds ?? []), ...(ctx.session?.orderId ? [ctx.session.orderId] : [])])];
  const out: NonNullable<Awaited<ReturnType<typeof getOrderWithItems>>>[] = [];
  for (const id of ids) {
    const full = await getOrderWithItems(id);
    if (full && full.order.status === "HOLD" && full.items.length) out.push(full);
  }
  return out.sort((a, b) => a.order.eventDate.localeCompare(b.order.eventDate) || a.order.id - b.order.id);
}

const money = (cents: number) => (cents / 100).toFixed(2);

/** "{Qnt} {item}" (Abraham, Nov 19, 2026): the number, then the name (singular for 1, plural for 2 or more). */
function itemPhrase(qty: number, name: string) {
  // Hark's phone check (Nov 27, 2026, bug 6): an add-on named with its own count ("500 ocean balls") is said as named
  // for one, as box 25 already does (it was "1 500 ocean balls"). Two or more such packs keep the count (new words for
  // them would need Abraham's OK).
  if (laserSetName(name, qty)) return `${qty} ${countedName(qty, name)}`; // decision 36: "1 set of 6 laser guns"
  if (qty === 1 && /^\d/.test(name.trim())) return name;
  return `${qty} ${qty === 1 ? name : pluralName(name)}`;
}

/** "1 Castle Combo, and 2 paddle boats": "and" before the second item on. */
const itemsPhrase = (items: { qty: number; name: string }[]) => {
  // the same item on several lines (laser items keep one line each, Nov 24, 2026) is said once, with its total
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.name, (merged.get(i.name) ?? 0) + i.qty);
  return [...merged].map(([name, qty]) => itemPhrase(qty, name)).join(", and ");
};

type CartLine = { itemId: number; orderId: number; name: string; qty: number; date: string };

/** Every item in the cart, in cart order (day by day). */
async function cartLines(ctx: Ctx): Promise<CartLine[]> {
  const out: CartLine[] = [];
  for (const o of await callOrders(ctx)) for (const i of o.items) out.push({ itemId: i.id, orderId: o.order.id, name: i.name, qty: i.qty, date: o.order.eventDate });
  return out;
}

/**
 * Item removed (box 29a): "Successfully removed from your cart: {Qnt} {item} for {date}." Items left: "Here is your
 * updated cart." and the cart again; the last item: the empty cart line, then straight to the bookings menu.
 */
/**
 * Phone bug 6 (HU8, Dec 1, 2026): the item list the caller reached the cart from (c) and its "free on that date"
 * filter (f) ride along through the cart's own steps (remove an item, ocean balls), so the cart still goes back to
 * that same filtered list afterwards (they were dropped there: the list came back unfiltered, or not at all).
 */
const listOf = (ctx: Ctx) => ({ c: ctx.query.get("c") ?? undefined, f: ctx.query.get("f") ?? undefined, ra: ctx.query.get("ra") ?? undefined }); // ra: PH-02 (d)

/** PH-02: what cart key 4 does (Admin "cartKey4Mode"); a choice whose line still waits for approval = today ("now"). */
/**
 * A175 (Complete Rental System checklist p.29): the cart key for a coupon by phone keypad, or null when it is not
 * offered: Admin phoneCouponOn (Off) and couponsOn on, and the four new lines approved (drafts never play).
 */
function couponPhoneKey(ctx: Ctx, st: Record<string, unknown>): string | null {
  if (st.phoneCouponOn !== true || st.couponsOn !== true) return null;
  if ((["phone_coupon_offer", "phone_coupon_enter", "phone_coupon_added", "phone_coupon_not_found"] as const).some((k) => promptWaiting(ctx.prompts, k))) return null;
  const k = String(st.phoneCouponKey ?? "7");
  return ["5", "6", "7", "8", "0"].includes(k) ? k : null;
}

function cartKey4Mode(ctx: Ctx, st: Record<string, unknown>): "now" | "confirm" | "confirm_timed" | "remove_list" | "confirm_existing" {
  const m = String(st.cartKey4Mode ?? "now");
  if (m === "confirm_existing") return m; // P8: only the recorded clear_cart_confirm (no waiting line)
  if ((m === "confirm" || m === "confirm_timed") && !promptWaiting(ctx.prompts, "clear_cart_press1")) return m;
  if (m === "remove_list" && !promptWaiting(ctx.prompts, "remove_all_option")) return m;
  return "now";
}

/** Cart key 4: every hold on the call is released and the cart starts over (box 29). */
async function clearCartNow(ctx: Ctx, vr: VR) {
  for (const o of await callOrders(ctx)) await cancelHold(o.order.id);
  await updateSession(ctx.callSid, { orderId: null, outcome: "browsing", data: { dayOrderIds: [], day: undefined } }, ctx.session);
  sp(vr, ctx, "cart_cleared"); // Abraham, Nov 26, 2026, 11:32 PM: the cart cleared line (not cart_empty), then the bookings menu as before
  return back(vr, "book");
}

/** Ocean balls lines on an order and their price each (Dec 4 question: the new price after a balloon is removed). */
async function oceanPrices(orderId: number): Promise<Map<number, { name: string; cents: number }>> {
  const rows = await db.select({ id: schema.orderItems.id, cents: schema.orderItems.unitPriceCents, name: schema.products.name, catId: schema.categories.id, cat: schema.categories.name }).from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(eq(schema.orderItems.orderId, orderId));
  // phone audit (Dec 4, 2026): the ocean balls category kind, as the repricing uses it (never the item's name)
  const { categoryKind } = await import("@/lib/item-types");
  const types = await phoneItemTypes();
  return new Map(rows.filter((r) => categoryKind({ id: r.catId, name: r.cat }, types) === "ocean_balls").map((r) => [r.id, { name: r.name, cents: r.cents }]));
}
/** Admin "oceanPriceChangeLine" (off): the draft ocean_price_changed line for each ocean balls line whose price changed. */
async function sayOceanPriceChange(ctx: Ctx, vr: VR, orderId: number, before: Map<number, { name: string; cents: number }>) {
  if ((await getSettings() as Record<string, unknown>).oceanPriceChangeLine !== true || promptWaiting(ctx.prompts, "ocean_price_changed")) return;
  for (const [id, now] of await oceanPrices(orderId)) {
    const was = before.get(id);
    if (was && was.cents !== now.cents) sp(vr, ctx, "ocean_price_changed", { item: now.name, price: spokenMoney(now.cents) });
  }
}

async function removeFromCart(ctx: Ctx, vr: VR, l: CartLine, n: number) {
  if (n >= l.qty) await db.delete(schema.orderItems).where(eq(schema.orderItems.id, l.itemId));
  else await db.update(schema.orderItems).set({ qty: l.qty - n }).where(eq(schema.orderItems.id, l.itemId));
  // A removed maze takes its additional gun packs with it (Abraham, Nov 24, 2026); the usual "removed" line plays for
  // the maze only (no new wording without his OK)
  const before = await oceanPrices(l.orderId);
  const packs = await dropOrphanPacks(db, l.orderId);
  if (packs) await track(ctx.callSid, "step", `Removed the additional gun packs with the maze (${packs} line${packs > 1 ? "s" : ""})`);
  const [left] = await db.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.orderId, l.orderId)).limit(1);
  if (left) await refreshOrderTotals(l.orderId); // a removed maze drops the laser gun add-ons back to their own price
  else await cancelHold(l.orderId, "Removed from the cart by the caller");
  await track(ctx.callSid, "step", `Removed ${itemPhrase(n, l.name)} for ${spokenDate(l.date)}`, { item: l.name, qty: n, date: l.date });
  sp(vr, ctx, "removed", { qty: n, item: countedName(n, l.name), date: spokenDate(l.date) }); // decision 36
  if (left) await sayOceanPriceChange(ctx, vr, l.orderId, before);
  if (!(await callOrders(ctx)).length) {
    await updateSession(ctx.callSid, { orderId: null, outcome: "browsing", data: { dayOrderIds: [], day: undefined } }, ctx.session);
    sp(vr, ctx, "cart_empty");
    return back(vr, "book");
  }
  // Hark's phone check (Nov 27, 2026, bug 3): the last item of the day being shopped for is gone, so that day is no
  // longer "the same day": the next item asks for its date (it was quietly put on the day just emptied)
  if (!left && ctx.session?.data.day === l.date && !(await callOrders(ctx)).some((o) => o.order.eventDate === l.date)) {
    await updateSession(ctx.callSid, { orderId: null, data: { day: undefined } }, ctx.session);
  }
  return back(vr, "cart", { u: 1, ...listOf(ctx) });
}



async function customerByPhone(phone: string) {
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  return c ?? null;
}

/** The three types of attraction on keys 2 and 3 (Abraham W). */
const ATTRACTIONS = {
  "1": { label: "jumping balloons", instr: "instr_balloons", learn: "learn_balloons", match: /balloon|bounce|jump|inflatable(?!.*maze)/i },
  // Laser tag (Abraham, Nov 25, 2026, 1:28 PM): three approved parts, played one after the other
  "2": { label: "laser tag", instr: ["instr_laser_1", "instr_laser_2", "instr_laser_3"], learn: "learn_laser", match: /laser/i },
  "3": { label: "paddle boats", instr: "instr_paddle", learn: "learn_paddle", match: /paddle|boat/i },
} as const;

async function attractionMenu(ctx: Ctx, vr: VR, m: "i" | "l") {
  const g = keypad(vr, url("attraction-choice", { m }));
  // MN-04: with the Owner's "draft words" answer, a list with an added attraction and no recording on the menu line
  // hears the suggested words in the computer voice (never on unless the Owner picks it; as today otherwise)
  const st = (await getSettings()) as Record<string, unknown>;
  if (st.attractionMenuWordsMode === "draft_voice") {
    const draft = (await attractionGate(ctx, m, st)).draftWords;
    if (draft) {
      if (m === "l" && !ctx.query.get("again")) sp(g, ctx, "learn_intro");
      say(g, draft);
      backLine(g, ctx);
      return repeatMenu(vr, ctx, m === "i" ? "instructions" : "learn", { again: 1 });
    }
  }
  if (m === "i") {
    menuRun(g, ctx, "instr_menu", ["instr_menu", "star"]);
    return repeatMenu(vr, ctx, "instructions", { again: 1 });
  }
  if (!ctx.query.get("again")) sp(g, ctx, "learn_intro");
  menuRun(g, ctx, "attraction_choice", ["attraction_choice", "star"]);
  return repeatMenu(vr, ctx, "learn", { again: 1 });
}

/** 9C item 23: the names of added attraction types (c<category id>), from their categories. */
async function attractionNames(): Promise<Record<string, string>> {
  const ids = parseAttractionTypes((await getSettings()).phoneAttractionTypes).filter((k) => k.startsWith("c")).map((k) => Number(k.slice(1)));
  if (!ids.length) return {};
  const rows = await db.select().from(categories).where(eq(categories.active, true));
  // the same name Admin suggests the menu words with (the category name), so the check and the suggestion agree
  return Object.fromEntries(rows.filter((c) => ids.includes(c.id)).map((c) => [`c${c.id}`, c.name.toLowerCase()]));
}
/** 9C item 23: the keys a menu offers now (key 2 "i": instr_menu; key 6 "l": attraction_choice). */
async function attractionKeys(ctx: Ctx, m: "i" | "l") {
  return (await attractionGate(ctx, m, (await getSettings()) as Record<string, unknown>)).keys;
}
/** MN-04: the keys (and any draft words) a menu offers under the Owner's answer for new attraction lists. */
async function attractionGate(ctx: Ctx, m: "i" | "l", st: Record<string, unknown>) {
  const line = m === "i" ? "instr_menu" : "attraction_choice";
  return attractionMenuGate(st, m, ctx.prompts[line], promptText(ctx.prompts, line), await attractionNames());
}

/** The Admin category for a type (by name, so a rename in Admin still works; else the one on that booking key). */
async function attractionCategory(t: string) {
  if (t.startsWith("c")) {
    // 9C item 23: an added type is its category
    const [c] = await db.select().from(categories).where(and(eq(categories.id, Number(t.slice(1))), eq(categories.active, true)));
    return c ?? null;
  }
  const cats = await phoneCategories();
  // Phase 4: a category the Owner set as this kind first; a category set as another kind never matches by its name
  const types = await phoneItemTypes();
  const want = ({ "1": "jumping_balloon", "2": "laser_tag", "3": "paddle_boat" } as const)[t as "1" | "2" | "3"];
  const set = (c: { id: number }) => types.categories[String(c.id)];
  return cats.find((c) => set(c) === want) ?? cats.find((c) => !set(c) && ATTRACTIONS[t as "1"].match.test(c.name)) ?? cats.find((c) => String(c.ivrDigit) === t) ?? null;
}

/** Is this item in the bounce house (jumping balloons) category? */
/**
 * The laser tag list (box 13b, Abraham, Nov 22, 2026): keys 1 to 4 are fixed recordings, found by name (maze with 6
 * guns, maze with 4 guns, 6 guns, 4 guns); any other laser tag item follows on key 5 and up, as before.
 */
const LASER_KEYS: { key: number; line: PromptKey; match: (n: string) => boolean }[] = [
  { key: 1, line: "laser_item_1", match: (n) => /maze/i.test(n) && /\b6\b|six/i.test(n) },
  { key: 2, line: "laser_item_2", match: (n) => /maze/i.test(n) && /\b4\b|four/i.test(n) },
  // Abraham's test calls, Nov 26, 2026, 8:41 PM: the live items are named "Only 6 laser guns" / "Only 4 laser guns";
  // the old match wanted the name to start with the number, so they fell to keys 5 and 6 in the computer voice while
  // the recorded keys 3 and 4 were skipped. Any guns-only item with 6 / 4 in its name now takes its recorded key.
  { key: 3, line: "laser_item_3", match: (n) => !/maze/i.test(n) && /\b(6|six)\b/i.test(n) && /gun/i.test(n) },
  { key: 4, line: "laser_item_4", match: (n) => !/maze/i.test(n) && /\b(4|four)\b/i.test(n) && /gun/i.test(n) },
];
/** Phase 4: the recorded laser key each Owner-set role takes (a role not listed here has no recorded key). */
const ROLE_KEY: Record<string, number> = { maze_six: 1, maze_four: 2, six_guns: 3, four_guns: 4 };
function laserList<T extends { name: string; id?: number }>(items: T[], roles: Record<string, string> = {}): { p: T; key: number; line: PromptKey | null }[] {
  const out: { p: T; key: number; line: PromptKey | null }[] = [];
  const used = new Set<T>();
  const role = (x: T) => (x.id != null ? roles[String(x.id)] : undefined);
  for (const k of LASER_KEYS) {
    // an item with an Owner-set role takes that role's key only; one without keeps the name match, as before
    const p = items.find((x) => !used.has(x) && (role(x) ? ROLE_KEY[role(x)!] === k.key : k.match(x.name)));
    if (p) {
      used.add(p);
      out.push({ p, key: k.key, line: k.line });
    }
  }
  let next = 5;
  for (const p of items) if (!used.has(p)) out.push({ p, key: next++, line: null });
  return out;
}

/** A category's phone items; with a date (item taken, key 1), only the items free on that date (Nov 20, 2026). */
async function listItems(c: number, f: string | null) {
  const items = await phoneProducts(c);
  if (!f) return items;
  const cal = await getSettings();
  const free = await Promise.all(items.map((p) => itemFreeOn(p, f, cal)));
  return items.filter((_, i) => free[i]);
}

/*
 * Item taken menu v2 (Abraham, Dec 3, 2026, 10:50 PM ET, final; Admin "itemTakenMenuV2", Off = today's menu).
 * "The cart" here is the cart's order for the date asked (items held on other days stay where they are).
 */
const itemTakenV2On = async () => (await getSettings()).itemTakenMenuV2 === true;
/** "jumping balloons", "laser tag sets", "paddle boats": the category, plural (lines 7, 8, 15, 16). */
async function pluralCategory(categoryId: number) {
  return pluralName(await singularCategory(categoryId));
}
/** The cart's order for this date, or null. */
async function cartDayOf(ctx: Ctx, date: string) {
  return (await callOrders(ctx)).find((o) => o.order.eventDate === date) ?? null;
}
/**
 * Whether the taken item plus every item in the cart's order for `from` would be free on `to`: the date open and
 * bookable, the taken item free, and the cart items that would not be (by product). The cart's own holds count as free
 * where their days overlap the new ones (moving releases them first).
 */
async function it2Check(ctx: Ctx, p: { id: number; quantity: number }, from: string, to: string, cal: Awaited<ReturnType<typeof getSettings>>) {
  const none = { dateOk: false, takenOk: false, blocked: [] as { productId: number; name: string }[] };
  if (to < todayISO() || to > lastPhoneDate(todayISO()) || !checkEventDate(to, cal).ok || !sameDayOpen(to, calendarNow(), cal as never)) return none;
  const day = await cartDayOf(ctx, from);
  const pickup = pickupDateFor(to, cal);
  const overlap = Boolean(day && day.order.eventDate <= pickup && to <= day.order.pickupDate);
  const need = new Map<number, { qty: number; held: number; name: string }>();
  for (const i of day?.items ?? []) {
    const n = need.get(i.productId) ?? { qty: 0, held: 0, name: i.name };
    need.set(i.productId, { ...n, qty: n.qty + i.qty, held: overlap ? n.held + i.qty : 0 });
  }
  const t = need.get(p.id);
  need.set(p.id, t ? t : { qty: 1, held: 0, name: "" });
  let takenOk = false;
  const blocked: { productId: number; name: string }[] = [];
  for (const [pid, n] of need) {
    const prod = pid === p.id ? p : await getProduct(pid);
    const free = prod ? (await checkBookable(pid, prod.quantity, to, db, pickup)) + n.held : 0;
    if (pid === p.id) takenOk = free >= n.qty;
    else if (free < n.qty) blocked.push({ productId: pid, name: n.name });
  }
  return { dateOk: true, takenOk, blocked };
}
const it2AllFree = (c: { dateOk: boolean; takenOk: boolean; blocked: unknown[] }) => c.dateOk && c.takenOk && !c.blocked.length;

/** The kind of item, singular, for "the closest available {category}" (Abraham, Nov 19, 2026). */
async function singularCategory(categoryId: number) {
  const [cat] = await db.select({ name: categories.name, spoken: categories.spokenName }).from(categories).where(eq(categories.id, categoryId));
  const n = cat?.name ?? "";
  const k = await setKind(categoryId); // Phase 4: the Owner's type
  if (k === "jumping_balloon") return "jumping balloon";
  if (k === "laser_tag") return "laser tag set";
  if (k === "paddle_boat") return "paddle boat";
  if (k) return (cat?.spoken || n).toLowerCase().replace(/s$/, "");
  if (ATTRACTIONS["1"].match.test(n)) return "jumping balloon";
  if (/laser/i.test(n)) return "laser tag set";
  if (/paddle|boat/i.test(n)) return "paddle boat";
  return (cat?.spoken || n).toLowerCase().replace(/s$/, "");
}

/** A laser tag item that uses the shared gun packs (maze with guns, guns only, additional packs). */
async function isLaserItem(p: { id?: number; name: string; categoryId: number }) {
  const types = await phoneItemTypes();
  if (p.id != null && (types.products[String(p.id)] || types.categories[String(p.categoryId)])) {
    // Phase 4: the same shared gun stock availability counts (Catalog > Item types)
    const { laserPoolInfo } = await import("@/lib/availability");
    return Boolean((await laserPoolInfo()).items.get(p.id)?.pools.length);
  }
  const [cat] = await db.select({ name: categories.name }).from(categories).where(eq(categories.id, p.categoryId));
  return Boolean(cat && laserPoolsFor(p.name, cat.name).length);
}

/** The first rental day in the cart with a jumping balloon and no ocean balls yet, or null. */
/** The date of a jumping balloon in the cart (the first one), with or without balls already (Nov 25, 2026, 14:08). */
async function cartBalloonDay(ctx: Ctx): Promise<string | null> {
  return (await cartBalloonOrder(ctx))?.date ?? null;
}
/** The first booking in the cart with a jumping balloon: its date and its own order (deep check 5:58 PM D8). */
async function cartBalloonOrder(ctx: Ctx): Promise<{ date: string; orderId: number } | null> {
  for (const o of await callOrders(ctx)) {
    for (const i of o.items) {
      const [p] = await db.select({ categoryId: products.categoryId }).from(products).where(eq(products.id, i.productId));
      if (p && (await isBounceHouse(p.categoryId))) return { date: o.order.eventDate, orderId: o.order.id };
    }
  }
  return null;
}

/**
 * Deep check Nov 30 5:58 PM D8: the booking the ocean balls go on. From the cart (key 9) it is the balloon's own
 * booking (o = its order), never "this call's booking for that date" by the last span chosen, which put the balls on
 * another item's booking for the same date (a Mon-Tue balloon, then a plain Monday item). Otherwise as before.
 */
async function oceanDay(ctx: Ctx, date: string) {
  const o = Number(ctx.query.get("o") || 0);
  if (o) {
    const mine = (await callOrders(ctx)).find((x) => x.order.id === o && x.order.eventDate === date);
    if (mine) return mine;
  }
  return dayOrder(ctx, date);
}

/**
 * Deep check Nov 30 21:00 E13 / E14: the ocean balls sets that can still be booked for this rental, in their key
 * places (1 = 200, 2 = 500, 3 = 700; null = switched off, or none left that day). A set that is gone is not offered
 * (it was, and choosing it played "something went wrong"); with none left the offer is not made at all (key 9 opened
 * a menu with only the star line).
 */
async function oceanSetsFree(ctx: Ctx, date: string) {
  const sets = await oceanBallSlots();
  const day = await oceanDay(ctx, date).catch(() => null);
  const pickup = day?.order.pickupDate ?? keptPickup(ctx, date);
  return Promise.all(
    sets.map(async (x) => {
      if (!x) return null;
      const [p] = await db.select({ quantity: products.quantity }).from(products).where(eq(products.id, x.id));
      return (await checkBookable(x.id, p?.quantity ?? 0, date, db, pickup)) > 0 ? x : null;
    }),
  );
}
/** Deep check Dec 2 item 16: the Terms line that says "pound" (draft) plays once Abraham approves it; until then "#". */
const termsKey = (ctx: { prompts: PromptOverrides }): PromptKey => (promptWaiting(ctx.prompts, "terms_notice_pound") ? "terms_notice" : "terms_notice_pound");
/** The Terms line: Abraham's Dec 3 line ("by email or text message") once Admin "termsLineEmailOrText" is on (off until the final Terms are in). */
async function termsKeyFor(ctx: { prompts: PromptOverrides }): Promise<PromptKey> {
  return ((await getSettings()) as Record<string, unknown>).termsLineEmailOrText === true ? "terms_notice_v3" : termsKey(ctx);
}

/**
 * Terms step, press 1 (Abraham, Dec 3, 2026; Admin "termsLinkFlowV2"): pressing 1 is the caller's request for one text
 * with the Terms link (recorded with the number, time and wording; consent for that one text only). A number that may
 * get texts gets it by text; a number that replied STOP hears the approved opt-out line, the link goes by email (the
 * email on file, else the key 8 email steps), and it is texted once if the number texts START within 24 hours. After
 * it went out: terms_link_sent (pound accepts). A failed send: the went_wrong handling, never "sent".
 */
async function termsLinkPress1(ctx: Ctx, vr: VR, orderId: number): Promise<VR> {
  const n = ctx.query.get("n") ?? undefined;
  if (ctx.session?.data.termsTexted) return back(vr, "terms-link-sent", { n }); // sent already on this call: never again
  const phone = usPhone(ctx.session?.data.phone ?? ctx.session?.fromNumber ?? ctx.from);
  const { recordTermsLinkRequest, rememberTermsLinkAfterStart, sendTermsLinkEmail, termsLinkUrl } = await import("@/lib/terms-link");
  const heard = promptText(ctx.prompts, await termsKeyFor(ctx));
  if (phone) await recordTermsLinkRequest(phone, heard, ctx.callSid, orderId).catch((e) => console.error("[terms link] request record", e));
  const stopped = phone ? await numberStopped(phone) : false;
  if (phone && !stopped) {
    const r = await sendSms(phone, promptText(ctx.prompts, "msg_terms_link", { link: termsLinkUrl() }), { kind: "system", event: "terms_link", orderId, callSid: ctx.callSid }).catch(() => ({ sent: false }));
    await track(ctx.callSid, "step", `Terms link ${r.sent ? "texted" : "could not be texted"} to ${phone}`);
    if (!r.sent) return termsLinkFailed(ctx, vr, n);
    await updateSession(ctx.callSid, { data: { termsTexted: 1 } }, ctx.session);
    return back(vr, "terms-link-sent", { n });
  }
  if (stopped && phone) {
    await spConsentStopped(vr, ctx);
    await rememberTermsLinkAfterStart(phone, ctx.callSid, orderId).catch((e) => console.error("[terms link] after START", e));
  }
  const onFile = await emailOnFile(ctx, phone, orderId);
  if (onFile) {
    const sent = await sendTermsLinkEmail(onFile, promptText(ctx.prompts, "msg_terms_link", { link: termsLinkUrl() }));
    await track(ctx.callSid, "step", `Terms link ${sent ? "emailed" : "could not be emailed"} to the email on file`);
    if (!sent) return termsLinkFailed(ctx, vr, n);
    await updateSession(ctx.callSid, { data: { termsTexted: 1 } }, ctx.session);
    return back(vr, "terms-link-sent", { n });
  }
  // no email on file: the approved key 8 email steps, then the link by email (catalog-final-choice, emailFor "terms")
  await updateSession(ctx.callSid, { data: { emailFor: "terms", termsN: n } as never }, ctx.session);
  return back(vr, "catalog-email", { p: "terms" });
}

/**
 * The Terms link could not be sent: the existing went_wrong handling (its words say: back to the main menu). Dec 4
 * question (Admin "termsLinkFailGo"): "terms" plays went_wrong_try and the Terms step again, once its words are approved.
 */
async function termsLinkFailed(ctx: Ctx, vr: VR, n?: string): Promise<VR> {
  // phone audit (Dec 4, 2026): once only; a second failure on the same call goes to the main menu as today
  if ((await getSettings() as Record<string, unknown>).termsLinkFailGo === "terms" && !promptWaiting(ctx.prompts, "went_wrong_try") && !(ctx.session?.data as { termsFailRetried?: boolean } | undefined)?.termsFailRetried) {
    await updateSession(ctx.callSid, { data: { termsFailRetried: true } as never }, ctx.session);
    sp(vr, ctx, "went_wrong_try");
    return back(vr, "terms", { n });
  }
  sp(vr, ctx, "went_wrong");
  return back(vr, "menu");
}

/** A valid email on file for this caller: the order's customer, else a customer with this phone number. */
async function emailOnFile(ctx: Ctx, phone: string | null, orderId?: number): Promise<string | null> {
  const ok = (e: string | null | undefined) => (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()) ? e.trim() : null);
  if (orderId) {
    const g = await getPaymentGroup(orderId).catch(() => null);
    const e = ok(g?.primary.customer?.email);
    if (e) return e;
  }
  if (!phone) return null;
  return ok((await customerByPhone(phone).catch(() => null))?.email);
}

/**
 * Key 8 / payment link for a number that replied STOP (Abraham, Dec 3, 2026, 11:49 PM ET; Admin "stoppedLinkByEmail"):
 * after the approved opt-out line, the email on file gets it with no question (else the key 8 email steps).
 */
async function stoppedEmailOnFile(ctx: Ctx, vr: VR, p: "cat" | "pay", o?: number): Promise<VR> {
  const on = ((await getSettings()) as Record<string, unknown>).stoppedLinkByEmail !== false;
  const email = on ? await emailOnFile(ctx, usPhone(ctx.session?.fromNumber ?? ctx.from), o) : null;
  if (!email) return back(vr, "catalog-email", p === "pay" ? { p, o } : { p });
  const at = email.lastIndexOf("@");
  await updateSession(ctx.callSid, { data: { catLocal: email.slice(0, at), catDomain: email.slice(at + 1), ...(p === "pay" ? { emailFor: "pay" as const, payOrder: o } : { emailFor: undefined }) } }, ctx.session);
  await track(ctx.callSid, "step", `Number replied STOP: the ${p === "pay" ? "payment link" : "catalog"} goes to the email on file`);
  return p === "pay" ? back(vr, "catalog-final-choice", { auto: 1 }) : back(vr, "catalog-send");
}
/**
 * Deep check Dec 2 item 20: the opted-out line says the texting number digit by digit. When Admin's texting number is
 * not the one the approved line says, its draft with the new number plays once Abraham approves it.
 */
async function spConsentStopped(vr: VR, ctx: Ctx) {
  const { textingNumberE164, TEXTING_NUMBER_E164 } = await import("@/lib/sms-number");
  const n = await textingNumberE164();
  if (n !== TEXTING_NUMBER_E164 && !promptWaiting(ctx.prompts, "consent_stopped_number")) return sp(vr, ctx, "consent_stopped_number", { number: spokenDigits(n.replace(/^\+1/, "")) });
  sp(vr, ctx, "consent_stopped");
}
/** For tests: the opted-out line as a call hears it. */
export const _consentStoppedForTests = (vr: VR, prompts: PromptOverrides) => spConsentStopped(vr, { prompts } as Ctx);
const oceanOnOffer = async (ctx: Ctx, date: string) => (await oceanSetsFree(ctx, date)).some(Boolean);
/**
 * Deep check Dec 2 item 15 (rule: the price in every add offer): Admin "addOfferSaysPrice" (default off, today) plays
 * the priced draft of an add offer, but only once Abraham has approved its words; otherwise today's line. The price is
 * what it adds to that day's booking (a two-day booking: one and a half times), worked out by the cart's own pricing.
 */
async function addOfferLine(target: VR | Gather, ctx: Ctx, plain: PromptKey, priced: PromptKey, cents: () => Promise<number | null>) {
  if ((await getSettings()).addOfferSaysPrice === true && !promptWaiting(ctx.prompts, priced)) {
    const c = await cents().catch(() => null);
    if (c && c > 0) return sp(target, ctx, priced, { price: spokenMoney(c) });
  }
  sp(target, ctx, plain);
}
/** What one more of an item adds to that day's booking (the Admin price when no booking is found). */
async function addOnCents(ctx: Ctx, date: string | null | undefined, productId: number): Promise<number | null> {
  const admin = (await getProduct(productId))?.priceCents ?? null;
  const day = date ? await dayOrder(ctx, date).catch(() => null) : null;
  if (!day) return admin;
  const { addOnChargeCents } = await import("@/lib/orders");
  return addOnChargeCents(day.order.id, productId).catch(() => admin);
}
/** The ocean balls offer's "starting at" price: the smallest set still free that day. */
async function oceanFromCents(ctx: Ctx, date: string | null | undefined): Promise<number | null> {
  const sets = date ? await oceanSetsFree(ctx, date) : await oceanBallSlots();
  const first = sets.find(Boolean);
  if (!first) return null;
  const day = date ? await oceanDay(ctx, date).catch(() => null) : null;
  const admin = (await getProduct(first.id))?.priceCents ?? null;
  if (!day) return admin;
  const { addOnChargeCents } = await import("@/lib/orders");
  return addOnChargeCents(day.order.id, first.id).catch(() => admin);
}
/** 9C item 24: the ocean balls offer is on, and (default) not yet made on this call, or the Owner chose after every balloon. */
async function oceanMayOffer(ctx: Ctx, productId: number) {
  const o = phoneOffers((await getSettings()) as Record<string, unknown>);
  // deep audit: only after the balloons the Owner chose (blank = every jumping balloon, today)
  if (o.oceanItems && !o.oceanItems.includes(productId)) return false;
  return o.ocean && (o.oceanRepeat === "every" || !ctx.session?.data.oceanOffered);
}

/** The extra gun packs (1 = six-pack, 2 = four-pack) and whether each still has one for this rental. */
async function packOffer(ctx: Ctx, date: string) {
  const packs = await addOnProducts(LASER_ADDONS_CATEGORY);
  const full = await db.select({ id: products.id, quantity: products.quantity }).from(products).where(inArray(products.id, packs.map((x) => x.id).concat(0)));
  const qty = new Map(full.map((x) => [x.id, x.quantity]));
  const free = await Promise.all(packs.map(async (x) => (await checkBookable(x.id, qty.get(x.id) ?? 0, date, db, keptPickup(ctx, date))) > 0));
  return packs.map((x, i) => ({ ...x, key: String(i + 1), free: free[i] }));
}

/** A laser set on a booking line (Nov 26, 2026): a maze with its guns, guns only, or an extra pack; its size (6 or 4). */
async function laserSetOf(productId: number): Promise<{ maze: boolean; size: 6 | 4 | null } | null> {
  const [x] = await db.select({ name: products.name, cat: categories.name, catId: categories.id }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(eq(products.id, productId));
  if (!x) return null;
  // Phase 4: the Owner's types (the item's role, its category's kind); nothing set: the names, as before
  const role = await setRole(productId);
  const kind = await setKind(x.catId);
  if (role || kind) {
    const k = kind ?? (x.cat === LASER_ADDONS_CATEGORY ? "laser_addons" : /laser/i.test(x.cat) ? "laser_tag" : "other");
    if (k !== "laser_tag" && k !== "laser_addons") return null;
    const r = role ?? (await import("@/lib/item-types")).guessLaserRole(x.name, k);
    const size = ROLE_SIZE[r] ?? (/\b6\b|six/i.test(x.name) ? 6 : /\b4\b|four/i.test(x.name) ? 4 : null);
    if (k === "laser_addons") return { maze: false, size: role ? ROLE_SIZE[role] : /\b6\b|six/i.test(x.name) ? 6 : /\b4\b|four/i.test(x.name) ? 4 : null };
    if (isMazeRoleName(r)) return { maze: true, size: role ? ROLE_SIZE[role] : size };
    if (r === "six_guns" || r === "four_guns") return { maze: false, size: ROLE_SIZE[r] };
    return null;
  }
  const size = /\b6\b|six/i.test(x.name) ? 6 : /\b4\b|four/i.test(x.name) ? 4 : null;
  if (x.cat === LASER_ADDONS_CATEGORY) return { maze: false, size };
  if (!/laser/i.test(x.cat)) return null;
  if (/maze/i.test(x.name)) return { maze: true, size };
  return /\d+\s+laser guns/i.test(x.name) ? { maze: false, size } : null;
}

/** The extra set of a size: the extra pack with a maze on the booking, else the guns-only set of that size. */
async function extraSetProduct(maze: boolean, size: 6 | 4) {
  // Phase 4: an item with an Owner-set role is that size (or not a gun set); others keep the name rules, as before
  const types = await phoneItemTypes();
  const roleOf = (id: number) => types.products[String(id)];
  const named = (n: string) => new RegExp(`\\b${size}\\b|${size === 6 ? "six" : "four"}`, "i").test(n);
  const list = maze
    ? (await addOnProducts(LASER_ADDONS_CATEGORY)).filter((x) => (roleOf(x.id) ? ROLE_SIZE[roleOf(x.id)!] === size : named(x.name) && /pack|gun/i.test(x.name)))
    : (await db.select({ id: products.id, name: products.name, cat: categories.name, catId: categories.id }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(eq(products.active, true)).orderBy(asc(products.id))).filter((x) => {
        const k = types.categories[String(x.catId)];
        const laserCat = k ? k === "laser_tag" : x.cat !== LASER_ADDONS_CATEGORY && /laser/i.test(x.cat);
        if (!laserCat) return false;
        const r = roleOf(x.id);
        if (r) return r === (size === 6 ? "six_guns" : "four_guns");
        return !/maze/i.test(x.name) && named(x.name) && /gun/i.test(x.name); // "Only 6 laser guns" (Nov 26, 2026)
      });
  return list[0] ? await getProduct(list[0].id) : null;
}

/**
 * Key 9 "add another laser set" (Abraham, Nov 26, 2026): after any laser set, the same size again ("second" at the
 * catalog price, "third" at half price with the Owner's half-price switch on), else the other size with the sold-out
 * line, else nothing. Every laser set on that day's booking counts (the maze's own guns are the first); at most 3.
 * Offered only when the price in the line is the price the booking will charge.
 */
/** P10 (Abraham, Dec 3, 2026): Admin laserPackSizes, {"item number": pack size}. */
function laserPackMap(st: Record<string, unknown>): Record<string, number> {
  try {
    const m = (typeof st.laserPackSizes === "string" ? JSON.parse(st.laserPackSizes || "{}") : st.laserPackSizes ?? {}) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(m).filter(([, n]) => Number.isInteger(Number(n)) && Number(n) > 0).map(([k, n]) => [k, Number(n)]));
  } catch {
    return {};
  }
}
/**
 * P10: a laser set with its pack size. Switch on: the Admin pack size when set (any number), else from the role or
 * the name, as before (so today's items are filled in from their names). Off: the name rule only.
 */
async function laserSetSized(productId: number): Promise<{ maze: boolean; size: number | null } | null> {
  const base = await laserSetOf(productId);
  const st = (await getSettings()) as Record<string, unknown>;
  if (st.laserPackSizeOn === false) return base;
  const n = laserPackMap(st)[String(productId)];
  if (!n) return base;
  if (base) return { maze: base.maze, size: n };
  const p = await getProduct(productId);
  if (p && (await isLaserBase(p.categoryId))) return { maze: /maze/i.test(p.name), size: n };
  return null;
}
/** Maze alone (Abraham, Dec 3, 2026, 9:25 PM): a maze with no guns is not a laser set for the extra packs. */
export function isMazeOnlyName(name: string) {
  return /maze/i.test(name) && /\bonly\b/i.test(name) && !/gun/i.test(name);
}
async function mazeAlone(st: Record<string, unknown>, productId: number) {
  if (st.mazeOnlyNoPacks === false) return false;
  // a pack size set in Admin: a laser set (only while the pack sizes are on, as the server counts it; phone audit, Dec 4)
  if (st.laserPackSizeOn !== false && laserPackMap(st)[String(productId)]) return false;
  const p = await getProduct(productId);
  return !!p && isMazeOnlyName(p.name);
}

async function laserSetOffer(ctx: Ctx, date: string, size: 6 | 4): Promise<{ key: PromptKey; productId: number; priceCents: number; unitCents: number | null } | null> {
  const day = await dayOrder(ctx, date);
  if (!day) return null;
  let sets = 0;
  let maze = false;
  const st = (await getSettings()) as Record<string, unknown>;
  for (const i of day.items) {
    // PH-05: a laser tag item with no known set size counts as a set when it gets the key 9 offer (Admin)
    if (await mazeAlone(st, i.productId)) continue; // maze alone (no guns): no extra packs
    let x: { maze: boolean; size: number | null } | null = await laserSetSized(i.productId);
    if (!x && (laserOfferChoice(st, i.productId) === "key9" || st.laserPackSizeOn !== false)) { // P10: every laser item
      const p = await getProduct(i.productId);
      if (p && (await isLaserBase(p.categoryId))) x = { maze: /maze/i.test(p.name), size: null };
    }
    if (!x) continue;
    sets += i.qty;
    if (x.maze) maze = true;
  }
  // 9C item 24: the offer on/off and the most sets (default 3) on Offers During the Call
  const offers = phoneOffers(st);
  if (!offers.laserSet) return null;
  if (sets < 1 || sets >= offers.laserMaxSets) return null; // the cap: 3 sets
  const ord = sets === 1 ? "second" : "third";
  const { laserThirdSetHalfOn } = await import("@/lib/orders");
  if (ord === "third" && !(await laserThirdSetHalfOn(db))) return null; // the half-price switch off: no third-set line
  const free = async (x: Awaited<ReturnType<typeof extraSetProduct>>) => Boolean(x && (await checkBookable(x.id, x.quantity, date, db, keptPickup(ctx, date))) > 0);
  const pre = maze ? "maze" : "nomaze";
  const same = await extraSetProduct(maze, size);
  const other = await extraSetProduct(maze, size === 6 ? 4 : 6);
  let key: PromptKey;
  let prod: NonNullable<typeof same>;
  if (same && (await free(same))) [key, prod] = [`lset_${pre}_${ord}_${size}` as PromptKey, same];
  else if (other && (await free(other))) [key, prod] = [`lset_${pre}_${ord}_no${size}` as PromptKey, other];
  else {
    await track(ctx.callSid, "step", `Laser key 9 offer not played: no free ${maze ? "extra gun pack" : "guns-only set"} found for ${date}`).catch(() => undefined);
    return null; // both sizes gone for that day: no offer
  }
  // Decision 29 / U39 (Abraham, Nov 29, 2026, 3:48 PM): the line says the real price, what the set adds to this booking
  // (a two-day booking: one and a half times), worked out by the cart's own pricing; never a fixed price
  const { addOnChargeCents } = await import("@/lib/orders");
  return { key, productId: prod.id, priceCents: await addOnChargeCents(day.order.id, prod.id), unitCents: maze ? null : prod.priceCents };
}

async function isBounceHouse(categoryId: number) {
  const k = await setKind(categoryId);
  if (k) return k === "jumping_balloon"; // Phase 4: the Owner's type
  const [cat] = await db.select({ name: categories.name }).from(categories).where(eq(categories.id, categoryId));
  return Boolean(cat && ATTRACTIONS["1"].match.test(cat.name));
}

/** "a, b and c" */
function listPhrase(names: string[]) {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Call log labels for main-menu keys (not spoken). */
const MAIN_KEY_LABELS: Record<string, string> = {
  "1": "book a rental",
  "2": "instructions",
  "3": "customer service",
  "4": "questions or problems during a rental",
  "5": "delivery and pickup",
  "6": "learn about our rentals",
  "7": "hours of operation",
  "8": "catalog by text or email",
  "9": "general voicemail",
  "0": "speak to someone",
  "*": "repeat the main menu",
};

/**
 * Extra check HU3 (Nov 28, 2026): an opt-in for a number that replied STOP (on any of its customer records) is refused
 * by the consent rules; the phone then says the already-approved STOP line and carries on, never the technical-error
 * line and a hang-up. Returns false when the opt-in was refused.
 */
async function recordPhoneOptIn(ctx: Ctx, phone: string, keyOverride?: PromptKey): Promise<boolean> {
  try {
    await recordPhoneConsent(ctx, "transactional", "opt_in", phone, keyOverride);
    return true;
  } catch (e) {
    if (!(e instanceof ConsentBlockedError)) throw e;
    await track(ctx.callSid, "step", "Order texts: the number replied STOP before (on another record), so it was not signed up").catch(() => undefined);
    return false;
  }
}

/** Store a phone consent decision with the exact language the caller heard. */
async function recordPhoneConsent(ctx: Ctx, scope: "transactional" | "marketing", action: "opt_in" | "declined", phone: string, keyOverride?: PromptKey) {
  const key: PromptKey = keyOverride ?? (scope === "transactional" ? "consent_transactional" : smsTermsV2Active() ? "consent_marketing_v2" : "consent_marketing");
  const wording = promptText(ctx.prompts, key);
  const digits = ctx.body.Digits || "";
  const said = (ctx.body.SpeechResult || "").trim();
  const conf = ctx.body.Confidence ? Number(ctx.body.Confidence) : null;
  return recordConsent({
    phone,
    scope,
    action,
    source: "phone",
    method: digits ? "keypad" : "speech",
    wording,
    wordingVersion: wordingVersion(wording, PROMPTS[key].text),
    response: digits ? `pressed ${digits}` : said ? `said "${said}"` : "no answer",
    speechConfidence: !digits && conf !== null && Number.isFinite(conf) ? conf : null,
    callerPhone: toE164(ctx.from),
    callSid: ctx.callSid,
    orderId: ctx.session?.orderId ?? ctx.session?.data.placedOrderId ?? null,
  });
}

/**
 * Promo texts by phone: send the approved confirmation text (word for word) to the chosen number and log the request:
 * source phone, which number (caller's or entered), and the date, time and year. Only a YES from that number within
 * 24 hours signs it up (handled by the text system).
 */
async function promoSend(ctx: Ctx, vr: VR, to: string, chosen: "caller" | "entered") {
  const caller = toE164(ctx.from);
  // Abraham, Dec 1, 2026, 4:47 PM ET: only the number calling can join promotions
  if (chosen === "entered" || !caller || toE164(to) !== caller) return back(vr, "goodbye");
  const how =
    `phone (keys only): pressed 1 for promo texts, then ${chosen === "caller" ? "1 for the number calling" : `2 and entered ${to}, confirmed with 1`}; ` +
    `number chosen: ${chosen === "caller" ? "caller's number" : "entered number"} ${to}; caller ID ${caller ?? "withheld"}; call ${ctx.callSid}; ${logStamp()}; ` +
    `heard: "${promptText(ctx.prompts, "promo_ask")} ${promptText(ctx.prompts, "skip_pound")}"`;
  const r = await db.transaction(async (tx) => {
    const [c] = await tx.select().from(schema.customers).where(eq(schema.customers.phone, to)).limit(1).for("update");
    return requestPromoConfirmation(tx, c ?? null, to, how);
  });
  if (r.reason === "opted_out") {
    await spConsentStopped(vr, ctx);
    return back(vr, "goodbye");
  }
  if (!r.sendConfirmation) return back(vr, "goodbye"); // already signed up, or a confirmation is already waiting
  const c = await customerByPhone(to);
  const res = await sendMessage({ to, body: promoConfirmRequestSms(), kind: "system", event: "promo_confirm_request", customerId: c?.id ?? null, callSid: ctx.callSid });
  // Live: "We just sent a text" only when it really went out. Owner test calls hear every line even while texting is off.
  if (!res.sent && phonePromoMode() === "live") return back(vr, "goodbye");
  sp(vr, ctx, "promo_final");
  sp(vr, ctx, "promo_disclosure");
  return back(vr, "goodbye");
}

/**
 * A 0.75-second pause. Twilio's <Pause> only takes whole seconds and the Chirp3-HD voice doesn't support SSML
 * <break>, so this plays a 750 ms silent clip served from our own site (public/audio/pause-750ms.wav).
 */
export const SHORT_PAUSE_FILE = "/audio/pause-750ms.wav";
function shortPause(target: VR | Gather) {
  target.play(`${config.baseUrl()}${pauseFile(target, "timerShortPauseMs", SHORT_PAUSE_FILE)}`);
}

/** The Owner's pause after a line (new plan 3B item 1h, "pause:<ms>"): 500 and 750 ms are silent clips, 1000 is <Pause>. */
function linePause(target: VR | Gather, part: string) {
  const ms = Number(part.slice(6));
  if (ms === 500) halfPause(target);
  else if (ms === 750) shortPause(target);
  else if (ms === 1000) pause(target, 1);
}

/** Abraham (Nov 11, 2026 menu): pauses between greeting and menu lines are half a second or less. */
export const HALF_PAUSE_FILE = "/audio/pause-500ms.wav";
function halfPause(target: VR | Gather) {
  if (MENU_PAUSE_NOW !== null) return void target.play(`${config.baseUrl()}${silencePath(MENU_PAUSE_NOW)}`); // M8 alternative
  target.play(`${config.baseUrl()}${pauseFile(target, "timerHalfPauseMs", HALF_PAUSE_FILE)}`);
}

/**
 * New plan 9A item 8 (Abraham, Dec 2, 2026): each fixed pause's length from Admin, in milliseconds. Today's length plays
 * today's file; another length plays a silent clip of exactly that length (src/lib/ivr/silence.ts).
 */
function pauseFile(target: VR | Gather, key: "timerHalfPauseMs" | "timerShortPauseMs" | "timerByeGapMs", file: string): string {
  const owner = (isGather(target) ? GATHER_OF.get(target) : target) as VR | undefined;
  const ms = owner ? T(owner, key) : PHONE_TIMERS.find((t) => t.key === key)!.default;
  return ms === PHONE_TIMERS.find((t) => t.key === key)!.default ? file : silencePath(ms);
}

/** The website hours lines, as spoken: "11:30 AM - 7:00 PM" -> "11:30 AM to 7:00 PM", one sentence per line. */
export function hoursForSpeech(s: Parameters<typeof websiteHoursLines>[0]): string[] {
  return websiteHoursLines(s, true, true).flatMap((l) => l.split("\n")).map((l) => `${l.replace(/ - /g, " to ").trim()}.`);
}

/**
 * Deep check MN-03 (Dec 3, 2026): the lines key 7 reads when it is not set to the recording. Customer service hours
 * ("cs_read"), office hours ("office"), or both; each after its opening words when the Owner set them (empty: none).
 */
export function key7ReadLines(source: string, s: Parameters<typeof websiteHoursLines>[0] & Record<string, unknown>): string[] {
  const intro = (k: "key7CsIntro" | "key7OfficeIntro") => String(s[k] ?? "").trim();
  const cs = [intro("key7CsIntro"), `${customerServiceHours(s).replace(/\s*-\s*/g, " to ").replace(/;\s*/g, ". ").trim()}.`].filter(Boolean);
  const office = [intro("key7OfficeIntro"), ...hoursForSpeech(s)].filter(Boolean);
  return source === "cs_read" ? cs : source === "office" ? office : source === "both" ? [...cs, ...office] : [];
}

/** The caller ID staff see on a forwarded call: the caller's own number, or the hotline when blocked or unknown. */
export function staffCallerId(from: string | null | undefined, env: Record<string, string | undefined> = process.env): string | undefined {
  return toE164(from) ?? env.TWILIO_PHONE_NUMBER ?? undefined;
}

/** Hotline A item 9: the longest a spoken answer's Google read-back is waited for (then the computer voice). */
export const READBACK_DEADLINE_MS = 4_000;

/** Hotline A item 4: the longest the phone waits for the delivery quote (Twilio waits 15 s for each step). */
export const QUOTE_DEADLINE_MS = 8_000;

/**
 * Hotline A item 4 (Dec 1, 2026): the delivery quote for the call. The map services and their backups could take about
 * 27 seconds, and the same lookup ran up to 3 times per checkout (the fallback result was never saved). Now: one
 * overall limit (QUOTE_DEADLINE_MS; past it, the same fallback as when every map service fails: the street list, then
 * the town), and the result is kept on the call for this address and day, so the next step never looks it up again.
 */
async function callQuote(ctx: Ctx, address: string, settings: Awaited<ReturnType<typeof getSettings>>, day: Date | string = new Date()): Promise<DeliveryQuote> {
  const d = typeof day === "string" ? day : localISO(day);
  const saved = ctx.session?.data.quote;
  if (saved && saved.a === address && saved.d === d) return saved.q as unknown as DeliveryQuote;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<DeliveryQuote>((resolve) => {
    // deep check Dec 2 item 25: the wait from Admin (default QUOTE_DEADLINE_MS, 8 seconds)
    timer = setTimeout(() => resolve(fallbackQuote(address, settings, day) ?? { ok: false, reason: "not_found" }), timerValues(settings as Record<string, unknown>).timerAddressLookup * 1000);
  });
  const q = await Promise.race([deliveryQuote(address, settings, fetch, day), late]).finally(() => clearTimeout(timer));
  // a quote that found a price is kept; "not found" is not (the caller may try the same address again)
  if (q.ok) await updateSession(ctx.callSid, { data: { quote: { a: address, d, q: q as unknown as { ok: boolean } } } }, ctx.session);
  return q;
}

/** An unpaid order the clock released (releaseExpired: CANCELLED, "Expired hold released"), not one staff cancelled. */
export const releasedHold = (o: { status: string; notes: string | null }) => o.status === "CANCELLED" && /Expired hold released/.test(o.notes ?? "");

/**
 * Renew the payment hold on these orders (Hark's 2nd phone check, A3): an order whose hold already ran out is renewed
 * only when its items are still free (someone else may have booked the unit meanwhile). Returns the orders NOT renewed.
 */
export async function renewPaymentHold(ids: number[], minutes: number): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db.select({ id: orders.id, status: orders.status, holdExpiresAt: orders.holdExpiresAt, paidCents: orders.paidCents, notes: orders.notes }).from(orders).where(inArray(orders.id, ids));
  // Deep check 06:00 M7: an ended hold is checked as one whole order, locked (shared units and laser pools counted),
  // the same check as a late payment; each line alone could pass when only one unit was free
  const { claimIfStillFree } = await import("@/lib/late-payment");
  const ok: number[] = [];
  const taken: number[] = [];
  for (const r of rows) {
    // Deep check S45 re-opened (Dec 1, 2026): an unpaid order released meanwhile (releaseExpired, the 3-hourly run,
    // CANCELLED "Expired hold released") is nothing held: it counts as taken unless its items are still free and it is
    // claimed back (claimIfStillFree, locked; Payment pending again). It was skipped, counted neither held nor taken,
    // so the caller heard "your items have been reserved" while nothing was
    if (r.status !== "PENDING_PAYMENT") {
      if (r.paidCents === 0 && releasedHold(r) && !(await claimIfStillFree(r.id))) taken.push(r.id);
      else if (r.paidCents === 0 && releasedHold(r)) ok.push(r.id);
      continue;
    }
    if (r.holdExpiresAt && r.holdExpiresAt < new Date() && !(await claimIfStillFree(r.id))) taken.push(r.id);
    else ok.push(r.id);
  }
  if (ok.length) {
    // S45 gap (Hark's hand-off, Dec 2026): held means truly held. The renewal only touches orders still Payment pending,
    // and they are read back: an order the 3-hourly run released between the read above and this renewal, or one
    // "claimed back" without being put back to Payment pending, counts as taken (never "your items have been reserved")
    // Deep check Dec 2 item 3 (H): never shorter than a hold already running longer (the closing line's hold, the
    // approved-card keep, a staff extension)
    const until = minutesFromNow(minutes).toISOString();
    await db
      .update(orders)
      .set({ holdExpiresAt: sql`GREATEST(COALESCE(${orders.holdExpiresAt}, ${until}::timestamptz), ${until}::timestamptz)`, updatedAt: new Date() })
      .where(and(inArray(orders.id, ok), eq(orders.status, "PENDING_PAYMENT")));
    const held = new Set((await db.select({ id: orders.id }).from(orders).where(and(inArray(orders.id, ok), eq(orders.status, "PENDING_PAYMENT")))).map((r) => r.id));
    for (const id of ok) if (!held.has(id)) taken.push(id);
  }
  return taken;
}

/** The numbers a caller's ring list really rings: a staff phone calling in is never rung itself (Hark's bug 12), unless
 *  it is the only number. Deep check 06:00 M47: the ring steps are counted on this list too. */
function ringableTargets(list: ReturnType<typeof ringListFor>, from?: string | null) {
  const self = toE164(from);
  const others = list.targets.filter((t) => toE164(t.phone) !== self);
  return others.length ? others : list.targets;
}

/** How many ring steps a caller's list has: every number (one after another) or one step (everyone at once), times the
 *  rounds. */
function ringSteps(settings: Awaited<ReturnType<typeof getSettings>>, k: RingKey, from?: string | null, first?: string | null) {
  const list = ringListFor(settings, k, first);
  return ringStepsPerRound(list.mode, ringableTargets(list, from).length) * ringAttempts(settings, k);
}

/** Ring one step of a key's list (one after another) or everyone at once. */
function dialTargets(vr: VR, list: ReturnType<typeof ringListFor>, k: RingKey, i: number, from?: string | null): VR {
  // Hark's bug 12 (Nov 26, 2026): a staff phone calling in is never rung itself (it would be busy and waste a step)
  const targets = ringableTargets(list, from);
  // Abraham (Phone Menu v3): the list rings several times over (3 by default); step i goes round the list
  // item 21: everyone at once rings at most 10 numbers in one call (Twilio's limit)
  // A6: "staggered" adds one more phone each step (the earlier ones keep ringing); RING_AT_ONCE_MAX applies
  const ring = ringStepPhones(list.mode, targets, i);
  const dial = vr.dial({
    // Abraham: staff phones show the customer's own number (hotline if blocked or unknown); item 21: or always the
    // hotline number, per line (Phone settings)
    callerId: list.showHotline ? (process.env.TWILIO_PHONE_NUMBER ?? staffCallerId(from)) : staffCallerId(from),
    timeout: Math.max(...ring.map((t) => t.ringSeconds)),
    action: url("operator-done", { i, k }),
    method: "POST",
  });
  for (const t of ring) {
    if (list.accept) dial.number({ url: url("whisper", { k }), method: "POST" }, t.phone);
    else dial.number(t.phone);
  }
  return vr;
}

/**
 * The held order on this call for this rental day with the same pickup and span (audit H1, Nov 24, 2026): a rental kept
 * for the next day too (Box 18 key 2) or a closed day booked from the day before is its own order, so its pickup day and
 * its 1.5x never touch the other items booked for that date.
 */
async function dayOrder(ctx: Ctx, date: string) {
  const span = ctx.session?.data.spanDays?.[date];
  const pickup = keptPickup(ctx, date) ?? pickupDateFor(date, await getSettings());
  return (await callOrders(ctx)).find((o) => o.order.eventDate === date && o.order.pickupDate === pickup && (o.order.spanDays ?? null) === (span?.days ?? null)) ?? null;
}

/** A plain booking for this date (Box 18 key 1, or a date confirmed): no next-day span left over from earlier. */
/** A Thursday no longer kept to Sunday (the caller chose this date only, or the next day, on Box 18). */
async function dropThuSun(ctx: Ctx, date: string) {
  const kept = ctx.session?.data.thuSunDays ?? [];
  if (!kept.includes(date)) return;
  const left = kept.filter((x) => x !== date);
  await updateSession(ctx.callSid, { data: { thuSunDays: left } }, ctx.session);
  if (ctx.session) ctx.session.data.thuSunDays = left;
}

async function clearSpan(ctx: Ctx, date: string) {
  const spans = { ...(ctx.session?.data.spanDays ?? {}) };
  if (!spans[date]) return;
  delete spans[date];
  await updateSession(ctx.callSid, { data: { spanDays: spans } }, ctx.session);
  if (ctx.session) ctx.session.data.spanDays = spans;
}

/**
 * Deep check 09:00 P17: another item for the day already chosen on this call (the date step is skipped). A "next day
 * too" (Box 18 key 2) or closed-day choice belongs to the item it was made for: the new item is booked for that date
 * only (its own pickup, no 1.5x), as when the date is entered again and confirmed.
 */
async function sameDayItem(ctx: Ctx, vr: VR, productId: number, day: string) {
  await clearSpan(ctx, day);
  await chooseDay(ctx, day);
  return back(vr, "qty", { p: productId, d: day });
}

/**
 * A Saturday picked when Mutze Shabbes is offered for it (Hark for Abraham, Nov 30, 2026, 12:58 AM ET; one recording,
 * final 1:04 AM): instead of the closed message, saturday_mutze_notice with the delivery clock time (Rabbeinu Tam + the
 * Admin minutes, 150 to start, rounded to 5), then delivery_someone_home (phone bookings are always delivered); no key. The booking goes on
 * with that Saturday night as the date (picked up Sunday; priced by the Mutze Shabbes price setting, offers.ts) and the
 * usual next step: the item's quantity, or the categories when no item is chosen yet. False = today's behavior.
 */
async function saturdayMutze(ctx: Ctx, vr: VR, date: string, p: string | undefined, cal: Awaited<ReturnType<typeof getSettings>>): Promise<boolean> {
  const { phoneMutzeSaturday } = await import("@/lib/mutze-price");
  if (!phoneMutzeSaturday(date, cal as never, (iso) => dayInfo(iso, cal).closed)) return false;
  const { mutzeDeliveryAt } = await import("@/lib/staff-mutze");
  const at = mutzeDeliveryAt(date, cal as never);
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  sp(vr, ctx, "saturday_mutze_notice", { time });
  // Abraham, Nov 30, 2026, 12:56 PM ET: no someone-home line here; it plays once at the end of the paid call
  await clearSpan(ctx, date);
  await chooseDay(ctx, date);
  await track(ctx.callSid, "step", `Saturday ${spokenDate(date)}: Mutze Shabbos, delivery at ${time}, pickup Sunday` /* written in Admin's call journey: "Shabbos" (A36) */, { date, deliveryAt: at.toISOString() });
  back(vr, p ? "qty" : "cats", p ? { p, d: date } : {});
  return true;
}

/** This day becomes the one being shopped for on the call; an order already held for the same rental is reused. */
async function chooseDay(ctx: Ctx, date: string) {
  const sameDay = await dayOrder(ctx, date);
  await updateSession(ctx.callSid, { orderId: sameDay?.order.id ?? null, data: { day: date } }, ctx.session);
}

/** The pickup day kept for this rental day on the call: Sunday for Friday plus Mutze Shabbes, else the usual rule. */
function keptPickup(ctx: Ctx, date: string): string | undefined {
  const span = ctx.session?.data.spanDays?.[date];
  if (span) return span.after; // a closed day booked from the day before (Nov 20, 2026)
  if ((ctx.session?.data.thuSunDays ?? []).includes(date)) return addDays(date, 4); // Thursday to Sunday: picked up Monday
  return (ctx.session?.data.mutzeDays ?? []).includes(date) ? friMutzePickup(date) : undefined;
}

/** Box 149: "For Friday and Mutze Shabbes, you will be charged for only one and a half days, a total of {price}. ..." */
async function sayFriMutzePrice(target: VR | Gather, ctx: Ctx, friday: string, priceCents: number) {
  const days = friMutzeDays((await getSettings()) as never);
  // Abraham, Nov 30, 2026, 12:52 PM ET (final): "one and a half days" only when it is charged as one and a half days
  // (the default); any other Owner setting plays the plain line with the same total
  sp(target, ctx, days === 1.5 ? "fri_mutze_price" : "fri_mutze_price_plain", { price: spokenMoney(Math.round(priceCents * days)), date: spokenDate(friMutzePickup(friday)) });
}

/**
 * Box 150 keys (Abraham, Nov 18, 2026): pound = Friday only; 1 = keep the rental for Mutze Shabbes (picked up Sunday
 * 9:00 AM), then box 149; 2 = a different date. The Friday only line is not approved yet (preview only).
 */
async function friMutzeChoice(ctx: Ctx, vr: VR, p: string | undefined, date: string, d: string | undefined, a?: string) {
  // Approved Nov 24, 2026: 1 = correct (Friday only), 2 = keep it for Mutze Shabbes, 3 or star = a different date;
  // pound or any other key is not valid. P21: "another day" (a) stays on every way back.
  if (d === "3" || d === "*") return back(vr, "date", { p, a });
  if (d !== "1" && d !== "2") {
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "date-ask", { p, d: date, a });
  }
  d = d === "2" ? "1" : "#"; // the code below: "1" keeps it for Mutze Shabbes, "#" is Friday only
  // P18: the caller chose here (Friday only, or Friday with Mutze Shabbes): no span left on this Friday from an earlier
  // closed-day offer, so "Friday only" is never booked as Friday through Sunday
  // Extra check HT1 (Nov 27, 2026): a Friday + Mutze Shabbes span saved earlier for this Friday (box 17) is set aside,
  // like the date step and box 18 do, so "Friday only" never lands on the 1.5-day order
  await clearSpan(ctx, date);
  await chooseDay(ctx, date);
  const kept = new Set(ctx.session?.data.mutzeDays ?? []);
  const prod = p ? await getProduct(Number(p)) : null;
  if (d === "1") {
    kept.add(date);
    await track(ctx.callSid, "step", `Friday ${spokenDate(date)} kept for Mutze Shabbes`, { date });
    if (prod) await sayFriMutzePrice(vr, ctx, date, prod.priceCents);
  } else {
    kept.delete(date);
    // Abraham, Dec 3, 2026, 11:56 PM ET: no Friday-only line (fri_only is not approved and never plays); Friday alone is
    // a plain day: same pricing, same prompts
  }
  await updateSession(ctx.callSid, { data: { mutzeDays: [...kept], mutzeAnnounce: d === "1" && !prod ? date : undefined } });
  return p ? back(vr, "qty", { p, d: date }) : back(vr, "cats"); // another day: the categories (audit H1)
}

/**
 * Box 156: the Owner's customer discount on this booking ("ten percent" / "twenty five dollars"), and the total before
 * it (rentals without the discount, with their own delivery and tax). Null when there is no customer discount.
 */
// Deep check Nov 30 11:58 B15: extraCents = a day's staff-added services and their tax, which "your new total" includes,
// so "the total of your order" before the discount includes them too
export function customerDiscountLine(days: { note: string | null; discountCents: number; zone: string; feeCents: number; subtotalCents: number; extraCents?: number; address?: string | null }[], s: Parameters<typeof totalsWithFee>[3]): { spoken: string; beforeCents: number } | null {
  const used = days.filter((d) => d.discountCents > 0 && /^Customer discount: /.test(d.note ?? ""));
  if (!used.length) return null;
  const note = used[0].note ?? "";
  const pct = note.match(/(\d+(?:\.\d+)?)% off/);
  const spoken = pct ? `${pct[1]} percent` : spokenMoney(used.reduce((t, d) => t + d.discountCents, 0));
  const beforeCents = days.reduce((t, d) => t + totalsWithFee(d.subtotalCents + (/^Customer discount: /.test(d.note ?? "") ? d.discountCents : 0), d.zone, d.feeCents, s, d.address).totalCents + (d.extraCents ?? 0), 0);
  return { spoken, beforeCents };
}

/** The voicemail box for a menu key: an extension's own box (named after it in Admin), otherwise Main. New plan 9C
 *  item 20: a key can be pointed at another box on the Voicemail Boxes page. */
async function vmBox(x: string | null | undefined) {
  const mapped = x ? parseVmBoxRules((await getSettings()).vmBoxRules).keys[x] : undefined;
  if (mapped) {
    const b = await boxById(mapped);
    if (b.id === mapped) return b;
  }
  if (x && ((RING_KEYS as readonly string[]).includes(x) || x === "9") && x !== "0") return boxForKey(x, extensionName(await getSettings(), x as RingKey | "9"));
  return mainBox();
}

/**
 * Deep check Nov 28 S18: the box a message goes to straight after a closed or after-hours greeting follows the same rule as
 * the voicemail step (Batch 3 item 26b): a switched-off extension box uses the Main box when Main is on. The greeting the
 * caller hears is unchanged. x is null when Main takes the message.
 */
async function vmBoxLive(x: string): Promise<{ box: Awaited<ReturnType<typeof mainBox>>; x: string | null }> {
  const box = await vmBox(x);
  if (box.enabled) return { box, x };
  const main = await mainBox();
  return main.enabled ? { box: main, x: null } : { box, x };
}

/**
 * Key 9 (general voicemail) has its own feedback greeting. Every other box: the standard greeting while the office is
 * open, and Abraham's "office is closed" greeting after hours, Shabbes and Yom Tov (same hours as the website and key 7).
 */
async function vmGreeting(x: string | null | undefined, prompts: PromptOverrides): Promise<PromptKey> {
  if (x === "9") return "vm9_greeting";
  const settings = await getSettings();
  if (officeOpenNow(new Date(), settings)) return "vm_greeting";
  // Deep check Nov 29 03:00 T20: a line that rings after office hours (e.g. delivery problems until 10:30 PM) and was
  // not answered gets the standard "unable to answer" greeting, never "our office is closed" right after "connecting you"
  if (x && (RING_KEYS as readonly string[]).includes(x) && (await lineRingsNowFor(x as RingKey, settings))) return "vm_greeting";
  // PH-21 (Admin "vmAfterHoursLine"): "today" (default), "after_hours" (always the Nov 13 greeting) or "closed"
  const pick = String((settings as Record<string, unknown>).vmAfterHoursLine ?? "today");
  if (pick === "closed") return "vm_closed";
  if (pick === "after_hours") return "vm_after_hours";
  // Abraham's draft after-hours greeting replaces the closed greeting only once he approves it in Admin
  return promptWaiting(prompts, "vm_after_hours") ? "vm_closed" : "vm_after_hours";
}
/**
 * New plan 9C item 20: the box's own greeting for this moment (open, after hours, Shabbes, Yom Tov), chosen on the
 * Voicemail Boxes page; none chosen = today's rule above.
 */
async function vmGreetingFor(boxId: number, x: string | null | undefined, prompts: PromptOverrides): Promise<PromptKey> {
  const def = await vmGreeting(x, prompts);
  const settings = await getSettings();
  const rule = boxRule(settings as Record<string, unknown>, boxId);
  if (!GREETING_FIELDS.some((f) => rule[f])) return def;
  const lock = bookingLock(calendarNow(), settings);
  const when = lock.locked && lock.reason ? lock.reason : def === "vm_closed" || def === "vm_after_hours" ? "after" : "open";
  const k = boxGreeting(rule, when);
  return k && k in PROMPTS ? (k as PromptKey) : def;
}
const vmSent = (x: string | null | undefined) => (x === "9" ? "vm9_sent" : "vm_sent");

/** The tone, then recording until # or hang-up (Twilio posts the recording back to vm-recorded). */
function vmRecord(vr: VR, box: { id: number; maxLengthSec: number; transcribe: boolean }, x: string | null | undefined) {
  vr.record({
    maxLength: Math.min(Math.max(box.maxLengthSec, 10), 600),
    playBeep: true,
    finishOnKey: "#",
    // New plan 9C item 20: the box's own silence (Voicemail Boxes page), else the phone timer
    timeout: VM_RULES.get(vr)?.boxes[String(box.id)]?.silence ?? T(vr, "timerVoicemailSilence"),
    action: url("vm-recorded", { b: box.id, x: x ?? undefined, t: box.transcribe ? 1 : 0 }),
    method: "POST",
    recordingStatusCallback: url("vm-recording", { b: box.id, t: box.transcribe ? 1 : 0 }),
    recordingStatusCallbackEvent: ["completed"],
    recordingStatusCallbackMethod: "POST",
    transcribe: box.transcribe,
    ...(box.transcribe ? { transcribeCallback: url("vm-transcription", { b: box.id }) } : {}),
  });
  // Reached only if the caller stayed silent and nothing was recorded (Twilio skips the action for an empty recording
  // and runs the next verb): the approved "We did not receive a message" options, never a silent hang-up (deep check
  // Nov 30 15:00 C3)
  return back(vr, "vm-none", { b: box.id, x: x ?? undefined });
}

/** New plan 9B item 17 (Abraham, Dec 2, 2026): the hold line before the payment line (null = off), from the Sola
 *  PhonePay page; an unknown recording name plays the default line. */
function payHoldLine(s: Awaited<ReturnType<typeof getSettings>>): PromptKey | null {
  if (s.phonePayHoldLineOn === false) return null;
  const k = String(s.phonePayHoldLine ?? "").trim();
  return (k && k in PROMPTS ? k : "pay_hold_secure") as PromptKey;
}
const numIn = (v: unknown, lo: number, hi: number, def: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : def;
};
/** Item 17: the longest the call to Sola waits for the hold line (seconds, 10-120, default 60). */
const payHoldMaxWait = (s: Awaited<ReturnType<typeof getSettings>>) => numIn(s.phonePayHoldMaxWait, 10, 120, 60);
/** Deep check Dec 2 item 12: how often the call to Sola still checks in "push" mode, in seconds. */
const PUSH_CHECK_SECONDS = 5;
const PAY_LEG_WAITING = "Card payment: the call to Sola is ready and waits for the hold line";
/**
 * Deep check Dec 2 item 12 ("push" mode): the hold line just ended, so the waiting call to Sola is moved on to join the
 * caller now (Twilio REST) instead of finding out on its next check. Any failure leaves the checks to do it.
 */
async function pushPayLegJoin(a: number) {
  try {
    if ((await getSettings()).payLegJoinMode !== "push") return;
    const [att] = await db.select({ leg: schema.phonepayAttempts.payLegSid, b: schema.phonepayAttempts.bridgedAt, sid: schema.phonepayAttempts.callSid }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
    if (!att?.leg || att.b) return;
    // Never while it is still keying the merchant code and amount: moving it then would cut the key tones off
    const [waiting] = await db
      .select({ id: schema.callEvents.id })
      .from(schema.callEvents)
      .where(and(eq(schema.callEvents.callSid, att.sid), eq(schema.callEvents.label, PAY_LEG_WAITING), sql`${schema.callEvents.detail}->>'attempt' = ${String(a)}`))
      .limit(1);
    if (!waiting) return;
    const { getTwilio } = await import("@/lib/twilio-client");
    await getTwilio()?.calls(att.leg).update({ url: `${config.baseUrl()}/api/voice/pay-leg-wait?a=${a}&n=999`, method: "POST" });
  } catch (e) {
    console.error("[pay-leg push] could not move the call to Sola on; it checks again by itself", e);
  }
}
/** Item 17: the wait before calling Sola a second time (seconds, 1-15, default 3), in milliseconds. */
const payRetryWaitMs = (s: Awaited<ReturnType<typeof getSettings>>) => numIn(s.phonePayRetryWaitSeconds, 1, 15, 3) * 1000;

/** The longest a caller waits in the card-payment queue for the Sola line to join (deep check Nov 30 15:00 C9). */
const PAY_QUEUE_MAX_SECONDS = 300;

/** Times a voicemail greeting starts over after a key that is not pound (then the tone): Admin, 3 (new plan 9A item 7). */
const VM_GREETING_REPLAYS = (vr: VR) => T(vr, "timerVmGreetingRestarts");

/**
 * Every voicemail greeting (Nov 19, 2026): pound skips to the tone; other keys are not choices (the greeting starts
 * over, see vm-greeting-key). The greeting ends with no key: the tone. On the general voicemail, star 7 4 is staff access.
 */
function vmGreetingThenTone(vr: VR, ctx: Ctx, box: { id: number; maxLengthSec: number; transcribe: boolean }, x: string | null, greeting: PromptKey, n = 0, vars?: Record<string, string | number>, opts?: { draftOk?: boolean }) {
  const staff = vmAccessActive() && x === "9";
  const g = vr.gather({
    input: ["dtmf"],
    numDigits: staff ? accessCodeOf(ctx).length : 1,
    timeout: staff ? T(vr, "timerVmAccessGap") : 1,
    finishOnKey: "#",
    actionOnEmptyResult: true,
    action: url("vm-greeting-key", { x: x ?? undefined, n: n || undefined, g: greeting }),
    method: "POST",
  });
  sp(g, ctx, greeting, vars, opts);
  return vmRecord(vr, box, x);
}

/** Back to the full voicemail from the Owner charge and call-out steps: the caller's own box menu, else its sign-in. */
const vmHome = (vr: VR, ctx: Ctx) => (ctx.session?.data.vmMine ? back(vr, "vm-main", { s: 1 }) : back(vr, "vm-start"));
/** Staff voicemail access: signed in with the PIN on THIS call. */
const vmaSignedIn = (ctx: Ctx) => vmAccessActive() && ctx.session?.data.vmaOk === 1;

function vmaWhen(d: Date) {
  const tz = TZ; // B28 (Nov 30, 2026): the one business time zone (src/lib/dates.ts)
  return {
    date: spokenLongDate(d.toLocaleDateString("en-CA", { timeZone: tz })), // "Sunday, November twenty-second"
    time: d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }),
  };
}

/** Key 8 helpers. */
const catPart = (ctx: Ctx, part: "local" | "domain") => (part === "domain" ? ctx.session?.data.catDomain : ctx.session?.data.catLocal) ?? "";
const catalogEmailOf = (ctx: Ctx) => {
  const l = ctx.session?.data.catLocal ?? "";
  const d = ctx.session?.data.catDomain ?? "";
  return validLocal(l) && validDomain(d) ? `${l}@${d}`.toLowerCase() : null;
};

async function catalogSendText(ctx: Ctx, vr: VR, to: string) {
  // Hotline A item 17: a number that replied STOP hears the approved opt-out line (as the other text steps), then the
  // email steps; nothing is tried, so no "cannot send it by text just yet" and no false "catalog failed" alert
  if (await numberStopped(to)) {
    await spConsentStopped(vr, ctx);
    return stoppedEmailOnFile(ctx, vr, "cat");
  }
  // Hotline A item 58: the same catalog is never texted twice on one call (a repeated step or the caller coming back to
  // it): the claim is saved before sending, and a second request plays the same "sent" ending without sending again
  const again = ctx.session?.data.catTextSentTo === to;
  if (!again) await updateSession(ctx.callSid, { data: { catTextSentTo: to } }, ctx.session);
  // Two messages when the Owner has set the pictures: picture 1 with the words, then picture 2 alone (Nov 17, 2026)
  const { sendCatalogMessages } = await import("@/lib/catalog-send");
  // Hotline A item 5: the pictures after the first text go out after this step answers (runLater), never inside the call
  const { runLater } = await import("@/lib/speech-to-text");
  const r = again ? { sent: true } : await sendCatalogMessages(promptText(ctx.prompts, "msg_catalog_text"), (body, media) => sendMessage({ to, body, ...(media.length ? { mediaUrls: media } : {}), kind: "system", event: "catalog_request", callSid: ctx.callSid }), { later: runLater, to, channel: "phone" });
  // item 58: the "no catalog pictures" alert at most once an hour on the phone too (sendCatalogMessages says when)
  if (!again) await logCatalogRequest(ctx, "text", to, r.sent, "reason" in r ? r.reason : undefined, "quiet" in r ? r.quiet : undefined);
  if (!r.sent) await updateSession(ctx.callSid, { data: { catTextSentTo: undefined } }, ctx.session);
  if (!r.sent) {
    sp(vr, ctx, "catalog_text_not_yet");
    return back(vr, "catalog-email", { p: "cat" });
  }
  // Abraham, Nov 30, 2026, 12:29 AM ET: the same ending as the email path (piece 1, the shared star line, "Thank you for
  // calling Hup Up Attractions!", the shared "Bye for now!"); star = the main menu, no key = the call ends
  const g = keypad(vr, url("catalog-done"));
  menuRun(g, ctx, "catalog_texted", ["catalog_texted", "pause", "catalog_back_to_menu", "pause", "catalog_bye"]);
  vr.hangup();
  return vr;
}

/** Every catalog request on the caller's contact (channel, date with year); a failed send alerts Abraham. */
async function logCatalogRequest(ctx: Ctx, channel: "text" | "email", to: string, sent: boolean, reason?: string, quiet?: boolean) {
  await track(ctx.callSid, "step", sent ? `Catalog sent by ${channel}` : `Catalog ${channel} failed${reason ? `: ${reason}` : ""}`, { channel, to, sent });
  await recordCatalogRequest({ callerPhone: toE164(ctx.from), channel, to, sent, source: "phone", reason, quiet });
}

/** Does this line ring now (office hours, after-hours switch, key 6 hours, Shabbes and Yom Tov)? */
async function lineRingsNowFor(k: RingKey, settings: Awaited<ReturnType<typeof getSettings>>, at = new Date(), opts: { hoursOnly?: boolean } = {}) {
  const iso = localISO(at);
  // The Hours page (Abraham, Nov 25, 2026, 4:54 PM): each line's own schedule (or its group's) and its on/off switch
  const { RING_KEY_LINE, effectiveLine, lineOpen, loadHours } = await import("@/lib/hours-schedule");
  const hours = loadHours(settings);
  const line = RING_KEY_LINE[k] ?? "office";
  if (!effectiveLine(hours, line).on) return false; // switched off: this line goes to its voicemail
  const inHours = line === "office" ? officeOpenNow(at, settings) : lineOpen(hours, line, at, settings);
  // Deep check 09:00 P16: Shabbes and Yom Tov by the clock (candle lighting to the end), not by the date, so a line's
  // own Saturday-night (Motzei Shabbes) hours on the Hours page ring once Shabbes is out. The after-hours switch still
  // never rings on a Shabbes or Yom Tov date outside the line's own hours (as before).
  const locked = bookingLock(at, settings).locked;
  if (opts.hoursOnly) return inHours && !locked; // bookings key 0: the line's own hours only (no after-hours ringing)
  return lineRingsNow(k, at, settings, { officeOpen: inHours && !locked, shabbosOrYomTov: locked || (isShabbosOrYomTov(iso) && !inHours), candleLighting: erevCandleLighting(iso, settings) });
}

/**
 * The Sola payment link for a phone order (items + delivery + tax): emailed to the caller, and texted with order-text
 * consent once Twilio approves texting; then the line that says how it was sent.
 */
type LinkDay = { order: { id: number; eventDate: string; pickupDate: string; subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number | null }; items: { qty: number; name: string }[]; services?: { name: string; amountCents: number; note: string | null; showNoteOnReceipt: boolean }[] };

/**
 * Send the payment link for the whole reservation by text or email (Abraham, Nov 17, 2026). The booking is held 10
 * minutes from now (box 146); opening the link gives 4 more minutes once (see late-payment). True when it went out.
 */
async function deliverPayLink(ctx: Ctx, orderId: number, via: { phone?: string; email?: string }): Promise<boolean | "taken"> {
  // Extra check HT3 (Nov 27, 2026): the holds are renewed BEFORE the message is written (the caller may have spent
  // minutes typing an email), and the message lists and totals only the days being paid for: a day whose hold was
  // already released is left out, like the card page and the paid notices (deep check Nov 27 #24)
  const before = await getPaymentGroup(orderId);
  const waitingIds = (before?.orders ?? []).filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id);
  const taken = waitingIds.length ? await renewPaymentHold(waitingIds, await linkHoldMinutes("phone")) : []; // Hark's 2nd check, A3
  // Phone Line audit 33 (Dec 1, 2026): the items are checked first; when one was booked by someone else meanwhile, no
  // payment link goes out (it would ask the customer to pay for a booking we cannot keep): the caller hears the approved
  // call-back line and the Owner is emailed to call the customer back
  if (taken.length) {
    await track(ctx.callSid, "step", `Payment link not sent: the hold had run out and an item was booked by someone else meanwhile (order${taken.length > 1 ? "s" : ""} ${taken.map(orderNumber).join(", ")}); the Owner was emailed to call back`).catch(() => undefined);
    const to = config.adminEmail();
    if (to) await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("call_back", to, `Hup Up Attractions: payment link not sent, order #${orderNumber(orderId)}: please call the customer back`, `The caller asked for the payment link for order #${orderNumber(orderId)}, but the hold had run out and an item was booked by someone else meanwhile, so no link was sent. Please call the customer back.\n\n${config.baseUrl()}${orderPath(orderId)}`).catch(() => null);
    return "taken";
  }
  const group = await getPaymentGroup(orderId);
  const { payingDays } = await import("@/lib/orders");
  const days: LinkDay[] = group ? payingDays(group.orders, group.primary) : [];
  if (!days.length) {
    // Hotline A item 56: by email the caller is told someone will call back, so the Owner is told here too
    if (via.email) await alertPayLinkFailed(ctx, orderId, via);
    return false;
  }
  const sum = (f: (o: (typeof days)[number]["order"]) => number) => days.reduce((n, d) => n + f(d.order), 0);
  const totals = {
    subtotalCents: sum((o) => o.subtotalCents),
    deliveryFeeCents: sum((o) => o.deliveryFeeCents),
    taxCents: sum((o) => o.taxCents),
    totalCents: sum((o) => o.totalCents ?? o.subtotalCents),
  };
  const num = orderNumber(orderId);
  const link = payPageLink(orderId); // review-and-pay page for the whole reservation, then Sola
  // Custom-amount services (Nov 26, 2026) by name and amount, after the rentals
  const { customerServiceText } = await import("@/lib/order-services");
  // New plan item 39 (Dec 2, 2026): English, or English and Hebrew, as set on Messages and triggers > Dates
  const dateOf = await (await import("@/lib/message-dates")).dateFor("phone_pay_link");
  const dayText = (o: (typeof days)[number]) => `${[...o.items.map((i) => `${i.qty} x ${i.name}`), ...(o.services ?? []).map(customerServiceText)].join(", ")} for ${dateOf(o.order.eventDate)} (pickup ${dateOf(o.order.pickupDate)})`;
  const linkVars = {
    number: num,
    items: days.map(dayText).join("; "),
    rentals: money(totals.subtotalCents),
    delivery: money(totals.deliveryFeeCents),
    tax: money(totals.taxCents),
    total: money(totals.totalCents),
    minutes: await linkHoldMinutes("phone"),
    link,
  };
  // Y29 (Dec 3, 2026): the order number only after payment: the Owner's draft words without it, only when the switch is
  // On and the words are filled in (Off, the default: today's text and subject)
  const { noNumberDrafts, fillParts } = await import("@/lib/pay-alternatives");
  const noNumber = noNumberDrafts((await getSettings()) as Record<string, unknown>);
  const details = noNumber.text ? fillParts(noNumber.text, { ...linkVars, number: "" }) : promptText(ctx.prompts, "msg_payment_link", linkVars);
  const customerId = group?.primary.customer?.id ?? null;
  let sent = false;
  if (via.phone) {
    // The STOP line is added by the text system on the first order text (or after 30 days without one)
    sent = (await sendSms(via.phone, details, { kind: "transactional", event: "order_payment_link", customerId, orderId, callSid: ctx.callSid })).sent;
  } else if (via.email) {
    // Abraham, Nov 27, 2026 (item 4): the email adds the pay page's grouping (Discount, Already paid, Partial payment, Total due)
    const { payBreakdown, payBreakdownText, pickupSentenceFor } = await import("@/lib/pay-breakdown");
    const all = group?.orders ?? [];
    const live = all.filter((d) => d.order.status !== "CANCELLED");
    const grouped = payBreakdownText(payBreakdown(all), await pickupSentenceFor(live.map((d) => d.order), (await getSettings()) as never), String((await (await import("@/lib/setting-scope")).settingHere("payBreakdownPickupLine")) ?? "kept"), String(((await getSettings()) as unknown as Record<string, unknown>).payBreakdownPickupWords ?? ""));
    // Deep check Nov 30 11:58 B10: written text says "Shabbos" ("on Mutze Shabbes {time}", "Mutze Shabbes price" in
    // the grouping were sent as recorded); as the phone receipt does (phone-receipt.ts)
    const { writtenShabbos } = await import("@/lib/written-shabbos");
    sent = (await sendEmail(via.email, (noNumber.subject ?? promptText(ctx.prompts, "msg_payment_link_subject", { number: num })), writtenShabbos(`${details}\n\n${grouped}`), [], { hold: "payLink" })).sent;
    if (sent && customerId) await db.update(schema.customers).set({ email: via.email }).where(eq(schema.customers.id, customerId));
  }
  if (sent) {
    const ids = days.map((d) => d.order.id);
    await db.update(orders).set({ linkHoldKind: "phone", linkOpenedAt: null }).where(and(inArray(orders.id, ids), eq(orders.status, "PENDING_PAYMENT")));
    if (taken.length) await track(ctx.callSid, "step", `Payment link sent, but the hold had run out and an item was booked by someone else meanwhile (order${taken.length > 1 ? "s" : ""} ${taken.map(orderNumber).join(", ")}): not held again`).catch(() => undefined);
  }
  await track(ctx.callSid, "step", `Payment link ${sent ? "sent" : "could not be sent"} by ${via.phone ? "text" : "email"} (order #${num})`, { orderId, sent });
  if (!sent) await alertPayLinkFailed(ctx, orderId, via);
  // Closing line key 1 (Abraham, Dec 1, 2026, 11:35 PM ET): the order stays held to the end time, and the link opens
  // right after Shabbes for the window that ends then (Payments' Shabbes link record, the same as a link refused for
  // Shabbes: the pay page, its reopen hour and its hold)
  const closing = ctx.session?.data.closingLine;
  if (sent && closing) {
    const { holdRefusedLinkForShabbes } = await import("@/lib/payments-closed");
    await holdRefusedLinkForShabbes(days.map((d) => d.order.id), new Date(closing.until));
  }
  return sent;
}

/** Hotline A item 58: a receipt or confirmation the caller asked for could not go out; the Owner sends it. */
async function alertOwnerToSend(ctx: Ctx, orderId: number, what: string) {
  const to = config.adminEmail();
  if (!to) return;
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("call_back", 
    to,
    `Hup Up Attractions: please send it by hand, order #${orderNumber(orderId)}`,
    `On a phone call, ${what}. The caller was told someone from our team will send it.\n\nCaller: ${ctx.session?.fromNumber ?? ctx.from ?? "unknown"}\n${config.baseUrl()}${orderPath(orderId)}`,
  ).catch(() => null);
}

/**
 * Hark's 2nd phone check, A6: the caller was promised a call back, so the Owner is told right away (order and number).
 * Hotline A item 56: also when the call has no order to send (orderId null) or nothing is left to pay.
 */
async function alertPayLinkFailed(ctx: Ctx, orderId: number | null, via: { phone?: string; email?: string }) {
  // P6 (Abraham, Dec 3, 2026): every payment-link EMAIL failure also texts the Owner the order number and the caller's
  // phone (staff text only; ADMIN_PHONE). Never blocks the call.
  // (Messages and triggers > Owner alerts can turn it off: "pay_link_email_failed_text")
  const R = await import("@/lib/owner-alert-routes");
  if (via.email && process.env.ADMIN_PHONE && R.routeOf(await R.loadAlerts(), "pay_link_email_failed_text").on) {
    const caller = ctx.session?.fromNumber ?? ctx.from ?? "unknown";
    const { sendSms } = await import("@/lib/notify");
    await sendSms(process.env.ADMIN_PHONE, `Hup Up Attractions: the payment link email failed. Order ${orderId ? `#${orderNumber(orderId)}` : "(none found)"}, caller ${caller}.`, { kind: "system", event: "owner_alert" }).catch(() => null);
  }
  const to = config.adminEmail();
  if (!to) return;
  const num = orderId ? `#${orderNumber(orderId)}` : "(no order found on the call)";
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("call_back", 
    to,
    `Hup Up Attractions: payment link could not be sent, order ${num}: please call the customer back`,
    `The payment link for order ${num} could not be sent by ${via.phone ? `text to ${via.phone}` : `email to ${via.email}`}. The caller was told someone will call back to finish up.\n\nCaller: ${ctx.session?.fromNumber ?? ctx.from ?? "unknown"}${orderId ? `\n${config.baseUrl()}${orderPath(orderId)}` : ""}`,
  ).catch(() => null);
}

/** What the shared text steps are for (boxes 142 to 144). */
/**
 * Line 8, step 3 (Abraham, Nov 26, 2026, 15:00 ET): the chosen number joins the seasonal offers. The opt-in is
 * recorded for compliance (number, time, source "phone after paid order", the exact step 1 wording, which number was
 * chosen), the one sign-up confirmation text goes out, then the joined line and Line 7. A number that replied STOP
 * stays blocked (only START and YES undo it).
 */
/** Line 8's sign-up confirmation text: approved word for word and switched on (Abraham, Nov 27, 2026). */
export const PHONE_PROMO_TEXT_APPROVED = true;

async function promoJoin(ctx: Ctx, vr: VR, to: string) {
  const caller = toE164(ctx.from);
  // Abraham, Dec 1, 2026, 4:47 PM ET: a number other than the one calling never joins promotions (its owner never
  // agreed); the step goes on as if the caller had said no (the goodbye), nothing recorded for that number
  if (!caller || toE164(to) !== caller) {
    await track(ctx.callSid, "step", "Seasonal offers: not signed up (only the number calling can join promotions; a typed number gets order texts only)", { phone: to });
    return back(vr, "goodbye");
  }
  const wording = promptText(ctx.prompts, "paid_promo_offer");
  // New plan WF9 / RS11.2 (Admin "phonePromoJoinMode", "keypad" = today, Abraham Dec 1): "yes_text" = key 1 is only a
  // request; the YES confirmation text goes out and nothing is enrolled until the caller replies YES within 24 hours
  if (String(((await getSettings()) as Record<string, unknown>).phonePromoJoinMode ?? "keypad") === "yes_text") {
    const { requestPromoByCustomer } = await import("@/lib/sms-reenroll");
    const r = await requestPromoByCustomer(to, `phone after paid order: pressed 1 (wording: "${wording}"), call ${ctx.callSid}`);
    await track(ctx.callSid, "step", `Seasonal offers: key 1, YES request ${r.sent ? "texted (enrolled only on YES within 24 hours)" : `not texted (${r.reason})`}`, { phone: to });
    if (r.reason === "opted_out") {
      await spConsentStopped(vr, ctx);
      return back(vr, "goodbye");
    }
    // audit: "We just sent a text" only when a YES request went out (now, or one still waiting from earlier); another
    // reason (an order-text YES request waiting) = no line (no new words), straight to the goodbye
    if (r.reason === "already_enrolled") sp(vr, ctx, "promo_joined");
    else if (r.sent || r.reason === "already_pending") sp(vr, ctx, "promo_final");
    return back(vr, "goodbye");
  }
  const chosen = to === caller ? "the number calling (pressed 1)" : "a different number, entered and confirmed (pressed 2, then 1)";
  const alreadySignedUp = Boolean((await customerByPhone(to))?.marketingOptIn); // already signed up = no second text
  try {
    await recordConsent({
      phone: to,
      scope: "marketing",
      action: "opt_in",
      source: "phone",
      method: "keypad",
      wording,
      wordingVersion: wordingVersion(wording, PROMPTS.paid_promo_offer.text),
      response: `phone after paid order: pressed 1 to join; number: ${chosen}`,
      callerPhone: caller,
      callSid: ctx.callSid,
      orderId: ctx.session?.orderId ?? ctx.session?.data.placedOrderId ?? null,
    });
  } catch (e) {
    if (!(e instanceof ConsentBlockedError)) throw e;
    await spConsentStopped(vr, ctx);
    return back(vr, "goodbye");
  }
  await track(ctx.callSid, "step", `Seasonal offers: joined after a paid order (${to === caller ? "number calling" : "entered number"})`, { phone: to });
  // The one sign-up confirmation text (Abraham, Nov 27, 2026: approved word for word, sent once, also on Shabbes)
  if (PHONE_PROMO_TEXT_APPROVED) {
    const { sendSeasonalJoinConfirm } = await import("@/lib/seasonal-confirm");
    await sendSeasonalJoinConfirm(to, { customerId: (await customerByPhone(to))?.id ?? null, callSid: ctx.callSid, alreadySignedUp });
  } else await track(ctx.callSid, "step", "Seasonal offers: confirmation text not sent (its wording waits for Abraham's approval)", { phone: to });
  sp(vr, ctx, "promo_joined");
  return back(vr, "goodbye"); // Line 7, then the call ends
}

function txPurpose(ctx: Ctx): "cat" | "pay" | "conf" | "promo" | "photo" {
  const p = ctx.query.get("p");
  return p === "pay" ? "pay" : p === "conf" ? "conf" : p === "promo" ? "promo" : p === "photo" ? "photo" : "cat";
}

/*
 * P-C (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): a photo of the item by text. Admin "phoneTextPhotoTerms"
 * (off): on the item screens chosen in "phonePhotoScreens" (balloon details, other items, or both), an item with a
 * photo in the Catalog offers "To get a photo of this item by text, press 3." (key in "phonePhotoKey"). The caller picks
 * the number with the approved shared steps (boxes 142 to 144); the photo goes as one picture text the caller asked for
 * (never to a number that replied STOP). The Terms by text is already built (Terms step, key 1).
 */
const PHOTO_LINES = ["photo_offer", "photo_texted", "photo_text_failed", "msg_item_photo"] as const;
async function photoKeyFor(ctx: Ctx, screen: "balloon" | "product", p: { imageUrl?: string | null }): Promise<string | null> {
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.phoneTextPhotoTerms !== true || !String(p.imageUrl ?? "").trim()) return null;
  if (PHOTO_LINES.some((k) => promptWaiting(ctx.prompts, k))) return null;
  const where = String(s.phonePhotoScreens ?? "both");
  if (where !== "both" && where !== screen) return null;
  const key = String(s.phonePhotoKey ?? "3");
  return /^[3-9]$/.test(key) ? key : "3";
}
function photoUrl(u: string) {
  const t = u.trim();
  return /^https?:\/\//i.test(t) ? t : `${config.siteUrl()}${t.startsWith("/") ? "" : "/"}${t}`;
}
/** P-C: the photo to the chosen number, then back to the item screen. */
async function photoSend(ctx: Ctx, vr: VR, to: string) {
  const id = Number(ctx.query.get("o"));
  const p = id ? await getProduct(id) : null;
  const screen = ctx.session?.data.photoBack === "balloon" ? "balloon" : "product";
  if (!p || !String(p.imageUrl ?? "").trim()) return back(vr, "menu");
  if (await numberStopped(to)) {
    await spConsentStopped(vr, ctx);
    return back(vr, screen, { p: p.id, again: 1 });
  }
  const r = await sendSms(to, promptText(ctx.prompts, "msg_item_photo", { item: p.name }), { kind: "system", event: "item_photo", mediaUrls: [photoUrl(String(p.imageUrl))], callSid: ctx.callSid }).catch(() => ({ sent: false }));
  await track(ctx.callSid, "step", `Photo of ${p.name} ${r.sent ? "texted" : "could not be texted"} to ${last4(to)} (the caller asked)`, { productId: p.id });
  sp(vr, ctx, r.sent ? "photo_texted" : "photo_text_failed");
  return back(vr, screen, { p: p.id, again: 1 });
}

/** The number is chosen: the catalog, or the payment link (after the caller's OK for order texts). */
async function txSend(ctx: Ctx, vr: VR, p: "cat" | "pay" | "conf" | "promo" | "photo", to: string) {
  if (p === "cat") return catalogSendText(ctx, vr, to);
  if (p === "photo") return photoSend(ctx, vr, to);
  if (p === "promo") return promoJoin(ctx, vr, to);
  if (p === "conf") {
    // Box 148, press 1: the payment confirmation text to the number the caller entered (they asked for it)
    const o = Number(ctx.query.get("o"));
    if (o) {
      // Abraham, Nov 25, 2026: the chosen number gets the confirmation AND every later update text for this order. The
      // caller asked for it on this call (key 1), so the order-text consent for that number is recorded first.
      const joined = Boolean(ctx.session?.data.textJoin);
      const blocked = await numberStopped(to); // HU3: a STOP on any record with this number
      const both = Boolean(ctx.session?.data.confBoth);
      if (blocked || !(await recordPhoneOptIn(ctx, to, joined ? "phonepay_approved_join" : "phonepay_approved_text"))) {
        await spConsentStopped(vr, ctx);
        return both ? back(vr, "catalog-email", { p: "rcpt", o }) : back(vr, "promo-consent");
      }
      await setOrderTextPhone(o, to);
      await updateSession(ctx.callSid, { data: { textJoin: undefined } }, ctx.session);
      const { confirmationText } = await import("@/lib/payment-result");
      const body = await confirmationText(o);
      const r = body ? await sendMessage({ to, body, kind: "transactional", event: "confirmation_resend", orderId: o, callSid: ctx.callSid }) : null;
      await track(ctx.callSid, "step", `Box 148: the order's text number is now ${to}${r?.sent ? "; confirmation texted" : ""}${joined ? " (signed up for this order's texts)" : ""}`, { to });
      // Hotline A item 58: the caller hears whether the confirmation went out (lines waiting for Abraham's OK: preview
      // only for now); a failure tells the Owner, who sends it
      spPreviewDraft(vr, ctx, r?.sent ? "confirmation_texted" : "confirmation_text_failed");
      if (!r?.sent) await alertOwnerToSend(ctx, o, `the order confirmation could not be texted to ${to}`);
      // "Both" (line 5 sub-menu, key 3): the receipt by email next; else on to Line 8
      return both ? back(vr, "catalog-email", { p: "rcpt", o }) : back(vr, "promo-consent");
    }
    return back(vr, "promo-consent");
  }
  const o = Number(ctx.query.get("o"));
  if (!o) return back(vr, "goodbye");
  return payTextTo(ctx, vr, o, to);
}

/** The payment link by text: needs order-text consent (asked once with the approved line); no texts = the email steps. */
async function payTextTo(ctx: Ctx, vr: VR, o: number, to: string, agreedNow = false) {
  await updateSession(ctx.callSid, { data: { txPhone: to } }, ctx.session);
  // Agreed on this call, or a recorded OK from before, for this same number
  const saidYes = (ctx.session?.data.smsConsent === "yes" || ctx.session?.data.smsConsent === "existing") && ctx.session?.data.phone === to;
  if (!agreedNow && !saidYes) {
    if (await numberStopped(to)) {
      // HU3: a STOP on any record with this number
      await spConsentStopped(vr, ctx);
      return stoppedEmailOnFile(ctx, vr, "pay", o);
    }
    const state = await consentState(to);
    if (state.transactional?.action !== "opt_in") return back(vr, "pay-consent", { o });
  }
  const sent = await deliverPayLink(ctx, o, { phone: to });
  if (sent === "taken") {
    sp(vr, ctx, "link_failed"); // audit 33: someone from our team calls back (the Owner was emailed)
    return back(vr, "promo-consent");
  }
  if (!sent) {
    // Payments deep check Dec 2 item 21 (Admin switch payLinkTextFailEmail, Off): the text failed and the customer has
    // an email on file: the link goes there by itself, and the caller hears the approved "payment link sent" line
    if ((await getSettings()).payLinkTextFailEmail) {
      const email = (await getPaymentGroup(o))?.primary.customer?.email?.trim();
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        const byEmail = await deliverPayLink(ctx, o, { email });
        await track(ctx.callSid, "step", `Payment link text failed: ${byEmail === true ? "sent to the email on file instead" : "the email on file failed too"} (order #${orderNumber(o)})`).catch(() => undefined);
        if (byEmail === true) {
          sp(vr, ctx, "pay_link_sent");
          return back(vr, "promo-consent");
        }
        if (byEmail === "taken") {
          sp(vr, ctx, "link_failed");
          return back(vr, "promo-consent");
        }
      }
    }
    sp(vr, ctx, "catalog_text_not_yet"); // "Sorry, we cannot send it by text just yet. Let us send it by email instead."
    return back(vr, "catalog-email", { p: "pay", o });
  }
  sp(vr, ctx, "pay_link_sent");
  return back(vr, "promo-consent");
}

/**
 * Hotline A item 54 (Dec 2026): a key pressed while the caller is saying the email part: star = one step back, pound =
 * read back what we have, 9 = type it, another digit = the wrong-key line (P22, Dec 3). Null = no key.
 */
async function catalogKeyWhileSaying(ctx: Ctx, vr: VR, part: "local" | "domain", add: string | undefined, digits: string | undefined): Promise<VR | null> {
  const k = (digits ?? "").slice(0, 1);
  if (!/^[0-9*#]$/.test(k)) return null; // no key (or Twilio's "hangup")
  if (k === "*") return part === "domain" ? back(vr, "catalog-ending") : emailHome(ctx, vr);
  if (k === "#") return back(vr, "catalog-got", { part });
  if (k !== "9") {
    // P22 (Abraham, Dec 3, 2026, 9:49 PM ET): only 9 starts typing; another key: the wrong-key line, the same question
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog-part", { part, add });
  }
  await updateSession(ctx.callSid, { data: { catKeys: "" } }, ctx.session);
  return back(vr, "catalog-type", { part, add });
}

/** Star from the first email step: back to where the email steps started (key 8 menu, or box 141). */
function emailHome(ctx: Ctx, vr: VR) {
  if (ctx.session?.data.emailFor === "receipt") return back(vr, "receipt-email", { o: ctx.session.data.payOrder }); // box 35
  const o = ctx.session?.data.emailFor === "pay" ? ctx.session.data.payOrder : undefined;
  return o ? back(vr, "paylink", { o }) : back(vr, "catalog");
}

/* ------------------------------------------------------------------ handlers */

type Handler = (ctx: Ctx, vr: VR) => Promise<VR> | VR;

/** The date screens' keys (Hotline A item 44): 4 digits; star ends the entry at once; the step always answers. */
const DATE_KEYS = (vr: VR) => ({ numDigits: 4, timeout: T(vr, "timerDateDigits"), finishOnKey: "*", actionOnEmptyResult: true });

/**
 * Setup on the phone (Abraham, Dec 1, 2026, 4:38-4:44 PM ET): the same Setup service and price as the pay page
 * (src/lib/setup-addon.ts): the Services price for the first item, the Additional item price for each other item, and
 * the Outside KJ extra outside Kiryas Joel. Priced on the call's first day (the day the pay page puts it on), by the
 * delivery address the caller just gave. Null when there is no active Setup service at a price above $0.
 */
async function phoneSetupPrice(ctx: Ctx): Promise<{ orderId: number; cents: number } | null> {
  const { setupService, setupPriceFor, setupInKj, orderItemCount } = await import("@/lib/setup-addon");
  // Payments decision Y47 (On to start = today): with Setup off on the phone it is simply not offered (no new words)
  if (!(await (await import("@/lib/money-alternatives")).setupOfferedOn("phone"))) return null;
  const s = await setupService();
  const orders = await callOrders(ctx);
  const first = orders[0]?.order;
  if (!s || !first) return null;
  // P67 (Admin, decided: on for every category): the setup offer off on the phone, or only for some categories
  const st = (await getSettings()) as Record<string, unknown>;
  if (st.phoneSetupOfferOn === false) return null;
  const cats = String(st.phoneSetupCats ?? "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x)).map(Number);
  if (cats.length) {
    const rows = await db.select({ cat: schema.products.categoryId }).from(schema.orderItems).innerJoin(schema.products, eq(schema.orderItems.productId, schema.products.id)).where(inArray(schema.orderItems.orderId, orders.map((o) => o.order.id)));
    if (!rows.some((r) => cats.includes(r.cat))) return null;
  }
  // Pricing audit PA-22: "perOrder" counts the items of every day of the call ("firstUnpaidDay" = today)
  const { setupTargets } = await import("@/lib/setup-addon");
  const t = (await setupTargets(orders.map((o) => o.order.id)))[0];
  // Payments decision Y19: the Owner's per-category list (blank = the usual count price, today)
  const { setupCentsForOrder } = await import("@/lib/setup-addon");
  void setupPriceFor;
  void orderItemCount;
  const cents = await setupCentsForOrder(s, first.id, t?.orderId === first.id ? t.countIds : [], await setupInKj(ctx.session?.data.address ?? null));
  return cents > 0 ? { orderId: first.id, cents } : null;
}

/** Key 2 on the setup menu: one Setup line on the first day (as the pay page and Edit Order), taxed like the pay page. */
async function addPhoneSetup(ctx: Ctx): Promise<boolean> {
  const setup = await phoneSetupPrice(ctx);
  if (!setup) return false;
  await placePhoneSetup(ctx, setup.orderId);
  await track(ctx.callSid, "step", `Box 34: setup added ($${(setup.cents / 100).toFixed(2)})`, { orderId: setup.orderId, cents: setup.cents });
  return true;
}

/** The call's days (held or not) that carry a Setup line the customer chose (on the phone or the pay page, not yet paid). */
async function phoneSetupDays(ctx: Ctx): Promise<number[]> {
  const ids = [...new Set([...(ctx.session?.data.dayOrderIds ?? []), ...(ctx.session?.orderId ? [ctx.session.orderId] : [])])];
  if (!ids.length) return [];
  // Payments aa2bfcc4: a Setup line the customer chose on the phone or the pay page (isCustomerSetupNote); staff lines never
  const { isCustomerSetupNote } = await import("@/lib/setup-addon");
  const rows = await db.select({ orderId: schema.orderServices.orderId, note: schema.orderServices.note }).from(schema.orderServices).where(and(inArray(schema.orderServices.orderId, ids), isNull(schema.orderServices.lockedAt)));
  return [...new Set(rows.filter((r) => isCustomerSetupNote(r.note)).map((r) => r.orderId))];
}

/**
 * The one Setup line goes on `firstId` at today's price for its items and area; any the caller chose earlier on another
 * day of this call (the first day changed) comes off. Phone audit (Dec 1, 2026): a cart changed after setup kept the
 * old price, or got a second Setup line on the new first day.
 */
async function placePhoneSetup(ctx: Ctx, firstId: number) {
  // the delivery address goes on the day first, so the Setup line is priced for the caller's area (Kiryas Joel or not)
  const address = ctx.session?.data.address;
  if (address) await db.update(orders).set({ deliveryAddress: address, updatedAt: new Date() }).where(and(eq(orders.id, firstId), eq(orders.status, "HOLD")));
  const { applySetupChoice, setupTargets } = await import("@/lib/setup-addon");
  // Pricing audit PA-22: the Owner's days rule ("firstUnpaidDay" = today: the one line on the first day)
  const all = (await callOrders(ctx)).map((o) => o.order.id);
  const targets = all[0] === firstId ? await setupTargets(all) : [{ orderId: firstId, countIds: [] as number[] }];
  const keep = new Set(targets.map((x) => x.orderId));
  for (const id of await phoneSetupDays(ctx)) if (!keep.has(id)) await applySetupChoice(id, false, "phone");
  for (const x of targets) await applySetupChoice(x.orderId, true, "phone", x.countIds); // the history says "by the customer on the phone" (Payments aa2bfcc4)
}

/**
 * P4 (Abraham, Dec 3, 2026): a phone card payment that ends without paying never ends in a silent hang-up. In this order:
 * the payment-failed line, "Please try again later." (pay_try_again_later), "Thank you for calling Hup Up Attractions!"
 * (goodbye_thanks_calling) and "Bye for now!" (the shared piece), then the call ends.
 */
function endUnpaidCard(vr: VR, ctx: Ctx) {
  sp(vr, ctx, "phonepay_failed", undefined, { draftOk: true });
  sp(vr, ctx, "pay_try_again_later");
  sp(vr, ctx, "goodbye_thanks_calling");
  sp(vr, ctx, BYE_FOR_NOW_KEY);
  vr.hangup();
}

/**
 * P5 (Abraham, Dec 3, 2026): Sola approved the card but saving it on our side failed (an error in the payment check).
 * When Sola's own record (or Sola's spoken approval) shows this try approved, the caller hears the approved
 * payment-confirmed line, then the goodbye, never the error line; the Owner is emailed to record the payment. Otherwise
 * the error goes on as before.
 */
async function approvedButNotSaved(ctx: Ctx, vr: VR, o: number, a: number, e: unknown): Promise<VR> {
  const [t] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1).catch(() => []);
  // only this order's own try (a try for another order never plays the approved line here)
  if (!t || t.orderId !== o) throw e;
  const heard = await (await import("@/lib/sola-words")).heardFor(a).catch(() => null);
  let approved = t.solaSeen === "approved" || heard?.word === "approved";
  let ref = heard?.ref ?? null;
  if (!approved) {
    try {
      const { solaApprovedBetween, classifyTry } = await import("@/lib/sola-phonepay");
      const txns = await solaApprovedBetween(new Date(t.startedAt.getTime() - 60_000), new Date(), fetch, process.env, 4000);
      const c = classifyTry(txns, { amountCents: t.amountCents, from: t.startedAt, to: new Date(), phone: t.callerPhone }, new Set());
      if (c.kind === "paid" && c.paid) {
        approved = true;
        ref = c.paid.refNum;
      }
    } catch {
      /* Sola could not be looked at either: the error as before */
    }
  }
  if (!approved) throw e;
  console.error("[phonepay] Sola approved but the save failed", (e as Error)?.message);
  const to = config.adminEmail();
  if (to) await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("phone_payment_check", to, `Hup Up Attractions: phone payment approved by Sola but not saved, order #${orderNumber(o)}`, `Sola approved the card for order #${orderNumber(o)} ($${((t?.amountCents ?? 0) / 100).toFixed(2)})${ref ? `, Sola reference ${ref}` : ""}, but saving it on our side failed (${String((e as Error)?.message ?? e).slice(0, 200)}). The caller heard the payment-confirmed line. Please record the payment on the order.\n\n${config.baseUrl()}${orderPath(o)}`).catch(() => null);
  await track(ctx.callSid, "step", `Card payment: Sola approved${ref ? ` (reference ${ref})` : ""} but saving failed; payment-confirmed line, then goodbye; the Owner emailed`, { attempt: a }).catch(() => undefined);
  sp(vr, ctx, "phonepay_approved", { number: spokenDigits(orderNumber(o)) });
  return back(vr, "goodbye");
}

/** Item 56: the pay-now offer after a failed payment link email plays once Abraham approves its words (hidden till then). */
const emailFailPayNowOn = (ctx: { prompts: PromptOverrides }) => !promptWaiting(ctx.prompts, "email_failed_pay_now");

/**
 * Deep check item 56 (Abraham, Dec 1, 2026, 5:00 PM ET): the payment link email failed: every day of the order still
 * waiting for payment is saved On Hold (the staff hold status: its items stay reserved, shown in Admin, never sent out;
 * Hold expired at its end, as a staff hold), for the phone payment link's hold time. A day whose hold already ran out
 * is held only if its items are still free (renewPaymentHold). True when at least one day was put On Hold.
 */
async function holdAfterEmailFailed(ctx: Ctx, orderId: number): Promise<boolean> {
  const group = await getPaymentGroup(orderId);
  const waiting = (group?.orders ?? []).filter((d) => d.order.status === "PENDING_PAYMENT" && d.order.paidCents === 0).map((d) => d.order.id);
  if (!waiting.length) return false;
  const minutes = await linkHoldMinutes("phone");
  const taken = new Set(await renewPaymentHold(waiting, minutes));
  const ids = waiting.filter((id) => !taken.has(id));
  if (!ids.length) return false;
  const end = minutesFromNow(minutes);
  const done = await db
    .update(orders)
    // Long list A audit (Dec 3, 2026): never shorter than the hold the order already had (a closing-line hold)
    .set({ status: "ON_HOLD", holdExpiresAt: sql`GREATEST(COALESCE(${orders.holdExpiresAt}, ${end.toISOString()}::timestamptz), ${end.toISOString()}::timestamptz)`, linkHoldKind: null, updatedAt: new Date() })
    .where(and(inArray(orders.id, ids), eq(orders.status, "PENDING_PAYMENT"), eq(orders.paidCents, 0)))
    .returning({ id: orders.id, holdExpiresAt: orders.holdExpiresAt });
  const { explainStatus } = await import("@/lib/status-history");
  for (const r of done) {
    await explainStatus(r.id, "ON_HOLD", "Put on hold by the phone: the payment link email could not be sent (staff call back)");
    await db.insert(schema.auditLog).values({ action: "order.phone_hold_email_failed", entityType: "order", entityId: String(r.id), after: { status: "ON_HOLD", holdExpiresAt: (r.holdExpiresAt ?? end).toISOString(), callSid: ctx.callSid } });
  }
  await track(ctx.callSid, "step", `Payment link email failed: order #${orderNumber(orderId)} put On Hold`, { orderIds: done.map((r) => r.id) });
  return done.length > 0;
}

/**
 * Item 56, key 1 (pay now): the days THIS call put On Hold (its own audit line) go back to Payment pending for the card
 * steps. A day staff put On Hold is never touched, and a day whose hold already ran out (or that changed meanwhile)
 * gets no history line.
 */
async function resumeFromEmailHold(orderId: number, callSid: string) {
  const group = await getPaymentGroup(orderId);
  const onHold = (group?.orders ?? []).filter((d) => d.order.status === "ON_HOLD" && d.order.paidCents === 0).map((d) => String(d.order.id));
  if (!onHold.length) return;
  const mine = await db
    .select({ id: schema.auditLog.entityId, after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.phone_hold_email_failed"), eq(schema.auditLog.entityType, "order"), inArray(schema.auditLog.entityId, onHold)));
  const ids = [...new Set(mine.filter((r) => (r.after as { callSid?: string } | null)?.callSid === callSid).map((r) => Number(r.id)))];
  if (!ids.length) return;
  const done = await db
    .update(orders)
    .set({ status: "PENDING_PAYMENT", linkHoldKind: "phone", updatedAt: new Date() })
    .where(and(inArray(orders.id, ids), eq(orders.status, "ON_HOLD"), eq(orders.paidCents, 0), sql`${orders.holdExpiresAt} > now()`))
    .returning({ id: orders.id });
  const { explainStatus } = await import("@/lib/status-history");
  for (const r of done) await explainStatus(r.id, "PENDING_PAYMENT", "The caller chose to pay now by card on the call");
}

/**
 * One turn of a caller's music wait (a queue's waitUrl). New plan 9B item 15 (Abraham, Dec 2, 2026), all per place on
 * the Music page, each off by default (then exactly as before: the shared radio, no lines, no limit of its own):
 * quiet for the first N seconds; "from the start" (each caller from the start song) or the radio; a line between songs
 * at most every N minutes; staff waits: after N minutes of music a line, then the line's voicemail (the queue exit).
 */
async function musicTurn(ctx: Ctx, vr: VR, place: "staff" | "pay"): Promise<VR> {
  const settings = await getSettings();
  const rule = placeRule(settings as Record<string, unknown>, place);
  const qt = Number(ctx.body.QueueTime ?? 0);
  if (rule.stopAfter && qt >= rule.stopAfter * 60) {
    await track(ctx.callSid, "step", `Music wait ended after ${rule.stopAfter} minutes (Music page)`).catch(() => undefined);
    if (rule.stopLine && rule.stopLine in PROMPTS) sp(vr, ctx, rule.stopLine as PromptKey);
    vr.leave();
    return vr;
  }
  if (rule.startAfter && qt < rule.startAfter) {
    vr.pause({ length: Math.max(1, Math.min(rule.startAfter - qt, T(vr, "timerNoMusicPause"))) });
    return vr;
  }
  const keep = rule.style === "start" || Boolean(rule.betweenLine);
  const prev = (ctx.session?.data as CallData | undefined)?.music;
  const st = !prev || prev.place !== place || qt < prev.qt ? { place, n: 0, qt, lineAt: qt } : { ...prev, qt };
  const music = await import("@/lib/music");
  const piece = rule.style === "start" ? await music.pieceFromStart(place, st.n, ctx.callSid) : await music.nextPiece(place);
  if (!piece) {
    vr.pause({ length: T(vr, "timerNoMusicPause") }); // no music chosen for this place: quiet
    return vr;
  }
  if (rule.betweenLine && rule.betweenEvery && piece.piece === 0 && st.n > 0 && qt - st.lineAt >= rule.betweenEvery * 60 && rule.betweenLine in PROMPTS) {
    sp(vr, ctx, rule.betweenLine as PromptKey);
    st.lineAt = qt;
  }
  vr.play(piece.url);
  if (keep) await updateSession(ctx.callSid, { data: { music: { ...st, n: st.n + 1 } } }, ctx.session).catch(() => undefined);
  return vr;
}

const handlers: Record<string, Handler> = {
  // Full voicemail by phone (Abraham, Nov 23, 2026): star 7 4 from the general voicemail
  ...makeVmHandlers({ sp, say, back, url, backLine, when: vmaWhen, update: (sid, patch, s) => updateSession(sid, patch, s), timer: (vr, key) => T(vr, key) }),
  /**
   * Music while a caller waits (Abraham, Nov 17, 2026): one piece at a time, like a radio (src/lib/music.ts). Used as
   * the wait music of a queue: Twilio asks again for the next piece when one ends. place = staff | pay.
   */
  async music(ctx, vr) {
    const place = ctx.query.get("place") === "pay" ? "pay" : "staff";
    // Payment connect (Abraham, Nov 25, 2026): the hold line is the first thing in the pay queue; the next request (it
    // finished playing) marks it done, so the call to Sola joins only after the whole line, never mid-sentence
    const a = place === "pay" ? Number(ctx.query.get("a")) || 0 : 0;
    if (a) {
      const [att] = await db.select({ s: schema.phonepayAttempts.holdStartedAt, d: schema.phonepayAttempts.holdDoneAt }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
      if (att && !att.s) {
        // New plan 9B item 17 (Abraham, Dec 2, 2026): the hold line on or off, and which recording (Sola PhonePay page)
        const hl = payHoldLine(await getSettings());
        if (hl) {
          await db.update(schema.phonepayAttempts).set({ holdStartedAt: new Date() }).where(eq(schema.phonepayAttempts.id, a));
          sp(vr, ctx, hl, undefined, { draftOk: hl === "pay_hold_secure" });
          return vr;
        }
        const now = new Date();
        await db.update(schema.phonepayAttempts).set({ holdStartedAt: now, holdDoneAt: now }).where(eq(schema.phonepayAttempts.id, a)); // no line: Sola joins as soon as it is ready
      }
      if (att && !att.d) {
        await db.update(schema.phonepayAttempts).set({ holdDoneAt: new Date() }).where(eq(schema.phonepayAttempts.id, a));
        await pushPayLegJoin(a);
      }
      // Deep check Nov 30 15:00 C9: a caller still waiting here after 5 minutes was never joined (the Sola call's status
      // callback was lost): they leave the queue, and its action (phonepay-done) checks Sola for a charge, as the staff
      // hold queue has its own limit; never music forever
      if (Number(ctx.body.QueueTime ?? 0) > PAY_QUEUE_MAX_SECONDS) {
        await track(ctx.callSid, "step", `Card payment: still waiting for the Sola line after ${ctx.body.QueueTime} seconds, the wait ended`, { attempt: a }).catch(() => undefined);
        vr.leave();
        return vr;
      }
    }
    return musicTurn(ctx, vr, place);
  },

  async incoming(ctx, vr) {
    // Blocked callers (Settings → Caller blocking) get a busy signal before anything else, and no session.
    const callSettings = (await getSettings()) as Record<string, unknown>;
    const blocked = matchBlock(ctx.from, parseBlockList(String(callSettings.blockedCallers || "")), withheldWords(callSettings));
    if (blocked) {
      console.log(`[hotline] blocked caller ${ctx.from ?? "withheld"} (${blocked.pattern})`);
      // New plan 9C item 32 (Abraham, Dec 2, 2026): busy (default, today), a line and the end, or the voicemail
      const rule = blockedCallerRule(callSettings);
      if (rule.action === "line" && rule.line in PROMPTS) {
        sp(vr, ctx, rule.line as PromptKey);
        vr.hangup();
      } else if (rule.action === "voicemail") {
        await ensureSession(ctx.callSid, ctx.from);
        await track(ctx.callSid, "step", `Blocked caller (${blocked.pattern}): voicemail`).catch(() => undefined);
        vr.redirect({ method: "POST" }, url("voicemail"));
      } else vr.reject({ reason: "busy" });
      return vr;
    }
    await ensureSession(ctx.callSid, ctx.from);
    // Idea #15 (Admin "phoneTestCallMode", off): the Owner's test numbers walk every path with no order and no charge
    if (isTestCall(callSettings as Record<string, unknown>, ctx.from)) {
      await updateSession(ctx.callSid, { data: { testCall: true } });
      await track(ctx.callSid, "step", "Test call (no order, no charge)").catch(() => undefined);
      if (testAnnounce(callSettings as Record<string, unknown>)) sp(vr, ctx, "test_call_start", undefined, { draftOk: true });
    }
    // Shabbes and Yom Tov (Abraham, Nov 14, 2026, choice A): the whole hotline is closed. A closed greeting with the
    // day and time we open again, then the tone; every message goes to the general voicemail (key 9's box), without
    // that box's own greeting. Draft wording: on preview now, on the live line once Abraham approves it.
    const closed = await hotlineClosed(ctx, vr);
    if (closed) return closed;
    // Closing line (Abraham, Dec 1, 2026, 11:35 PM ET): new callers from the closing moment (16 minutes before shkiah)
    // hear the existing closed greeting, as on Shabbes
    {
      const { cut } = await phoneCutoff();
      if (cut.cut) {
        const shut = await hotlineClosed(ctx, vr, 0, { locked: true, reason: cut.reason, opensAt: cut.opensAt });
        if (shut) return shut;
      }
    }
    // Call-back line (Abraham, Dec 1, 2026, 11:46 PM ET): this number has an order the closing line reserved: that first
    if (ctx.query.get("cb") !== "1" && (await closingHeldOrders(ctx))) return back(vr, "callback");
    // Call recording (off unless the Owner turns it on): the greeting, then the notice; recording starts only after
    // the notice, then the rest of the start of the call. Recording only with its notice (Abraham, Nov 16, 2026).
    if ((await getSettings()).callRecording && !promptWaiting(ctx.prompts, "recording_notice")) {
      sp(vr, ctx, "greeting");
      halfPause(vr);
      sp(vr, ctx, "recording_notice");
      return back(vr, "record-start");
    }
    // The greeting is part of the main menu so callers can press a key at any time, even during the greeting.
    return back(vr, "menu", { first: 1 });
  },

  /**
   * Closing line keys (Abraham, Dec 1, 2026, 11:35 PM ET): 1 = the existing payment-link steps (text or email), the
   * order stays held; star = the whole line once more, then the call ends; another key: "A good Shabbes!" and the end.
   */
  async "closing-key"(ctx, vr) {
    const line = ctx.session?.data.closingLine;
    const d = ctx.body.Digits;
    const reason = line?.reason === "Yom Tov" ? "Yom Tov" : "Shabbes";
    if (line && d === "1") {
      await updateSession(ctx.callSid, { data: { closingLink: 1 } }, ctx.session);
      await track(ctx.callSid, "step", `${reason} closing line: key 1, the payment link`).catch(() => undefined);
      // the order is priced first when the call had not reached checkout (the name and address steps if missing)
      const placed = (await db.select({ id: orders.id, status: orders.status }).from(orders).where(inArray(orders.id, line.ids))).find((o) => o.status === "PENDING_PAYMENT");
      if (placed) return back(vr, "paylink", { o: placed.id });
      return back(vr, "finalize");
    }
    if (line && d === "*" && Number(ctx.query.get("r") || 0) < 1) {
      closingLine(vr, ctx, reason, new Date(line.until), 1, await closingNwd(ctx, reason));
      return vr;
    }
    sp(vr, ctx, reason === "Yom Tov" ? "yt_closing_p5" : "closing_p5");
    vr.hangup();
    return vr;
  },

  /** Call-back line (Abraham, Dec 1, 2026, 11:46 PM ET): 1 = that held order's payment step; no key = the main menu. */
  async callback(ctx, vr) {
    const held = await closingHeldOrders(ctx);
    if (!held) return back(vr, "incoming", { cb: 1 });
    const g = keypad(vr, url("callback-choice"));
    sp(g, ctx, held.reason === "Yom Tov" ? "callback_yomtov" : "callback_shabbes");
    return back(vr, "incoming", { cb: 1 }); // no key: the normal start of the call and the main menu (order still held)
  },

  async "callback-choice"(ctx, vr) {
    const held = ctx.body.Digits === "1" ? await closingHeldOrders(ctx) : null;
    if (!held) return back(vr, "incoming", { cb: 1 });
    // New plan (WF p.5, RS 10.2: confirm identity before private details): Admin "callbackVerify", "none" = today
    const how = callbackVerifyMode(await getSettings(), ctx.prompts);
    if (how !== "none") return back(vr, "callback-verify");
    return callbackTakeOver(ctx, vr, held);
  },
  /* (the takeover itself is callbackTakeOver, below the steps) */

  /** New plan WF p.5: the identity check before the held order's saved details are used (off by default). */
  async "callback-verify"(ctx, vr) {
    const how = callbackVerifyMode(await getSettings(), ctx.prompts);
    if (how === "none") return back(vr, "incoming", { cb: 1 });
    const g = keypad(vr, url("callback-verify-check"), { numDigits: 8, finishOnKey: "#", timeout: T(vr, "timerPhoneDigits") });
    sp(g, ctx, how === "order" ? "callback_verify_order" : "callback_verify_house");
    return back(vr, "incoming", { cb: 1 }); // nothing typed: the normal start of the call (the order stays held)
  },

  async "callback-verify-check"(ctx, vr) {
    const held = await closingHeldOrders(ctx);
    if (!held) return back(vr, "incoming", { cb: 1 });
    const how = callbackVerifyMode(await getSettings(), ctx.prompts);
    const typed = (ctx.body.Digits ?? "").replace(/\D/g, "");
    const [o] = await db.select({ addr: orders.deliveryAddress }).from(orders).where(eq(orders.id, held.ids[0])).limit(1);
    const ok = how === "none" || (typed.length > 0 && callbackVerifyMatch(how, typed, orderNumber(held.ids[0]), o?.addr ?? String(held.data.address ?? "")));
    await track(ctx.callSid, "step", `Call-back line: identity check (${how}) ${ok ? "matched" : "did not match"}`);
    if (!ok) {
      sp(vr, ctx, "callback_verify_fail");
      return back(vr, "ring", { k: 4 }); // customer service, as key 0 in the bookings menu
    }
    return callbackTakeOver(ctx, vr, held);
  },

  /** After the recording notice: start recording the call, then the main menu. */
  async "record-start"(ctx, vr) {
    const ok = await startRecording(ctx.callSid);
    await updateSession(ctx.callSid, { data: { recording: ok } }, ctx.session);
    return back(vr, "menu", { first: 1, gr: 1 }); // gr: the greeting already played (before the notice)
  },

  /** Twilio: a call recording finished. Saved on the call for the call log (recording itself stays in Twilio). */
  async "call-recording"(ctx, vr) {
    if (ctx.body.RecordingStatus === "completed" && ctx.body.RecordingSid) {
      await updateSession(ctx.callSid, { data: { recordingSid: ctx.body.RecordingSid, recordingUrl: ctx.body.RecordingUrl ?? null } }, ctx.session);
      // A24: typed up afterwards when Admin "callTranscriptionOn" is on (Off; costs money per minute)
      const { callTranscriptionOn, transcribeCallRecording } = await import("@/lib/call-recording");
      if (callTranscriptionOn((await getSettings()) as Record<string, unknown>)) {
        const { runLater } = await import("@/lib/speech-to-text");
        runLater(() => transcribeCallRecording(ctx.callSid));
      }
    }
    return vr;
  },

  /**
   * The start of the call and the main menu (Abraham, Nov 16, 2026). With ?first=1 (only the incoming call): the
   * greeting, the call recording notice (only when recording is on; played before this step, see incoming), the
   * office closed line (only when closed) and the catalog offer, then the main menu prompt. Every other time the menu
   * plays (star, after the hours, back to the main menu, a wrong key, no key) only the main menu prompt plays.
   * All of it is inside one Gather, so any key works at any time. After the last line it waits 3 seconds; after 3
   * plays with no key the disconnect line plays and the call ends.
   */
  async menu(ctx, vr) {
    // Idea #9 (Admin "phoneVipAction", off): a listed number rings the staff line at once (after the Shabbos and closing
    // checks and the recording notice, which come before the main menu)
    if (ctx.query.get("first") === "1") {
      const vip = vipRoute(ctx.session?.fromNumber ?? ctx.from, (await getSettings()) as Record<string, unknown>);
      if (vip) {
        if (vip.greet && ctx.query.get("gr") !== "1") sp(vr, ctx, "greeting");
        await track(ctx.callSid, "step", `VIP caller: ring line ${vip.k}`, { note: vip.rule.note }, "menu");
        return back(vr, "ring", { k: vip.k });
      }
    }
    // P33: "How callers reach new extensions" (Operator Only today: nothing here changes)
    const ext33 = newExtLive((await getSettings()) as Record<string, unknown>, ctx.prompts);
    // Abraham: menus are keys only (no speech). finishOnKey "" makes # arrive as a key, so # is an invalid choice.
    // P33 option 3 only: the caller may type a whole extension number, finished by pound or the usual wait.
    const g = vr.gather({
      input: ["dtmf"],
      ...(ext33 === "typed" ? { finishOnKey: "#" } : { numDigits: 1, finishOnKey: "" }),
      timeout: T(vr, "timerMenuWait"), // Abraham: 3 seconds after the last line, then the menu plays again
      action: url("menu-choice", { np: ctx.query.get("np") || undefined, t0: ctx.query.get("t0") || Date.now() }),
      method: "POST",
    });
    if (ctx.query.get("first") === "1") {
      if (ctx.query.get("gr") !== "1") {
        sp(g, ctx, "greeting");
        halfPause(g);
      }
      // Idea #12 (Admin "phoneHolidayGreeting", off): a short wish for the day after the greeting (draft lines)
      {
        const hl = holidayGreetingLine((await getSettings()) as Record<string, unknown>, localISO(calendarNow()));
        if (hl && !promptWaiting(ctx.prompts, hl as PromptKey)) {
          sp(g, ctx, hl as PromptKey);
          halfPause(g);
        }
      }
      // Booking by phone is available 24/7; outside office hours callers are told the office is closed.
      const open = officeOpenNow(new Date(), await getSettings());
      // Call journey (Abraham): what the system decided about office hours for this call
      await track(ctx.callSid, "step", open ? "Office open" : "Office closed", { open });
      if (!open) await updateSession(ctx.callSid, { data: { closedAtStart: true } }, ctx.session); // P-D
      if (!open) {
        sp(g, ctx, "office_closed");
        halfPause(g);
      }
    }
    // P-A: "For your order status, press 5." for a caller whose number matches an upcoming or recent order
    const osKey = await orderStatusLive(ctx);
    if (osKey) {
      let ids = ctx.session?.data.orderStatusIds;
      if (!ids || ctx.query.get("first") === "1") {
        ids = await callerStatusOrderIds(usPhone(ctx.session?.fromNumber ?? ctx.from), (await getSettings()) as Record<string, unknown>);
        await updateSession(ctx.callSid, { data: { orderStatusIds: ids } }, ctx.session);
      }
      if (ids.length) {
        sp(g, ctx, "order_status_offer", { key: spokenKey(osKey) });
        halfPause(g);
      }
    }
    spLines(g, ctx, "main_menu");
    // Idea #2 (Dec 4, 2026, off): "On any other menu, to hear it again, press {key}." (draft; Admin "phoneRepeatHint")
    {
      const st = (await getSettings()) as Record<string, unknown>;
      const rk = repeatKey(st);
      if (rk && String(st.phoneRepeatHint ?? "off") === "menu" && !promptWaiting(ctx.prompts, "repeat_hint")) sp(g, ctx, "repeat_hint", { key: repeatKeyWords(rk) });
    }
    // PH-01 (b): with key 8 on the schools line, its approved line plays after the main menu (never while it waits)
    if (String((await getSettings()).mainKey8Action ?? "catalog") === "schools" && !promptWaiting(ctx.prompts, "main_key8_schools")) sp(g, ctx, "main_key8_schools");
    // PH-15 (b, d): the pound line plays only once approved, with Reached by on the key or the small menu
    if (ext33 === "menu_key") sp(g, ctx, "ext33_menu_key");
    else if (ext33 === "typed") sp(g, ctx, "ext33_typed");
    else if (extKeyLive((await getSettings()) as Record<string, unknown>, (k) => promptWaiting(ctx.prompts, k))) sp(g, ctx, "ext_main_key");
    return menuNoChoice(vr, ctx);
  },

  /** PH-01 (c): main menu key 8 as a small menu: 1 the catalog, 2 schools, corporate events and organizations. */
  async "key8-menu"(ctx, vr) {
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("key8-choice"), method: "POST" });
    sp(g, ctx, "main_key8_submenu");
    if (!promptWaiting(ctx.prompts, "main_key8_submenu")) sp(g, ctx, "catalog_back_to_menu"); // the approved shared star line (Nov 30, 2026)
    return back(vr, "menu");
  },

  async "key8-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    await track(ctx.callSid, "step", `Key 8 menu: ${d === "1" ? "catalog" : d === "2" ? "schools, corporate events and organizations" : d === "*" ? "back to the main menu" : "not a menu choice"}`, { key: d ?? "" }, "key8-choice");
    if (d === "1") {
      if (ctx.session?.data.catalogFromBook) await updateSession(ctx.callSid, { data: { catalogFromBook: false } }, ctx.session);
      return back(vr, "catalog");
    }
    if (d === "2") return back(vr, "ring", { k: "8" });
    if (d === "*") return back(vr, "menu");
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "key8-menu");
  },

  /** P-A: one order's status (the nearest first), then the options; key 3 hears the next order. */
  async "order-status"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const ids = ctx.session?.data.orderStatusIds ?? [];
    let i = Math.max(0, Number(ctx.query.get("i") || 0));
    let f: Awaited<ReturnType<typeof orderStatusFacts>> = null;
    for (; i < ids.length && !f; ) if (!(f = await orderStatusFacts(ids[i], s))) i++;
    if (!f || !(await orderStatusLive(ctx))) {
      // the orders changed during the call (or the switch was turned off): the main menu, as after any key
      await track(ctx.callSid, "step", "Order status: no order to read", {}, "order-status");
      return back(vr, "menu");
    }
    await track(ctx.callSid, "step", `Order status: order ${f.orderId}`, { i }, "order-status");
    // Idea #7 (Admin "phonePayBalance", off): an order still waiting for payment can be paid now on key 4 (the usual
    // card payment steps, with the payment link on 0 as at checkout)
    const p = (await payBalanceLive(ctx, f.orderId)) ? 1 : undefined;
    // Idea #5 (Admin "phoneReschedule", off; needs Abraham's approval): key 6 moves the order to another date
    const r = (await rescheduleLive(ctx, f.orderId)) ? 1 : undefined;
    // Idea #6 (Admin "phoneAddToOrder", off; needs Abraham's approval): key 7 adds an item with customer service
    const a = (await addToOrderLive(ctx, f.orderId)) ? 1 : undefined;
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("order-status-choice", { i, p, r, a, t0: Date.now() }), method: "POST" });
    sp(g, ctx, "order_status_order", { date: spokenDate(f.eventDate), items: itemsAnd(f.items) });
    if (f.window?.to) sp(g, ctx, "order_status_window", { from: f.window.from, to: f.window.to });
    else if (f.window) sp(g, ctx, "order_status_window_from", { from: f.window.from });
    if (f.balanceCents > 0) sp(g, ctx, "order_status_owed", { balance: spokenMoney(f.balanceCents) });
    else sp(g, ctx, "order_status_paid");
    sp(g, ctx, f.signed ? "order_status_signed" : "order_status_not_signed");
    halfPause(g);
    if (i + 1 < ids.length) sp(g, ctx, "order_status_next_option");
    if (p) sp(g, ctx, "order_status_pay_option");
    if (r) sp(g, ctx, "rs_option");
    if (a) sp(g, ctx, "add_option");
    sp(g, ctx, "order_status_options");
    return repeatMenu(vr, ctx, "order-status-options", { i, p, r, a }, true);
  },

  /** P-A: the options again (after a wrong key or no key). */
  "order-status-options"(ctx, vr) {
    const i = Math.max(0, Number(ctx.query.get("i") || 0));
    const p = ctx.query.get("p") === "1" ? 1 : undefined;
    const r = ctx.query.get("r") === "1" ? 1 : undefined;
    const a = ctx.query.get("a") === "1" ? 1 : undefined;
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("order-status-choice", { i, p, r, a, np: ctx.query.get("np") || undefined, t0: ctx.query.get("t0") || Date.now() }), method: "POST" });
    if (i + 1 < (ctx.session?.data.orderStatusIds ?? []).length) sp(g, ctx, "order_status_next_option");
    if (p) sp(g, ctx, "order_status_pay_option");
    if (r) sp(g, ctx, "rs_option");
    if (a) sp(g, ctx, "add_option");
    sp(g, ctx, "order_status_options");
    return repeatMenu(vr, ctx, "order-status-options", { i }, true);
  },

  async "order-status-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    const i = Math.max(0, Number(ctx.query.get("i") || 0));
    const more = i + 1 < (ctx.session?.data.orderStatusIds ?? []).length;
    await track(ctx.callSid, "step", `Order status: ${d === "1" ? "again" : d === "2" ? "customer service" : d === "3" && more ? "next order" : d === "*" ? "back to the main menu" : d ? "not a choice" : "no key"}`, { key: d ?? "" }, "order-status-choice");
    if (!d) return repeatMenu(vr, ctx, "order-status-options", { i }, true);
    if (d === "1") return back(vr, "order-status", { i });
    if (d === "2") return back(vr, "ring", { k: "4" }); // customer service, as main menu key 3
    if (d === "3" && more) return back(vr, "order-status", { i: i + 1 });
    if (d === "*") return back(vr, "menu");
    // Idea #7: key 4 pays an order still waiting for payment (checked again now: paid or changed = the order again)
    if (d === "4" && ctx.query.get("p") === "1") {
      const id = (ctx.session?.data.orderStatusIds ?? [])[i];
      if (id && (await payBalanceLive(ctx, id))) {
        await track(ctx.callSid, "step", `Order status: pay now (order ${id})`, { o: id }, "order-status-choice");
        return back(vr, "phonepay-go", { o: id });
      }
      return back(vr, "order-status", { i });
    }
    // Idea #5: key 6 moves the order to another date (checked again now)
    if (d === "6" && ctx.query.get("r") === "1") {
      const id = (ctx.session?.data.orderStatusIds ?? [])[i];
      if (id && (await rescheduleLive(ctx, id))) return back(vr, "rs-date", { i });
      return back(vr, "order-status", { i });
    }
    // Idea #6: key 7: the order is noted on the call, staff get an email, and customer service is rung to add the item
    if (d === "7" && ctx.query.get("a") === "1") {
      const id = (ctx.session?.data.orderStatusIds ?? [])[i];
      if (!id || !(await addToOrderLive(ctx, id))) return back(vr, "order-status", { i });
      const sx = (await getSettings()) as Record<string, unknown>;
      await updateSession(ctx.callSid, { data: { addReq: { orderId: id, at: Date.now() } } }, ctx.session);
      await track(ctx.callSid, "step", `Order status: add an item to order ${id} (customer service)`, { o: id }, "order-status-choice");
      const who = formatPhone(ctx.session?.fromNumber ?? ctx.from ?? "") || "a hidden number";
      await alertStaff(`${who} wants to add an item to order ${id} by phone; the call is being put through to customer service.`, { phoneRescheduleAlert: sx.phoneAddToOrderAlert ?? "email" }, ctx.callSid);
      sp(vr, ctx, "add_connect");
      return back(vr, "ring", { k: "4" });
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "order-status-options", { i, p: ctx.query.get("p") === "1" ? 1 : undefined, r: ctx.query.get("r") === "1" ? 1 : undefined, a: ctx.query.get("a") === "1" ? 1 : undefined });
  },

  /** P23: the order line at once (no menu before it), then the approved options. */
  async "key5-info"(ctx, vr) {
    // P36: the caller check first (once per call), when it is on and its words are approved
    if (!ctx.session?.data.idOk && (await callerCheckOn(ctx))) return back(vr, (await key5Order(ctx, { callerOnly: true })) ? "id-house" : "id-other");
    const found = await key5Order(ctx);
    if (!found) return back(vr, "ring", { k: "6" }); // the order changed during the call: the line rings as today
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("key5-choice", { t0: Date.now() }), method: "POST" });
    sp(g, ctx, found.line, found.vars);
    halfPause(g);
    sp(g, ctx, "key5_options");
    return repeatMenu(vr, ctx, "key5-options", {}, true);
  },

  /** P36: from the order's own phone: the delivery house number first, then pound. */
  "id-house"(ctx, vr) {
    const g = keypad(vr, url("id-house-got", { t: ctx.query.get("t") || undefined }), { numDigits: 8, timeout: T(vr, "timerAddressDigits"), finishOnKey: "#" });
    sp(g, ctx, "id_house_enter");
    return repeatMenu(vr, ctx, "id-house", ctx.query.get("t") ? { t: ctx.query.get("t")! } : {});
  },

  async "id-house-got"(ctx, vr) {
    const d = (ctx.body.Digits ?? "").replace(/#$/, "");
    if (d.startsWith("*")) return back(vr, "menu");
    const found = await key5Order(ctx, { callerOnly: true });
    const [o] = found ? await db.select({ deliveryAddress: schema.orders.deliveryAddress }).from(schema.orders).where(eq(schema.orders.id, found.orderId)) : [];
    const ok = Boolean(d) && houseOf(o?.deliveryAddress) === d.toLowerCase();
    await track(ctx.callSid, "step", ok ? "Caller check: house number matched" : "Caller check: house number did not match", {}, "id-house-got");
    if (ok && found) {
      await updateSession(ctx.callSid, { data: { idOk: true, key5OrderId: found.orderId } }, ctx.session);
      return back(vr, "key5-info");
    }
    if (!ctx.query.get("t")) {
      sp(vr, ctx, "not_valid");
      return back(vr, "id-house", { t: 1 });
    }
    sp(vr, ctx, "id_not_found");
    return back(vr, "ring", { k: "6" }); // a second miss: line 6 rings, as for a caller with no order today
  },

  /** P36: from another phone: the order's phone number or the delivery house number, then pound. */
  "id-other"(ctx, vr) {
    const ph = ctx.query.get("ph") === "1";
    const g = keypad(vr, url("id-other-got", { ph: ph ? 1 : undefined, h: ctx.query.get("h") || undefined }), { numDigits: 11, timeout: T(vr, "timerAddressDigits"), finishOnKey: "#" });
    sp(g, ctx, ph ? "id_phone_needed" : "id_other_enter");
    return repeatMenu(vr, ctx, "id-other", ph ? { ph: "1", h: ctx.query.get("h") ?? "" } : {});
  },

  async "id-other-got"(ctx, vr) {
    const d = (ctx.body.Digits ?? "").replace(/#$/, "");
    if (d.startsWith("*")) return back(vr, "menu");
    const house = ctx.query.get("h") ?? "";
    const digits = d.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    let orderId: number | null = null;
    if (digits.length === 10) {
      const viaPhone = await nearestOrderId(`+1${digits}`);
      if (viaPhone && house) {
        // after a shared house number: the order at that house for this phone number
        const c = await customerByPhone(`+1${digits}`);
        orderId = (await ordersByHouse(house)).find((o) => c && o.customerId === c.id)?.id ?? null;
      } else orderId = viaPhone;
    } else if (d && ctx.query.get("ph") !== "1") {
      const list = await ordersByHouse(d);
      if (list.length > 1) return back(vr, "id-other", { ph: 1, h: d }); // more than one order: the phone number instead
      orderId = list[0]?.id ?? null;
    }
    await track(ctx.callSid, "step", orderId ? "Caller check: order found" : "Caller check: no order found", {}, "id-other-got");
    if (orderId) {
      await updateSession(ctx.callSid, { data: { idOk: true, key5OrderId: orderId } }, ctx.session);
      return back(vr, "key5-info");
    }
    sp(vr, ctx, "id_not_found");
    return back(vr, "ring", { k: "6" }); // no order: line 6 rings, as today
  },

  /** P23: the options again (after a wrong key or no key). */
  "key5-options"(ctx, vr) {
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("key5-choice", { np: ctx.query.get("np") || undefined, t0: ctx.query.get("t0") || Date.now() }), method: "POST" });
    sp(g, ctx, "key5_options");
    return repeatMenu(vr, ctx, "key5-options", {}, true);
  },

  async "key5-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    await track(ctx.callSid, "step", `Key 5 order info: ${d === "1" ? "again" : d === "2" ? "customer service" : d === "*" ? "back to the main menu" : d ? "not a choice" : "no key"}`, { key: d ?? "" }, "key5-choice");
    if (!d) return repeatMenu(vr, ctx, "key5-options", {}, true);
    if (d === "1") return back(vr, "key5-info");
    if (d === "2") return back(vr, "ring", { k: "4" }); // customer service, as main menu key 3
    if (d === "*") return back(vr, "menu"); // the main menu without the greeting
    sp(vr, ctx, "not_valid");
    return back(vr, "key5-options"); // as the main menu: a wrong key starts the count again
  },

  async "menu-choice"(ctx, vr) {
    const typed = await ext33Typed(ctx, vr, ctx.body.Digits); // keys only (Abraham); P33 option 3: a typed extension number
    if (typed.vr) return typed.vr;
    const d = typed.d;
    if (!d) return menuNoChoice(vr, ctx);
    // P-A: the order status key, for a caller who heard the offer (an order matched the number)
    if ((d === "5" || d === "#") && ctx.session?.data.orderStatusIds?.length && (await orderStatusLive(ctx)) === d) {
      await track(ctx.callSid, "step", `Main menu key ${d}: order status`, { key: d }, "menu-choice");
      return back(vr, "order-status", { i: 0 });
    }
    // Call analytics: remember each valid main-menu choice (not shown to callers, nothing spoken)
    if (/^[0-9*]$/.test(d) && ctx.session) {
      await updateSession(ctx.callSid, { data: { menuKeys: [...(ctx.session.data?.menuKeys ?? []), d], ringLine: undefined } }, ctx.session);
    }
    await track(ctx.callSid, "step", `Main menu key ${d}: ${MAIN_KEY_LABELS[d] ?? "not a menu choice"}`, { key: d }, "menu-choice");
    switch (d) {
      case "*": // Abraham (Nov 16, 2026): star replays the main menu prompt, without the greeting
        return back(vr, "menu");
      case "1":
        return back(vr, "book");
      case "2": // Abraham W: instructions for each type of attraction
        return back(vr, "instructions"); // the key 2 menu always plays (Nov 25, 2026, 1:08 PM)
      case "3": // customer service: the line (ring list, voicemail, alerts) that was key 4
        return back(vr, "ring", { k: "4" });
      // Nov 19, 2026 (Hark for Abraham): 4 = issues during your rental, 5 = delivery and pickup, 6 = learn about our
      // rentals. The lines keep their ring lists, voicemail boxes and names (stored as lines 5 and 6).
      case "4":
        return back(vr, "ring", { k: "5" });
      // P23 (Admin "key5OrderInfo", on by Abraham's Dec 3 rule once its tests passed): the caller's nearest upcoming
      // order first; no order, a hidden number or the switch off: line 6 rings as today
      case "5": if ((await getSettings()).key5OrderInfo === true && ((await key5Order(ctx, { callerOnly: true })) || (await callerCheckOn(ctx)))) return back(vr, "key5-info");
        return back(vr, "ring", { k: "6" });
      case "6":
        return back(vr, "learn");
      case "0":
        return back(vr, "ring", { k: d });
      case "8": { // catalog by text or email
        // PH-01: Admin "mainKey8Action" (default "catalog", today). "schools" and "submenu" turn on only once their
        // line is approved (main_key8_schools / main_key8_submenu); until then key 8 stays the catalog
        const k8 = String((await getSettings()).mainKey8Action ?? "catalog");
        if (k8 === "schools" && !promptWaiting(ctx.prompts, "main_key8_schools")) return back(vr, "ring", { k: "8" });
        if (k8 === "submenu" && !promptWaiting(ctx.prompts, "main_key8_submenu")) return back(vr, "key8-menu");
      }
        if (ctx.session?.data.catalogFromBook) await updateSession(ctx.callSid, { data: { catalogFromBook: false } }, ctx.session); // V21
        return back(vr, "catalog");
      case "7": // hours of operation, read from Admin (never rings the operator)
        return back(vr, "hours");
      case "9": {
        // P8 alternative (Admin "phoneKey9Mode", "voicemail" = today): "ring_in_hours" rings customer service (line 4)
        // while the office is open; closed, the feedback box as today
        const s9 = await getSettings();
        // audit: only when customer service itself rings now, so a closed line 4 never sends feedback to its voicemail box
        if (String((s9 as Record<string, unknown>).phoneKey9Mode ?? "voicemail") === "ring_in_hours" && officeOpenNow(new Date(), s9) && ringListFor(s9, "4").targets.length > 0 && (await lineRingsNowFor("4", s9))) return back(vr, "ring", { k: "4" });
        return back(vr, "voicemail", { x: "9" }); // feedback and comments: its own box, greeting and confirmation
      }
      case "#": // PH-15: added extensions, only once their line is approved (today: not a menu choice)
        // P33 option 2: the new extensions key (pound), only with Abraham's approved words
        if (newExtLive((await getSettings()) as Record<string, unknown>, ctx.prompts) === "menu_key" && String((await getSettings()).extMainKey ?? "#").trim() === "#") return back(vr, "ext33-pick");
        if (extKeyLive((await getSettings()) as Record<string, unknown>, (k) => promptWaiting(ctx.prompts, k))) return back(vr, "ext-pick");
        sp(vr, ctx, "not_valid");
        return back(vr, "menu");
      default:
        // Abraham: any key with no action says this, then the main menu plays again
        sp(vr, ctx, "not_valid");
        return back(vr, "menu");
    }
  },

  /** A menu played with no key: again, until 3 plays AND 20 seconds have passed; then goodbye. */
  async "no-key"(ctx, vr) {
    const np = Number(ctx.query.get("np") || 0);
    const t0 = Number(ctx.query.get("t0")) || Date.now();
    if (await cartSilence(ctx)) return (await disconnectCheckDue(t0)) ? disconnectCheck(vr, ctx) : toStep(vr, ctx, { np, t0 });
    if (np >= T(vr, "timerMenuPlays") && Date.now() - t0 >= T(vr, "timerMenuMinSeconds") * 1000) {
      // New plan 9A item 1: the line and the ending are chosen in Admin (default: no_input_final, hang up); a voicemail
      // waiting for 1, 2 or 3 is kept when the call ends
      const rules = NO_KEY.get(ctx.prompts);
      return endingAfter(vr, ctx, rules?.menuEnding ?? "hangup", rules ? rules.menuEndLine : "no_input_final", "Main menu, no key");
    }
    return toStep(vr, ctx, { np, t0 });
  },

  /**
   * No key (Abraham, Nov 22, 2026, every key menu but the main menu): "We did not get your choice. Please try again."
   * and the same screen again. The call ends only after 1 full minute with no key, counted from when the screen first
   * finished playing (never mid-play), with the goodbye line.
   */
  async idle(ctx, vr) {
    const nk = Number(ctx.query.get("nk")) || Date.now() - T(vr, "timerNoKey") * 1000;
    // Items in the cart (Abraham, Nov 26, 2026): no 1-minute end; after the Admin silence time, the disconnect check
    if (await cartSilence(ctx)) {
      if (await disconnectCheckDue(nk)) return disconnectCheck(vr, ctx);
      sp(vr, ctx, "no_choice");
      return toStep(vr, ctx, { nk });
    }
    // New plan 9A item 2: the no-key line, the ending and its line from Admin (this screen's own, else the default)
    const rules = NO_KEY.get(ctx.prompts);
    const own = rules?.screens[ctx.query.get("to") || "menu"];
    if (Date.now() - nk >= T(vr, "timerNoKeyEnd") * 1000) {
      const endLine = own?.endLine !== undefined ? (own.endLine === "none" ? null : own.endLine) : rules ? rules.endLine : "no_input_final";
      return endingAfter(vr, ctx, own?.ending ?? rules?.ending ?? "hangup", endLine, `No key on ${ctx.query.get("to") || "menu"}`);
    }
    const noKeyLine = own?.line !== undefined ? (own.line === "none" ? null : own.line) : rules ? rules.noKeyLine : "no_choice";
    if (noKeyLine) sp(vr, ctx, noKeyLine as PromptKey);
    return toStep(vr, ctx, { nk });
  },

  /** Box 30, any key after the hold check: the items are held again and the caller is back on the same step. */
  async "cart-hold-key"(ctx, vr) {
    const taken = await reholdCart(ctx);
    await track(ctx.callSid, "step", taken ? "Cart hold check: a key was pressed; an item was taken meanwhile" : "Cart hold check: a key was pressed, items held again");
    if (taken) return back(vr, "booked", { p: taken.p, d: taken.d }); // the usual item-taken screen for that item
    return toStep(vr, ctx);
  },

  /** Box 30, no key after the hold check: release the items, the three goodbye pieces, and the call ends. */
  async "cart-hold-release"(ctx, vr) {
    const n = await releaseCart(ctx);
    await track(ctx.callSid, "step", `Cart hold check: no key; ${n} rental day(s) released, call ended`);
    sp(vr, ctx, "cart_hold_released");
    sp(vr, ctx, "goodbye_thanks_calling");
    sp(vr, ctx, "goodbye_bye_for_now");
    vr.hangup();
    return vr;
  },

  /** The disconnect check (Abraham, Nov 26, 2026): any key returns the caller to the exact step they were on. */
  async "disconnect-key"(ctx, vr) {
    await track(ctx.callSid, "step", "Disconnect check: a key was pressed, back to the same step");
    return toStep(vr, ctx);
  },

  /** P30: a key after the cart hold warning (the key already renewed the hold): back to the same step. */
  async "cart-warn-key"(ctx, vr) {
    await track(ctx.callSid, "step", "Cart hold warning: a key was pressed, items kept");
    return toStep(vr, ctx);
  },

  /** Old links (the 9-minute warning is gone): back to the same step. */
  "idle-key"(ctx, vr) {
    return toStep(vr, ctx);
  },

  /* ---- Key 8 (Abraham, Phone Menu v3): our catalog by text or email. Never a promo sign-up. ---- */

  catalog(ctx, vr) {
    // Deep check Nov 29 (03:00 T32): reached from the bookings menu (f=book), star goes back there, not to the main menu
    const f = ctx.query.get("f") === "book" || ctx.session?.data.catalogFromBook ? "book" : undefined;
    const g = keypad(vr, url("catalog-choice", { f }));
    menuRun(g, ctx, "catalog_menu", ["catalog_menu", "star"]);
    return repeatMenu(vr, ctx, "catalog", { f });
  },

  async "catalog-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    const f = ctx.query.get("f") === "book" || ctx.session?.data.catalogFromBook ? "book" : undefined;
    if (d === "*") return back(vr, f === "book" ? "book" : "menu"); // "To go back, press star": the menu the caller came from
    // Texting is approved (Twilio A2P, Nov 15, 2026; Abraham, Nov 26, 2026): text always offered; "not yet" only if a send fails
    if (d === "1") return back(vr, "tx-which", { p: "cat" });
    if (d === "2") return back(vr, "catalog-email", { p: "cat" });
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog", { f });
  },

  /** Older links to the key 8 text steps: the shared steps (boxes 142 to 144). */
  "catalog-text"(ctx, vr) {
    return back(vr, "tx-which", { p: "cat" });
  },

  /*
   * Every flow that texts the caller (Abraham, Nov 17, 2026, boxes 142 to 144): p = cat (key 8 catalog) or pay (the
   * payment link, o = the order). The caller's number is never read out.
   */
  "tx-which"(ctx, vr) {
    const p = txPurpose(ctx);
    const o = ctx.query.get("o") ?? undefined;
    const g = keypad(vr, url("tx-which-choice", { p, o }));
    menuRun(g, ctx, "text_which", ["text_which", "star"]);
    return repeatMenu(vr, ctx, "tx-which", { p, o });
  },

  async "tx-which-choice"(ctx, vr) {
    const p = txPurpose(ctx);
    const o = ctx.query.get("o") ?? undefined;
    const d = ctx.body.Digits;
    if (d === "*" && p === "photo") return back(vr, ctx.session?.data.photoBack === "balloon" ? "balloon" : "product", { p: o, again: 1 });
    if (d === "*") return p === "pay" ? back(vr, "paylink", { o }) : p === "conf" ? back(vr, "pay-approved-text", { o }) : p === "promo" ? back(vr, "promo-consent") : back(vr, "catalog");
    if (d === "1") {
      const to = usPhone(ctx.from ?? ctx.session?.fromNumber); // item 14: a hidden or foreign caller ID types a number (the calling number first, as before)
      if (!to && p === "promo") return back(vr, "goodbye"); // Dec 1, 4:47 PM: promotions only for the number calling
      return to ? txSend(ctx, vr, p, to) : back(vr, "tx-enter", { p, o });
    }
    if (d === "2") return p === "promo" ? back(vr, "goodbye") : back(vr, "tx-enter", { p, o }); // Dec 1, 4:47 PM: a typed number never joins promotions
    sp(vr, ctx, "not_valid");
    return back(vr, "tx-which", { p, o });
  },

  "tx-enter"(ctx, vr) {
    const p = txPurpose(ctx);
    const o = ctx.query.get("o") ?? undefined;
    const t = ctx.query.get("t") ?? undefined; // item 57: wrong numbers so far
    const g = keypad(vr, url("tx-heard", { p, o, t }), { numDigits: 11, timeout: T(vr, "timerPhoneDigits"), ...STAR_NOW }); // item 44: star at once
    sp(g, ctx, "text_enter");
    return repeatMenu(vr, ctx, "tx-enter", { p, o, t });
  },

  async "tx-heard"(ctx, vr) {
    const p = txPurpose(ctx);
    const o = ctx.query.get("o") ?? undefined;
    const digits = ctx.body.Digits || "";
    if (digits.includes("*")) return back(vr, "tx-which", { p, o }); // star: one step back
    const e164 = tenDigitNumber(digits);
    if (!e164) {
      sp(vr, ctx, "not_valid");
      // Hotline A item 57: three numbers that are not valid go one step back (this number, another, or email), never
      // the same question without end
      const t = Number(ctx.query.get("t") || 0) + 1;
      if (t >= T(vr, "timerTypedNumberTries")) return back(vr, "tx-which", { p, o });
      return back(vr, "tx-enter", { p, o, t });
    }
    await updateSession(ctx.callSid, { data: { catPhone: e164 } }, ctx.session);
    return back(vr, "tx-heard-again", { p, o });
  },

  /** "I have {number}. If that is correct, press 1. To enter a different number, press 2." */
  "tx-heard-again"(ctx, vr) {
    const p = txPurpose(ctx);
    const o = ctx.query.get("o") ?? undefined;
    const n = ctx.session?.data.catPhone;
    if (!n) return back(vr, "tx-enter", { p, o });
    const g = keypad(vr, url("tx-confirm", { p, o }));
    sp(g, ctx, "text_heard", { number: readBack(n) });
    return repeatMenu(vr, ctx, "tx-heard-again", { p, o });
  },

  async "tx-confirm"(ctx, vr) {
    const p = txPurpose(ctx);
    const o = ctx.query.get("o") ?? undefined;
    const d = ctx.body.Digits;
    const to = ctx.session?.data.catPhone;
    if (d === "1" && to) return txSend(ctx, vr, p, to);
    if (d === "2") return back(vr, "tx-enter", { p, o });
    if (d === "*") return back(vr, "tx-which", { p, o });
    sp(vr, ctx, "not_valid");
    return back(vr, "tx-heard-again", { p, o });
  },

  /** Email: the info@ tip (once that auto-reply is on), then step 1, the first part of the address. */
  async "catalog-email"(ctx, vr) {
    // p = pay: the same email steps for a payment link (Abraham, Nov 17, 2026, box 145); p = cat: the catalog.
    // No p (start over inside the steps): keep what they are for.
    const p = ctx.query.get("p");
    // p = rcpt: the receipt email at checkout (box 35, Nov 25, 2026)
    const forCatalog = p === "cat" || (!p && !ctx.session?.data.emailFor);
    if (forCatalog && infoCatalogAutoreplyOn()) sp(vr, ctx, "catalog_email_info");
    await updateSession(ctx.callSid, { data: { catLocal: "", catDomain: "", ...(p === "pay" ? { emailFor: "pay" as const, payOrder: Number(ctx.query.get("o")) || ctx.session?.data.payOrder } : p === "rcpt" ? { emailFor: "receipt" as const, payOrder: Number(ctx.query.get("o")) || ctx.session?.data.payOrder } : p === "cat" ? { emailFor: undefined } : {}) } }, ctx.session);
    return back(vr, "catalog-part", { part: "local" });
  },

  /**
   * One part of the address (part = local or domain). A key within 3 seconds switches to keypad typing; no key plays
   * a tone and listens for spoken letters. add=1 keeps what was already entered.
   */
  "catalog-part"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const add = ctx.query.get("add") ?? undefined;
    // Deep check Nov 30 06:00 A21: nk (when the caller first went silent here) rides along, so silence ends the call
    // after the Admin no-key time like every other screen, instead of asking again without end
    const nk = ctx.query.get("nk") ?? undefined;
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerCatalogKey"), finishOnKey: "", action: url("catalog-key", { part, add }), method: "POST" });
    sp(g, ctx, part === "domain" ? "catalog_domain" : "catalog_email_local");
    sp(g, ctx, "type_hint"); // Abraham, Nov 24, 2026: every typing step: "To type it with your keypad, press 9."
    vr.play(`${config.baseUrl()}/audio/tone.wav`);
    if (sttActive()) {
      // Speech to text (preview only): record the spoken letters, Google types them up while the soft clip plays
      // Hotline A item 54: star (back), 9 (type it) and pound (done) also end the recording, and each does its job
      vr.record({ maxLength: T(vr, "timerCatalogRecordMax"), timeout: T(vr, "timerCatalogRecordSilence"), playBeep: false, finishOnKey: "#*9", trim: "trim-silence", action: url("catalog-stt-recorded", { part, add, nk }), method: "POST" });
      // Extra check (phone pass 2, #1): nothing said after the tone: Twilio skips the action for an empty recording and
      // runs the next step, so it goes the same way as an empty recording (catalog-stt-recorded), never a hang-up
      return back(vr, "catalog-said", { part, add, empty: 1, nk });
    }
    // Hotline A item 54: one key ends the listening and is passed on (star = back, 9 = type it, pound = done); with
    // finishOnKey "#" a pound was lost and star / 9 were ignored
    const s = vr.gather({ input: ["speech", "dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerCatalogSpeech"), speechTimeout: "auto", language: "en-US", hints: "a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v, w, x, y, z, dot, underscore, dash", action: url("catalog-said", { part, add, nk }), method: "POST" });
    void s;
    return repeatMenu(vr, ctx, "catalog-part", { part, add });
  },

  /** The caller started typing: the directions, then the rest of the keys until pound. */
  async "catalog-key"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const add = ctx.query.get("add") ?? undefined;
    const first = ctx.body.Digits || "";
    // Abraham, Nov 24, 2026: no step starts typing on the first key. 9 = type it; star = one step back; pound = read
    // back what we have; any other key: the wrong-key line and the same question
    if (first === "*") return part === "domain" ? back(vr, "catalog-ending") : emailHome(ctx, vr);
    if (first === "#") return back(vr, "catalog-got", { part });
    if (!first) return back(vr, "catalog-part", { part, add });
    // P22 (Abraham, Dec 3, 2026, 9:49 PM ET): the "start pressing keys" words are gone, so only 9 (the shared
    // "press 9" line) starts typing; any other key: the wrong-key line and the same question (item 53 undone)
    if (first !== "9") {
      sp(vr, ctx, "not_valid");
      return back(vr, "catalog-part", { part, add });
    }
    await updateSession(ctx.callSid, { data: { catKeys: "" } }, ctx.session);
    return back(vr, "catalog-type", { part, add });
  },

  /** Typing the email part: the directions, a short beep, then keys until pound (a key during the directions is the first typed key). */
  "catalog-type"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const add = ctx.query.get("add") ?? undefined;
    const g = vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerEmailSpelling"), action: url("catalog-typed", { part, add }), method: "POST" });
    sp(g, ctx, "type_instructions");
    g.play(`${config.baseUrl()}/audio/tone.wav`);
    return back(vr, "catalog-typed", { part, add });
  },

  async "catalog-typed"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const keep = ctx.query.get("add") === "1" ? catPart(ctx, part) : "";
    if ((ctx.body.Digits ?? "") === "*") return back(vr, "catalog-part", { part, add: ctx.query.get("add") ?? undefined }); // star before typing: back
    // The one keypad decoder for every typing step (Abraham, Nov 24, 2026)
    const text = decodeMultitap(`${ctx.session?.data.catKeys ?? ""}${ctx.body.Digits ?? ""}`.replace(/#/g, ""), "email", keep);
    await updateSession(ctx.callSid, { data: { catKeys: "", [part === "domain" ? "catDomain" : "catLocal"]: text, catStt: undefined } }, ctx.session);
    return back(vr, "catalog-got", { part });
  },

  /** Speech to text for the catalog email (preview only): save the recording, type it up in the background. */
  async "catalog-stt-recorded"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const add = ctx.query.get("add") ?? undefined;
    // pound here is the normal end of the spoken answer (the recording is typed up as before)
    const key = await catalogKeyWhileSaying(ctx, vr, part, add, ctx.body.Digits === "#" ? undefined : ctx.body.Digits);
    if (key) return key;
    const secs = Number(ctx.body.RecordingDuration || 0);
    const nk = ctx.query.get("nk") ?? undefined;
    if (!ctx.body.RecordingUrl || secs < 1) return back(vr, "catalog-said", { part, add, empty: 1, nk });
    const [row] = await db
      .insert(schema.spokenAnswers)
      .values({ callSid: ctx.callSid, field: `catalog_${part}`, recordingSid: ctx.body.RecordingSid || null, recordingUrl: ctx.body.RecordingUrl, durationSec: secs })
      .returning({ id: schema.spokenAnswers.id });
    runLater(() => transcribeAnswer(row.id, CATALOG_LETTER_HINTS));
    vr.play(`${config.baseUrl()}${STT_HOLD_FILE}`);
    return back(vr, "catalog-stt-check", { part, add, a: row.id, w: 1, nk });
  },

  async "catalog-stt-check"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const add = ctx.query.get("add") ?? undefined;
    const a = Number(ctx.query.get("a"));
    const w = Number(ctx.query.get("w") || 1);
    const nk = ctx.query.get("nk") ?? undefined;
    const row = await callSpokenAnswer(ctx, a);
    if (row && row.status === "pending" && w < T(vr, "timerSttHoldClips")) {
      vr.play(`${config.baseUrl()}${STT_HOLD_FILE}`);
      return back(vr, "catalog-stt-check", { part, add, a, w: w + 1, nk });
    }
    return back(vr, "catalog-said", { part, add, a: row?.id, nk });
  },

  async "catalog-said"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    if (!ctx.body.SpeechResult) {
      const key = await catalogKeyWhileSaying(ctx, vr, part, ctx.query.get("add") ?? undefined, ctx.body.Digits);
      if (key) return key;
    }
    const keep = ctx.query.get("add") === "1" ? catPart(ctx, part) : "";
    const typedUp = await callSpokenAnswer(ctx, Number(ctx.query.get("a")));
    const heardAll = spokenLetters(typedUp ? typedUp.text || "" : ctx.body.SpeechResult || "");
    // Hotline A item 55: the whole address said in one go ("john.smith@gmail.com", "john at gmail dot com"): the first
    // part keeps what came before the at symbol, and a good ending after it goes straight to the final check
    const { local, domain } = splitSpokenEmail(heardAll);
    const said = part === "domain" ? (domain ?? local) : local;
    // A21: nothing heard: the usual no-key path (its line, then the same question; ends after the Admin no-key time)
    if (!said && !keep) return idleNoKey(vr, ctx, "catalog-part", { part, add: ctx.query.get("add") ?? undefined });
    const wholeAddress = part === "local" && domain && validDomain(domain) && validLocal(keep + said);
    await updateSession(ctx.callSid, { data: { [part === "domain" ? "catDomain" : "catLocal"]: keep + said, ...(wholeAddress ? { catDomain: domain } : {}), catStt: typedUp ? 1 : undefined } }, ctx.session);
    if (wholeAddress) return back(vr, "catalog-final");
    return back(vr, "catalog-got", { part });
  },

  /** "We got y o s s i. To continue, press pound. To start over, press 1. To add more, press 2." */
  async "catalog-got"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const value = catPart(ctx, part);
    if (!value) {
      sp(vr, ctx, "field_unclear");
      return back(vr, "catalog-part", { part });
    }
    const g = keypad(vr, url("catalog-got-choice", { part }));
    // PH-20: "confirm_ending" = the shared confirm ending and key 3 for add more (its two lines once approved)
    const plan = await catalogGotPlan(ctx);
    const slot = plan.mode === "confirm_ending" ? "catalog_got_heard" : "catalog_got";
    const links = ctx.session?.data.catStt ? await googleReadback(lineTemplate(ctx, slot), { letters: spellOut(value) }) : null;
    if (links) for (const l of links) g.play(l); // speech to text: read back in the Google voice, not Twilio's Say
    else sp(g, ctx, slot, { letters: spellOut(value) });
    if (plan.mode === "confirm_ending") {
      sp(g, ctx, "confirm_ending");
      sp(g, ctx, "catalog_add_more_3");
    }
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "catalog-got", { part });
  },

  async "catalog-got-choice"(ctx, vr) {
    const part = ctx.query.get("part") === "domain" ? "domain" : "local";
    const d = ctx.body.Digits;
    const value = catPart(ctx, part);
    const keys = (await catalogGotPlan(ctx)).keys;
    if (d && d === keys.cont) {
      const ok = part === "domain" ? validDomain(value) : validLocal(value);
      if (!ok) {
        sp(vr, ctx, "field_unclear");
        return back(vr, "catalog-part", { part });
      }
      return back(vr, part === "domain" ? "catalog-final" : "catalog-ending");
    }
    if (d && d === keys.restart) return back(vr, "catalog-part", { part }); // start over
    if (d && d === keys.add) return back(vr, "catalog-part", { part, add: 1 }); // add more, keeping what was entered
    if (d === "*") return part === "domain" ? back(vr, "catalog-ending") : emailHome(ctx, vr);
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog-got", { part });
  },

  "catalog-ending"(ctx, vr) {
    const g = keypad(vr, url("catalog-ending-choice"));
    menuRun(g, ctx, "catalog_ending", ["catalog_ending", "star"]);
    return repeatMenu(vr, ctx, "catalog-ending");
  },

  async "catalog-ending-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    // New plan 9C item 27: the Owner's endings once the ending menu's words name them (else today's 1 to 4, 5 another)
    const endings = endingKeys((await getSettings()) as Record<string, unknown>, endingMenuHeard(ctx.prompts));
    if (endings.keys[d]) {
      await updateSession(ctx.callSid, { data: { catDomain: endings.keys[d] } }, ctx.session);
      return back(vr, "catalog-final");
    }
    if (d === endings.other) return back(vr, "catalog-part", { part: "domain" });
    if (d === "*") return back(vr, "catalog-got", { part: "local" }); // one step back, the first part kept
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog-ending");
  },

  "catalog-final"(ctx, vr) {
    const email = catalogEmailOf(ctx);
    if (!email) return back(vr, "catalog-email");
    const g = keypad(vr, url("catalog-final-choice"));
    sp(g, ctx, "catalog_final", { email: spokenEmail(email) });
    confirmEnd(g, ctx);
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "catalog-final");
  },

  async "catalog-final-choice"(ctx, vr) {
    const d = ctx.query.get("auto") === "1" ? "1" : ctx.body.Digits; // auto: the email on file, no question (STOP)
    const email = catalogEmailOf(ctx);
    if (d === "1" && email && (ctx.session?.data.emailFor as string | undefined) === "terms") {
      // Terms press 1, no email on file: the link to the email the caller just gave
      const n = (ctx.session?.data as { termsN?: string }).termsN;
      await updateSession(ctx.callSid, { data: { emailFor: undefined } }, ctx.session);
      const { sendTermsLinkEmail, termsLinkUrl } = await import("@/lib/terms-link");
      const sent = await sendTermsLinkEmail(email, promptText(ctx.prompts, "msg_terms_link", { link: termsLinkUrl() }));
      await track(ctx.callSid, "step", `Terms link ${sent ? "emailed" : "could not be emailed"} to ${email}`);
      if (!sent) return termsLinkFailed(ctx, vr, n);
      await updateSession(ctx.callSid, { data: { termsTexted: 1 } }, ctx.session);
      return back(vr, "terms-link-sent", { n });
    }
    // Nov 23, 2026: 1 confirms (was pound), 2 starts the email over (was 1)
    if (d === "1" && email && ctx.session?.data.emailFor === "pay") {
      // The payment link by email (box 145), then box 146
      const o = ctx.session.data.payOrder;
      await updateSession(ctx.callSid, { data: { emailFor: undefined } }, ctx.session);
      const sent = o ? await deliverPayLink(ctx, o, { email }) : false;
      // Hotline A item 56: no order on the call at all: the Owner is still told to call back (deliverPayLink tells them
      // for every other failure)
      if (!o) await alertPayLinkFailed(ctx, null, { email });
      // item 56: the email line, never "We could not send the text" (it waits for Abraham's OK: nothing on live till then)
      // (Payments, Dec 1: deliverPayLink can return more than true / false; only true is "sent")
      if (sent === true) {
        sp(vr, ctx, "pay_link_sent");
        return back(vr, "promo-consent");
      }
      // Deep check item 56 (Abraham, Dec 1, 2026, 5:00 PM ET): the email failed (a bad or misheard address, the email
      // service, or no order found). (1) The order is saved On Hold, (2) the Owner was alerted above, (3) the caller is
      // offered to pay now on the call (the existing PhonePay steps) once Abraham's words for it are approved; until
      // then the line as it is now. Items taken meanwhile ("taken"): no hold, as before
      const held = o && sent !== "taken" ? await holdAfterEmailFailed(ctx, o) : false;
      // PH-06 / PH-07 (Dec 2, 2026): Admin "payEmailFailed" (default "today": the draft lines below, as built for item
      // 56). "silent": no line. "text": the link by text instead. "operator": customer service, the order held.
      // "retry": the email asked once more. The order stays On Hold in every choice
      const fm = String(((await getSettings()) as Record<string, unknown>).payEmailFailed ?? "today");
      // P11 (Abraham, Dec 3, 2026, 9:15 PM ET): "pay_now" (the starting value): the approved line and key 1 pays now
      if (held && o && fm === "pay_now" && (await cardPayRoute(ctx, ctx.session?.fromNumber ?? ctx.from)) === "phonepay-go") {
        await track(ctx.callSid, "step", "Payment link email failed: pay now offered", { orderId: o });
        const g = keypad(vr, url("email-failed-pay", { o }), { timeout: T(vr, "timerNoKey") });
        sp(g, ctx, "email_failed_pay_now");
        return back(vr, "promo-consent"); // no key: as today (the order on hold, someone calls back)
      }
      // Dec 4 question (Admin "payNowNoCardGo", default "today"): P11 chosen but card payment on the call is not open
      // for this caller: "operator" rings customer service, "text" offers the link by text (existing steps, no new words)
      if (held && o && fm === "pay_now") {
        const alt = String(((await getSettings()) as Record<string, unknown>).payNowNoCardGo ?? "today");
        if (alt === "operator" || alt === "text") await track(ctx.callSid, "step", `Payment link email failed, no card payment on the call: ${alt}`, { orderId: o });
        if (alt === "operator") return back(vr, "ring", { k: "4" });
        if (alt === "text") return back(vr, "tx-which", { p: "pay", o });
      }
      if (held && o && fm !== "today" && fm !== "pay_now") {
        await track(ctx.callSid, "step", `Payment link email failed: ${fm}`, { orderId: o });
        if (fm === "silent") return back(vr, "promo-consent");
        if (fm === "text") return back(vr, "tx-which", { p: "pay", o });
        if (fm === "operator") return back(vr, "ring", { k: "4" });
        if (fm === "retry" && !ctx.session?.data.payEmailRetried) {
          await updateSession(ctx.callSid, { data: { payEmailRetried: true, emailFor: "pay", payOrder: o } }, ctx.session);
          return back(vr, "catalog-email", { p: "pay", o });
        }
      }
      if (held && o && emailFailPayNowOn(ctx) && (await cardPayRoute(ctx, ctx.session?.fromNumber ?? ctx.from)) === "phonepay-go") {
        const g = keypad(vr, url("email-failed-pay", { o }), { timeout: T(vr, "timerNoKey") });
        sp(g, ctx, "email_failed_pay_now");
        return back(vr, "promo-consent"); // no key: as today (someone calls back)
      }
      spPreviewDraft(vr, ctx, "link_failed_email");
      return back(vr, "promo-consent");
    }
    if (d === "1" && email && ctx.session?.data.emailFor === "receipt") {
      // Box 35 (Nov 25, 2026, 11:51): the receipt goes to this email; a customer with no email gets it saved
      const o = ctx.session.data.payOrder ?? 0;
      await updateSession(ctx.callSid, { data: { emailFor: undefined } }, ctx.session);
      const group = o ? await getPaymentGroup(o) : null;
      if (group && (await paidOnPhone(ctx, group))) { // paid means paid (Hark's 2nd check, A2; B-20 phone: or at the deposit)
        const c = group.primary.customer;
        if (c?.id && !c.email) await db.update(schema.customers).set({ email }).where(eq(schema.customers.id, c.id));
        const { sendPhoneReceipt } = await import("@/lib/phone-receipt");
        const paidCents = group.orders.reduce((t, x) => t + (x.order.paidCents ?? 0), 0);
        const r = await sendPhoneReceipt(email, { orderId: o, paidAt: group.primary.order.paymentResultAt ?? new Date(), amountCents: paidCents, last4: group.primary.order.cardLast4 ?? null, name: c?.name }).catch(() => ({ sent: false }));
        await track(ctx.callSid, "step", `Box 35: receipt ${r.sent ? "emailed" : "could not be emailed"} to ${email}`, { field: "email", value: email });
        // Hotline A item 58: the caller hears whether it went out (lines waiting for Abraham's OK: preview only for now);
        // a failure tells the Owner, who sends it
        spPreviewDraft(vr, ctx, r.sent ? "receipt_emailed" : "receipt_email_failed");
        if (!r.sent) await alertOwnerToSend(ctx, o, `the receipt could not be emailed to ${email}`);
      }
      return back(vr, "promo-consent");
    }
    if (d === "1" && email) return back(vr, "catalog-save"); // box 108a first (Nov 25, 2026)
    if (d === "2") return back(vr, "catalog-email"); // try again: the email from the start
    if (d === "*") return back(vr, "catalog-ending");
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog-final");
  },

  /** Box 108a (Abraham, Nov 25, 2026): save the email with the caller's phone number (used by box 102 key 3). */
  "catalog-save"(ctx, vr) {
    if (!catalogEmailOf(ctx)) return back(vr, "catalog-email");
    const g = keypad(vr, url("catalog-save-choice"));
    menuRun(g, ctx, "box108a_ask", ["box108a_ask", "star"]);
    return repeatMenu(vr, ctx, "catalog-save");
  },

  async "catalog-save-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    const email = catalogEmailOf(ctx);
    if (!email) return back(vr, "catalog-email");
    if (d === "1") {
      // Hotline A item 15: saved only with a real US caller ID; every hidden caller ID (+266696687) is the same number,
      // so saving there would offer one stranger's email to the next anonymous caller
      const phone = usPhone(ctx.session?.fromNumber ?? ctx.from);
      if (phone) {
        const found = await customerByPhone(phone);
        if (found) await db.update(schema.customers).set({ email }).where(eq(schema.customers.id, found.id));
        else await upsertCustomer(db, { name: "", phone, email });
      }
      await track(ctx.callSid, "step", `Box 108a: email saved with ${phone ?? "no caller number"}`);
      sp(vr, ctx, "box108a_saved");
      return back(vr, "catalog-send");
    }
    if (d === "#") return back(vr, "catalog-send");
    if (d === "*") return back(vr, "catalog-final"); // one step back: the final check
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog-save");
  },

  /** The catalog email goes out, then box 109. */
  async "catalog-send"(ctx, vr) {
    const email = catalogEmailOf(ctx);
    if (!email) return back(vr, "catalog-email");
    // Hotline A item 58: the same catalog email is never sent twice on one call (claimed before sending)
    const again = ctx.session?.data.catEmailSentTo === email;
    if (!again) await updateSession(ctx.callSid, { data: { catEmailSentTo: email } }, ctx.session);
    const r = again ? { sent: true } : await sendCatalogEmail(email);
    if (!again) await logCatalogRequest(ctx, "email", email, r.sent);
    if (!r.sent) await updateSession(ctx.callSid, { data: { catEmailSentTo: undefined } }, ctx.session);
    if (!r.sent) {
      // Hotline A item 56: went_wrong says "Let us head back to the main menu", so it now goes there. Once Abraham
      // approves catalog_email_failed, that line plays and the catalog choices come again (text instead, audit L8)
      const draft = promptWaiting(ctx.prompts, "catalog_email_failed") && process.env.VERCEL_ENV === "production";
      if (draft) {
        sp(vr, ctx, "went_wrong");
        return back(vr, "menu");
      }
      // Abraham, Dec 3, 2026, 10:39 PM ET: 1 = the catalog email steps from the start, 2 = the main menu
      return back(vr, "catalog-email-failed");
    }
    // Box 109 (Abraham, Nov 22, 2026): star = the main menu; no key = the call ends
    const g = keypad(vr, url("catalog-done"));
    // Abraham, Nov 30, 2026, 12:29 AM ET: piece 1, the shared star line, "Thank you for calling Hup Up Attractions!" and
    // the shared "Bye for now!" (catalog_bye plays its lead, then goodbye_bye_for_now)
    menuRun(g, ctx, "catalog_emailed", ["catalog_emailed", "pause", "catalog_back_to_menu", "pause", "catalog_bye"]);
    vr.hangup();
    return vr;
  },

  /** The catalog email failed (Abraham, Dec 3, 2026, 10:39 PM ET): 1 try again, 2 the main menu; else as other menus. */
  "catalog-email-failed"(ctx, vr) {
    const g = keypad(vr, url("catalog-email-failed-choice", { np: ctx.query.get("np") || undefined, t0: ctx.query.get("t0") || Date.now() }));
    sp(g, ctx, "catalog_email_failed");
    return repeatMenu(vr, ctx, "catalog-email-failed");
  },

  async "catalog-email-failed-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    await track(ctx.callSid, "step", `Catalog email failed: ${d === "1" ? "try again" : d === "2" ? "main menu" : d ? "not a choice" : "no key"}`, { key: d ?? "" }, "catalog-email-failed-choice");
    if (d === "1") return back(vr, "catalog-email", { p: "cat" });
    if (d === "2") return back(vr, "menu");
    if (!d) return repeatMenu(vr, ctx, "catalog-email-failed");
    sp(vr, ctx, "not_valid");
    return back(vr, "catalog-email-failed");
  },

  /**
   * Box 35 (Abraham, Nov 25, 2026, 11:51): after a paid phone card payment (box 148). 1 = the email steps (box 102), and
   * the receipt goes to that email; pound = skip. No star (nothing to go back to). Never before payment.
   */
  async "receipt-email"(ctx, vr) {
    const o = Number(ctx.query.get("o")) || ctx.session?.data.payOrder || 0;
    const group = o ? await getPaymentGroup(o) : null;
    if (!group || !(await paidOnPhone(ctx, group))) return back(vr, "promo-consent"); // only once paid (Hark's 2nd check, A2: really paid)
    // P80 (Admin "receiptKnownEmail", "ask" decided): an email on file gets the receipt with no question
    const known = group.primary.customer?.email;
    if (known && String(((await getSettings()) as Record<string, unknown>).receiptKnownEmail ?? "ask") === "send") {
      const { sendPhoneReceipt } = await import("@/lib/phone-receipt");
      const paidCents = group.orders.reduce((t, x) => t + (x.order.paidCents ?? 0), 0);
      const r = await sendPhoneReceipt(known, { orderId: o, paidAt: group.primary.order.paymentResultAt ?? new Date(), amountCents: paidCents, last4: group.primary.order.cardLast4 ?? null, name: group.primary.customer?.name }).catch(() => ({ sent: false }));
      await track(ctx.callSid, "step", `Box 35: receipt ${r.sent ? "emailed" : "could not be emailed"} to the email on file`);
      if (!r.sent) await alertOwnerToSend(ctx, o, `the receipt could not be emailed to ${known}`);
      return back(vr, "promo-consent");
    }
    const g = keypad(vr, url("receipt-email-choice", { o }));
    sp(g, ctx, "box35_receipt");
    return repeatMenu(vr, ctx, "receipt-email", { o });
  },

  async "receipt-email-choice"(ctx, vr) {
    const o = ctx.query.get("o") ?? undefined;
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "catalog-email", { p: "rcpt", o });
    if (d === "#") return back(vr, "promo-consent"); // skip: on to the normal goodbye
    if (!d) return repeatMenu(vr, ctx, "receipt-email", { o });
    sp(vr, ctx, "not_valid");
    return back(vr, "receipt-email", { o });
  },

  "catalog-done"(ctx, vr) {
    if (ctx.body.Digits === "*") return back(vr, "menu"); // star: the main menu (box 109, Nov 22, 2026)
    // Hotline A item 11: another key cut the goodbye off and the call ended with no word; the approved catalog goodbye
    // ("Thank you for calling Hup Up Attractions!" and the shared "Bye for now!"), then the call ends
    if (ctx.body.Digits) sp(vr, ctx, "catalog_bye");
    vr.hangup();
    return vr;
  },

  /* ---- Keys 2 and 3 (Abraham W): instructions, and learn about our rentals. m = "i" (instructions) or "l" (learn). ---- */

  instructions(ctx, vr) {
    return attractionMenu(ctx, vr, "i");
  },

  learn(ctx, vr) {
    return attractionMenu(ctx, vr, "l");
  },

  async "attraction-choice"(ctx, vr) {
    const m = ctx.query.get("m") === "l" ? "l" : "i";
    const d = ctx.body.Digits;
    const menu = m === "l" ? "learn" : "instructions";
    if (!d) return repeatMenu(vr, ctx, menu, { again: 1 });
    if (d === "*") return back(vr, "menu");
    // 9C item 23: the Owner's list once the menu's words name it, else today's 1, 2, 3
    const t = (await attractionKeys(ctx, m))[d];
    if (t) return back(vr, "attraction", { m, t });
    sp(vr, ctx, "not_valid"); // # or any other key
    return back(vr, menu, { again: 1 });
  },

  async attraction(ctx, vr) {
    const m = ctx.query.get("m") === "l" ? "l" : "i";
    const q = ctx.query.get("t") ?? "";
    // 9C item 23: an added type (c<category id>) only while it is on the Owner's list and its category is active
    const added = /^c\d+$/.test(q) && parseAttractionTypes((await getSettings()).phoneAttractionTypes).includes(q) ? await attractionCategory(q) : null;
    const t = added ? q : ((["1", "2", "3"].includes(q) ? q : "1") as "1" | "2" | "3");
    const g = keypad(vr, url("attraction-after", { m, t }));
    const type = added ? { label: (added.spokenName || added.name).toLowerCase() } : ATTRACTIONS[t as "1" | "2" | "3"];
    // 9C item 23: the Owner's recordings for this type (Phone settings); blank = today's lines
    const lines = attractionLines((await getSettings()) as Record<string, unknown>, t);
    if (m === "i") {
      // Abraham, Nov 25, 2026, 1:08 PM: an entry whose script still waits for approval rings customer service, the
      // same line as main menu key 3 (ring list, hold music, voicemail and after-hours); each entry on its own
      const parts = lines.instr as readonly PromptKey[];
      if (!parts.length || parts.some((k) => promptWaiting(ctx.prompts, k) || RETIRED.get(ctx.prompts)?.has(k))) {
        // PH-09: Admin "ringLine2Visible" (off, today): the equipment instructions line (ring line 2) instead
        const line2 = (await getSettings()).ringLine2Visible === true;
        await track(ctx.callSid, "step", `Key 2: ${type.label} instructions not ready yet; ${line2 ? "the instructions line" : "customer service"}`);
        return back(vr, "ring", { k: line2 ? "2" : "4" });
      }
      for (const k of parts) sp(g, ctx, k);
      await track(ctx.callSid, "category_heard", `Heard the instructions for ${type.label}`, { category: type.label, kind: "instructions" });
    } else {
      if (lines.learn) sp(g, ctx, lines.learn as PromptKey); // an added type with no line chosen: its items only
      const cat = await attractionCategory(t);
      const items = cat ? await phoneProducts(cat.id) : [];
      if (cat && items.length) sp(g, ctx, "learn_items", { category: cat.spokenName || cat.name, items: listPhrase(items.map((p) => p.name)) });
      else sp(g, ctx, "learn_none");
      sp(g, ctx, "learn_deliver");
      await track(ctx.callSid, "category_heard", `Heard about ${cat?.name ?? type.label}`, { category: cat?.name ?? type.label, items: items.map((p) => p.name), kind: "learn" });
    }
    pause(g);
    sp(g, ctx, "attraction_after");
    return repeatMenu(vr, ctx, "attraction-options", { m, t });
  },

  "attraction-options"(ctx, vr) {
    const m = ctx.query.get("m") === "l" ? "l" : "i";
    const t = ctx.query.get("t") ?? "1";
    const g = keypad(vr, url("attraction-after", { m, t, s: "o" })); // s: the attraction-options screen (S23)
    sp(g, ctx, "attraction_after");
    return repeatMenu(vr, ctx, "attraction-options", { m, t });
  },

  async "attraction-after"(ctx, vr) {
    const m = ctx.query.get("m") === "l" ? "l" : "i";
    const t = ctx.query.get("t") ?? "1";
    const d = ctx.body.Digits;
    if (!d) return repeatMenu(vr, ctx, "attraction-options", { m, t });
    if (d === "*") return back(vr, "attraction", { m, t }); // hear it again
    if (d === "1") return back(vr, m === "l" ? "learn" : "instructions", { again: 1 }); // another attraction
    if (d === "2") return back(vr, "menu"); // main menu
    sp(vr, ctx, "not_valid");
    return back(vr, "attraction-options", { m, t });
  },

  /** Key 1: the rentals to book (existing approved lines), the cart when it has items, star for the main menu. */
  /**
   * Key 1 (Abraham, Nov 8, 2026): the rental date first, then the items. After an item: "For the same day, press 1.
   * For another day, press 2." Each day is its own held order; checkout charges all of them together (one payment).
   * Every booking menu ends with "To go to your shopping cart, press 0."; star returns to the main menu.
   */
  /** Key 1 (Abraham, Nov 9, 2026): choose a category, then the item, then the date. */
  async book(ctx, vr) {
    // Shabbes and Yom Tov: the whole-hotline closed greeting replaces the main menu, so there is no "key 1 on
    // Shabbes" line (removed, Abraham, Nov 16, 2026). Booking stays locked: a call already in the menu when Shabbes
    // starts gets the closed greeting and the general voicemail; while that greeting waits for approval on the live
    // line, "not a valid selection" and the main menu.
    // Abraham, Nov 14, 2026: no booking on Shabbes or Yom Tov (candle lighting until Rabbeinu Tam), automatically
    // Abraham, Nov 26, 2026, 11:51 PM: from 15 minutes before candle lighting too (the phone's booking cut-off)
    const stop = await shabbesStop(ctx, vr, "key 1");
    if (stop) return stop;
    // Abraham, Nov 15, 2026: a caller back from the same number is offered last call's unfinished cart (once)
    if (resumeActive(ctx) && !ctx.session?.data.resumeAsked && !(await callOrders(ctx)).length && (await unfinishedCart(ctx)).length) return back(vr, "resume");
    const cats = await phoneCategories();
    const g = keypad(vr, url("book-choice")); // keys only (Abraham); # is an invalid choice
    // Abraham (Nov 11, 2026), word for word. Categories, their names and order come from Admin; numbered 1, 2, 3...
    // Abraham, Nov 18, 2026: the "Please note" line plays the first time only, not when the caller comes back to add more
    // Nov 19, 2026 (Hark for Abraham): three recordings, then the one shared star line, in the order set in Admin
    // Abraham, Nov 19, 2026: the orders-only line plays the first time only, not when the caller comes back to add more
    void cats;
    await playMenu(g, ctx, "book", undefined, { firstTime: !(await callOrders(ctx)).length });
    // Before a booking starts this is a menu (3 plays and 20 seconds); with something held it follows the idle rule
    return (await callOrders(ctx)).length ? idleNoKey(vr, ctx, "book") : repeatMenu(vr, ctx, "book");
  },

  /** "Welcome back! On your last call you had ... To check if it is still available and continue, press 1." */
  async resume(ctx, vr) {
    const lines = await unfinishedCart(ctx);
    await updateSession(ctx.callSid, { data: { resumeAsked: 1 } }, ctx.session);
    if (!lines.length) return back(vr, "book");
    const g = keypad(vr, url("resume-choice"));
    // grouped by day: "one Castle and one Laser tag set for Tuesday, December 22"
    // Nov 19, 2026: "... you had in your cart {items} for {date}." Several days: each day's items with their date, the
    // last day's date in {date}
    const days = [...new Set(lines.map((l) => l.date))];
    // the approved welcome-back wording; decision 36 (approved): a guns-only laser item is "one set of 6 laser guns",
    // "2 sets of 6 laser guns" (it was "2 6 Laser Guns"), the same as the cart and the readbacks
    const said = (l: { qty: number; name: string }) => (laserSetName(l.name, l.qty) ? countedName(l.qty, l.name) : l.name);
    // the same item on the same day in two cart lines is said once with the total ("2 sets of 6 laser guns", not "one set
    // of 6 laser guns and one set of 6 laser guns")
    const grouped = (d: string) => {
      const out: { productId: number; qty: number; name: string }[] = [];
      for (const l of lines.filter((x) => x.date === d)) {
        const g = out.find((x) => x.productId === l.productId);
        if (g) g.qty += l.qty;
        else out.push({ productId: l.productId, qty: l.qty, name: l.name });
      }
      return out;
    };
    // Hotline A item 42: two or more are said in the plural ("2 paddle boats", not "2 Paddle Boat"), and an add-on named
    // with its own count is said as named for one ("500 Ocean Balls", not "one 500 Ocean Balls"), as the cart says them
    const dayItems = (d: string) => grouped(d).map((l) => (l.qty === 1 ? (!laserSetName(l.name, 1) && /^\d/.test(l.name.trim()) ? l.name : `one ${said(l)}`) : `${l.qty} ${countedName(l.qty, l.name)}`)).join(" and ");
    const last = days[days.length - 1];
    const items = [...days.slice(0, -1).map((d) => `${dayItems(d)} for ${spokenDate(d)}`), dayItems(last)].join(", and ");
    sp(g, ctx, "resume_offer", { items, date: spokenDate(last) });
    backLine(g, ctx);
    // Hark's bug 5 (Nov 26, 2026): no key = the no-choice line, then this same welcome back screen (not the bookings menu)
    return idleNoKey(vr, ctx, "resume");
  },

  /**
   * Press 1: check every item again (Abraham, Nov 15, 2026). Free items are held for the caller, then go straight into
   * the cart (Nov 18, 2026); taken items get the nearest options.
   */
  async "resume-choice"(ctx, vr) {
    const rd = ctx.body.Digits;
    // Hark's phone check (Nov 27, 2026, bug 4): star decides nothing, so the offer comes again the next time the caller
    // goes into booking (the saved cart stayed held and blocked the caller's own items, with no welcome back)
    if (rd === "*") await updateSession(ctx.callSid, { data: { resumeAsked: undefined } }, ctx.session);
    if (rd === "*") return back(vr, "menu"); // star: one step back, the main menu
    if (rd === "2") {
      await releaseSavedCart(ctx); // a new order instead: the cart saved over Shabbes goes back to stock
      return back(vr, "book"); // 2: a new order
    }
    if (!rd) return idleNoKey(vr, ctx, "resume"); // no key: the no-choice line, then the same offer (Hark's bug 5)
    if (rd !== "1") {
      sp(vr, ctx, "not_valid"); // wrong key (Abraham, Nov 16, 2026): the shared line, then the same menu again
      return back(vr, "resume");
    }
    const lines: ResumeLine[] = [];
    const old = (await unfinishedCart(ctx)).filter((x) => x.date >= todayISO());
    await releaseSavedCart(ctx); // the saved hold makes way for this call's own hold, item by item, just below
    const needsMaze: number[] = [];
    for (const l of old) {
      // each item its own hold, outside the cart, until the caller adds it
      // Hark's bug 6: the line keeps its pickup day and its closed-day span (box 17: 1.5 days) from the last call
      const r = await reserveItem({ orderId: null, productId: l.productId, qty: l.qty, eventDate: l.date, channel: "PHONE", status: "HOLD", holdExpiresAt: minutesFromNow(await phoneHoldMinutes()), callSid: ctx.callSid, pickupDate: l.pickup });
      if (r.ok && l.span) {
        const SD = await import("@/lib/span-days"); // CR-5: the exact span too, while fractionalSpanOn is on
        await db.update(orders).set(SD.spanColumns(l.span, await SD.fractionalSpanOn())).where(eq(orders.id, r.orderId));
        await refreshOrderTotals(r.orderId);
      }
      lines.push({ p: l.productId, name: l.name, qty: l.qty, d: l.date, holdId: r.ok ? r.orderId : null, state: r.ok ? "free" : "taken", pk: l.pickup, span: l.span });
      if (!r.ok && r.reason === "needs_maze") needsMaze.push(lines.length - 1);
    }
    // Extra check HU2 (Nov 28, 2026): an extra laser gun pack goes only with a maze on the same booking, so it is held
    // again into the same day's maze hold from the last call (it used to be "taken" every time)
    for (const i of needsMaze) {
      const l = lines[i];
      for (const m of lines) {
        if (m === l || m.state !== "free" || !m.holdId || m.d !== l.d || m.pk !== l.pk) continue;
        const r = await reserveItem({ orderId: m.holdId, productId: l.p, qty: l.qty, eventDate: l.d, channel: "PHONE", status: "HOLD", holdExpiresAt: minutesFromNow(await phoneHoldMinutes()), callSid: ctx.callSid });
        if (r.ok) {
          lines[i] = { ...l, holdId: m.holdId, state: "free" };
          break;
        }
      }
    }
    // later items for a spanned day on this call keep the same pickup and span (keptPickup / dayOrder)
    const spans = { ...(ctx.session?.data.spanDays ?? {}) };
    for (const l of lines) if (l.state === "free" && l.span && l.pk && !spans[l.d]) spans[l.d] = { after: l.pk, days: l.span };
    if (Object.keys(spans).length) await updateSession(ctx.callSid, { data: { spanDays: spans } }, ctx.session);
    // Extra check P3 (= happy-dirac HU4): a Friday kept for Mutze Shabbes on the last call (picked up Sunday) stays kept, so an item added
    // for that Friday on this call goes on the same order with the same Sunday pickup (never a second, Friday-only order)
    const mutze = new Set(ctx.session?.data.mutzeDays ?? []);
    const hs = (await getSettings()) as never;
    for (const l of lines) if (l.state === "free" && !l.span && l.pk && friMutzeOffered(l.d, hs) && l.pk === friMutzePickup(l.d)) mutze.add(l.d);
    if (mutze.size !== (ctx.session?.data.mutzeDays ?? []).length) await updateSession(ctx.callSid, { data: { mutzeDays: [...mutze] } }, ctx.session);
    // Phone audit 2 (Dec 1, 2026): a Thursday kept to Sunday on the last call (Box 18 key 4, picked up Monday) stays kept
    // the same way, so a new item for that Thursday goes on the same booking with the same Monday pickup (never a second
    // booking picked up as usual)
    const thuSun = new Set(ctx.session?.data.thuSunDays ?? []);
    for (const l of lines) if (l.state === "free" && !l.span && l.pk && new Date(`${l.d}T12:00:00Z`).getUTCDay() === 4 && l.pk === addDays(l.d, 4)) thuSun.add(l.d);
    if (thuSun.size !== (ctx.session?.data.thuSunDays ?? []).length) await updateSession(ctx.callSid, { data: { thuSunDays: [...thuSun] } }, ctx.session);
    await track(ctx.callSid, "step", `Unfinished cart checked again: ${lines.filter((l) => l.state === "free").length} free, ${lines.filter((l) => l.state === "taken").length} no longer free`, { lines });
    await updateSession(ctx.callSid, { data: { resumeLines: lines } }, ctx.session);
    return back(vr, "resume-items");
  },

  /**
   * Box 8, press 1 (Abraham, Nov 18, 2026; boxes 9 and 10 deleted): the old cart, one item at a time. A free item goes
   * straight into the cart with box 11 ("This item is successfully added to your cart."), and the ocean balls question
   * after a jumping balloon; a taken item gets box 11a (the same date or the nearest date). Then the cart.
   */
  async "resume-items"(ctx, vr) {
    const lines = [...(ctx.session?.data.resumeLines ?? [])];
    const i = lines.findIndex((l) => l.state === "free");
    if (i >= 0) {
      const l = lines[i];
      await addResumeLine(ctx, lines, i);
      // Nov 19, 2026: a jumping balloon gets the ocean balls question first, then the old-cart added line
      const prod = await getProduct(l.p);
      if (prod && (await isBounceHouse(prod.categoryId)) && (await oceanMayOffer(ctx, prod.id)) && (await oceanOnOffer(ctx, l.d))) {
        await updateSession(ctx.callSid, { data: { oceanOffered: true } }, ctx.session); // once per call (Nov 24, 2026)
        return back(vr, "resume-added", { d: l.d, o: l.d }); // the added line, then "To add ocean balls, press 9." (Nov 25, 2026)
      }
      return back(vr, "resume-added", { d: l.d });
    }
    const t = lines.findIndex((l) => l.state === "taken");
    if (t >= 0) {
      const l = lines[t];
      // Hotline A item 43: every old item no longer free is named (the approved just_booked line, one per item), not
      // only the first; then the item taken menu for the first one, as before
      const taken = lines.map((x, j) => ({ x, j })).filter(({ x }) => x.state === "taken");
      // P12 (Admin "resumeTakenEach", Abraham, Dec 3, 2026, 9:16 PM ET): the item taken screen for each taken item, one
      // at a time; key 0 (the cart) on that screen goes on to the next one, then to the cart
      if (((await getSettings()) as Record<string, unknown>).resumeTakenEach === true) {
        lines[t] = { ...lines[t], state: "done" };
        await updateSession(ctx.callSid, { data: { resumeLines: lines } }, ctx.session);
        await track(ctx.callSid, "step", `Welcome back: item taken screen for ${l.name} (${taken.length - 1} more)`, { item: l.name, d: l.d }, "resume-items");
        return back(vr, "booked", { p: l.p, d: l.d, rq: taken.length > 1 ? 1 : undefined });
      }
      if (taken.length > 1) for (const { x } of taken) sp(vr, ctx, "just_booked", { item: x.name });
      for (const { j } of taken) lines[j] = { ...lines[j], state: "done" };
      await updateSession(ctx.callSid, { data: { resumeLines: lines } }, ctx.session);
      return back(vr, "booked", { p: l.p, d: l.d }); // the one item taken prompt (Nov 20, 2026)
    }
    return back(vr, (await callOrders(ctx)).length ? "cart" : "book");
  },

  /**
   * Old cart, an item added (Nov 19, 2026): "This item was successfully added to your cart. To go to your shopping
   * cart, press 0. To keep shopping, for same day, press 1. For another day, press 2." No key: the next old item.
   */
  async "resume-added"(ctx, vr) {
    const d = ctx.query.get("d") ?? undefined;
    const n = ctx.query.get("n") ?? undefined;
    const o = ctx.query.get("o") ?? undefined;
    const a = n ? null : ctx.session?.data.lastAdded;
    const said = addedBeforeKeys(vr, ctx, a);
    const g = keypad(vr, url("resume-added-choice", { d, n, o }));
    if (n) sp(g, ctx, "box25_keep"); // the added line already played (Batch 3 item 4)
    else {
      if (a && !said) sp(g, ctx, "box25_added", addedVars(a));
      if (o) await addOfferLine(g, ctx, "ocean_offer", "ocean_offer_price", () => oceanFromCents(ctx, isoDay(o))); // the first balloon of the call (Nov 25, 2026, 14:08)
      sp(g, ctx, "box25_keep");
    }
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return back(vr, "resume-items");
  },

  async "resume-added-choice"(ctx, vr) {
    const k = ctx.body.Digits;
    if (k && ["*", "0", "1", "2"].includes(k)) {
      await addRemainingResume(ctx); // Hark's bug 4: no old item is dropped
      const to = await resumeTakenMeanwhile(ctx, vr); // PH-04: an old item no longer free (Admin; default skipped silently)
      if (to) return to;
    }
    if (k === "*") return back(vr, "book"); // star: one step back, the bookings menu
    if (k === "0") return back(vr, "cart");
    if (k === "1") return back(vr, "cats"); // keep shopping, the same day: the categories menu (box 12a)
    if (k === "2") return back(vr, "date", { a: 1 }); // another day (a: back to box 25 on star, the categories after the date)
    const o = ctx.query.get("o") ?? undefined;
    if (k === "9" && o) return back(vr, "ocean", { d: o, n: "resume" });
    if (k) {
      sp(vr, ctx, "not_valid");
      return back(vr, "resume-added", { d: ctx.query.get("d") ?? undefined, n: ctx.query.get("n") ?? undefined, o }); // key 9 keeps working (Hark's bug 8)
    }
    return back(vr, "resume-items");
  },

  /** Old menu (boxes 9 and 10, deleted): a call already in it goes on with the new way. */
  async "resume-pick"(_ctx, vr) {
    return back(vr, "resume-items");
  },

  /**
   * Bookings menu key 0 outside customer service hours (Abraham, Nov 25, 2026, item 4): "Our customer service is
   * currently closed." (the hours line, book_r3c, joins here once its new wording is in), "...To get started, press 1.",
   * "Otherwise, leave a message after the tone, ..." then the tone and the message into the customer service box (its
   * own greeting does not play). Keys while they play: 1 the categories menu, star the bookings menu, any other key not
   * valid then the set again. No key: the tone.
   */
  async "cs-closed"(ctx, vr) {
    await track(ctx.callSid, "step", "Bookings key 0: customer service closed (after-hours set)");
    const g = keypad(vr, url("cs-closed-key", { n: ctx.query.get("n") ?? undefined }), { timeout: T(vr, "timerCsClosedKey") });
    menuRun(g, ctx, "after_hours_closed", ["after_hours_closed", "after_hours_auto", "after_hours_message"]); // the hours line: bookings menu only (Nov 26, 2026)
    const live = await vmBoxLive("4"); // S18: a switched-off customer service box uses Main
    if (!live.box.enabled) return vmOffLine(ctx, vr); // T17: customer service and Main both switched off
    await updateSession(ctx.callSid, { outcome: ctx.session?.outcome === "carted" ? "carted" : "voicemail", data: { vmEntry: live.x ?? undefined, missed: "closed", vmReached: true, ringLine: "4" /* deep check Nov 30 W (V6 rest): the missed-call alert names customer service */ } }, ctx.session);
    return vmRecord(vr, live.box, live.x);
  },

  async "cs-closed-key"(ctx, vr) {
    const d = ctx.body.Digits;
    if (!d) return back(vr, "cs-closed");
    // Deep check Nov 29 03:00 T18: the caller took key 1 and goes on booking: no longer a voicemail call (no false
    // "reached voicemail and hung up" alert, not counted as a voicemail in the call log). Deep check 14:58 V7: star
    // (back to the bookings menu) leaves voicemail the same way.
    if (d === "1" || d === "*") {
      if (ctx.session?.outcome === "voicemail" || ctx.session?.data.missed === "closed")
        await updateSession(ctx.callSid, { outcome: ctx.session?.outcome === "voicemail" ? "browsing" : ctx.session.outcome, data: { missed: undefined, vmEntry: undefined, vmReached: undefined } }, ctx.session);
      return back(vr, d === "1" ? "cats" : "book");
    }
    // Hotline A item 22: pound skips to the tone, as on every voicemail greeting (it said "not a valid selection" and
    // played the message again); wrong keys replay it at most VM_GREETING_REPLAYS times, then the tone
    const wrong = Number(ctx.query.get("n") || 0) + 1;
    if (d === "#" || wrong > VM_GREETING_REPLAYS(vr)) {
      const live = await vmBoxLive("4");
      if (!live.box.enabled) return vmOffLine(ctx, vr);
      return vmRecord(vr, live.box, live.x);
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "cs-closed", { n: wrong });
  },

  /**
   * The categories menu (box 12a, Abraham, Nov 22, 2026): bookings recording 2 (the three categories), the shared cart
   * line, the shared star line. After "same day" on item added, and star in any item list. Star = the bookings menu.
   */
  async cats(ctx, vr) {
    const g = keypad(vr, url("cats-choice"));
    menuRun(g, ctx, "book_r2", ["book_r2", "cart_key", "star"]);
    // New plan 9C item 22 (Dec 2, 2026): categories without a key 1 to 7 behind key 9 (Phone settings, off by default;
    // the line is a draft: preview only until Abraham approves it)
    if ((await moreCategories(ctx)).length) spPreviewDraft(g, ctx, catsMoreKey((await getSettings()) as Record<string, unknown>) === "8" ? "cats_more_8" : "cats_more");
    return bookNoInput(vr, ctx, "cats");
  },

  /** 9C item 22: the more categories list, "For {category}, press {key}." each (drafts until approved) */
  async "cats-more"(ctx, vr) {
    const list = await moreCategories(ctx);
    if (!list.length) return back(vr, "cats");
    const g = keypad(vr, url("cats-more-choice"));
    list.forEach((c, i) => spPreviewDraft(g, ctx, "cats_more_item", { category: c.name, key: i + 1 }));
    sp(g, ctx, "cart_key");
    backLine(g, ctx);
    return bookNoInput(vr, ctx, "cats-more");
  },

  async "cats-more-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (!d) return bookNoInput(vr, ctx, "cats-more");
    if (d === "*") return back(vr, "cats");
    if (d === "0") return back(vr, "cart");
    const cat = /^[1-9]$/.test(d) ? (await moreCategories(ctx))[Number(d) - 1] : undefined;
    if (!cat) {
      sp(vr, ctx, "not_valid");
      return back(vr, "cats-more");
    }
    return back(vr, "category", { c: cat.id });
  },

  async "cats-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (!d) return bookNoInput(vr, ctx, "cats");
    if (d === "*") return back(vr, "book");
    if (d === "0") return back(vr, "cart", { fc: ((await getSettings()) as Record<string, unknown>).catsKey0Cart === true ? 1 : undefined }); // P32
    if (d === catsMoreKey((await getSettings()) as Record<string, unknown>) && (await moreCategories(ctx)).length) return back(vr, "cats-more"); // 9C item 22 (off by default); PH-12: key 8 or 9
    // Deep check Nov 29 03:00 T12: the key is the category's phone key in Admin (as recorded), never its place in the list
    const cat = /^[1-7]$/.test(d) ? (await phoneCategories()).find((c) => c.ivrDigit === Number(d)) : undefined;
    if (!cat) {
      sp(vr, ctx, "not_valid");
      return back(vr, "cats");
    }
    return back(vr, "category", { c: cat.id });
  },

  async "book-choice"(ctx, vr) {
    const d = ctx.body.Digits; // keys only (Abraham)
    if (!d) return (await callOrders(ctx)).length ? idleNoKey(vr, ctx, "book") : repeatMenu(vr, ctx, "book");
    if (d === "*") return back(vr, "menu"); // star goes back one step
    // customer service (main menu key 3's line), only in its hours; outside them the after-hours set (Nov 25, 2026, item 4)
    if (d === "0") return (await lineRingsNowFor("4", await getSettings(), new Date(), { hoursOnly: true })) ? back(vr, "ring", { k: "4" }) : back(vr, "cs-closed");
    if (d === "9") return back(vr, "ring", { k: "8" }); // schools, corporate events and organizations
    if (d === "8") {
      // Deep check Nov 29 14:58 V21: remembered on the call, so star still goes back to the bookings menu after the text
      // or email steps (they come back to the catalog without f=book)
      await updateSession(ctx.callSid, { data: { catalogFromBook: true } }, ctx.session);
      return back(vr, "catalog", { f: "book" }); // the catalog, also from the bookings menu (Nov 19, 2026)
    }
    // T12: a category switched off for the season leaves its key empty; the keys after it stay as recorded
    const cat = /^[1-7]$/.test(d) ? (await phoneCategories()).find((c) => c.ivrDigit === Number(d)) : undefined;
    if (!cat) {
      sp(vr, ctx, "not_valid");
      return back(vr, "book");
    }
    return back(vr, "category", { c: cat.id });
  },

  async category(ctx, vr) {
    const c = catNum(ctx.query.get("c"));
    const f = ctx.query.get("f"); // item taken, key 1: only what is free on that date
    const [cat] = await db.select().from(categories).where(eq(categories.id, c));
    const items = cat ? await listItems(c, f) : [];
    if (!cat || !items.length) {
      sp(vr, ctx, "category_empty");
      return back(vr, "book"); // Abraham, Nov 20, 2026: straight back to the bookings menu
    }
    await track(ctx.callSid, "category_heard", `Listened to ${cat.name}`, { category: cat.name, items: items.map((p) => p.name) });
    // Jumping balloons: box 153 (Abraham, Nov 19, 2026)
    if (await isBounceHouse(c)) return back(vr, "balloons", { c, f: f ?? undefined });
    // Laser tag (box 13b, Nov 22, 2026): the opening, the four fixed lines, then the shared cart and star lines
    if (await isLaserBase(c)) {
      const list = laserList(items, (await phoneItemTypes()).products);
      const g = keypad(vr, url("category-choice", { c, f: f ?? undefined }));
      sp(g, ctx, "laser_open");
      for (const x of list) {
        if (x.line) sp(g, ctx, x.line);
        else sp(g, ctx, "category_item", { item: x.p.name, key: x.key });
      }
      menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
      return bookNoInput(vr, ctx, "category", { c, f: f ?? undefined });
    }
    // 10 or more items (Abraham, Nov 17, 2026): two-key choices (10, 11, 12) work; a single key acts after a short wait
    // HU7: one key at a time; only a key that starts a two-digit choice waits for the second (category-choice)
    const g = keypad(vr, url("category-choice", { c, f: f ?? undefined }));
    if ((await setKind(cat.id)) ? (await setKind(cat.id)) === "paddle_boat" : /paddle/i.test(cat.name)) sp(g, ctx, "paddle_open"); // Nov 22, 2026: "Here are our paddle boat packages."
    else sp(g, ctx, "book_category_list", { category: cat.spokenName || cat.name });
    sp(g, ctx, "cart_key"); // Abraham (Phone Menu v3): the cart line before the items and again after them
    items.forEach((p, i) => sp(g, ctx, "category_item", { item: p.name, key: i + 1 }));
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "category", { c, f: f ?? undefined });
  },

  /**
   * The jumping balloons list (Abraham, Nov 19, 2026, replaces box 153): the opening, then per balloon the recorded
   * "For the {name}, item seven two," + the last two digits live + recorded "press," + the key live; then once the
   * cart line and the shared star line. Keys 10 to 12: after 1 the line waits 2 seconds for a second digit.
   */
  async balloons(ctx, vr) {
    const c = String(catNum(ctx.query.get("c")));
    const f = ctx.query.get("f") ?? undefined;
    const items = await listItems(Number(c), f ?? null);
    const g = keypad(vr, url("balloon-key", { c, f }), { numDigits: 1 });
    // Hotline item 47: the list from Admin (Catalog, in the Phone settings order); today's list by default
    const st = (await getSettings()) as Record<string, unknown>;
    const slots = balloonSlots(st, await phoneProducts(Number(c)));
    const xm = extraBalloonsMode(st); // PH-11
    await playMenu(g, ctx, "balloons", (g) => {
      for (const x of slots) {
        if (x.off || !items.some((p) => p.id === x.productId)) continue; // off, not in Catalog, or not free that date: not read
        if (!slotRecorded(x) && !extraBalloonListed(xm, f)) continue; // PH-11: an added balloon left out of this list
        if (slotRecorded(x)) {
          // Nov 22, 2026: three fixed recordings per balloon (name, item number, "press N."), nothing said live
          sp(g, ctx, `balloon_name_${x.number}` as PromptKey);
          sp(g, ctx, `balloon_num_${x.number}` as PromptKey);
          sp(g, ctx, `balloon_key_${x.key}` as PromptKey);
        } else sp(g, ctx, "balloon_extra", { item: x.name, key: x.key }); // no recording: the hotline voice, the same words
      }
    });
    return bookNoInput(vr, ctx, "balloons", { c, f });
  },

  async "balloon-key"(ctx, vr) {
    const c = ctx.query.get("c")!;
    const f = ctx.query.get("f") ?? undefined;
    const d = ctx.body.Digits;
    if (!d) return bookNoInput(vr, ctx, "balloons", { c, f });
    if (d === "*") return back(vr, "cats"); // star: the categories menu (box 12a, Nov 22, 2026)
    if (d === "0") return back(vr, "cart", { c, f }); // "To go to your shopping cart, press 0."
    // Hotline item 47: with Admin-added balloons past key 19, 2 (and on) waits for a second digit too
    if (d !== "1" && /^[2-9]$/.test(d)) {
      const slots = balloonSlots((await getSettings()) as Record<string, unknown>, await phoneProducts(Number(c)));
      const last = Math.max(0, ...slots.filter((x) => !x.off).map((x) => Number(x.key)));
      if (Number(d) * 10 <= last) {
        vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerBalloonDigit"), finishOnKey: "#", action: url("balloon-key2", { c, f, k: d }), method: "POST", actionOnEmptyResult: true });
        return back(vr, "balloon-pick", { c, f, k: d });
      }
    }
    // 1: wait 2 seconds for a second digit (10, 11, 12); pound skips the wait; nothing = Soft Hop
    if (d === "1") {
      vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerBalloonDigit"), finishOnKey: "#", action: url("balloon-key2", { c, f }), method: "POST", actionOnEmptyResult: true });
      return back(vr, "balloon-pick", { c, f, k: "1" });
    }
    return back(vr, "balloon-pick", { c, f, k: d });
  },

  "balloon-key2"(ctx, vr) {
    const c = ctx.query.get("c")!;
    const f = ctx.query.get("f") ?? undefined;
    const d = ctx.body.Digits ?? "";
    const first = ctx.query.get("k") ?? "1"; // item 47: the first key (1, or 2 and on with Admin-added balloons)
    if (d.includes("*")) return back(vr, "cats"); // Hotline A item 38: 1 then star is star (back), never the Soft Hop
    if (!d) return back(vr, "balloon-pick", { c, f, k: first }); // pound or no second digit: the first key alone
    return back(vr, "balloon-pick", { c, f, k: `${first}${d}` });
  },

  /** PH-11 (c): an added balloon's own short screen: 1 chooses it (the date), star goes back to the balloons. */
  async "balloon-extra-info"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const c = ctx.query.get("c") ?? undefined;
    const f = ctx.query.get("f") ?? undefined;
    if (!p) return back(vr, "balloons", { c, f });
    const g = keypad(vr, url("balloon-extra-choice", { p: p.id, c, f }));
    sp(g, ctx, "balloon_extra_info", { item: p.name });
    return back(vr, "balloons", { c, f });
  },

  "balloon-extra-choice"(ctx, vr) {
    const p = ctx.query.get("p") ?? "";
    const c = ctx.query.get("c") ?? undefined;
    const f = ctx.query.get("f") ?? undefined;
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "date", { p });
    if (d === "*" || !d) return back(vr, "balloons", { c, f });
    sp(vr, ctx, "not_valid");
    return back(vr, "balloon-extra-info", { p, c, f });
  },

  async "balloon-pick"(ctx, vr) {
    const c = catNum(ctx.query.get("c"));
    const f = ctx.query.get("f") ?? undefined;
    const k = ctx.query.get("k") ?? "";
    const bst = (await getSettings()) as Record<string, unknown>;
    const bslots = balloonSlots(bst, await phoneProducts(c));
    const p0 = slotForKey(k, bslots, await listItems(c, f ?? null)); // item 47
    // PH-11: an added balloon left out of the list read is not a key either
    const p = p0 && !extraBalloonListed(extraBalloonsMode(bst), f) && !bslots.some((x) => x.productId === p0.id && slotRecorded(x)) ? null : p0;
    if (!p) {
      sp(vr, ctx, "not_valid");
      return back(vr, "balloons", { c, f });
    }
    await track(ctx.callSid, "item_heard", `Chose ${p.name}`, { item: p.name, productId: p.id });
    // item 47: an Admin-added balloon has no item number for box 154: straight to the date, as other categories' items
    if (!balloonEntry(p.name)) {
      // PH-11 (c): a short screen with its name first, once its words are approved (Google voice says the name)
      if (extraBalloonsMode(bst) === "describe" && !promptWaiting(ctx.prompts, "balloon_extra_info")) return back(vr, "balloon-extra-info", { p: p.id, c, f });
      return back(vr, "date", { p: p.id });
    }
    return back(vr, "balloon", { p: p.id, f }); // P21: the list's "free that date" filter comes along for star
  },

  /** Box 154: "{Item}, item {item number}, {price}. To add it to your shopping cart, press 1. ..." */
  async balloon(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    if (!p) return back(vr, "book");
    const f = ctx.query.get("f") ?? undefined;
    const g = keypad(vr, url("balloon-choice", { p: p.id, f }));
    // the whole item recording ("item seven two zero one") for "item {number}" when it is uploaded (Nov 24, 2026)
    const bn = balloonEntry(p.name)?.number;
    sp(g, ctx, "box154", { item: p.name, number: digitWords(bn ?? ""), price: spokenMoney(p.priceCents), ...(bn ? { "@number": `balloon_num_${bn}` } : {}) });
    const pk = await photoKeyFor(ctx, "balloon", p); // P-C (off)
    if (pk) sp(g, ctx, "photo_offer", { key: pk });
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "balloon", { p: p.id, f });
  },

  async "balloon-choice"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    if (!p) return back(vr, "book");
    const f = ctx.query.get("f") ?? undefined; // P21
    const d = ctx.body.Digits;
    if (!d) return bookNoInput(vr, ctx, "balloon", { p: p.id, f });
    if (d === "*") return back(vr, "balloons", { c: p.categoryId, f });
    if (d === "0") return back(vr, "cart");
    if (d === (await photoKeyFor(ctx, "balloon", p))) {
      await updateSession(ctx.callSid, { data: { photoBack: "balloon" } }, ctx.session);
      return back(vr, "tx-which", { p: "photo", o: p.id });
    }
    if (d === "1") {
      const day = ctx.session?.data.day;
      return day ? sameDayItem(ctx, vr, p.id, day) : back(vr, "date", { p: p.id });
    }
    if (d === "2") {
      await track(ctx.callSid, "item_details", `Heard the details of ${p.name}`, { item: p.name, productId: p.id });
      const sizes = balloonSizes(p.dimensions);
      // Box 155 (approved Nov 18, 2026): the Catalog description as its own sentence(s), then the sizes. No description:
      // just the sizes sentence; no sizes: the description, then "To add it to your shopping cart, press 1."
      let description = (p.spokenDescription || p.description).trim();
      if (description && !/[.!?]$/.test(description)) description += ".";
      if (description) description = description[0].toUpperCase() + description.slice(1);
      if (sizes || description) {
        const g = keypad(vr, url("balloon-choice", { p: p.id, f }));
        if (sizes) sp(g, ctx, "box155", { description, item: p.name, ...sizes });
        else {
          say(g, description);
          const tail = promptText(ctx.prompts, "box155", { description: "", item: "", length: "", width: "", height: "" }).match(/To add[^]*$/)?.[0];
          if (tail) say(g, tail);
        }
        menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
        return bookNoInput(vr, ctx, "balloon", { p: p.id, f });
      }
      if (p.spokenDescription || p.description) say(vr, p.spokenDescription || p.description);
      else sp(vr, ctx, "product_default_desc", { item: p.name });
      pause(vr);
      return back(vr, "balloon", { p: p.id, f });
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "balloon", { p: p.id, f });
  },

  async "category-choice"(ctx, vr) {
    const c = catNum(ctx.query.get("c"));
    // HU7: k = the first key of a two-digit choice; the second key (or none, or pound) comes with this request
    const k = ctx.query.get("k");
    // Hotline A item 38: 1 then star is star (back), never item 1
    const d = k ? ((ctx.body.Digits ?? "").includes("*") ? "*" : k + (ctx.body.Digits ?? "").replace(/[^0-9]/g, "")) : ctx.body.Digits;
    if (!d) return bookNoInput(vr, ctx, "category", { c, f: ctx.query.get("f") ?? undefined }); // keeps the "free that date" filter (audit L3)
    if (d === "*") return back(vr, "cats"); // star: the categories menu (box 12a, Nov 22, 2026)
    const f = ctx.query.get("f") ?? undefined; // P21: the "free that date" filter stays on every way back
    if (d === "0") return back(vr, "cart", { c, f }); // after the cart, the same item list plays again
    const items = await listItems(c, ctx.query.get("f"));
    if (!k && items.length > 9 && !(await isLaserBase(c)) && waitSecondDigit(vr, d, items.length, (x) => url("category-choice", { c, f, k: x }))) return vr;
    const p = /^\d{1,2}$/.test(d) && !d.startsWith("0") ? ((await isLaserBase(c)) ? laserList(items, (await phoneItemTypes()).products).find((x) => x.key === Number(d))?.p : items[Number(d) - 1]) : undefined;
    if (!p) {
      sp(vr, ctx, "not_valid");
      return back(vr, "category", { c, f: ctx.query.get("f") ?? undefined }); // deep check 09:00 P21: keeps the "free that date" filter, as no key does
    }
    await track(ctx.callSid, "item_heard", `Chose ${p.name}`, { item: p.name, productId: p.id });
    // Item first, then the date (Abraham). Adding more items for a day already chosen on this call skips the date.
    const day = ctx.session?.data.day;
    return day ? sameDayItem(ctx, vr, p.id, day) : back(vr, "date", { p: p.id });
  },

  async product(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    if (!p || !p.active) return back(vr, "menu");
    const g = keypad(vr, url("product-choice", { p: p.id }));
    if (!ctx.query.get("again")) {
      sp(g, ctx, "product_intro", { item: p.name, price: spokenMoney(p.priceCents) });
      await track(ctx.callSid, "item_heard", `Listened to ${p.name}`, { item: p.name, productId: p.id });
    }
    const pk = await photoKeyFor(ctx, "product", p); // P-C (off)
    if (pk) sp(g, ctx, "photo_offer", { key: pk });
    menuRun(g, ctx, "product_options", ["product_options", "cart_key", "star"]);
    return noInput(vr, ctx, "product", { p: p.id, again: 1 });
  },

  async "product-choice"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    if (!p) return back(vr, "menu");
    const d = ctx.body.Digits;
    if (!d) return noInput(vr, ctx, "product", { p: p.id, again: 1 });
    if (d === "*") return back(vr, "category", { c: p.categoryId });
    if (d === "0") return back(vr, "cart");
    if (d === (await photoKeyFor(ctx, "product", p))) {
      await updateSession(ctx.callSid, { data: { photoBack: "product" } }, ctx.session);
      return back(vr, "tx-which", { p: "photo", o: p.id });
    }
    if (d === "1") {
      await track(ctx.callSid, "item_details", `Heard the details of ${p.name}`, { item: p.name, productId: p.id });
      if (p.spokenDescription || p.description) say(vr, p.spokenDescription || p.description);
      else sp(vr, ctx, "product_default_desc", { item: p.name });
      pause(vr);
      return back(vr, "product", { p: p.id, again: 1 });
    }
    if (d === "2") {
      const day = ctx.session?.data.day;
      return day ? sameDayItem(ctx, vr, p.id, day) : back(vr, "date", { p: p.id });
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "product", { p: p.id, again: 1 });
  },

  /** The event date, keys only (Abraham): MMDD. p = the item chosen (then its availability). */
  date(ctx, vr) {
    const p = ctx.query.get("p") ?? undefined;
    const a = ctx.query.get("a") ?? undefined; // "another day" from box 25 or welcome back (Hark's audit H1, Nov 24, 2026)
    // Pound after the digits finishes the date (audit M3): it is never read as part of the date. Hotline A item 44: star
    // ends the entry at once (it waited the whole date time as a "digit"); Twilio says which key ended it
    // (FinishedOnKey), so date-heard tells star from silence. The date is 4 keys, so pound is never needed to end it.
    const g = keypad(vr, url("date-heard", { p, a }), DATE_KEYS(vr));
    menuRun(g, ctx, "book_date_prompt", ["book_date_prompt", "star"]);
    return bookNoInput(vr, ctx, "date", { p, a });
  },

  async "date-heard"(ctx, vr) {
    const p = ctx.query.get("p") ?? undefined;
    const a = ctx.query.get("a") ?? undefined;
    const digits = (ctx.body.Digits ?? "").replace(/#/g, ""); // "1208#": the pound only ends the entry (audit M3)
    const star = ctx.body.FinishedOnKey === "*" || digits.includes("*"); // item 44: star ends the entry at once
    const it2 = ctx.query.get("s") === "it2" && p ? { p, n: ctx.query.get("n")!, s: ctx.query.get("f") ?? "1" } : null; // item taken menu v2, Screen 3 key 3
    if (it2 && !digits && !star) return bookNoInput(vr, ctx, "it2-date", it2);
    if (it2 && star) return back(vr, "it2-dates", { p: it2.p, d: it2.n, s: it2.s }); // star: the screen before (Screen 3)
    if (!digits && !star) {
      // no key (the screen now always answers, item 44): the same no-key handling as before, per screen
      const n = ctx.query.get("n");
      return ctx.query.get("s") === "n" && p && n ? bookNoInput(vr, ctx, "nearest-date", { p, d: n }) : bookNoInput(vr, ctx, "date", { p, a });
    }
    if (star) {
      // Hotline A item 45: from the nearest-days screen with nothing free, star is one step back: the item taken menu
      const n = ctx.query.get("n");
      if (p && n) return back(vr, "booked", { p, d: n });
      // Star goes back one step: the rentals in that item's category, box 25 for another day, or the bookings menu
      const prod = p ? await getProduct(Number(p)) : null;
      return prod ? back(vr, "category", { c: prod.categoryId }) : a ? back(vr, "added-menu", { n: 1 }) : back(vr, "book"); // n: no "Successfully added" again (Hark's bug 7)
    }
    const today = todayISO();
    const r = parseDateInput({ digits }, today, { threeDigits: String(((await getSettings()) as Record<string, unknown>).threeDigitDate ?? "mdd") }); // P17
    if (!r.ok) {
      await track(ctx.callSid, "date_unclear", `Date not usable (${r.reason})`, { key: digits, reason: r.reason });
      sp(vr, ctx, r.reason === "past" ? "date_past" : r.reason === "too_far" ? "date_too_far" : "date_unclear");
      return it2 ? back(vr, "it2-date", it2) : back(vr, "date", { p, a });
    }
    const cal = await getSettings();
    const chk = checkEventDate(r.date, cal);
    if (it2 && (!chk.ok || !sameDayOpen(r.date, calendarNow(), cal as never))) {
      // a closed day (or today after the cut-off): the usual line, then the same date question
      if (!chk.ok) sp(vr, ctx, "date_closed", { date: spokenDate(r.date), reason: chk.day.reasonEn ?? chk.day.reason ?? "a holiday" });
      else sp(vr, ctx, "same_day_closed");
      return back(vr, "it2-date", it2);
    }
    if (it2) {
      // the taken item taken on that date too: Screen 1 again with the new date; else Screen 4 for the caller's date
      const prod = await getProduct(Number(it2.p));
      if (!prod || !(await it2Check(ctx, prod, it2.n, r.date, cal)).takenOk) return back(vr, "booked", { p: it2.p, d: r.date });
      await track(ctx.callSid, "date_asked", `Item taken menu v2: asked about ${spokenDate(r.date)}`, { date: r.date, key: digits });
      return back(vr, "it2-move", { p: it2.p, d: r.date, o: it2.n, s: it2.s });
    }
    // Main session, Nov 30: the Mutze Shabbos Saturday the phone books follows the same-day cut-off too (called on that
    // Saturday night after Shabbos: the same line as any day after the cut-off, never a booking for tonight)
    if (!chk.ok && !sameDayOpen(r.date, calendarNow(), cal as never)) {
      const { phoneMutzeSaturday } = await import("@/lib/mutze-price");
      if (phoneMutzeSaturday(r.date, cal as never, (iso) => dayInfo(iso, cal).closed)) {
        await track(ctx.callSid, "date_closed", `Asked for today (${spokenDate(r.date)}) after the same-day cut-off`, { date: r.date, reason: "same-day cut-off" });
        sp(vr, ctx, "same_day_closed");
        return back(vr, "date", { p, a });
      }
    }
    if (!chk.ok && (await saturdayMutze(ctx, vr, r.date, p, cal))) return vr;
    if (!chk.ok) {
      await track(ctx.callSid, "date_closed", `Asked for ${spokenDate(r.date)}: closed`, { date: r.date, reason: chk.day.reasonEn ?? chk.day.reason ?? null });
      // Abraham, Nov 20, 2026: the day before and the day after both open, and the item known: get it the day before
      if (p && closedDayOffer(r.date, today, cal as never, closedForOffer(cal))) return back(vr, "closed-offer", { p, d: r.date });
      sp(vr, ctx, "date_closed", { date: spokenDate(r.date), reason: chk.day.reasonEn ?? chk.day.reason ?? "a holiday" }); // Ashkenazi English names (Abraham)
      return back(vr, "date", { p, a });
    }
    // Same-day cut-off (Abraham, Nov 27, 2026, 12:19 AM): after 3:30 PM (chatzos on Friday and Erev Yom Tov) today is
    // treated like a closed day: the line, then the date step again for another date
    if (!sameDayOpen(r.date, calendarNow(), cal as never)) {
      await track(ctx.callSid, "date_closed", `Asked for today (${spokenDate(r.date)}) after the same-day cut-off`, { date: r.date, reason: "same-day cut-off" });
      sp(vr, ctx, "same_day_closed");
      return back(vr, "date", { p, a });
    }
    await track(ctx.callSid, "date_asked", `Asked about ${spokenDate(r.date)}`, { date: r.date, key: digits });
    return back(vr, "date-ask", { p, d: r.date, a });
  },

  /**
   * A closed day (Abraham, Nov 20, 2026): "We are closed on {date} for {reason}. You can get it the day before, on
   * {before}, in the morning before 12:00 PM, and keep it until {after}, at 9:00 AM, for a total of {price}. To book it,
   * press 1. Otherwise, please pick another date." Then the date prompt and the back line: 1 books it, four digits are a
   * new date, star goes back one step (the item's list).
   */
  async "closed-offer"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const date = ctx.query.get("d")!;
    const prod = await getProduct(Number(p));
    const cal = await getSettings();
    const offer = prod ? closedDayOffer(date, todayISO(), cal as never, closedForOffer(cal)) : null;
    if (!prod || !offer) return back(vr, "date", { p });
    const day = dayInfo(date, cal);
    // Box 17 (Nov 22, 2026): recorded pieces with the live parts between them; 1 books it, 2 another date, star back
    const g = keypad(vr, url("closed-offer-choice", { p, d: date }));
    sp(g, ctx, "closed_day_intro", { date: spokenDate(date), reason: day.reasonEn ?? day.reason ?? "a holiday" });
    sp(g, ctx, "closed_day_get", { before: spokenDate(offer.before), after: spokenDate(offer.after), price: spokenMoney(Math.round(prod.priceCents * offer.days)) });
    menuRun(g, ctx, "closed_book_it", ["closed_book_it", "closed_pick_another", "star"]);
    return bookNoInput(vr, ctx, "closed-offer", { p, d: date });
  },

  async "closed-offer-choice"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const date = ctx.query.get("d")!;
    const d = ctx.body.Digits ?? "";
    if (!d) return bookNoInput(vr, ctx, "closed-offer", { p, d: date });
    if (d === "2") return back(vr, "date", { p }); // pick another date
    if (d === "*") return handlers["date-heard"](ctx, vr); // star: one step back, the item's list
    if (d !== "1") {
      sp(vr, ctx, "not_valid");
      return back(vr, "closed-offer", { p, d: date });
    }
    const cal = await getSettings();
    const offer = closedDayOffer(date, todayISO(), cal as never, closedForOffer(cal));
    if (!offer) return back(vr, "date", { p });
    const spans = { ...(ctx.session?.data.spanDays ?? {}), [offer.before]: { after: offer.after, days: offer.spanDays } };
    await updateSession(ctx.callSid, { data: { spanDays: spans } }, ctx.session);
    if (ctx.session) ctx.session.data.spanDays = spans;
    await track(ctx.callSid, "step", `Closed ${spokenDate(date)}: booked from ${spokenDate(offer.before)} to ${spokenDate(offer.after)}`, { date, before: offer.before, after: offer.after, days: offer.days });
    await chooseDay(ctx, offer.before);
    return back(vr, "qty", { p, d: offer.before });
  },

  /** "You entered Tuesday, March 5th. If that is correct, press pound to continue. To enter a different date, press 1." */
  async "date-ask"(ctx, vr) {
    const p = ctx.query.get("p") ?? undefined;
    const date = ctx.query.get("d") ?? "";
    // No date (an old or broken link, Hark's review M9): ask for the date again instead of "something went wrong"
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return back(vr, "date", { p });
    // Box 150 (Abraham, Nov 18, 2026): a Friday in Chanukah or Chol Hamoed can be kept for Mutze Shabbes
    // Deep check Nov 30 W: never offered with its Sunday pickup on a day the Owner closed (Business hours & holidays)
    const fmSettings = (await getSettings()) as never;
    if (friMutzeOffered(date, fmSettings) && !dayInfo(friMutzePickup(date), fmSettings).closed) {
      const g = keypad(vr, url("date-confirm", { p, d: date, f: 1, a: ctx.query.get("a") ?? undefined }));
      sp(g, ctx, "fri_mutze_check", { date: spokenDate(date) });
      backLine(g, ctx);
      return bookNoInput(vr, ctx, "date-ask", { p, d: date, a: ctx.query.get("a") ?? undefined });
    }
    // Box 18 (Abraham, Nov 22, 2026): the item is known: book it, add the next day too, or another date
    const prod = p ? await getProduct(Number(p)) : null;
    if (prod) {
      // Dec 4 (Admin "phoneBox18CheckFirst", off): an item not free that date (taken, or closed by a season rule) goes
      // straight to the item taken screen, never "To book the item for that date" first
      if ((fmSettings as Record<string, unknown>).phoneBox18CheckFirst === true && (await checkBookable(prod.id, prod.quantity, date, db, keptPickup(ctx, date))) <= 0) {
        await track(ctx.callSid, "unavailable", `${prod.name} not available on ${spokenDate(date)}`, { item: prod.name, productId: prod.id, date });
        return back(vr, "booked", { p: prod.id, d: date });
      }
      const two = await secondDay(prod, date, ctx);
      const ts = thuSunPhoneOn(ctx, await thuSunWeekendOn()) ? await thuSunOffer(prod, date) : null; // Thursday to Sunday (A31 / #16)
      const g = keypad(vr, url("box18-choice", { p, d: date, t: two ? 1 : 0, ...(ts ? { w: 1 } : {}) }));
      sp(g, ctx, "box18_book", { item: prod.name, date: spokenDate(date) });
      if (two) sp(g, ctx, "box18_second", { weekday: spokenDate(two.next).split(",")[0], price: spokenMoney(two.moreCents) });
      if (ts) spPreviewDraft(g, ctx, "box18_thusun", { price: spokenMoney(ts.cents) });
      menuRun(g, ctx, "box18_other_date", ["box18_other_date", "star"]);
      // P18 alternative (Admin "phoneBox18NoKeyBooks", off): no key on Box 18 books the item for that date, as key 1
      if ((fmSettings as Record<string, unknown>).phoneBox18NoKeyBooks === true) {
        vr.redirect({ method: "POST" }, url("box18-choice", { p, d: date, t: two ? 1 : 0, ...(ts ? { w: 1 } : {}), nk: 1 }));
        return vr;
      }
      return bookNoInput(vr, ctx, "date-ask", { p, d: date, a: ctx.query.get("a") ?? undefined });
    }
    const g = keypad(vr, url("date-confirm", { p, d: date, a: ctx.query.get("a") ?? undefined }));
    sp(g, ctx, "book_date_entered", { date: spokenDate(date) });
    confirmEnd(g, ctx);
    backLine(g, ctx); // Abraham, Nov 20, 2026: no shopping cart option on this step
    return bookNoInput(vr, ctx, "date-ask", { p, d: date, a: ctx.query.get("a") ?? undefined });
  },

  async "box18-choice"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const date = ctx.query.get("d")!;
    const noKey = !ctx.body.Digits && ctx.query.get("nk") === "1"; // P18: "phoneBox18NoKeyBooks" on and no key pressed
    if (noKey) await track(ctx.callSid, "step", `Box 18: no key, booked for ${spokenDate(date)} (Admin: no key books the date)`, { date });
    const d = noKey ? "1" : ctx.body.Digits;
    if (d === "*" || d === "3") return back(vr, "date", { p }); // star: one step back; 3: a different date
    if (d === "2" && ctx.query.get("t") === "0") return back(vr, "date", { p }); // no second-day offer: 2 = a different date (Batch 3 item 26a)
    const weekendWords = await thuSunWeekendOn();
    if (d === "4" && ctx.query.get("w") === "1" && thuSunPhoneOn(ctx, weekendWords)) {
      // Thursday to Sunday (A31 / #16): kept to Sunday, picked up Monday, at 1.5 times the rental
      const tp = await getProduct(Number(p));
      const ts = tp ? await thuSunOffer(tp, date) : null;
      if (!ts) {
        sp(vr, ctx, "not_valid");
        return back(vr, "date-ask", { p, d: date });
      }
      await clearSpan(ctx, date);
      const kept = new Set(ctx.session?.data.thuSunDays ?? []);
      kept.add(date);
      await updateSession(ctx.callSid, { data: { thuSunDays: [...kept] } }, ctx.session);
      if (ctx.session) ctx.session.data.thuSunDays = [...kept];
      await chooseDay(ctx, date);
      await track(ctx.callSid, "step", `Box 18: ${spokenDate(date)} kept Thursday to Sunday (picked up ${spokenDate(ts.pickup)})`, { date, pickup: ts.pickup });
      // P21: the approved weekend special line (Puck; slots ws_a, ws_b, ws_c); off: today's draft line
      if (weekendWords) sp(vr, ctx, "thusun_weekend", { price: spokenMoney(ts.cents), date: spokenDate(ts.pickup) });
      else spPreviewDraft(vr, ctx, "thusun_price", { price: spokenMoney(ts.cents), date: spokenDate(ts.pickup) });
      return back(vr, "qty", { p, d: date });
    }
    if (d === "1" || d === "2") await dropThuSun(ctx, date); // key 1 or 2: never Thursday to Sunday from an earlier key 4
    if (d === "1") {
      await clearSpan(ctx, date); // key 1: this date only, never stretched by an earlier key 2
      await chooseDay(ctx, date);
      return back(vr, "qty", { p, d: date });
    }
    const prod = d === "2" && ctx.query.get("t") === "1" ? await getProduct(Number(p)) : null;
    const two = prod ? await secondDay(prod, date, ctx) : null;
    if (!two) {
      if (d) sp(vr, ctx, "not_valid");
      return back(vr, "date-ask", { p, d: date });
    }
    // Key 2: the next day too, charged as its days (1.5, or 2 on Chanukah and Chol Hamoed), picked up after it
    const spans = { ...(ctx.session?.data.spanDays ?? {}), [date]: { after: two.after, days: two.days, both: two.next } };
    await updateSession(ctx.callSid, { data: { spanDays: spans } }, ctx.session);
    if (ctx.session) ctx.session.data.spanDays = spans;
    await track(ctx.callSid, "step", `Box 18: ${spokenDate(date)} and ${spokenDate(two.next)}`, { date, next: two.next, days: two.days });
    await chooseDay(ctx, date);
    return back(vr, "qty", { p, d: date });
  },

  async "date-confirm"(ctx, vr) {
    const p = ctx.query.get("p") ?? undefined;
    const date = ctx.query.get("d")!;
    const d = ctx.body.Digits;
    if (ctx.query.get("f") === "1") return friMutzeChoice(ctx, vr, p, date, d, ctx.query.get("a") ?? undefined);
    // Nov 23, 2026: 1 confirms; 2 tries again (the date step); star one step back; pound or another key is not valid
    const a = ctx.query.get("a") ?? undefined;
    if (d === "2" || d === "*") return back(vr, "date", { p, a });
    if (d !== "1") {
      if (d) sp(vr, ctx, "not_valid");
      return back(vr, "date-ask", { p, d: date, a });
    }
    await clearSpan(ctx, date);
    // Phone audit: a date confirmed here is a plain booking, as clearSpan does for a next-day span: a Thursday kept to
    // Sunday earlier on the call (Box 18 key 4) is never carried into it (it was picked up Monday and charged 1.5 times
    // without the caller choosing it)
    await dropThuSun(ctx, date);
    await chooseDay(ctx, date);
    // No item yet (another day, from box 25 or welcome back): the categories (box 12a) for that day, never the bookings
    // menu (Hark's audit H1, Nov 24, 2026: callers heard it as "back to the first menu")
    return p ? back(vr, "qty", { p, d: date }) : back(vr, "cats");
  },

  /**
   * Item taken (Abraham, Nov 19, 2026, 10:25 PM, whole phone system, welcome back and every booking, also when someone
   * just booked the last one): "We are sorry, the {item} is no longer available for {date}. To check the closest
   * available {category} on the same date, press 1. For the nearest available date, press 2." Then the shared cart line
   * and the shared star line. The old size up / down and "other dates" screens are gone.
   */
  async booked(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "menu");
    const rq = ctx.query.get("rq") === "1" ? 1 : undefined; // P12: more taken items from welcome back come after this one
    if (await itemTakenV2On()) {
      // Item taken menu v2, Screen 1 (Abraham's approved line, unchanged), then the cart and star lines
      const g1 = keypad(vr, url("it2-choice", { p: p.id, d: date, rq }));
      sp(g1, ctx, "item_taken", { item: p.name, date: spokenDate(date), category: await singularCategory(p.categoryId) });
      menuRun(g1, ctx, "cart_key", ["cart_key", "star"]);
      return bookNoInput(vr, ctx, "booked", { p: p.id, d: date, rq });
    }
    const g = keypad(vr, url("taken-choice", { p: p.id, d: date, rq }));
    // Abraham's approved line (Nov 27, 2026, 12:01 AM): 1 closest sizes, 2 nearest days; PH-17: a category's own
    // approved line (nearest days first, or nearest days only) when the Owner chose one
    sp(g, ctx, (await takenPlanFor(ctx, p)).line);
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "booked", { p: p.id, d: date, rq });
  },

  async "taken-choice"(ctx, vr) {
    const p = Number(ctx.query.get("p"));
    const date = ctx.query.get("d")!;
    const d = ctx.body.Digits;
    // deep audit (item 24): the Owner's order of the two options, once the item taken line says it (else 1 sizes, 2 days)
    const prod = await getProduct(p);
    const keys = prod ? await takenPlanFor(ctx, prod) : takenKeys(phoneOffers((await getSettings()) as Record<string, unknown>), heardWords(ctx.prompts.item_not_available, promptText(ctx.prompts, "item_not_available")));
    if (keys.sizes && d === keys.sizes) return back(vr, "taken-size", { p, d: date });
    if (d === keys.dates) return back(vr, "nearest-date", { p, d: date });
    if (d === "0") return back(vr, ctx.query.get("rq") === "1" ? "resume-items" : "cart"); // P12: the next taken item, then the cart
    if (d === "*") return starToCategory(vr, p); // star: one menu back, the item's list
    sp(vr, ctx, "not_valid");
    return back(vr, "booked", { p, d: date, rq: ctx.query.get("rq") === "1" ? 1 : undefined });
  },

  /**
   * Item taken, key 1 (Abraham, Nov 25, 2026, 8:08 PM): the next size down and the next size up in the same category
   * (Admin size order), each only if free on that date; one side only when the other has nothing; neither: the
   * category list of what is free that day, as before. 1 = size down, 2 = size up, then quantity and add as usual.
   */
  async "taken-size"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "book");
    const cal = await getSettings();
    const kept = keptPickup(ctx, date); // Hotline A item 41: checked over every day the rental is out, as adding it is
    const [dn, up] = await Promise.all([nearestSize(p, date, -1, cal, kept), nearestSize(p, date, 1, cal, kept)]);
    if (!dn && !up) {
      // Hotline A item 46: nothing at all free in the category that day: the approved "nothing is available in that
      // section" line and back to the item taken menu (key 2, the nearest days, stays), never the bookings menu
      if (!(await listItems(p.categoryId, date)).length) {
        sp(vr, ctx, "category_empty");
        return back(vr, "booked", { p: p.id, d: date });
      }
      await chooseDay(ctx, date);
      return back(vr, "category", { c: p.categoryId, f: date });
    }
    // Abraham, Nov 30, 2026, 1:19 PM ET (final): both free = smaller on 1, larger on 2; only the larger = it is key 1;
    // only the smaller = 1, then "A larger option is not available for your date."
    const k1 = dn ?? up!;
    const k2 = dn && up ? up : undefined;
    const g = keypad(vr, url("taken-size-choice", { p: p.id, d: date, k1: k1.id, k2: k2?.id }));
    if (dn && up) {
      sp(g, ctx, "taken_smaller", { item: dn.name });
      sp(g, ctx, "taken_larger_after", { item: up.name });
    } else if (up) sp(g, ctx, "taken_larger_only", { item: up.name });
    else {
      sp(g, ctx, "taken_smaller", { item: dn!.name });
      sp(g, ctx, "taken_no_larger");
    }
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "taken-size", { p: p.id, d: date });
  },

  async "taken-size-choice"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const date = ctx.query.get("d")!;
    const pick = ({ "1": ctx.query.get("k1"), "2": ctx.query.get("k2") } as Record<string, string | null>)[ctx.body.Digits ?? ""];
    if (pick) {
      await chooseDay(ctx, date);
      return back(vr, "qty", { p: pick, d: date });
    }
    if (ctx.body.Digits === "0") return back(vr, "cart");
    if (ctx.body.Digits === "*") return back(vr, "booked", { p, d: date }); // star: back to the item taken menu
    if (!ctx.body.Digits) return bookNoInput(vr, ctx, "taken-size", { p, d: date });
    sp(vr, ctx, "not_valid");
    return back(vr, "taken-size", { p, d: date });
  },

  /**
   * Item taken, key 2 (Abraham, Nov 25, 2026, 8:08 PM): the same item the open day before and the open day after the
   * chosen date (closed days skipped), each only if free; if neither, the nearest free date before and after (today to
   * three months ahead). 1 = the earlier date, 2 = the later one, then quantity and add as usual. Nothing free at all:
   * the date prompt.
   */
  async "nearest-date"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "book");
    const cal = await getSettings();
    const opts = await takenDays(p, date, cal);
    if (!opts.before && !opts.after) {
      // Hotline A item 45: why the date question comes (slot taken_no_dates, waiting for Abraham's words: silent until
      // approved); star there goes back to the item taken menu (n = the taken date), not the item list
      sp(vr, ctx, "taken_no_dates", { item: p.name });
      const g = keypad(vr, url("date-heard", { p: p.id, s: "n", n: date }), DATE_KEYS(vr)); // s: the nearest-date screen (S23); item 44: star at once
      menuRun(g, ctx, "book_date_prompt", ["book_date_prompt", "star"]);
      return bookNoInput(vr, ctx, "nearest-date", { p: p.id, d: date });
    }
    const g = keypad(vr, url("nearest-choice", { p: p.id, d: date, b: opts.before ?? undefined, a: opts.after ?? undefined }));
    // MN-06: the Owner's answer for the older item-taken lines (as today by default)
    const takenMode = takenOldModeOf((cal as Record<string, unknown>).takenOldSlots);
    const takenLine = (old: TakenOldSlot, vars: Record<string, string>) => {
      const slot = takenSlotToPlay(old, takenMode, (k) => Boolean(ctx.prompts[k as PromptKey]?.recordingId || ctx.prompts[k as PromptKey]?.audioUrl));
      if (slot) heldLine(g, ctx, slot as PromptKey, vars);
    };
    if (opts.near) {
      if (opts.before) takenLine("taken_day_before", { item: p.name, date: spokenDate(opts.before) });
      if (opts.after) takenLine(opts.before ? "taken_day_after" : "taken_day_after_only", { item: p.name, date: spokenDate(opts.after) });
    } else {
      if (opts.before) takenLine("taken_nearest_before", { date: spokenDate(opts.before) });
      if (opts.after) takenLine("taken_nearest_after", { date: spokenDate(opts.after) });
    }
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "nearest-date", { p: p.id, d: date });
  },

  async "nearest-choice"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const date = ctx.query.get("d") ?? undefined;
    const pick = ({ "1": ctx.query.get("b"), "2": ctx.query.get("a") } as Record<string, string | null>)[ctx.body.Digits ?? ""];
    if (pick) {
      // Deep check 09:00 P17: another date for this item: a next-day choice made earlier for that date (another item's) never carries over
      if (pick !== date) await clearSpan(ctx, pick);
      await chooseDay(ctx, pick);
      return back(vr, "qty", { p, d: pick });
    }
    if (ctx.body.Digits === "0") return back(vr, "cart");
    if (ctx.body.Digits === "*") return date ? back(vr, "booked", { p, d: date }) : starToCategory(vr, Number(p)); // star: the item taken menu
    if (!ctx.body.Digits) return bookNoInput(vr, ctx, "nearest-date", { p, d: date });
    sp(vr, ctx, "not_valid");
    return back(vr, "nearest-date", { p, d: date });
  },

  /* ---------- Item taken menu v2 (Abraham, Dec 3, 2026, 10:50 PM ET; Admin "itemTakenMenuV2") ---------- */

  async "it2-choice"(ctx, vr) {
    const p = Number(ctx.query.get("p"));
    const date = ctx.query.get("d")!;
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "it2-size", { p, d: date });
    if (d === "2") return back(vr, "it2-dates", { p, d: date, s: 1 });
    const rq = ctx.query.get("rq") === "1" ? 1 : undefined; // P12
    if (d === "0") return back(vr, rq ? "resume-items" : "cart"); // P12: the next taken item from welcome back, then the cart
    if (d === "*") return starToCategory(vr, p); // star: the screen before, the item's list
    if (!d) return bookNoInput(vr, ctx, "booked", { p, d: date, rq });
    sp(vr, ctx, "not_valid");
    return back(vr, "booked", { p, d: date, rq });
  },

  /** Screen 2: the smaller and larger options free that day, and every item of the category free that day (key 3). */
  async "it2-size"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "book");
    const cal = await getSettings();
    const kept = keptPickup(ctx, date);
    const category = await pluralCategory(p.categoryId);
    if (!(await listItems(p.categoryId, date)).length) {
      // line 8: nothing of the category free that day; 2 = the nearest available date (Screen 3)
      const g8 = keypad(vr, url("it2-size-choice", { p: p.id, d: date, n: 1 }));
      sp(g8, ctx, "it_line08", { category, date: spokenDate(date) });
      menuRun(g8, ctx, "cart_key", ["cart_key", "star"]);
      return bookNoInput(vr, ctx, "it2-size", { p: p.id, d: date });
    }
    const [dn, up] = await Promise.all([nearestSize(p, date, -1, cal, kept), nearestSize(p, date, 1, cal, kept)]);
    const k1 = dn ?? up;
    const k2 = dn && up ? up : undefined;
    const g = keypad(vr, url("it2-size-choice", { p: p.id, d: date, k1: k1?.id, k2: k2?.id }));
    if (dn && up) {
      sp(g, ctx, "taken_smaller", { item: dn.name });
      sp(g, ctx, "taken_larger_after", { item: up.name });
    } else if (up) sp(g, ctx, "taken_larger_only", { item: up.name });
    else if (dn) {
      sp(g, ctx, "taken_smaller", { item: dn.name });
      sp(g, ctx, "taken_no_larger");
    }
    sp(g, ctx, "it_line07", { category });
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "it2-size", { p: p.id, d: date });
  },

  async "it2-size-choice"(ctx, vr) {
    const p = Number(ctx.query.get("p"));
    const date = ctx.query.get("d")!;
    const d = ctx.body.Digits;
    const none = ctx.query.get("n") === "1"; // the line 8 screen: only 2, 0 and star
    const pick = none ? null : ({ "1": ctx.query.get("k1"), "2": ctx.query.get("k2") } as Record<string, string | null>)[d ?? ""];
    if (pick) {
      await chooseDay(ctx, date);
      return back(vr, "qty", { p: pick, d: date });
    }
    if (!none && d === "3") {
      const prod = await getProduct(p);
      await chooseDay(ctx, date);
      return back(vr, "category", { c: prod?.categoryId, f: date }); // every item of the category free that day
    }
    if (none && d === "2") return back(vr, "it2-dates", { p, d: date, s: 2 });
    if (d === "0") return back(vr, "cart");
    if (d === "*") return back(vr, "booked", { p, d: date }); // the screen before: Screen 1
    if (!d) return bookNoInput(vr, ctx, "it2-size", { p, d: date });
    sp(vr, ctx, "not_valid");
    return back(vr, "it2-size", { p, d: date });
  },

  /** Screen 3: other dates, only where every item in the cart is free too. */
  async "it2-dates"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    const from = ctx.query.get("s") ?? "1"; // the screen before (1 or 2), for star
    if (!p) return back(vr, "book");
    const cal = await getSettings();
    const ok = async (x: string | null) => Boolean(x) && it2AllFree(await it2Check(ctx, p, date, x!, cal));
    const b = openDayNear(date, -1, cal);
    const a = openDayNear(date, 1, cal);
    const [okB, okA] = [await ok(b), await ok(a)];
    const o = phoneOffers(cal as Record<string, unknown>);
    let before = okB ? b : null;
    let after = okA ? a : null;
    if (!before) for (let i = 1; i <= o.nearestBefore; i++) {
      const x = addDays(date, -i);
      if (x < todayISO()) break;
      if (await ok(x)) { before = x; break; }
    }
    if (!after) for (let i = 1; i <= o.nearestAfter; i++) {
      const x = addDays(date, i);
      if (x > lastPhoneDate(todayISO())) break;
      if (await ok(x)) { after = x; break; }
    }
    const g = keypad(vr, url("it2-dates-choice", { p: p.id, d: date, s: from, b: before ?? undefined, a: after ?? undefined }));
    if (before) sp(g, ctx, okB ? "it_line09" : "it_line11", { item: p.name, date: spokenDate(before) });
    if (after) sp(g, ctx, okA ? "it_line10" : "it_line12", { date: spokenDate(after) });
    sp(g, ctx, "it_l13");
    sp(g, ctx, "it_l14");
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "it2-dates", { p: p.id, d: date, s: from });
  },

  async "it2-dates-choice"(ctx, vr) {
    const p = Number(ctx.query.get("p"));
    const date = ctx.query.get("d")!;
    const from = ctx.query.get("s") ?? "1";
    const d = ctx.body.Digits;
    const pick = ({ "1": ctx.query.get("b"), "2": ctx.query.get("a") } as Record<string, string | null>)[d ?? ""];
    if (pick) return back(vr, "it2-move", { p, d: pick, o: date, s: from });
    if (d === "3") return back(vr, "it2-date", { p, n: date, s: from });
    if (d === "4") {
      await chooseDay(ctx, date); // keep the date: the categories for it
      return back(vr, "cats");
    }
    if (d === "0") return back(vr, "cart");
    if (d === "*") return from === "2" ? back(vr, "it2-size", { p, d: date }) : back(vr, "booked", { p, d: date });
    if (!d) return bookNoInput(vr, ctx, "it2-dates", { p, d: date, s: from });
    sp(vr, ctx, "not_valid");
    return back(vr, "it2-dates", { p, d: date, s: from });
  },

  /** Screen 3 key 3: today's date question; the answer comes back through date-heard (s=it2). */
  "it2-date"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const n = ctx.query.get("n")!;
    const from = ctx.query.get("s") ?? "1";
    const g = keypad(vr, url("date-heard", { p, s: "it2", n, f: from }), DATE_KEYS(vr));
    menuRun(g, ctx, "book_date_prompt", ["book_date_prompt", "star"]);
    return bookNoInput(vr, ctx, "it2-date", { p, n, s: from });
  },

  /** Screen 4: every item in the cart moves to the new date (line 15), or one taken that day is named (line 16). */
  async "it2-move"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const to = ctx.query.get("d")!;
    const from = ctx.query.get("o")!;
    const back3 = ctx.query.get("s") ?? "1";
    if (!p) return back(vr, "book");
    const c = await it2Check(ctx, p, from, to, await getSettings());
    if (!c.dateOk || !c.takenOk) return back(vr, "booked", { p: p.id, d: to }); // taken there too: Screen 1 again
    if (!(await cartDayOf(ctx, from))) {
      // nothing in the cart for that day: nothing to move, the item on the new date as today
      await clearSpan(ctx, to);
      await chooseDay(ctx, to);
      return back(vr, "qty", { p: p.id, d: to });
    }
    const category = await pluralCategory(p.categoryId);
    const g = keypad(vr, url("it2-move-choice", { p: p.id, d: to, o: from, s: back3 }));
    if (!c.blocked.length) sp(g, ctx, "it_line15", { date: spokenDate(to), category });
    else {
      sp(g, ctx, "it_line16_a", { date: spokenDate(to), item: c.blocked[0].name });
      for (const x of c.blocked.slice(1)) sp(g, ctx, "it_line16_note", { item: x.name });
      sp(g, ctx, "it_line16_b", { category });
    }
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return bookNoInput(vr, ctx, "it2-move", { p: p.id, d: to, o: from, s: back3 });
  },

  async "it2-move-choice"(ctx, vr) {
    const pid = Number(ctx.query.get("p"));
    const to = ctx.query.get("d")!;
    const from = ctx.query.get("o")!;
    const back3 = ctx.query.get("s") ?? "1";
    const d = ctx.body.Digits;
    const again = { p: pid, d: to, o: from, s: back3 };
    if (d === "2") {
      const prod = await getProduct(pid);
      await chooseDay(ctx, to);
      return back(vr, "category", { c: prod?.categoryId, f: to }); // every item of the category free that day
    }
    if (d === "0") return back(vr, "cart");
    if (d === "*") return back(vr, "it2-dates", { p: pid, d: from, s: back3 });
    if (!d) return bookNoInput(vr, ctx, "it2-move", again);
    if (d !== "1") {
      sp(vr, ctx, "not_valid");
      return back(vr, "it2-move", again);
    }
    const p = await getProduct(pid);
    const cal = await getSettings();
    const day = await cartDayOf(ctx, from);
    if (!p || !day) return back(vr, "it2-move", again);
    const c = await it2Check(ctx, p, from, to, cal);
    if (!c.dateOk || !c.takenOk) return back(vr, "booked", { p: pid, d: to });
    // every cart item of that day, less any taken on the new date (line 16), plus the taken item
    const drop = new Set(c.blocked.map((x) => x.productId));
    const merge = (lists: { productId: number; qty: number }[][]) => {
      const m = new Map<number, number>();
      for (const l of lists) for (const i of l) m.set(i.productId, (m.get(i.productId) ?? 0) + i.qty);
      return [...m].map(([productId, qty]) => ({ productId, qty }));
    };
    const keep = day.items.filter((i) => !drop.has(i.productId)).map((i) => ({ productId: i.productId, qty: i.qty }));
    if (!keep.some((i) => i.productId === pid)) keep.push({ productId: pid, qty: 1 });
    const target = (await callOrders(ctx)).find((o) => o.order.eventDate === to && o.order.id !== day.order.id);
    const r = target
      ? await editOrderItems(target.order.id, { items: merge([target.items.map((i) => ({ productId: i.productId, qty: i.qty })), keep]), eventDate: to, pickupDate: target.order.pickupDate })
      : await editOrderItems(day.order.id, { items: merge([keep]), eventDate: to, pickupDate: pickupDateFor(to, cal) });
    if (!r.ok) {
      await track(ctx.callSid, "unavailable", `Item taken menu v2: the cart could not be moved to ${spokenDate(to)}`, { date: to, reason: r.reason });
      return back(vr, "it2-dates", { p: pid, d: from, s: back3 });
    }
    if (target) await cancelHold(day.order.id, "Moved to another date on the phone (item taken menu)");
    await clearSpan(ctx, from);
    await dropThuSun(ctx, from);
    await clearSpan(ctx, to);
    await chooseDay(ctx, to);
    await track(ctx.callSid, "step", `Item taken menu v2: the cart moved from ${spokenDate(from)} to ${spokenDate(to)}${c.blocked.length ? ` (removed: ${c.blocked.map((x) => x.name).join(", ")})` : ""}`, { from, to, removed: c.blocked.map((x) => x.name) });
    sp(vr, ctx, "it_line17", { date: spokenDate(to) });
    return back(vr, "cart");
  },

  // Old screens (removed Nov 20, 2026): a call already in one of them goes to the item taken prompt
  "booked-near"(ctx, vr) {
    return back(vr, "booked", { p: ctx.query.get("p")!, d: ctx.query.get("d")! });
  },
  "booked-same"(ctx, vr) {
    return back(vr, "booked", { p: ctx.query.get("p")!, d: ctx.query.get("d")! });
  },
  "booked-closest"(ctx, vr) {
    return back(vr, "booked", { p: ctx.query.get("p")!, d: ctx.query.get("d")! });
  },
  altdates(ctx, vr) {
    return back(vr, "booked", { p: ctx.query.get("p")!, d: ctx.query.get("d")! });
  },

  async qty(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "menu");
    const free = await checkBookable(p.id, p.quantity, date, db, keptPickup(ctx, date));
    if (free <= 0) {
      await track(ctx.callSid, "unavailable", `${p.name} not available on ${spokenDate(date)}`, { item: p.name, productId: p.id, date });
      return back(vr, "booked", { p: p.id, d: date });
    }
    // Abraham, Nov 18, 2026: no "How many would you like?" question and never how many are in stock; every item goes
    // into the cart as one (laser tag and paddle boats then offer one more at a time).
    // New plan 9C item 22 (Dec 2, 2026): a category the Owner set to ask (Phone settings, off by default) asks how many,
    // up to its highest quantity and never more than are free; the line waits for Abraham's words (preview only till then)
    const max = Math.min(qtyMax((await getSettings()) as Record<string, unknown>, p.categoryId), free);
    if (max >= 2 && !(process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, "qty_ask"))) return back(vr, "qty-ask", { p: p.id, d: date, m: max });
    return back(vr, "add", { p: p.id, d: date, q: 1 });
  },

  /** 9C item 22: "How many would you like? Please enter a number from 1 to {max}." (draft until approved) */
  "qty-ask"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const d = ctx.query.get("d")!;
    const m = Math.min(Math.max(Number(ctx.query.get("m")) || 1, 1), QTY_MAX);
    const g = keypad(vr, url("qty-choice", { p, d, m }));
    spPreviewDraft(g, ctx, "qty_ask", { max: m });
    backLine(g, ctx);
    return bookNoInput(vr, ctx, "qty-ask", { p, d, m });
  },

  async "qty-choice"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const d = ctx.query.get("d")!;
    const m = Math.min(Math.max(Number(ctx.query.get("m")) || 1, 1), QTY_MAX);
    const k = ctx.body.Digits ?? "";
    if (k === "*") {
      // star: one step back, the item list it came from
      const prod = await getProduct(Number(p));
      if (!prod) return back(vr, "cats");
      return (await isBounceHouse(prod.categoryId)) ? back(vr, "balloons", { c: prod.categoryId }) : back(vr, "category", { c: prod.categoryId });
    }
    if (!k) return bookNoInput(vr, ctx, "qty-ask", { p, d, m });
    const q = Number(k);
    if (!(Number.isInteger(q) && q >= 1 && q <= m)) {
      sp(vr, ctx, "not_valid");
      return back(vr, "qty-ask", { p, d, m });
    }
    return back(vr, "add", { p, d, q });
  },

  async "soldout-choice"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const d = ctx.body.Digits;
    const order = await currentOrder(ctx);
    if (d === "9" || d === "0") return back(vr, "cart");
    if (d === "*") return p ? back(vr, "category", { c: p.categoryId }) : back(vr, "book"); // star: one menu back
    if (d === "1" && !order && p) return back(vr, "date", { p: p.id });
    if ((d === "1" && order) || d === "2") return back(vr, p ? "category" : "menu", p ? { c: p.categoryId } : {});
    if (d && p) {
      sp(vr, ctx, "not_valid"); // # or any other key (Abraham: # is never a menu key)
      return back(vr, "qty", { p: p.id, d: ctx.session?.data.day ?? todayISO() });
    }
    return back(vr, "menu");
  },

  async add(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "menu");
    // Abraham, Nov 20, 2026: no quantity questions on the phone; every item goes in as one
    const asked = Number(ctx.query.get("q") || 1);
    const q = asked >= 1 && asked <= 9 ? asked : 1;
    // Nov 19, 2026: the water line moved to the opening of the jumping balloons list; it no longer plays here
    const session = ctx.session ?? (await ensureSession(ctx.callSid, ctx.from));
    // The held order for this day (one per rental day on the call)
    const existing = await dayOrder(ctx, date);
    const r = await reserveItem({
      orderId: existing?.order.id ?? null,
      productId: p.id,
      qty: q,
      eventDate: date,
      channel: "PHONE",
      holdExpiresAt: minutesFromNow(await phoneHoldMinutes()),
      callSid: ctx.callSid,
      pickupDate: keptPickup(ctx, date),
    });
    if (!r.ok) {
      if (r.reason === "unavailable") {
        await track(ctx.callSid, "unavailable", r.free > 0 ? `Only ${r.free} ${p.name} left on ${spokenDate(date)} (asked for ${q})` : `${p.name} was just booked for ${spokenDate(date)}`, { item: p.name, productId: p.id, date, asked: q, free: r.free });
        // 9C item 22 audit: some were booked while the caller chose how many, but some are still free: one free goes in
        // as one; more than one asks again, up to the number still free (never the item taken line while any is free)
        if (q > 1 && r.free === 1) return back(vr, "add", { p: p.id, d: date, q: 1 });
        if (q > 1 && r.free >= 2) return back(vr, "qty-ask", { p: p.id, d: date, m: Math.min(r.free, QTY_MAX) });
        // Abraham, Nov 20, 2026: someone just booked the last one: the same item taken prompt
        return back(vr, "booked", { p: p.id, d: date });
      }
      // Hotline A item 40: "Let us head back to the main menu" was wrong here (it goes to the cart or the categories);
      // the slot went_wrong_try (waiting for Abraham's words, silent until approved) says something went wrong
      sp(vr, ctx, "went_wrong_try");
      return (await callOrders(ctx)).length ? back(vr, "cart") : back(vr, "cats"); // not the main menu (audit L8)
    }
    await track(ctx.callSid, "item_added", `Added ${itemPhrase(q, p.name)} for ${spokenDate(date)}`, { item: p.name, productId: p.id, qty: q, date, orderId: r.orderId });
    // A closed day booked from the day before (Nov 20, 2026): the booking is charged as its days (1.5 or 2)
    const span = ctx.session?.data.spanDays?.[date];
    if (span?.days) {
      const SD = await import("@/lib/span-days"); // CR-5: the exact span too, while fractionalSpanOn is on
      await db.update(schema.orders).set(SD.spanColumns(span.days, await SD.fractionalSpanOn())).where(eq(schema.orders.id, r.orderId));
      const { refreshOrderTotals } = await import("@/lib/orders");
      await refreshOrderTotals(r.orderId);
    }
    const ids = [...new Set([...(session.data?.dayOrderIds ?? []), r.orderId])];
    const announce = session.data?.mutzeAnnounce === date;
    const lastAdded = { name: p.name, qty: q, date, ...(span?.both ? { date2: span.both } : {}) }; // box 25 names both dates after key 2
    await updateSession(ctx.callSid, { orderId: r.orderId, outcome: "carted", data: { day: date, dayOrderIds: ids, lastAdded, ...(announce ? { mutzeAnnounce: undefined } : {}) } }, session);
    // Box 149 when the date came before the item: now the item's price is known
    if (announce) await sayFriMutzePrice(vr, ctx, date, p.priceCents);
    // Abraham, Nov 22, 2026: box 25 after every item added, laser tag and paddle boats too (box 151 and box 152 dropped)
    // Abraham, Nov 19, 2026: row 11 every time an item is added (no shared cart line after it); a jumping balloon gets
    // the ocean balls question first, a maze or laser guns the extra gun packs first
    // Ocean balls only after the FIRST jumping balloon of the call (Abraham, Nov 24, 2026)
    if ((await isBounceHouse(p.categoryId)) && (await oceanMayOffer(ctx, p.id)) && (await oceanOnOffer(ctx, date))) {
      await updateSession(ctx.callSid, { data: { oceanOffered: true } }, ctx.session);
      // Ocean balls v2 (Nov 25, 2026, 14:08): box 25 with "To add ocean balls, press 9." after the added line
      return back(vr, "added-menu", { o: date });
    }
    // Key 9 "add another laser set" (Abraham, Nov 26, 2026): after every laser set (maze with 6 or 4 guns, guns only,
    // or an extra set added with 9), box 25 with the offer before the keep-shopping lines
    // P10 (Abraham, Dec 3, 2026): by the item's pack size; 6 and 4 get the key 9 offer, another size "To add another"
    const set = await laserSetSized(p.id);
    if (set?.size === 6 || set?.size === 4) return back(vr, "added-menu", { z: `${date}:${set.size}` });
    // Box 25 for laser tag and paddle boats (Nov 22, 2026): the added line, then a second one while another is free
    if (await secondOneKind(p.categoryId)) return back(vr, "added-second", { p: p.id, d: date });
    return back(vr, "added-menu");
  },

  /**
   * Box 25, laser tag and paddle boats (Abraham, Nov 22, 2026): "Successfully added to your cart: {Qnt} {item} for
   * {date}." then, only after the first one and while another is free that date (never how many), "To add a second
   * one, press 1." and "Otherwise, stay on the line." Key 1 works until the keep-shopping line starts.
   */
  async "added-second"(ctx, vr) {
    const p = await getProduct(Number(ctx.query.get("p")));
    const date = ctx.query.get("d")!;
    if (!p) return back(vr, "added-menu");
    const kind = await secondOneKind(p.categoryId);
    // Laser tag: the key 9 offer (Nov 26, 2026) replaced "To add another" and the second and third set lines
    const set = kind === "laser" ? await laserSetSized(p.id) : null;
    if (set?.size === 6 || set?.size === 4) return back(vr, "added-menu", { z: `${date}:${set.size}` });
    // P10: a pack size with no approved key 9 lines yet (for example 8): "To add another, press 1." until they are recorded
    const otherSize = kind === "laser" && set?.size != null;
    const inCart = (await cartLines(ctx)).filter((l) => l.date === date && l.name === p.name).reduce((t, l) => t + l.qty, 0);
    const free = await checkBookable(p.id, p.quantity, date, db, keptPickup(ctx, date));
    // PH-12 (c): a category on the Owner's add-another list (none, today): "To add another, press 1." while one is free
    if (!kind && free > 0 && addAnotherCats((await getSettings()) as Record<string, unknown>).has(p.categoryId)) {
      const a = ctx.session?.data.lastAdded;
      const said = addedBeforeKeys(vr, ctx, a);
      const g = keypad(vr, url("second-choice", { p: p.id, d: date }), { timeout: T(vr, "timerSecondOfferAgain") });
      if (a && !said) sp(g, ctx, "box25_added", addedVars(a));
      sp(g, ctx, "second_laser"); // the approved words "To add another, press 1."
      sp(g, ctx, "stay_on_line");
      return back(vr, "added-menu", { n: 1 });
    }
    // Laser tag (Nov 22, 2026, 11:12 PM): "To add another" every time while another set is free; paddle boats: a second one
    if (!kind || free <= 0 || (kind === "paddle" && inCart !== 1)) return back(vr, "added-menu");
    // 9C item 24: the Owner's switches (a second paddle boat; another laser set, for a set whose size is not known too)
    const offers = phoneOffers((await getSettings()) as Record<string, unknown>);
    if (kind === "paddle" ? !offers.secondOne : !offers.laserSet) return back(vr, "added-menu");
    // Decision 96 (D15, Abraham, Nov 30, 2026, 9:11 PM): a guns-only set (no maze) gets the same key 9 offer as every
    // other laser set (Nov 26, 2026), never "To add another, press 1." or the old second / third set lines. A set whose
    // name gives no 6 / 4 size is offered the size that is free that day (six first), with the usual key 9 lines; none
    // free, or the 3-set cap reached: no offer
    // PH-05 (Dec 2, 2026): a laser set whose name gives no gun count. Admin "laserOfferMode": "name" (today, as
    // below), "item_type" (every laser item gets the key 9 offer), "per_item" (Admin "laserOfferPerItem": key9,
    // another or none for each item; an item not listed as today), "warn" (as today, listed on System status)
    const stP = (await getSettings()) as Record<string, unknown>;
    const lm = kind === "laser" ? laserOfferChoice(stP, p.id) : "today";
    if (lm === "none") return back(vr, "added-menu");
    // P10: every laser item with no pack size known gets the key 9 offer (the free size that day, six first)
    if (kind === "laser" && !otherSize && (lm === "key9" || (lm === "today" && (stP.laserPackSizeOn !== false || (await isGunsOnly(p)))))) {
      for (const size of [6, 4] as const) {
        const offer = await laserSetOffer(ctx, date, size);
        if (offer && !/_no[64]$/.test(offer.key)) return back(vr, "added-menu", { z: `${date}:${size}` });
      }
      return back(vr, "added-menu");
    }
    const a = ctx.session?.data.lastAdded;
    const said = addedBeforeKeys(vr, ctx, a);
    const g = keypad(vr, url("second-choice", { p: p.id, d: date }), { timeout: T(vr, "timerSecondOfferAgain") });
    if (a && !said) sp(g, ctx, "box25_added", addedVars(a));
    await addOfferLine(g, ctx, kind === "laser" ? "second_laser" : "second_paddle", kind === "laser" ? "second_laser_price" : "second_paddle_price", () => addOnCents(ctx, date, p.id));
    sp(g, ctx, "stay_on_line");
    return back(vr, "added-menu", { n: 1 }); // no key: on to the keep-shopping line
  },

  async "second-choice"(ctx, vr) {
    const p = ctx.query.get("p")!;
    const date = ctx.query.get("d")!;
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "add", { p, d: date, q: 1 }); // one more of the same item, the same date
    if (d === "0") return back(vr, "cart");
    if (d === "*") return starToCategory(vr, Number(p));
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "added-second", { p, d: date });
  },

  /** Old step name (a call in the middle of it when this went live): box 25's keep-shopping part. */
  "added-rest"(_ctx, vr) {
    return back(vr, "added-menu", { n: 1 });
  },

  /** Box 151 dropped (Nov 22, 2026): a call still on the old step goes on to box 25. */
  another(_ctx, vr) {
    return back(vr, "added-menu");
  },

  /**
   * Row 11, every time an item is added (Abraham, Nov 19, 2026): "This item was successfully added to your cart. To go
   * to your shopping cart, press 0. To keep shopping, for same day, press 1. For another day, press 2."
   */
  async "added-menu"(ctx, vr) {
    const n = ctx.query.get("n") ?? undefined;
    const o = isoDay(ctx.query.get("o")) ?? undefined; // the first balloon's date: the ocean balls offer (Nov 25, 2026, 14:08)
    const zq = ctx.query.get("z") ?? undefined; // a laser set's date and size: the key 9 offer (Nov 26, 2026)
    const z = zq && isoDay(zq.split(":")[0]) ? zq : undefined; // phone audit: a date that is not one = no offer
    const offer = z ? await laserSetOffer(ctx, z.split(":")[0], Number(z.split(":")[1]) === 4 ? 4 : 6) : null;
    const a = n ? null : ctx.session?.data.lastAdded;
    const said = addedBeforeKeys(vr, ctx, a);
    const g = keypad(vr, url("after-add", { n, o, z: offer ? z : undefined }));
    // Box 25 (Abraham, Nov 22, 2026): every item; n = the added line already played with the second-one offer
    if (n) sp(g, ctx, "box25_keep");
    else {
      if (a && !said) sp(g, ctx, "box25_added", addedVars(a));
      if (o) await addOfferLine(g, ctx, "ocean_offer", "ocean_offer_price", () => oceanFromCents(ctx, o)); // right after the added line, once per call
      if (offer) spPrice(g, ctx, offer.key, offer.priceCents, offer.unitCents); // before the same-day and another-day lines
      sp(g, ctx, "box25_keep");
    }
    menuRun(g, ctx, "cart_key", ["cart_key", "star"]);
    return noInput(vr, ctx, "added-menu", { n, o, z: offer ? z : undefined }); // no key: box 25 again (Batch 3 item 10)
  },

  async "after-add"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "book"); // star: one menu back, the bookings menu (Abraham, Nov 18, 2026)
    if (d === "1") return back(vr, "cats"); // keep shopping, the same day: the categories menu (box 12a, Nov 22, 2026)
    if (d === "2") return back(vr, "date", { a: 1 }); // "To book another day, press 2." (Abraham, Nov 17, 2026); a = another day
    if (d === "0") return back(vr, "cart");
    const o = ctx.query.get("o") ?? undefined;
    if (d === "9" && o) return back(vr, "ocean", { d: o }); // the ocean balls amounts (Nov 25, 2026, 14:08)
    const z = ctx.query.get("z") ?? undefined;
    if (d === "9" && z) {
      // The offered set, checked again (stock and price) and added to the same day's booking; box 25 then offers the next
      const [date, size] = z.split(":");
      const offer = await laserSetOffer(ctx, date, Number(size) === 4 ? 4 : 6);
      if (offer) return back(vr, "add", { p: offer.productId, d: date, q: 1 });
    }
    if (d) {
      sp(vr, ctx, "not_valid");
      // Deep check Nov 30 11:58 B14: the same menu again (the keep-shopping-only version keeps n, as the no-key path
      // does), never "Successfully added to your cart" when nothing was added
      return back(vr, "added-menu", { n: ctx.query.get("n") ?? undefined, o, z });
    }
    return noInput(vr, ctx, "added-menu", { n: ctx.query.get("n") ?? undefined, o, z }); // Batch 3 item 10
  },

  /** Extra laser gun packs after a maze or guns (Abraham, Nov 17, 2026): 1 = 6-pack $75, 2 = 4-pack $50, # skips. */
  /** Old step (extra gun packs after a maze): replaced by the key 9 offer in box 25 (Nov 26, 2026). */
  async packs(ctx, vr) {
    const d = ctx.query.get("d")!;
    const last = ctx.session?.data.lastAdded;
    const lastId = last ? (await db.select({ id: products.id }).from(products).where(eq(products.name, last.name)).limit(1))[0]?.id : undefined;
    const set = lastId ? await laserSetOf(lastId) : null;
    return back(vr, "added-menu", set?.size ? { z: `${d}:${set.size}` } : { n: 1 });
  },

  async "packs-choice"(ctx, vr) {
    const date = ctx.query.get("d")!;
    const kq = ctx.query.get("k"); // the second-one or third-set line: 1 = one more of that kind
    const k = ctx.body.Digits ?? "";
    if (k === "#" && !kq) return back(vr, "added-menu", { n: 1 });
    if (k === "0") return back(vr, "cart");
    if (k === "*") return back(vr, "added-menu", { n: 1 });
    if (!k) return back(vr, "added-menu", { n: 1 });
    const offer = (await packOffer(ctx, date)).slice(0, 2);
    const pick = kq ? (k === "1" ? offer.find((x) => x.key === kq && x.free) : undefined) : offer.find((x) => x.key === k && x.free); // only a pack that is still there
    if (!pick) {
      sp(vr, ctx, "not_valid");
      return back(vr, "packs", { d: date });
    }
    const day = await dayOrder(ctx, date); // the same rental as the item it goes with (audit H1)
    const r = await reserveItem({ orderId: day?.order.id ?? null, productId: pick.id, qty: 1, eventDate: date, channel: "PHONE", holdExpiresAt: minutesFromNow(await phoneHoldMinutes()), callSid: ctx.callSid, pickupDate: keptPickup(ctx, date) });
    if (r.ok) {
      await track(ctx.callSid, "item_added", `Added ${pick.name} for ${spokenDate(date)}`, { item: pick.name, productId: pick.id, qty: 1, date, orderId: r.orderId });
      const ids = [...new Set([...(ctx.session?.data.dayOrderIds ?? []), r.orderId])];
      const lastAdded = { name: pick.name, qty: 1, date };
      await updateSession(ctx.callSid, { data: { dayOrderIds: ids, lastAdded } }, ctx.session);
      sp(vr, ctx, "box25_added", addedVars(lastAdded)); // Batch 3 item 4: the added line, then the offer again
      return back(vr, "packs", { d: date }); // the offer again after every pack (Abraham, Nov 24, 2026)
    }
    sp(vr, ctx, r.reason === "unavailable" ? "just_booked" : "went_wrong_try", { item: pick.name }); // item 40: not "main menu"
    return back(vr, "added-menu", { n: 1 });
  },

  /**
   * Ocean balls amounts (Abraham, Nov 25, 2026, 14:08): reached with 9 from box 25 (first balloon of the call), the
   * welcome-back added line, or the cart. 1 = 200 for $10, 2 = 500 for $15, 3 = 700 for $20; star = back.
   * n = resume (welcome back) or cart; none = box 25.
   */
  async ocean(ctx, vr) {
    const d = ctx.query.get("d")!;
    const n = ctx.query.get("n") ?? undefined;
    const oq = ctx.query.get("o") ?? undefined;
    const L = listOf(ctx); // HU8: from the cart, the list it came from and its filter
    const g = keypad(vr, url("ocean-choice", { d, n, o: oq, ...L }));
    // Decision 29 (Abraham, Nov 29, 2026, 3:48 PM): each amount says what it adds to that day's booking (one day: the
    // Admin price; a two-day booking: one and a half times it), worked out by the cart's own pricing
    const sets = d ? await oceanSetsFree(ctx, d) : await oceanBallSlots(); // E13: a set that is gone is left out
    // E14: every set went in the meantime: back to where the offer was made (never a menu with only the star line)
    if (!sets.some(Boolean)) return n === "resume" ? back(vr, "resume-added", { d, n: 1 }) : n === "cart" ? back(vr, "cart") : back(vr, "added-menu", { n: 1 });
    const day = d ? await oceanDay(ctx, d).catch(() => null) : null;
    const { addOnChargeCents } = await import("@/lib/orders");
    const keys = ["ocean_200", "ocean_500", "ocean_700"] as const;
    for (let i = 0; i < keys.length; i++) {
      const set = sets[i];
      if (!set) continue;
      // never a crash on the call: a price that cannot be worked out on the booking is the Admin price
      const admin = async () => (await getProduct(set.id))?.priceCents ?? 0;
      const cents = day ? await addOnChargeCents(day.order.id, set.id).catch(admin) : await admin();
      spPrice(g, ctx, keys[i], cents, await admin());
    }
    backLine(g, ctx);
    return noInput(vr, ctx, "ocean", { d, n, o: oq, ...L }); // the system-wide no-key rule
  },

  async "ocean-choice"(ctx, vr) {
    const date = ctx.query.get("d")!;
    const n = ctx.query.get("n") ?? undefined;
    const oq = ctx.query.get("o") ?? undefined;
    const L = n === "cart" ? listOf(ctx) : {}; // HU8
    const next = () => (n === "resume" ? back(vr, "resume-added", { d: date, n: 1 }) : n === "cart" ? back(vr, "cart", L) : back(vr, "added-menu", { n: 1 }));
    const k = ctx.body.Digits ?? "";
    // star: one step back, to the screen that offered the balls
    if (k === "*") return n === "cart" ? back(vr, "cart", L) : n === "resume" ? back(vr, "resume-added", { d: date, o: date }) : back(vr, "added-menu", { o: date });
    if (k === "0") return back(vr, "cart", L);
    if (!k) return noInput(vr, ctx, "ocean", { d: date, n, o: oq, ...L });
    if (!date) return (await callOrders(ctx)).length ? back(vr, "cart") : back(vr, "cats"); // phone audit: no date (a cut-off link)
    const sets = await oceanSetsFree(ctx, date); // E13: the sets the menu offered
    const pick = /^[1-3]$/.test(k) ? (sets[Number(k) - 1] ?? undefined) : undefined;
    if (!pick) {
      sp(vr, ctx, "not_valid"); // pound too: there is no skip line any more
      return back(vr, "ocean", { d: date, n, o: oq, ...L });
    }
    // On the same day's order as the balloon, so it is on the order and in the payment total
    const day = await oceanDay(ctx, date); // the balloon's own booking (D8), else the same rental (audit H1)
    const r = await reserveItem({ orderId: day?.order.id ?? null, productId: pick.id, qty: 1, eventDate: date, channel: "PHONE", holdExpiresAt: minutesFromNow(await phoneHoldMinutes()), callSid: ctx.callSid, pickupDate: day?.order.pickupDate ?? keptPickup(ctx, date) });
    if (r.ok) {
      await track(ctx.callSid, "item_added", `Added ${pick.name} for ${spokenDate(date)}`, { item: pick.name, productId: pick.id, qty: 1, date, orderId: r.orderId });
      const ids = [...new Set([...(ctx.session?.data.dayOrderIds ?? []), r.orderId])];
      const lastAdded = { name: pick.name, qty: 1, date };
      await updateSession(ctx.callSid, { data: { dayOrderIds: ids, lastAdded } }, ctx.session);
      sp(vr, ctx, "box25_added", addedVars(lastAdded)); // Batch 3 item 4: the added line for the add-on
    } else {
      // P13 (Abraham, Dec 3, 2026, 9:23 PM ET; Admin "oceanTakenLineOn"): never "something went wrong" here: the ocean
      // balls line, press 1 for the sizes still free that day; none left: the booking goes on without ocean balls
      if (((await getSettings()) as Record<string, unknown>).oceanTakenLineOn !== false) {
        await track(ctx.callSid, "step", `Ocean balls taken a moment ago: ${pick.name}`, { productId: pick.id, date }).catch(() => undefined);
        if (!(await oceanSetsFree(ctx, date)).some(Boolean)) {
          sp(vr, ctx, "just_booked", { item: pick.name }); // phone audit (Dec 4, 2026): the approved line, never silence
          return next();
        }
        return back(vr, "ocean-taken", { d: date, n, o: oq, ...L });
      }
      sp(vr, ctx, r.reason === "unavailable" ? "just_booked" : "went_wrong_try", { item: pick.name }); // item 40: the approved just-booked line, never "main menu"
      // PH-24 (Admin "oceanTakenThen"): "next" (default, today) goes on; "offer" plays the ocean balls menu again with
      // the sizes still free that day (the existing menu, no new words), when one is left
      if (r.reason === "unavailable" && String(((await getSettings()) as Record<string, unknown>).oceanTakenThen ?? "next") === "offer" && (await oceanSetsFree(ctx, date)).length) return back(vr, "ocean", { d: date, n, o: oq, ...L });
    }
    return next(); // row 11 follows (Nov 19, 2026)
  },

  /** P13: the ocean balls set was taken a moment ago. 1 = the ocean balls menu with the sizes left (no key 2). */
  async "ocean-taken"(ctx, vr) {
    const q = { d: ctx.query.get("d") ?? undefined, n: ctx.query.get("n") ?? undefined, o: ctx.query.get("o") ?? undefined, ...listOf(ctx) };
    const g = keypad(vr, url("ocean-taken-choice", q));
    sp(g, ctx, "ocean_taken");
    return back(vr, "ocean-taken-choice", q); // no key: on with the booking (as the ocean balls menu's skip)
  },

  async "ocean-taken-choice"(ctx, vr) {
    const date = ctx.query.get("d") ?? "";
    const n = ctx.query.get("n") ?? undefined;
    const oq = ctx.query.get("o") ?? undefined;
    const L = n === "cart" ? listOf(ctx) : {};
    const k = ctx.body.Digits ?? "";
    await track(ctx.callSid, "step", `Ocean balls taken: ${k === "1" ? "hear the closest packs" : k ? "not a choice" : "no key, on without ocean balls"}`, { key: k }, "ocean-taken-choice");
    if (k === "1" && date && (await oceanSetsFree(ctx, date)).some(Boolean)) return back(vr, "ocean", { d: date, n, o: oq, ...L });
    if (k && k !== "1") {
      sp(vr, ctx, "not_valid");
      return back(vr, "ocean-taken", { d: date, n, o: oq, ...L });
    }
    return n === "resume" ? back(vr, "resume-added", { d: date, n: 1 }) : n === "cart" ? back(vr, "cart", L) : back(vr, "added-menu", { n: 1 });
  },

  /** The whole cart: every day on this call, then one total. */
  async cart(ctx, vr) {
    const days = await callOrders(ctx);
    const c = ctx.query.get("c") ?? undefined; // the item list the caller came from (Abraham, Phone Menu v3)
    const f = ctx.query.get("f") ?? undefined; // P21: and its "free that date" filter
    if (!days.length) {
      // P32: from the categories list, the empty cart line (the draft once approved; until then the approved cart_empty)
      // and the categories list again
      if (ctx.query.get("fc") === "1") {
        sp(vr, ctx, promptWaiting(ctx.prompts, "cart_empty_cats") ? "cart_empty" : "cart_empty_cats");
        return back(vr, "cats");
      }
      sp(vr, ctx, "cart_empty");
      return c ? back(vr, "category", { c, f }) : back(vr, "book");
    }
    const g = keypad(vr, url("cart-choice", { c, f }));
    // Item removed (box 29a): "Here is your updated cart." then the cart from its date line
    sp(g, ctx, ctx.query.get("u") ? "cart_updated" : "cart_intro");
    for (const o of days) sp(g, ctx, "cart_day", { date: spokenDate(o.order.eventDate), items: itemsPhrase(o.items) });
    sp(g, ctx, "cart_total", { total: spokenMoney(days.reduce((t, o) => t + o.order.subtotalCents, 0)) });
    sp(g, ctx, "cart_options");
    // A175: coupon by phone keypad (Admin phoneCouponOn, Off; also Coupons on and the four lines approved)
    const cKey = couponPhoneKey(ctx, (await getSettings()) as Record<string, unknown>);
    if (cKey) sp(g, ctx, "phone_coupon_offer", { key: cKey });
    // Ocean balls from the cart (Abraham, Nov 25, 2026, 14:08): while a jumping balloon is in the cart, even after balls
    const balDay = await cartBalloonDay(ctx);
    if (balDay && (await oceanOnOffer(ctx, balDay))) await addOfferLine(g, ctx, "cart_ocean", "cart_ocean_price", () => oceanFromCents(ctx, balDay)); // E14: only while a set is left
    backLine(g, ctx);
    // From an item list: once the cart has been read, the same item list plays again (Abraham, Phone Menu v3)
    if (c) return back(vr, "category", { c, f });
    return noInput(vr, ctx, "cart");
  },

  async "cart-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    const c = ctx.query.get("c") ?? undefined;
    const f = ctx.query.get("f") ?? undefined; // P21
    // Star: one step back. With no list to return to, box 25 (when something is in the cart), else the bookings menu;
    // never the main menu (Hark's audit M6, Nov 24, 2026)
    if (d === "*") return c ? back(vr, "category", { c, f }) : (await callOrders(ctx)).length ? back(vr, "added-menu", { n: 1 }) : back(vr, "book"); // n: keep-shopping only (Hark's bug 7)
    if (d === "1") {
      sp(vr, ctx, "checkout_tax_note"); // Abraham (Phone Menu v3): before checkout
      // Nov 23, 2026 (Abraham): the address lookup comes BEFORE the name; a found family gives the name, no name question
      await updateSession(ctx.callSid, { data: { lookupDone: undefined, nameFromDirectory: undefined } }, ctx.session);
      if (addrStepsActive(ctx) && (await lookupOn())) return back(vr, "addr-lookup");
      return back(vr, "ask", { f: "name" });
    }
    if (d && d === couponPhoneKey(ctx, (await getSettings()) as Record<string, unknown>)) return back(vr, "coupon-enter", { c, f }); // A175
    if (d === "2") return c ? back(vr, "category", { c, f }) : back(vr, "cats"); // keep shopping: the categories menu (Batch 3 item 9, Nov 25, 2026)
    if (d === "3") return back(vr, "remove", { c, f }); // remove an item (box 29b); HU8: the list and its filter kept
    if (d === "9") {
      const bal = await cartBalloonOrder(ctx);
      if (bal && (await oceanOnOffer(ctx, bal.date))) return back(vr, "ocean", { d: bal.date, n: "cart", o: String(bal.orderId), c, f }); // the amounts, then back to the cart (D8: on the balloon's own booking)
    }
    if (d === "4") {
      // refresh the cart and start over (box 29); PH-02: Admin "cartKey4Mode" (default "now", today)
      const mode = cartKey4Mode(ctx, (await getSettings()) as Record<string, unknown>);
      if (mode === "confirm" || mode === "confirm_timed" || mode === "confirm_existing") return back(vr, "cart-clear", { c, f });
      if (mode === "remove_list") return back(vr, "remove", { c, f, ra: 1 });
      sp(vr, ctx, "clear_cart_confirm"); // Abraham y, Nov 27, 2026, 10:31 AM ET: the warning, before the cart is cleared
      return clearCartNow(ctx, vr);
    }
    if (d) {
      sp(vr, ctx, "not_valid"); // # or any other key
      return back(vr, "cart", { c, f }); // A20: the "free that date" filter is kept (P21)
    }
    return c ? back(vr, "category", { c, f }) : noInput(vr, ctx, "cart");
  },

  /** A175: the caller types a coupon code (numbers only) and pound; no key goes back to the cart. */
  async "coupon-enter"(ctx, vr) {
    const g = keypad(vr, url("coupon-entered", { ...listOf(ctx), r: ctx.query.get("r") || undefined }), { numDigits: 20, finishOnKey: "#", timeout: T(vr, "timerMenuWait") + 4 });
    sp(g, ctx, "phone_coupon_enter");
    return back(vr, "cart", listOf(ctx));
  },

  /** A175: the code is checked against the Owner's coupon list and added to every day in the cart (once per order). */
  async "coupon-entered"(ctx, vr) {
    const st = (await getSettings()) as Record<string, unknown>;
    const typed = (ctx.body.Digits ?? "").replace(/#$/, "");
    if (!typed || typed === "*" || !couponPhoneKey(ctx, st)) return back(vr, "cart", listOf(ctx));
    const { findCoupon } = await import("@/lib/coupons");
    const f = /^\d{3,20}$/.test(typed) ? findCoupon(st, typed, todayISO()) : null;
    let added = 0;
    if (f?.ok) {
      const { addDiscount } = await import("@/lib/order-discounts");
      for (const o of await callOrders(ctx)) {
        try {
          await addDiscount(o.order.id, { type: f.coupon.type, value: f.coupon.value, coupon: typed, reason: "Coupon by phone keypad" }, null);
          added++;
        } catch (e) {
          console.warn("[phone coupon] not added", o.order.id, (e as Error).message); // already on that order, or $0.00 left
        }
      }
    }
    await track(ctx.callSid, "step", added ? `Coupon ${typed} added to ${added} ${added === 1 ? "order" : "orders"}` : `Coupon ${typed} not added`, { key: typed }, "coupon-entered");
    if (added) {
      sp(vr, ctx, "phone_coupon_added");
      return back(vr, "cart", { ...listOf(ctx), u: 1 });
    }
    sp(vr, ctx, "phone_coupon_not_found");
    if (Number(ctx.query.get("r") || 0) >= 1) return back(vr, "cart", listOf(ctx)); // a second wrong code: back to the cart
    return back(vr, "coupon-enter", { ...listOf(ctx), r: 1 });
  },

  /** PH-02 (b)/(c): the warning, then 1 clears the cart; star, no key or any other key keeps it (back to the cart). */
  async "cart-clear"(ctx, vr) {
    const st = (await getSettings()) as Record<string, unknown>;
    const n = Number(st.cartClearConfirmSeconds ?? 5);
    const wait = cartKey4Mode(ctx, st) === "confirm_timed" && Number.isFinite(n) && n >= 1 && n <= 15 ? Math.round(n) : T(vr, "timerMenuWait");
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: wait, action: url("cart-clear-choice", listOf(ctx)), method: "POST", actionOnEmptyResult: true });
    sp(g, ctx, "clear_cart_confirm");
    if (cartKey4Mode(ctx, st) !== "confirm_existing") sp(g, ctx, "clear_cart_press1"); // P8: the recorded warning only
    return vr;
  },

  async "cart-clear-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    await track(ctx.callSid, "step", d === "1" ? "Cart cleared" : "Cart kept", { key: d }, "cart-clear-choice");
    if (d === "1") return clearCartNow(ctx, vr);
    const { c, f } = listOf(ctx);
    return back(vr, "cart", { c, f });
  },

  /**
   * Remove an item (box 29b, Abraham, Nov 22, 2026): "You have in your cart {amount} items." then one line per item in
   * cart order, each its own key, then the star line. One of it: removed right away; more: how many to remove.
   */
  async remove(ctx, vr) {
    const lines = await cartLines(ctx);
    if (!lines.length) {
      sp(vr, ctx, "cart_empty");
      return back(vr, "book");
    }
    const g = keypad(vr, url("remove-choice", listOf(ctx))); // HU7: only a key that starts a two-digit choice waits (remove-choice)
    if (lines.length === 1) sp(g, ctx, "remove_count_one"); // "one, item" (Nov 22, 2026)
    else sp(g, ctx, "remove_count", { amount: lines.length });
    // Abraham, Nov 22, 2026: the date only when the same item is in the cart for two different days
    const twoDays = (l: CartLine) => new Set(lines.filter((x) => x.name === l.name).map((x) => x.date)).size > 1;
    lines.forEach((l, i) => (twoDays(l) ? sp(g, ctx, "remove_item_date", { item: l.name, date: spokenDate(l.date), key: i + 1 }) : sp(g, ctx, "remove_item", { item: l.name, key: i + 1 })));
    if (ctx.query.get("ra") === "1") sp(g, ctx, "remove_all_option", { key: lines.length + 1 }); // PH-02 (d): from cart key 4
    backLine(g, ctx);
    return noInput(vr, ctx, "remove", listOf(ctx));
  },

  async "remove-choice"(ctx, vr) {
    const k = ctx.query.get("k"); // HU7: the first key of a two-digit choice
    // Hotline A item 37: 1 then star is star (back to the cart), never "remove item 1"
    const d = k ? ((ctx.body.Digits ?? "").includes("*") ? "*" : k + (ctx.body.Digits ?? "").replace(/[^0-9]/g, "")) : (ctx.body.Digits ?? "").replace(/#/g, "");
    const L = listOf(ctx); // HU8
    if (d.startsWith("*")) return back(vr, "cart", L);
    const lines = await cartLines(ctx);
    const all = L.ra === "1" ? lines.length + 1 : 0; // PH-02 (d): the last key removes every item
    if (!k && Math.max(lines.length, all) > 9 && waitSecondDigit(vr, d, Math.max(lines.length, all), (x) => url("remove-choice", { k: x, ...L }))) return vr;
    if (all && d === String(all)) return clearCartNow(ctx, vr);
    const l = /^\d{1,2}$/.test(d) ? lines[Number(d) - 1] : undefined;
    if (!l) {
      if (!d) return noInput(vr, ctx, "remove", L);
      sp(vr, ctx, "not_valid");
      return back(vr, "remove", L);
    }
    if (l.qty === 1) return removeFromCart(ctx, vr, l, 1);
    return back(vr, "remove-qty", { i: l.itemId, ...L });
  },

  /** More than one of it: "You have {Qnt} {item}." "Using your keypad, please enter the amount you would like to remove." */
  async "remove-qty"(ctx, vr) {
    const L = listOf(ctx); // HU8
    const l = (await cartLines(ctx)).find((x) => x.itemId === Number(ctx.query.get("i")));
    if (!l) return back(vr, "cart", L);
    // HU7 (remove screens): the usual no-key wait before the first key (it was the 2-second two-digit timer); only a
    // first key that can start a two-digit amount waits for a second one (remove-qty-choice, the jumping-balloon way)
    const g = keypad(vr, url("remove-qty-choice", { i: l.itemId, ...L }));
    sp(g, ctx, "remove_qty", { qty: l.qty, item: countedName(l.qty, l.name) }); // decision 36
    menuRun(g, ctx, "remove_enter", ["remove_enter", "star"]);
    return noInput(vr, ctx, "remove-qty", { i: l.itemId, ...L });
  },

  async "remove-qty-choice"(ctx, vr) {
    const k = ctx.query.get("k"); // HU7: the first key of a two-digit amount
    // Hotline A item 37: 1 then star is star (back to the remove list), never "remove 1"
    const d = k ? ((ctx.body.Digits ?? "").includes("*") ? "*" : k + (ctx.body.Digits ?? "").replace(/[^0-9]/g, "")) : (ctx.body.Digits ?? "").replace(/#/g, "");
    const i = ctx.query.get("i") ?? "";
    const L = listOf(ctx); // HU8
    if (d.includes("*")) return back(vr, "remove", L);
    const l = (await cartLines(ctx)).find((x) => x.itemId === Number(i));
    if (!l) return back(vr, "cart", L);
    if (!k && l.qty > 9 && waitSecondDigit(vr, d, l.qty, (x) => url("remove-qty-choice", { i, k: x, ...L }))) return vr;
    if (!d) return noInput(vr, ctx, "remove-qty", { i, ...L });
    const n = Number(d);
    if (!/^\d+$/.test(d) || n < 1 || n > l.qty) {
      sp(vr, ctx, "not_valid");
      return back(vr, "remove-qty", { i, ...L });
    }
    return removeFromCart(ctx, vr, l, n);
  },

  /* ---- checkout: name -> address -> email -> phone -> finalize ---- */

  async ask(ctx, vr) {
    if (!(await callOrders(ctx)).length) return cartGone(vr, ctx); // the checkout questions: the cart's time ran out
    const f = ctx.query.get("f") as Field;
    const n = ctx.query.get("n") ?? undefined;
    const spec = FIELDS[f];
    // New plan 9A item 5: a question set to keypad only in Admin goes straight to typing, with its keypad question (a
    // line waiting for Abraham's words: preview only until approved; on the live line nothing changes until then)
    if ((f === "name" || f === "email") && keypadOnly(ctx, f)) return back(vr, "type", { f, ko: 1 });
    const prompt: PromptKey = f === "email" && ctx.session?.data.emailRequired ? "ask_email_required" : spec.prompt;
    // Abraham, Nov 17, 2026: not understood = only the retry line (the step's own line, with its thanks, never
    // repeats); every spoken question is followed by the tone, then the caller speaks.
    const retry = Number(n || 0) > 0;
    // Abraham, Nov 24, 2026: after every spoken question, type_hint ("To type it with your keypad, press 9."); the unit
    // is typed on the keypad anyway (addr-unit)
    // The street (Nov 24, 2026): the caller chose voice in the street menu, so no keypad line; the tone right after
    const ownHint = f === "unit" || f === "street";
    const tone = `${config.baseUrl()}/audio/tone.wav`;
    const question = (g: Gather, withTone = true) => {
      if (retry) sp(g, ctx, "field_unclear"); // the one shared did-not-catch line (Nov 22, 2026)
      else {
        spPreviewDraft(g, ctx, prompt);
        if (!ownHint) {
          sp(g, ctx, "type_hint");
        }
      }
      if (withTone) g.play(tone);
    };
    if (sttActive()) {
      // Speech to text: the question with a moment for a key (star or 9 to type, pound to skip email), then the tone
      // and the recording starts the moment the tone ends (Hark's audit H2, Nov 24, 2026: with the tone inside the
      // key window, the first second of the answer was lost and short names came back empty)
      const k = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerHeardKey"), finishOnKey: "", action: url("heard", { f, n }), method: "POST" });
      question(k, false);
      vr.play(tone);
      vr.record({ maxLength: T(vr, "timerSpokenMax"), timeout: spokenQuiet(vr, f), playBeep: false, finishOnKey: "#*9", trim: "trim-silence", action: url("stt-recorded", { f, n }), method: "POST" });
      // Extra check P1: nothing said after the tone: Twilio skips the action for an empty recording and runs the next
      // step, so silence goes the same way as an empty answer (Abraham, Nov 24, 2026: "did not catch that", after 3
      // tries box 41) instead of ending the call with no word
      return back(vr, "heard", { f, n, empty: 1 });
    }
    // Say it, or press star to type it on the keypad (Abraham L). finishOnKey "" so star and # arrive as keys.
    // Pound ends a spoken answer and keeps what was said so far (Abraham, Nov 17, 2026): Twilio's partial results are
    // saved as the caller speaks, because a key press alone would drop the words.
    await updateSession(ctx.callSid, { data: { speechPartial: undefined } }, ctx.session);
    const hints = f === "street" ? (await streetsForZip(ctx.session?.data.zip)).join(", ") : spec.hints;
    const g = speech(vr, url("heard", { f, n }), hints, { dtmf: true, numDigits: 1, finishOnKey: "", partial: url("speech-partial") });
    question(g);
    return vr;
  },

  /** Twilio's partial speech results while the caller answers: kept so pound can end the answer without losing it. */
  async "speech-partial"(ctx, vr) {
    const said = `${ctx.body.StableSpeechResult ?? ""} ${ctx.body.UnstableSpeechResult ?? ""}`.replace(/\s+/g, " ").trim();
    if (said) await updateSession(ctx.callSid, { data: { speechPartial: said.slice(0, 300) } }, ctx.session);
    return vr;
  },

  /** Keypad typing: the instructions, then keys until # (star separates letters inside this prompt, not the menu). */
  type(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    if (f === "street") return back(vr, "addr-street-keys"); // the street keypad search (Nov 24, 2026)
    const g = vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerSpelling"), action: url("typed", { f }), method: "POST" });
    // Abraham, Nov 24, 2026: after 9, the directions (type_instructions) and a short beep, then keys; a key pressed during
    // the directions stops them and is the first typed key (Twilio's Gather)
    if (ctx.query.get("ko") && !ctx.query.get("again") && (f === "name" || f === "email")) spPreviewDraft(g, ctx, f === "name" ? "ask_name_keypad" : "ask_email_keypad");
    if (!ctx.query.get("again")) sp(g, ctx, "type_instructions");
    g.play(`${config.baseUrl()}/audio/tone.wav`);
    return back(vr, "typed", { f });
  },

  async typed(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    if ((ctx.body.Digits ?? "") === "*") return back(vr, "ask", { f }); // star before typing: back to the question
    const spec = FIELDS[f];
    const raw = decodeMultitap(ctx.body.Digits || "", f === "email" ? "email" : "text");
    const value = raw ? (f === "email" ? spec.normalize(raw) : titleCase(raw)) : null;
    // Extra check P2: no key at all (the keypad wait ran out): the usual no-key rule, never typing forever with the cart held
    if (!value && !(ctx.body.Digits ?? "") && ctx.body.FinishedOnKey !== "#") return idleNoKey(vr, ctx, "type", { f, again: 1 });
    if (!value) {
      sp(vr, ctx, "field_unclear");
      return back(vr, "type", { f, again: 1 });
    }
    await track(ctx.callSid, "typed", `Typed ${f}: ${value}`, { field: f, value });
    await updateSession(ctx.callSid, { data: { heard: value } }, ctx.session);
    const g = keypad(vr, url("confirm", { f, t: 1 }));
    readBackLine(g, ctx, "typed_back", f, value);
    confirmEnd(g, ctx);
    return noInput(vr, ctx, "readback", { f, t: 1 });
  },

  /** Speech to text: the answer was recorded. Type it up in the background; the caller hears the hold clip. */
  async "stt-recorded"(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    const n = ctx.query.get("n") ?? undefined;
    const digits = ctx.body.Digits || "";
    const secs = Number(ctx.body.RecordingDuration || 0);
    // Every question (Abraham, Nov 24, 2026): 9 types it, star goes back one step
    if (digits === "9") return back(vr, "type", { f });
    if (digits === "*") return back(vr, ...prevStep(f));
    if (!ctx.body.RecordingUrl || secs < 1) {
      // Nothing said: pound skips the email (as before); otherwise the usual "didn't catch that" path
      return back(vr, "heard", { f, n, empty: 1, ...(digits === "#" && f === "email" ? { skip: 1 } : {}) });
    }
    const [row] = await db
      .insert(schema.spokenAnswers)
      .values({ callSid: ctx.callSid, field: f, recordingSid: ctx.body.RecordingSid || null, recordingUrl: ctx.body.RecordingUrl, durationSec: secs })
      .returning({ id: schema.spokenAnswers.id });
    const hints = FIELDS[f].hints.split(",").map((h) => h.trim()).filter(Boolean);
    runLater(() => transcribeAnswer(row.id, hints));
    vr.play(`${config.baseUrl()}${STT_HOLD_FILE}`);
    return back(vr, "stt-check", { f, n, a: row.id, w: 1 });
  },

  async "stt-check"(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    const n = ctx.query.get("n") ?? undefined;
    const a = Number(ctx.query.get("a"));
    const w = Number(ctx.query.get("w") || 1);
    const row = await callSpokenAnswer(ctx, a);
    if (row && row.status === "pending" && w < T(vr, "timerSttHoldClips")) {
      vr.play(`${config.baseUrl()}${STT_HOLD_FILE}`);
      return back(vr, "stt-check", { f, n, a, w: w + 1 });
    }
    return back(vr, "heard", { f, n, a: row?.id });
  },

  async heard(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    const spec = FIELDS[f];
    if (f === "unit" && ctx.body.Digits === "#" && !(ctx.body.SpeechResult || "").trim()) {
      await updateSession(ctx.callSid, { data: { unit: undefined } }, ctx.session); // no apartment or unit
      return back(vr, "addr-zip");
    }
    const required = f === "email" && Boolean(ctx.session?.data.emailRequired);
    if (ctx.query.get("skip")) return required ? back(vr, "ask", { f }) : back(vr, "phone"); // pound on the recording: skip email
    // Every question (Abraham, Nov 24, 2026): 9 switches to keypad typing, star goes back one step
    if (ctx.body.Digits === "9") return back(vr, "type", { f });
    if (ctx.body.Digits === "*") return back(vr, ...prevStep(f));
    // Speech to text: the typed-up answer comes from our own record of this call, not from Twilio's speech result
    const typedUp = await callSpokenAnswer(ctx, Number(ctx.query.get("a")));
    const viaStt = Boolean(typedUp) || ctx.query.get("empty") === "1";
    // Pound in the middle of a spoken answer: the words said so far are the answer (Abraham, Nov 17, 2026)
    const partial = ctx.session?.data.speechPartial;
    if (!viaStt && ctx.body.Digits === "#" && !ctx.body.SpeechResult && partial) ctx.body.SpeechResult = partial;
    if (!viaStt) {
      if (f === "email" && ((ctx.body.Digits === "#" && !ctx.body.SpeechResult) || (ctx.body.Digits === "" && !ctx.body.SpeechResult))) return required ? back(vr, "ask", { f }) : back(vr, "phone"); // skip email (as before), unless it is required
      if (ctx.body.Digits && !ctx.body.SpeechResult) return back(vr, "ask", { f }); // another key: ask again
    } else if (ctx.body.Digits === "#" && f === "email") return required ? back(vr, "ask", { f }) : back(vr, "phone");
    const raw = (viaStt ? typedUp?.text || "" : ctx.body.SpeechResult || "").trim();
    const value = raw ? spec.normalize(raw) : null;
    if (!value) {
      const n = Number(ctx.query.get("n") || 0) + 1;
      // Box 40 (Abraham, Nov 24, 2026): skipping the email goes straight to the texting number step, no line between
      if (f === "email" && n >= 2 && !required) return back(vr, "phone");
      // Phone pass 3: nothing said or pressed for the Admin silence time (3 minutes) with items in the cart: the usual
      // disconnect check (Abraham, Nov 26, 2026), then back to this question; before that, "did not catch that" and
      // box 41 as decided. Without it a silent line asked forever with the cart held.
      const lastHeard = Date.now() - idleMs(ctx);
      if (!raw && !ctx.body.Digits && (await disconnectCheckDue(lastHeard))) {
        vr.redirect({ method: "POST" }, url("idle", { ...encodeTo("ask", { f }), nk: lastHeard }));
        return vr;
      }
      if (n >= T(vr, "timerFieldTries")) {
        // Box 41 (Abraham, Nov 24, 2026): never a person, never typing on its own; back to this field's first menu, where
        // the caller says it again or presses 9 to type
        sp(vr, ctx, "field_trouble");
        return f === "street" ? back(vr, "addr-street") : back(vr, "ask", { f });
      }
      // the ask step plays the shared did-not-catch line itself (Nov 22, 2026)
      return back(vr, "ask", { f, n });
    }
    await track(ctx.callSid, "said", `Said ${f}: ${value}`, { field: f, value, raw, ...(viaStt ? { via: "speech to text" } : {}) });
    if (f === "street") {
      // Voice search (Abraham, Nov 24, 2026): the closest street in the zip's list, read back: 1 confirms, 2 says it again
      const match = closestStreet(value, await streetsForZip(ctx.session?.data.zip)) ?? value;
      await track(ctx.callSid, "step", `Street voice search: heard "${value}", closest street ${match}`);
      await updateSession(ctx.callSid, { data: { heard: match } }, ctx.session);
      return back(vr, "addr-street-rb", { m: "v" });
    }
    if (f === "unit") {
      // The address steps read the whole address back at step 6, not each part
      await updateSession(ctx.callSid, { data: { [f]: value, heard: undefined } }, ctx.session);
      return back(vr, spec.next);
    }
    await updateSession(ctx.callSid, { data: { heard: value } }, ctx.session);
    if (viaStt) {
      // Read back in the Google voice (never Twilio's Say); the draft wording plays on preview for Abraham's test
      // Hotline A item 9: Google's read-back has a time limit (READBACK_DEADLINE_MS); slow or failed = the approved
      // "I heard: ..." line in the computer voice, with the same Confirm ending (it switched the caller to keypad typing
      // with no word of explanation)
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), READBACK_DEADLINE_MS);
      });
      const links = await Promise.race([googleReadback(lineTemplate(ctx, "spoken_readback"), { text: spec.readBack(value) }).catch(() => null), late]).finally(() => clearTimeout(timer));
      // Nov 23, 2026: the shared Confirm ending; 1 confirms, 2 records the answer again from the start of this step
      const g = keypad(vr, url("confirm", { f }));
      if (links) for (const l of links) g.play(l);
      else say(g, promptText(ctx.prompts, "heard", { value: spec.readBack(value) }));
      confirmEnd(g, ctx);
      return noInput(vr, ctx, "readback", { f });
    }
    const g = keypad(vr, url("confirm", { f }));
    sp(g, ctx, "heard", { value: spec.readBack(value) });
    confirmEnd(g, ctx);
    return noInput(vr, ctx, "readback", { f });
  },

  /**
   * Directions for the driver (Abraham, Nov 15, 2026): optional, after the address. Pound (or nothing said) skips.
   * The wording is a draft: the step runs on preview only until Abraham approves the two lines.
   */
  /**
   * Box 34 (Abraham, Nov 21, 2026, 23:26 and 23:27): "To add any special delivery instructions, press 1. To skip, press
   * pound. To go back, press star." Pound or silence skips; star = back to the address read-back; a wrong key = the
   * shared line, then the menu again.
   */
  async directions(ctx, vr) {
    // Setup on the phone (Abraham, Dec 1, 2026, 4:38-4:44 PM ET): with an active Setup service (Admin > Services, price
    // above $0) Box 34 offers setup first, at this order's Setup price; no Setup service: Box 34 as before
    const setup = await phoneSetupPrice(ctx);
    // Phone audit: setup already chosen on this call and the cart changed since (items, or the first day): the one
    // Setup line follows it (today's price, on the first day); no Setup service any more: it comes off
    if ((await phoneSetupDays(ctx)).length) {
      if (setup) await placePhoneSetup(ctx, setup.orderId);
      else {
        const { applySetupChoice } = await import("@/lib/setup-addon");
        for (const id of await phoneSetupDays(ctx)) await applySetupChoice(id, false, "phone");
      }
    }
    // 9C item 25: Box 34 switched off (Phone settings, Checkout Steps): skipped, as when no key is pressed; never when it
    // offers the Setup service (that offer is a price, so it always plays)
    if (!setup && !checkoutSteps((await getSettings()) as Record<string, unknown>).directions) return afterDirections(vr, ctx);
    const g = keypad(vr, url("directions-choice", setup ? { s: 1 } : {}), { timeout: T(vr, "timerNoKey") });
    if (setup) sp(g, ctx, "box34_setup_menu", { price: spokenMoney(setup.cents) });
    else sp(g, ctx, "box34_menu");
    return afterDirections(vr, ctx); // silence: skip; Box 49 next, then "Almost done!" and box 56 (Abraham, Nov 27, 2026, 1:06 AM)
  },

  /** New plan F12 (RS 10.3, off; draft words): where the rental is set up. No key: skipped, as Box 34. */
  async "site-surface"(ctx, vr) {
    await updateSession(ctx.callSid, { data: { siteAsked: true } }, ctx.session);
    const g = keypad(vr, url("site-surface-choice"), { timeout: T(vr, "timerNoKey") });
    sp(g, ctx, "site_surface");
    return back(vr, "site-power");
  },
  async "site-surface-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    if (!SITE_SURFACE[d]) {
      if (d && d !== "#") sp(vr, ctx, "not_valid");
      return back(vr, d && d !== "#" ? "site-surface" : "site-power");
    }
    await updateSession(ctx.callSid, { data: { siteSurface: SITE_SURFACE[d] } }, ctx.session);
    return back(vr, "site-power");
  },
  /** New plan F12: power near the setup spot; then the answers go on the order notes and the total follows. */
  async "site-power"(ctx, vr) {
    const g = keypad(vr, url("site-power-choice"), { timeout: T(vr, "timerNoKey") });
    sp(g, ctx, "site_power");
    return back(vr, "site-done"); // no key: the surface answer alone goes on the notes
  },
  async "site-done"(ctx, vr) {
    await saveSiteNotes(ctx, ctx.session?.data.siteSurface, undefined).catch(() => undefined);
    return toFinalize(vr, ctx);
  },
  async "site-power-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    if (!SITE_POWER[d]) {
      if (d && d !== "#") {
        sp(vr, ctx, "not_valid");
        return back(vr, "site-power");
      }
      return back(vr, "site-done");
    }
    await saveSiteNotes(ctx, ctx.session?.data.siteSurface, SITE_POWER[d]).catch(() => undefined);
    return toFinalize(vr, ctx);
  },

  /** After key 2 on the setup menu: the setup line is on the order; Box 34 again without the setup option. */
  async "directions-setup"(ctx, vr) {
    const g = keypad(vr, url("directions-setup-choice"), { timeout: T(vr, "timerNoKey") });
    sp(g, ctx, "box34_setup_added");
    return afterDirections(vr, ctx); // silence: skip, as Box 34
  },

  async "directions-setup-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "directions-record"); // the Box 34 recording steps as they are
    if (d === "#" || !d) return afterDirections(vr, ctx);
    if (d === "*") return directionsStar(vr, ctx); // star: back, the same as the first menu (correction 2), in the order in use
    sp(vr, ctx, "not_valid");
    return back(vr, "directions-setup");
  },

  async "directions-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (ctx.query.get("s") === "1") {
      // the setup menu (Abraham's correction, Dec 1, 4:46 PM ET): 1 = delivery instructions, 2 = add setup, star back,
      // pound skip
      if (d === "2") {
        const added = await addPhoneSetup(ctx);
        if (!added) return back(vr, "directions"); // the Setup service was switched off meanwhile: the menu as it is now
        return back(vr, "directions-setup");
      }
      if (d === "1") return back(vr, "directions-record");
    } else if (d === "1") return back(vr, "directions-record");
    if (d === "#" || !d) return afterDirections(vr, ctx); // Box 49, then "Almost done!" and box 56 (Nov 27, 2026)
    if (d === "*") return directionsStar(vr, ctx); // star: the step before, in the order in use
    sp(vr, ctx, "not_valid");
    return back(vr, "directions");
  },

  /** After key 1: the message after the tone, pound when done (no hang-up option, Nov 24, 2026, 20:51). Recorded, not transcribed. */
  async "directions-record"(ctx, vr) {
    const o = (await callOrders(ctx))[0]?.order.id ?? ctx.session?.orderId ?? 0;
    sp(vr, ctx, "box34_record");
    sp(vr, ctx, "pound_done");
    vr.play(`${config.baseUrl()}/audio/tone.wav`);
    vr.record({ maxLength: T(vr, "timerDirectionsMax"), timeout: T(vr, "timerDirectionsSilence"), playBeep: false, finishOnKey: "#", trim: "trim-silence", action: url("directions-recorded", { o }), method: "POST", recordingStatusCallback: url("directions-rec-status", { o }), recordingStatusCallbackMethod: "POST" });
    return afterDirections(vr, ctx); // nothing recorded: on with checkout (Box 49 next, Nov 27, 2026)
  },

  /** Pound (or the caller hung up): the message is saved with the booking; then the thank-you and straight to box 56. */
  async "directions-recorded"(ctx, vr) {
    const o = Number(ctx.query.get("o")) || null;
    const b = ctx.body;
    const secs = Number(b.RecordingDuration || 0);
    if (b.RecordingSid && b.RecordingUrl && secs > 0) {
      const { saveDeliveryInstructions } = await import("@/lib/voicemail");
      await saveDeliveryInstructions({ orderId: o, callSid: ctx.callSid, from: ctx.from ?? null, recordingSid: b.RecordingSid, recordingUrl: b.RecordingUrl, durationSec: secs, ready: false });
      await updateSession(ctx.callSid, { data: { directions: `Recorded message (${secs} seconds)` } }, ctx.session);
      await track(ctx.callSid, "step", `Box 34: delivery instructions recorded (${secs} seconds)`);
      sp(vr, ctx, "box34_thanks");
    }
    return afterDirections(vr, ctx); // Box 49 (Nov 27, 2026), then "Almost done!" and box 56
  },

  /** Twilio: the recording file is ready (also after a hang-up mid-message): kept on the booking. */
  async "directions-rec-status"(ctx, vr) {
    const b = ctx.body;
    if (b.RecordingStatus === "completed" && b.RecordingSid && b.RecordingUrl) {
      const { saveDeliveryInstructions } = await import("@/lib/voicemail");
      await saveDeliveryInstructions({ orderId: Number(ctx.query.get("o")) || null, callSid: ctx.callSid, from: ctx.from ?? null, recordingSid: b.RecordingSid, recordingUrl: b.RecordingUrl, durationSec: Number(b.RecordingDuration || 0), ready: true });
      // decision 13.3 (Abraham, Nov 30, 2026): the transcript is saved with the note on its order
      const { transcribeDeliveryNote } = await import("@/lib/speech-to-text");
      const sid = b.RecordingSid;
      runLater(() => transcribeDeliveryNote(sid));
    }
    return vr;
  },

  /*
   * Delivery address in steps (Abraham, Nov 17, 2026): street (spoken), house number (keypad), apartment or unit
   * (spoken, pound skips), zip (10950 or another), the area check, the read-back, the delivery price, then the
   * directions. Steps 2 to 7 are drafts: the whole flow runs on preview only until he approves them; the live line
   * keeps the one address question until then.
   */
  // Nov 22, 2026 (Abraham): house number, street, unit, town and zip, read-back, delivery price
  async addr(ctx, vr) {
    if (!addrStepsActive(ctx)) return back(vr, "ask", { f: "address" });
    // The phone-number lookup (Nov 23, 2026, approved screens): preview only until Abraham approves the test call
    if ((await lookupOn()) && !ctx.session?.data.lookupDone) return back(vr, "addr-lookup");
    return back(vr, "addr-house");
  },

  /** Lookup screen 1: 1 = the number calling, 2 = a different phone number, 3 = enter the address manually. */
  async "addr-lookup"(ctx, vr) {
    const g = keypad(vr, url("addr-lookup-choice"));
    // PH-28: "To find an address for a hall, press 4." after the three choices, only with key 4 on (off today)
    const st = (await getSettings()) as Record<string, unknown>;
    const hall = hallWaysLive(ctx, st).length > 0 || Boolean(hallKeyMode(ctx, st)); // P28 ways, else PH-28 (today)
    menuRun(g, ctx, "lookup_intro", hall ? ["lookup_intro", "lookup_options", "lookup_hall", "star"] : ["lookup_intro", "lookup_options", "star"]);
    return repeatMenu(vr, ctx, "addr-lookup");
  },

  async "addr-lookup-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    // a method chosen again: the address tries start over (Abraham, Nov 27, 2026, 12:47 AM)
    if (["1", "2", "3"].includes(d) && ctx.session?.data.addrFails) await updateSession(ctx.callSid, { data: { addrFails: 0 } }, ctx.session);
    if (d === "*") return ctx.session?.data.name && !ctx.session.data.nameFromDirectory ? back(vr, "ask", { f: "name" }) : back(vr, "cart"); // star: one step back
    if (d === "1") {
      await updateSession(ctx.callSid, { data: { dirPhone: usPhone(ctx.from ?? ctx.session?.fromNumber) ?? undefined } }, ctx.session);
      sp(vr, ctx, "lookup_hold");
      return back(vr, "addr-found");
    }
    if (d === "2") return back(vr, "addr-phone");
    if (d === "3") return manualAddress(ctx, vr);
    if (d === "4" && hallWaysLive(ctx, (await getSettings()) as Record<string, unknown>).length) return back(vr, "hall-ways"); // P28
    const hall = d === "4" ? hallKeyMode(ctx, (await getSettings()) as Record<string, unknown>) : null; // PH-28
    if (hall === "cs") return toCustomerService(vr);
    if (hall) return back(vr, "hall-find");
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-lookup");
  },

  /** PH-28: key 4, a hall: say the name, the list of halls, or the first letters (Admin). */
  async "hall-find"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const mode = hallKeyMode(ctx, s);
    if (!mode || mode === "cs") return back(vr, "addr-lookup");
    if (mode === "speech") return hallSay(ctx, vr);
    if (mode === "letters") {
      const g = keypad(vr, url("hall-heard"), { numDigits: 20, timeout: T(vr, "timerAddressDigits"), finishOnKey: "#" });
      sp(g, ctx, "hall_letters");
      return repeatMenu(vr, ctx, "hall-find");
    }
    const halls = await hallEntries(s);
    await updateSession(ctx.callSid, { data: { hallMatches: halls.map((h) => h.id) } }, ctx.session);
    return back(vr, "hall-pick");
  },

  /** PH-28: what was said or typed: one hall (read back), several (a list), or none. */
  async "hall-heard"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    if ((ctx.body.Digits ?? "") === "*") return back(vr, "addr-lookup");
    const halls = await hallEntries(s);
    const found = ctx.body.SpeechResult !== undefined && !ctx.body.Digits ? [closestHall(ctx.body.SpeechResult ?? "", halls)].filter((h): h is (typeof halls)[number] => Boolean(h)) : hallsByKeys(ctx.body.Digits ?? "", halls);
    if (!found.length) {
      sp(vr, ctx, "hall_none");
      return back(vr, "addr-lookup");
    }
    await updateSession(ctx.callSid, { data: { hallMatches: found.map((h) => h.id) } }, ctx.session);
    return back(vr, "hall-pick");
  },

  /** PH-28: one hall: its name and address, then the shared confirm ending; several: each with its key. */
  async "hall-pick"(ctx, vr) {
    const ids = ctx.session?.data.hallMatches ?? [];
    const rows = ids.length ? await db.select().from(schema.directoryEntries) : [];
    const list = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is (typeof rows)[number] => Boolean(r));
    if (!list.length) {
      sp(vr, ctx, "hall_none");
      return back(vr, "addr-lookup");
    }
    // a letter search always gives its list, even of one hall (Abraham, Dec 4, 2026); l=1 marks a list
    const asList = list.length > 1 || ctx.query.get("l") === "1";
    const g = keypad(vr, url("hall-pick-choice", { n: list.length, l: asList ? 1 : undefined }));
    if (!asList) {
      // The read-back (Abraham, Dec 4, 2026): "You chose {hall}.", "{house number and street}, Monroe.", then "If this
      // is correct, press 1. To choose another hall, press 2." Each from its recording when made for these exact words.
      const h = list[0];
      sp(g, ctx, "hall_you_chose", { hall: h.lastName });
      const words = hallAddressText(h);
      const rec = clipUrlFor(ctx.prompts, hallAddressKey(h.id), words);
      if (rec) g.play(rec);
      else say(g, words);
      sp(g, ctx, "hall_confirm_end");
    } else await sayHallList(g, ctx, list, false);
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "hall-pick", asList && list.length === 1 ? { l: 1 } : {});
  },

  async "hall-pick-choice"(ctx, vr) {
    const k = ctx.query.get("k");
    const d = k ? k + (ctx.body.Digits ?? "").replace(/[^0-9]/g, "") : (ctx.body.Digits ?? "");
    const n = Number(ctx.query.get("n") || 0);
    if (d === "*") return back(vr, "addr-lookup");
    if (!k && n > 9 && waitSecondDigit(vr, d, n, (x) => url("hall-pick-choice", { n, k: x }))) return vr;
    const ids = ctx.session?.data.hallMatches ?? [];
    const asList = ctx.query.get("l") === "1" || n > 1;
    if (!asList && d === "2") return back(vr, hallWaysLive(ctx, (await getSettings()) as Record<string, unknown>).length ? "hall-ways" : "hall-find"); // the read-back: 2 = choose another hall
    if (asList) {
      // a hall picked from a list: its read-back next (Abraham, Dec 4, 2026), never straight to the order
      const chosen = /^\d{1,2}$/.test(d) && Number(d) >= 1 && Number(d) <= n ? ids[Number(d) - 1] : undefined;
      if (!chosen) {
        sp(vr, ctx, "not_valid");
        return back(vr, "hall-pick", n === 1 ? { l: 1 } : {});
      }
      await updateSession(ctx.callSid, { data: { hallMatches: [chosen] } }, ctx.session);
      return back(vr, "hall-pick");
    }
    const id = d === "1" ? ids[0] : undefined;
    const [pick] = id ? await db.select().from(schema.directoryEntries).where(eq(schema.directoryEntries.id, id)) : [];
    if (!pick) {
      sp(vr, ctx, "not_valid");
      return back(vr, "hall-pick");
    }
    // A hall: the caller's own name stays the order name when they gave one; otherwise the hall's name (staff can change it)
    const own = ctx.session?.data.name && !ctx.session.data.nameFromDirectory;
    const r = await useDirectoryEntry(ctx, vr, own ? { ...pick, lastName: "", firstName: "" } : pick, `Address lookup: the caller picked a hall (${pick.lastName})`);
    await updateSession(ctx.callSid, { data: { hallName: pick.lastName } }).catch(() => undefined);
    return r;
  },

  /** P28: the hall search ways (one way: straight to it; several: one key each, in the Admin order). */
  async "hall-ways"(ctx, vr) {
    const ways = hallWaysLive(ctx, (await getSettings()) as Record<string, unknown>);
    if (!ways.length) return back(vr, "addr-lookup");
    if (ways.length === 1) return back(vr, HALL_WAY_STEP[ways[0]]);
    const g = keypad(vr, url("hall-ways-choice"));
    ways.forEach((w, i) => sp(g, ctx, HALL_WAY_LINE[w], { key: i + 1 }));
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "hall-ways");
  },

  async "hall-ways-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    if (d === "*") return back(vr, "addr-lookup");
    const ways = hallWaysLive(ctx, (await getSettings()) as Record<string, unknown>);
    const w = /^[1-9]$/.test(d) ? ways[Number(d) - 1] : undefined;
    if (w) return back(vr, HALL_WAY_STEP[w]);
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "hall-ways");
  },

  /** P28 name: say the hall name (matched to the Directory halls), then the read-back. */
  async "hall-name"(ctx, vr) {
    return hallSay(ctx, vr); // the same listening step as PH-28 (say the name)
  },

  /** P28 letters: one letter (l = the letters or keys so far). */
  async "hall-letter"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const tap = s.hallLetterMethod === "multi_tap";
    const l = ctx.query.get("l") ?? "";
    // multi-tap: a short pause ends the letter (the wait between keys); one press: a single key
    const g = tap
      ? vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerHallLetterPause"), action: url("hall-letter-got", { l: l || undefined }), method: "POST" })
      : keypad(vr, url("hall-letter-got", { l: l || undefined }));
    if (l) sp(g, ctx, "hall_letter_next");
    else sp(g, ctx, tap ? "hall_letter_tap" : "hall_letter_one");
    return repeatMenu(vr, ctx, "hall-letter", l ? { l } : {});
  },

  async "hall-letter-got"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const d = ctx.body.Digits ?? "";
    const l = ctx.query.get("l") ?? "";
    if (d === "*" || d.startsWith("*")) return back(vr, hallWaysLive(ctx, s).length > 1 ? "hall-ways" : "addr-lookup");
    const tap = s.hallLetterMethod === "multi_tap";
    const letter = tap ? multiTapLetter(d) : /^[2-9]$/.test(d) ? d : null;
    if (!letter) {
      if (d) sp(vr, ctx, "not_valid");
      return back(vr, "hall-letter", l ? { l } : {});
    }
    const halls = await hallEntries(s);
    const so = l + letter;
    const found = tap ? hallsByLetters(so, halls) : hallsByKeys(so, halls);
    await track(ctx.callSid, "step", `Hall search by letters: ${found.length} hall${found.length === 1 ? "" : "s"}`, { key: d }, "hall-letter-got");
    if (!found.length) {
      sp(vr, ctx, "hall_none");
      return back(vr, "hall-letter");
    }
    if (found.length > 9) return back(vr, "hall-letter", { l: so }); // over nine: the next letter
    await updateSession(ctx.callSid, { data: { hallMatches: found.map((h) => h.id) } }, ctx.session);
    return back(vr, "hall-pick", { l: 1 }); // the letter's list, even of one hall
  },

  /** P28 list: every hall, alphabetical, each with a two-digit key ("For Bais Rochel Paradise, press 0 1."). */
  async "hall-list"(ctx, vr) {
    const st = (await getSettings()) as Record<string, unknown>;
    const halls = await hallEntries(st);
    if (!halls.length) return back(vr, "addr-lookup");
    const g = keypad(vr, url("hall-list-choice"), { numDigits: 2 });
    // Recording Studio item 17 (Dec 4, 2026): with hallStableKeysOn (Off today) each hall keeps its own key number
    if (st.hallStableKeysOn === true) {
      const { cleanHallKeys, hallsWithKeys, spokenKey } = await import("@/lib/studio/hall-lists");
      for (const { hall, key } of hallsWithKeys(halls, cleanHallKeys(st.hallKeyNumbers))) sp(g, ctx, "hall_press", { hall: hall.lastName, key: spokenKey(key) });
    } else await sayHallList(g, ctx, halls, true);
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "hall-list");
  },

  async "hall-list-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    if (d.startsWith("*")) return back(vr, hallWaysLive(ctx, (await getSettings()) as Record<string, unknown>).length > 1 ? "hall-ways" : "addr-lookup");
    const st = (await getSettings()) as Record<string, unknown>;
    const halls = await hallEntries(st);
    let pick = /^\d{2}$/.test(d) ? halls[Number(d) - 1] : undefined;
    if (st.hallStableKeysOn === true) {
      const { cleanHallKeys, hallsWithKeys } = await import("@/lib/studio/hall-lists");
      pick = /^\d{2}$/.test(d) ? hallsWithKeys(halls, cleanHallKeys(st.hallKeyNumbers)).find((x) => x.key === Number(d))?.hall : undefined;
    }
    if (!pick) {
      if (d) sp(vr, ctx, "not_valid");
      return back(vr, "hall-list");
    }
    await updateSession(ctx.callSid, { data: { hallMatches: [pick.id] } }, ctx.session);
    return back(vr, "hall-pick");
  },

  /** P28 phone: the hall's phone number; one hall: read back; a shared number: each of its halls with a key. */
  "hall-phone"(ctx, vr) {
    const g = keypad(vr, url("hall-phone-got"), { numDigits: 11, timeout: T(vr, "timerNoKey"), ...STAR_NOW });
    sp(g, ctx, "hall_phone_enter");
    return repeatMenu(vr, ctx, "hall-phone");
  },

  async "hall-phone-got"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const raw = ctx.body.Digits ?? "";
    if (raw.includes("*")) return back(vr, hallWaysLive(ctx, s).length > 1 ? "hall-ways" : "addr-lookup");
    const found = await hallsByPhone(s, raw);
    await track(ctx.callSid, "step", `Hall search by phone number: ${found.length} hall${found.length === 1 ? "" : "s"}`, {}, "hall-phone-got");
    if (!found.length) {
      sp(vr, ctx, "hall_none");
      return back(vr, "hall-phone");
    }
    await updateSession(ctx.callSid, { data: { hallMatches: found.slice(0, 9).map((h) => h.id) } }, ctx.session);
    return back(vr, "hall-pick");
  },

  /** A different phone number: 10 digits, starting with the area code; pound when done. */
  "addr-phone"(ctx, vr) {
    const g = keypad(vr, url("addr-phone-heard"), { numDigits: 11, timeout: T(vr, "timerNoKey"), ...STAR_NOW }); // item 44: star at once
    menuRun(g, ctx, "lookup_phone_enter", ["lookup_phone_enter", "pound_done", "star"]);
    return repeatMenu(vr, ctx, "addr-phone");
  },

  async "addr-phone-heard"(ctx, vr) {
    const raw = ctx.body.Digits ?? "";
    if (raw.includes("*")) return back(vr, "addr-lookup"); // star: one step back
    const digits = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); // "1 845 ..." works too (audit L4)
    if (!/^\d{10}$/.test(digits)) {
      sp(vr, ctx, "phone_invalid");
      return back(vr, "addr-phone");
    }
    await updateSession(ctx.callSid, { data: { dirPhone: `+1${digits}` } }, ctx.session);
    sp(vr, ctx, "lookup_hold");
    return back(vr, "addr-found");
  },

  /** Found (one family), found (a shared number: each family, the caller picks), or not found. */
  async "addr-found"(ctx, vr) {
    const list = await lookupByPhone(ctx.session?.data.dirPhone);
    const m = list.length === 0 ? "none" : list.length === 1 ? "one" : "many";
    const g = keypad(vr, url("addr-found-choice", { m, n: list.length }));
    const read = (e: (typeof list)[number]) => {
      for (const part of addressParts({ house: e.house, street: e.street, unit: e.unit, town: e.town, zip: e.zip, areaPrinted: e.areaPrinted })) {
        const urls = part.options.map((keys) => clipUrls(ctx.prompts, keys)).find(Boolean);
        if (urls) urls.forEach((u) => g.play(u));
        else say(g, part.text);
      }
    };
    const name = (e: (typeof list)[number]) => [e.lastName, e.firstName].filter(Boolean).join(", ");
    const sayFound = ((await getSettings()) as Record<string, unknown>).lookupSayName !== false; // P64 (on, decided)
    if (m === "none") {
      sp(g, ctx, "lookup_none");
      sp(g, ctx, "lookup_try", { key: 1 });
      sp(g, ctx, "lookup_manual", { key: 2 });
    } else if (m === "one") {
      sp(g, ctx, "lookup_one");
      if (sayFound) await sayName(g, `${name(list[0])}.`); // the name at the names speed (Nov 25, 2026, 12:36); P64: Owner can leave it out
      read(list[0]);
      sp(g, ctx, "addr_rb_correct");
      sp(g, ctx, "lookup_try", { key: 2 });
      sp(g, ctx, "lookup_manual", { key: 3 });
    } else {
      sp(g, ctx, "lookup_many");
      for (const [i, e] of list.entries()) {
        // "For" from its recording (or the live voice), then the name at the names speed (Nov 25, 2026, 12:36)
        const [before] = promptText(ctx.prompts, "lookup_for", { name: "\u0000" }).split("\u0000");
        const forUrls = clipUrls(ctx.prompts, ["lookup_for#1"]);
        if (forUrls) forUrls.forEach((u) => g.play(u));
        else if (before.trim()) say(g, before);
        if (sayFound) await sayName(g, `${name(e)},`);
        read(e);
        sp(g, ctx, "lookup_press", { key: i + 1 });
      }
      // Two families: slot B, one take (Nov 23, 2026); more families: the two lines with their own keys
      if (list.length === 2) sp(g, ctx, "lookup_many_options");
      else {
        sp(g, ctx, "lookup_try", { key: list.length + 1 });
        sp(g, ctx, "lookup_manual", { key: list.length + 2 });
      }
    }
    backLine(g, ctx);
    await track(ctx.callSid, "step", `Address lookup: ${m === "none" ? "not found" : `${list.length} found`}`);
    return repeatMenu(vr, ctx, "addr-found");
  },

  async "addr-found-choice"(ctx, vr) {
    // Hotline A item 49: 8 or more families on one number offer "press 10" / "press 11"; a first 1 waits briefly for a
    // second key (the jumping-balloon way: Admin two-digit timer, pound or no key = the 1 alone)
    const k = ctx.query.get("k");
    const d = k ? k + (ctx.body.Digits ?? "").replace(/[^0-9]/g, "") : (ctx.body.Digits ?? "");
    const m = ctx.query.get("m");
    const n = Number(ctx.query.get("n") || 0);
    if (d === "*") return back(vr, "addr-lookup"); // star: one step back
    if (!k && m === "many" && n + 2 > 9 && waitSecondDigit(vr, d, n + 2, (x) => url("addr-found-choice", { m, n, k: x }))) return vr;
    const tryKey = m === "none" ? "1" : m === "one" ? "2" : String(n + 1);
    const manualKey = m === "none" ? "2" : m === "one" ? "3" : String(n + 2);
    if (d === tryKey) return back(vr, "addr-phone");
    if (d === manualKey) return manualAddress(ctx, vr);
    const list = m === "none" ? [] : await lookupByPhone(ctx.session?.data.dirPhone);
    const pick = m === "one" && d === "1" ? list[0] : m === "many" && /^\d{1,2}$/.test(d) && Number(d) <= n ? list[Number(d) - 1] : undefined;
    if (!pick) {
      sp(vr, ctx, "not_valid");
      return back(vr, "addr-found");
    }
    return useDirectoryEntry(ctx, vr, pick, `Address lookup: the caller confirmed an address${n > 1 ? ` (${n} on the number)` : ""}`);
  },

  // Address steps 2 to 4 (Abraham, Nov 22, 2026, final): keypad only, the shared pound line, then the shared star line
  async "addr-house"(ctx, vr) {
    // Hotline item 44 (Dec 2, 2026): star at once here too only when the Owner switches it on (Phone settings > Address
    // Steps; off by default, question for Abraham): the entry then ends on star, and pound waits like a digit
    const starNow = starModeFor((await getSettings()) as Record<string, unknown>, "house") !== "pound"; // PH-10
    const g = keypad(vr, url("addr-house-heard"), { numDigits: T(vr, "timerHouseDigitsMax") + 1, timeout: T(vr, "timerAddressDigits"), ...(starNow ? STAR_NOW : { finishOnKey: "#" }) });
    menuRun(g, ctx, "addr_house", ["addr_house", "pound_done", "star"]);
    return repeatMenu(vr, ctx, "addr-house");
  },

  async "addr-house-heard"(ctx, vr) {
    // PH-10 (c): star after digits clears them and asks again; star alone goes back
    if (/^\d+\*/.test(ctx.body.Digits || "") && starModeFor((await getSettings()) as Record<string, unknown>, "house") === "star_clears") return back(vr, "addr-house");
    if ((ctx.body.Digits || "").includes("*")) return back(vr, "ask", { f: "name" }); // star: one step back, the name
    const digits = (ctx.body.Digits || "").replace(/\D/g, "");
    // New plan 9A item 4: the most digits from Admin (6 by default); one digit more is collected to catch a longer number
    if (!new RegExp(`^[0-9]{1,${T(vr, "timerHouseDigitsMax")}}$`).test(digits) || /^0+$/.test(digits)) {
      sp(vr, ctx, "not_valid");
      return back(vr, "addr-house");
    }
    await updateSession(ctx.callSid, { data: { house: digits } }, ctx.session);
    return back(vr, "addr-zip"); // Nov 25, 2026: house number, zip, street (searched in the zip's list), then the unit
  },

  /**
   * The unit question (Abraham, Nov 25, 2026), after the street: an address with a household in the directory goes
   * straight to the unit step (required). Not in the directory: "If this address has a unit number, press 1. If not,
   * press 2." 1 = the unit step; 2 = no unit, the order is flagged "Unit not verified"; star = back to the street.
   */
  async "addr-unit-ask"(ctx, vr) {
    const d = ctx.session?.data ?? {};
    if (!d.house || !d.street) return back(vr, "addr-house");
    const { directoryHouseUnits } = await import("@/lib/directory");
    const units = await directoryHouseUnits({ house: d.house, street: d.street, zip: d.zip });
    // Hark's 2nd phone check, B7: a one-family house in the directory (no units there) never asks for a unit
    if (units === "none" || (await unitAskSkipped(d, units))) {
      // Hark's phone check (Nov 27, 2026, bug 8): a corrected address (a one-family house) drops an earlier
      // "Unit not verified" flag, so staff are never asked to confirm a unit for a house that has none
      await updateSession(ctx.callSid, { data: { unit: undefined, unitUnverified: undefined } }, ctx.session);
      return back(vr, "addr-check");
    }
    // deep audit (item 25): the Owner can make the unit optional for those too (Phone settings > Checkout Steps)
    if (units === "units" && checkoutSteps((await getSettings()) as Record<string, unknown>).unitRequired) return back(vr, "addr-unit");
    const g = keypad(vr, url("addr-unit-ask-choice"));
    menuRun(g, ctx, "addr_unit_ask", ["addr_unit_ask", "star"]);
    return repeatMenu(vr, ctx, "addr-unit-ask");
  },

  async "addr-unit-ask-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "addr-street"); // star: back to the street step
    if (d === "1") return back(vr, "addr-unit", { a: 1 });
    if (d === "2") {
      await updateSession(ctx.callSid, { data: { unit: undefined, unitUnverified: true } }, ctx.session);
      await track(ctx.callSid, "step", "Unit question: no unit (not in the directory), order flagged Unit not verified");
      return back(vr, "addr-check");
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-unit-ask");
  },

  /** The unit number on the keypad (Nov 25, 2026: required, no skip; pound with nothing typed is a wrong key). */
  async "addr-unit"(ctx, vr) {
    // actionOnEmptyResult: pound with nothing typed reaches us, so it gets the wrong-key line (not the no-key line)
    const a = ctx.query.get("a") ?? undefined;
    // Hotline item 44: star at once only when the Owner switches it on (see addr-house); PH-10: per screen
    const starNow = starModeFor((await getSettings()) as Record<string, unknown>, "unit") !== "pound";
    const g = keypad(vr, url("addr-unit-heard", { a }), { numDigits: T(vr, "timerUnitDigitsMax"), timeout: T(vr, "timerAddressDigits"), ...(starNow ? STAR_NOW : { finishOnKey: "#", actionOnEmptyResult: true }) });
    menuRun(g, ctx, "addr_unit", ["addr_unit", "pound_done", "star"]);
    return repeatMenu(vr, ctx, "addr-unit", { a });
  },

  async "addr-unit-heard"(ctx, vr) {
    const raw = ctx.body.Digits || "";
    const a = ctx.query.get("a") ?? undefined;
    if (/^\d+\*/.test(raw) && starModeFor((await getSettings()) as Record<string, unknown>, "unit") === "star_clears") return back(vr, "addr-unit", { a }); // PH-10 (c)
    if (raw.includes("*")) return back(vr, a ? "addr-unit-ask" : "addr-street"); // star: one step back
    const unit = raw.replace(/\D/g, "");
    if (!unit) {
      // Pound with nothing typed: the wrong-key line, then the unit question again; a real timeout: the no-key rule
      if (ctx.body.FinishedOnKey !== "#" && !raw.includes("#")) return idleNoKey(vr, ctx, "addr-unit", { a }); // "#": pound typed (star-at-once mode)
      sp(vr, ctx, "not_valid");
      return back(vr, "addr-unit", { a });
    }
    await updateSession(ctx.callSid, { data: { unit, unitUnverified: undefined } }, ctx.session);
    return back(vr, "addr-check");
  },

  "addr-zip"(ctx, vr) {
    const g = keypad(vr, url("addr-zip-choice"));
    menuRun(g, ctx, "addr_zip", ["addr_zip", "star"]);
    return repeatMenu(vr, ctx, "addr-zip");
  },

  async "addr-zip-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "addr-house"); // star: one step back (Nov 25, 2026: the zip comes after the house number)
    // The zip menu, keys 1 to 7 (Abraham, Nov 24, 2026, matching the approved recording); Blooming Grove uses Monroe 10950
    // New plan 9C item 26: the Owner's towns once the zip menu's words name them (else today's 1 to 6, 7 another zip)
    const zips = zipMenuKeys((await getSettings()) as Record<string, unknown>, zipMenuHeard(ctx.prompts));
    const zip = zips.keys[d ?? ""];
    if (zip) {
      await updateSession(ctx.callSid, { data: { zip } }, ctx.session);
      return back(vr, "addr-street");
    }
    if (d === zips.other) return back(vr, "addr-zip-enter");
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-zip");
  },

  "addr-zip-enter"(ctx, vr) {
    const g = keypad(vr, url("addr-zip-heard"), { numDigits: 6, timeout: T(vr, "timerAddressDigits"), ...STAR_NOW }); // item 44: star at once
    if (ctx.query.get("bad")) sp(g, ctx, "addr_zip_bad"); // Nov 23, 2026: the invalid line, then the entry prompt again
    sp(g, ctx, "addr_zip_enter");
    return repeatMenu(vr, ctx, "addr-zip-enter", { bad: ctx.query.get("bad") ?? undefined });
  },

  async "addr-zip-heard"(ctx, vr) {
    if ((ctx.body.Digits || "").includes("*")) return back(vr, "addr-zip"); // star: back to the zip menu (audit L5)
    const zip = (ctx.body.Digits || "").replace(/\D/g, "");
    if (!/^[0-9]{5}$/.test(zip)) return back(vr, "addr-zip-enter", { bad: 1 });
    await updateSession(ctx.callSid, { data: { zip } }, ctx.session);
    return back(vr, "addr-street");
  },

  /*
   * The street step (Abraham, Nov 24, 2026, final), after the house number, unit and zip: "To search for the street name
   * by voice, press 1. To search it with your keypad, press 2." Star = back to the zip menu. No keypad-typing line here.
   */
  "addr-street"(ctx, vr) {
    const g = keypad(vr, url("addr-street-choice"));
    menuRun(g, ctx, "addr_street_menu", ["addr_street_menu", "star"]);
    return repeatMenu(vr, ctx, "addr-street");
  },

  "addr-street-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "addr-zip"); // star: one step back
    if (d === "1") return back(vr, "ask", { f: "street" }); // voice: the Address step 2 recording, the tone, then the search
    if (d === "2") return back(vr, "addr-street-keys");
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-street");
  },

  /** Keypad search: the first four letters (multi-tap), then pound. Star alone = back to the street menu. */
  async "addr-street-keys"(ctx, vr) {
    const g = vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerSpelling"), action: url("addr-street-typed"), method: "POST" });
    if (!ctx.query.get("again")) {
      // P20 (Dec 3, 2026): the approved start line; off: the draft, preview only
      if (await streetP20On()) sp(g, ctx, "street_search_start");
      else spPreviewDraft(g, ctx, "street_keys_intro"); // draft: preview only until Abraham approves the wording
      sp(g, ctx, "type_instructions");
    }
    g.play(`${config.baseUrl()}/audio/tone.wav`);
    return back(vr, "addr-street-typed");
  },

  async "addr-street-typed"(ctx, vr) {
    const raw = ctx.body.Digits ?? "";
    if (raw === "*") return back(vr, "addr-street");
    const typed = decodeMultitap(raw, "text");
    // Extra check P2: no key at all: the usual no-key rule (never the street keypad forever with the cart held)
    if (!raw && ctx.body.FinishedOnKey !== "#") return idleNoKey(vr, ctx, "addr-street-keys", { again: 1 });
    if (!typed.replace(/[^A-Za-z]/g, "")) {
      sp(vr, ctx, "field_unclear");
      return back(vr, "addr-street-keys", { again: 1 });
    }
    const list = await streetsForZip(ctx.session?.data.zip);
    // 9C item 26: the letters compared (Phone settings), or the number the intro line said when it plays
    const p20 = await streetP20On();
    const introPlays = p20 || !(process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, "street_keys_intro"));
    const count = streetLetterCount((await getSettings()).phoneStreetLetters, introPlays ? promptText(ctx.prompts, p20 ? "street_search_start" : "street_keys_intro") : null);
    let matches = streetsByPrefix(typed, list, count);
    // Phone audit (Dec 4, 2026): more than nine with the first letters: every letter the caller typed narrows the list
    if (p20 && matches.length > 9) {
      const all = streetsByPrefix(typed, list, 99);
      if (all.length && all.length <= 9) matches = all;
    }
    await track(ctx.callSid, "typed", `Street keypad search: "${typed}", ${matches.length} street${matches.length === 1 ? "" : "s"} found${matches.length ? `: ${matches.slice(0, 9).join(", ")}` : ""}`, { field: "street", value: typed });
    const live = (key: PromptKey) => p20 || !(process.env.VERCEL_ENV === "production" && promptWaiting(ctx.prompts, key));
    // P20: more than nine streets: the letters again (the approved start line, no new words)
    if (p20 && matches.length > 9) {
      // Dec 4 question (Admin "streetMoreLettersLine", off): the draft more-letters line first, once approved
      // Phone audit (Dec 4, 2026): each round counts as an address try, so it can never go round for ever
      const over = await addressTryFailed(ctx, vr, "street search: more than nine streets");
      if (over) return over;
      if ((await getSettings() as Record<string, unknown>).streetMoreLettersLine === true && !promptWaiting(ctx.prompts, "street_search_more_letters")) sp(vr, ctx, "street_search_more_letters");
      return back(vr, "addr-street-keys");
    }
    const pick = (street: string) => updateSession(ctx.callSid, { data: { heard: street, streetMatches: undefined } }, ctx.session);
    if (matches.length === 1) {
      await pick(matches[0]);
      return back(vr, "addr-street-rb", { m: "k" });
    }
    if (matches.length > 1 && live("street_pick_item")) {
      // 9C item 26: the most streets read (Phone settings, 1 to 9; default 9)
      const most = Number((await getSettings()).phoneStreetMatchesMax);
      await updateSession(ctx.callSid, { data: { streetMatches: matches.slice(0, Number.isInteger(most) && most >= 1 && most <= 9 ? most : 9) } }, ctx.session);
      return back(vr, "addr-street-pick");
    }
    if (!matches.length && live("street_none")) {
      const over = await addressTryFailed(ctx, vr, "street search: no match");
      if (over) return over;
      return back(vr, "addr-street-none");
    }
    // The new lines are still waiting for Abraham's OK (live line): the whole name typed is used, as before
    await pick(exactStreet(typed, matches) ?? titleCase(typed));
    return back(vr, "addr-street-rb", { m: "k" });
  },

  /** Several streets start with those letters: each with its own key ("For {street}, press {key}."). */
  async "addr-street-pick"(ctx, vr) {
    const list = ctx.session?.data.streetMatches ?? [];
    if (!list.length) return back(vr, "addr-street");
    const g = keypad(vr, url("addr-street-pick-choice"));
    const p20 = await streetP20On();
    list.forEach((street, i) => {
      if (i) halfPause(g);
      if (p20 && i < 9) {
        // P20: "For", the street name in the Puck voice, "press {key}." (Hark's pieces)
        sp(g, ctx, "street_row_for");
        say(g, street);
        sp(g, ctx, `street_row_press_${i + 1}` as PromptKey);
      } else spPreviewDraft(g, ctx, "street_pick_item", { street, key: i + 1 });
    });
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "addr-street-pick");
  },

  async "addr-street-pick-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    if (d === "*") return back(vr, "addr-street-keys"); // star: back to the letters
    const list = ctx.session?.data.streetMatches ?? [];
    const street = /^[1-9]$/.test(d) ? list[Number(d) - 1] : undefined;
    if (!street) {
      if (d) sp(vr, ctx, "not_valid");
      return back(vr, "addr-street-pick");
    }
    await updateSession(ctx.callSid, { data: { heard: street, streetMatches: undefined } }, ctx.session);
    return back(vr, "addr-street-rb", { m: "k" });
  },

  /** No street starts with those letters: 1 = try the letters again, 2 = search by voice. */
  async "addr-street-none"(ctx, vr) {
    const g = keypad(vr, url("addr-street-none-choice"));
    if (await streetP20On()) sp(g, ctx, "street_search_none_found"); // P20: the approved line
    else spPreviewDraft(g, ctx, "street_none");
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "addr-street-none");
  },

  "addr-street-none-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "addr-street-keys");
    if (d === "2") return back(vr, "ask", { f: "street" });
    if (d === "*") return back(vr, "addr-street");
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-street-none");
  },

  /** The street found, read back ("I heard:" by voice, "You typed:" by keypad), then 1 = correct, 2 = search again. */
  "addr-street-rb"(ctx, vr) {
    const street = ctx.session?.data.heard;
    const keys = ctx.query.get("m") === "k";
    if (!street) return back(vr, "addr-street");
    const g = keypad(vr, url("addr-street-rb-choice", { m: keys ? "k" : "v" }));
    readBackLine(g, ctx, keys ? "typed_back" : "heard", "street", street);
    confirmEnd(g, ctx);
    return repeatMenu(vr, ctx, "addr-street-rb", { m: keys ? "k" : "v" });
  },

  async "addr-street-rb-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    const keys = ctx.query.get("m") === "k";
    if (d === "*") return back(vr, "addr-street"); // star: back to the street menu
    if (d === "2") return keys ? back(vr, "addr-street-keys") : back(vr, "ask", { f: "street" }); // say it / type it again
    const street = ctx.session?.data.heard;
    if (d === "1" && street) {
      await track(ctx.callSid, keys ? "typed" : "said", `Street: ${street}`, { field: "street", value: street });
      await updateSession(ctx.callSid, { data: { street, heard: undefined, streetMatches: undefined } }, ctx.session);
      return back(vr, "addr-unit-ask"); // Nov 25, 2026: the unit after the street
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-street-rb", { m: keys ? "k" : "v" });
  },

  /** Step 5: the town from the zip (Orange County only), then the delivery map (the street decides the price). */
  async "addr-check"(ctx, vr) {
    const data = ctx.session?.data ?? {};
    if (!data.house) return back(vr, "addr-house");
    if (!data.street) return back(vr, "addr-street");
    const zip = data.zip ?? DEFAULT_ZIP;
    const town = townForZip(zip);
    if (!town) return outsideArea(ctx, vr);
    const address = `${data.house} ${data.street}${data.unit ? `, ${data.unit}` : ""}, ${town}, NY ${zip}`;
    const firstDay = (await callOrders(ctx))[0]?.order.eventDate;
    const quote = await callQuote(ctx, address, await getSettings(), firstDay ?? new Date());
    if (!quote.ok && quote.reason === "not_found") {
      // Street not found (Abraham, Nov 24, 2026): the house number, unit and zip are kept; only the street is asked again
      await updateSession(ctx.callSid, { data: { street: undefined, town: undefined, address: undefined, dirArea: undefined, dirPick: undefined } }, ctx.session);
      sp(vr, ctx, "addr_not_found");
      const over = await addressTryFailed(ctx, vr, "address not found on the map");
      if (over) return over;
      return back(vr, "addr-street");
    }
    if (!quote.ok) return outsideArea(ctx, vr);
    // The postal town always (Abraham, Nov 22, 2026: the Kiryas Joel idea was withdrawn)
    const placeTown = town;
    const placeAddress = address;
    await updateSession(ctx.callSid, { data: { address: placeAddress, town: placeTown, zip } }, ctx.session);
    // Directory address match for an address entered by hand (Abraham, Nov 25, 2026): house number, street, unit and
    // zip all equal. A match uses that household's name; no new spoken line (the match-found wording is pending).
    const sameAsk = ctx.query.get("dir") !== "1" ? await applyDirectoryMatch(ctx, { house: data.house, street: data.street, unit: data.unit ?? null, zip }) : null;
    // From the lookup (Nov 23, 2026): the caller confirmed it; Menu 2 (one line) right away
    if (ctx.query.get("dir") === "1") return back(vr, "addr-price");
    await track(ctx.callSid, "said", `Address: ${placeAddress} (${quote.zone}, ${money(quote.feeCents)})`, { field: "address", value: placeAddress });
    if (sameAsk) return back(vr, "dir-same"); // PH-29: which household (the Owner's choice, off today)
    return back(vr, "addr-readback");
  },

  /** PH-29: two households at the same address and unit: "For {name}, press {key}." each, then none of these. */
  async "dir-same"(ctx, vr) {
    const ids = ctx.session?.data.dirSame ?? [];
    const rows = ids.length ? await db.select().from(schema.directoryEntries) : [];
    const list = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is (typeof rows)[number] => Boolean(r));
    if (list.length < 2) return back(vr, "addr-readback");
    const { householdName } = await import("@/lib/directory");
    const g = keypad(vr, url("dir-same-choice", { n: list.length }));
    for (const [i, e] of list.entries()) {
      const [before] = promptText(ctx.prompts, "lookup_for", { name: "\u0000" }).split("\u0000");
      const forUrls = clipUrls(ctx.prompts, ["lookup_for#1"]);
      if (forUrls) forUrls.forEach((u) => g.play(u));
      else if (before.trim()) say(g, before);
      await sayName(g, `${householdName(e)},`);
      sp(g, ctx, "lookup_press", { key: i + 1 });
    }
    sp(g, ctx, "dir_same_none", { key: list.length + 1 });
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "dir-same");
  },

  async "dir-same-choice"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    const n = Number(ctx.query.get("n") || 0);
    if (d === "*") return back(vr, "addr-unit-ask");
    const ids = ctx.session?.data.dirSame ?? [];
    if (d === String(n + 1)) {
      await updateSession(ctx.callSid, { data: { dirSame: undefined } }, ctx.session);
      return back(vr, "addr-readback"); // none of these: the caller's own name
    }
    const id = /^\d$/.test(d) && Number(d) >= 1 && Number(d) <= n ? ids[Number(d) - 1] : undefined;
    const [hit] = id ? await db.select().from(schema.directoryEntries).where(eq(schema.directoryEntries.id, id)) : [];
    if (!hit) {
      sp(vr, ctx, "not_valid");
      return back(vr, "dir-same");
    }
    const { householdName } = await import("@/lib/directory");
    const data = ctx.session?.data ?? {};
    await updateSession(ctx.callSid, { data: { name: householdName(hit), nameFromDirectory: true, dirMatchId: hit.id, callerName: data.name ?? undefined, dirSame: undefined } }, ctx.session);
    await track(ctx.callSid, "step", `Directory address match: the caller picked household ${householdName(hit)}`);
    return back(vr, "addr-readback");
  },

  /** Step 5 outside the service area (Abraham, Nov 22, 2026, approved): 1 = a different zip code; the star line. */
  "addr-outside"(ctx, vr) {
    const r = ctx.query.get("r") ?? undefined;
    const g = keypad(vr, url("addr-outside-choice", { r }));
    // Hotline A item 52: the approved customer service line (bookings recording 3a, key 0) after the step 5 line
    menuRun(g, ctx, "addr_outside", ["addr_outside", "book_r3a", "star"]);
    return repeatMenu(vr, ctx, "addr-outside", { r });
  },

  async "addr-outside-choice"(ctx, vr) {
    if (ctx.body.Digits === "1") return back(vr, "addr-zip-enter");
    if (ctx.body.Digits === "*") return back(vr, "addr-zip"); // star: one step back
    if (ctx.body.Digits === "0") return toCustomerService(vr); // item 52: a person
    // item 52: wrong keys are limited too; the third goes to customer service
    const r = Number(ctx.query.get("r") || 0) + 1;
    if (r >= T(vr, "timerOutsideAreaTries")) return toCustomerService(vr);
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-outside", { r });
  },

  /**
   * Step 6 (Abraham, Nov 22, 2026, final): "Here is the address you entered." {house} {street}, unit {unit}, {town}
   * New York, {zip}. "If that is correct, press 1." "To enter the address again, press 2." Then the star line.
   */
  async "addr-readback"(ctx, vr) {
    const d = ctx.session?.data ?? {};
    if (!d.address || !d.house || !d.street || !d.zip || !d.town) return back(vr, "addr-house");
    const g = keypad(vr, url("addr-readback-choice"));
    sp(g, ctx, "addr_rb_intro");
    // Joined from Hark's recordings part by part (Nov 23, 2026): a part with a live recording plays it, else Puck says it
    const heard: string[] = [];
    for (const part of addressParts({ house: d.house, street: d.street, unit: d.unit ?? null, town: d.town, zip: d.zip, areaPrinted: d.dirArea ?? null })) {
      const urls = part.options.map((keys) => clipUrls(ctx.prompts, keys)).find(Boolean);
      if (urls) urls.forEach((u) => g.play(u));
      else say(g, part.text);
      heard.push(`${part.text} (${urls ? "recording" : "Puck"})`);
    }
    // In the call log: each part and whether it played from a recording or Puck (for the test calls)
    await track(ctx.callSid, "step", `Read-back: ${heard.join(", ")}`);
    confirmEnd(g, ctx); // the shared Confirm ending: 1 correct, 2 enter it again (Hark's audit item 10, Nov 24, 2026)
    backLine(g, ctx);
    return repeatMenu(vr, ctx, "addr-readback");
  },

  async "addr-readback-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "addr-price");
    if (d === "*") {
      // Hotline Deep Check A (star list, Dec 2026): one step back is the unit question when this house has one (it was
      // skipped, straight to the street); a one-family house in the directory never asks it, so the street
      const a = ctx.session?.data ?? {};
      const { directoryHouseUnits } = await import("@/lib/directory");
      const units = a.house && a.street ? await directoryHouseUnits({ house: a.house, street: a.street, zip: a.zip }) : "none";
      return back(vr, units === "none" || (await unitAskSkipped(a, units)) ? "addr-street" : "addr-unit-ask");
    }
    if (d === "2") {
      // A18: the directory pick's area and address go too (the new address was read back with the old pick's area)
      await updateSession(ctx.callSid, { data: { address: undefined, street: undefined, house: undefined, unit: undefined, zip: undefined, town: undefined, unitUnverified: undefined, dirArea: undefined, dirPick: undefined } }, ctx.session);
      return back(vr, "addr-house"); // the address again, from the house number
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "addr-readback");
  },

  /** Menu 2 (Abraham, Nov 24, 2026, 20:56): "Your delivery address has been saved, delivery to {town} is {price}." then box 34. */
  async "addr-price"(ctx, vr) {
    const d = ctx.session?.data ?? {};
    if (!d.address || !d.town) return back(vr, "addr-house");
    const settings = await getSettings();
    const first = (await callOrders(ctx))[0]?.order;
    const quote = await callQuote(ctx, d.address, settings, first?.eventDate ?? new Date());
    if (quote.ok) {
      // Delivery pricing (Abraham, Nov 27, 2026, 10:13-10:30 AM ET): one flat charge per booking (src/lib/delivery-flat.ts).
      // No extra items: the one-price line with the whole charge. The 2-item and 3+-item lines ("for the second item",
      // "for each additional item") only for extra paddle boats (or when the Owner's all-items amount is on): the flat
      // part for "the first item", then the extra amount.
      const { bookingFlatDelivery } = await import("@/lib/delivery-flat");
      const lines = (await callOrders(ctx)).flatMap((o) => o.items.map((i) => ({ productId: i.productId, qty: i.qty, day: o.order.id })));
      const fee = await bookingFlatDelivery(lines, quote.kind ?? "outside", settings, first?.eventDate ?? todayISO());
      // Payments decisions Y1, Y3 and Y4 (Owner options, off to start): when they change the charge, the approved one-price
      // line says the charge the booking will really pay (with every option at its start value, nothing changes here)
      const { bookingDeliveryCents } = await import("@/lib/order-pricing");
      const orders0 = await callOrders(ctx);
      const real = await bookingDeliveryCents(lines, quote, settings, first?.eventDate ?? todayISO(), { offerNote: first?.offerNote ?? null, phone: d.phone || usPhone(ctx.from ?? ctx.session?.fromNumber) || null, rentalsCents: orders0.reduce((n, o) => n + o.order.subtotalCents, 0) });
      // Abraham, Dec 3, 2026, 11:10 PM ET (Admin "deliveryOnlyTotal", on): only the one delivery charge for the order,
      // never how it was worked out (no "for the first item ... for each additional item"); off: the lines before
      const onlyTotal = (settings as Record<string, unknown>).deliveryOnlyTotal !== false;
      const key = onlyTotal || real !== fee.cents || fee.extras <= 0 || fee.cents <= 0 ? "addr_saved_price" : fee.extras === 1 ? "addr_saved_price_two" : "addr_saved_price_more";
      // PH-22 (Admin "zeroDeliveryWords"): no delivery charge (ocean balls only): "today" says "0 dollars"; "free" the
      // draft "... is free." (today's until approved); "skip" the approved "Thank you. Your delivery address has been saved."
      // P14 (Abraham, Dec 3, 2026, 9:29 PM), the safety net for any booking: never "0 dollars": with no charge the price
      // part is left out (the approved address saved line); only the Owner's "free" words choice still plays its line
      const neverZero = true;
      const zero = key === "addr_saved_price" && real <= 0 ? (neverZero && String((settings as Record<string, unknown>).zeroDeliveryWords ?? "today") !== "free" ? "skip" : String((settings as Record<string, unknown>).zeroDeliveryWords ?? "today")) : "today";
      if (zero === "skip" || (zero === "free" && neverZero && promptWaiting(ctx.prompts, "addr_saved_free"))) sp(vr, ctx, "addr_saved");
      else if (zero === "free" && !promptWaiting(ctx.prompts, "addr_saved_free")) sp(vr, ctx, "addr_saved_free", { town: townPhrase(d.town) });
      else sp(vr, ctx, key, { town: townPhrase(d.town), price: spokenMoney(key === "addr_saved_price" ? real : fee.baseCents), extra: spokenMoney(fee.extraCents) });
      // Same-day delivery notice (Abraham, Nov 27, 2026, 12:47 AM): right after the address is saved, when a day in the
      // cart is today: one notice with both ranges; the after-hours version when customer service is closed
      if ((await callOrders(ctx)).some((o) => o.order.eventDate === localISO(calendarNow()))) {
        const csOpen = await lineRingsNowFor("4", settings, calendarNow(), { hoursOnly: true });
        sp(vr, ctx, csOpen ? "same_day_notice_open" : "same_day_notice_after");
      }
    }
    return toPairStart(vr, ctx); // Box 34 then Box 49 (or Box 49 first, Checkout Steps)
  },

  async confirm(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    const d = ctx.body.Digits;
    const typed = ctx.query.get("t") === "1";
    if (d === "*") return back(vr, "ask", { f }); // star: one step back, the same question (Nov 20, 2026)
    // Abraham, Nov 23, 2026: 1 confirms and moves on; 2 tries that step again (typing again when it was typed). Pound
    // or any other key: the shared wrong-key line, then the same read-back again. No key: the same read-back again.
    const yes = d === "1";
    if (d === "2") return back(vr, typed ? "type" : "ask", { f });
    if (!yes && ctx.session?.data.heard) {
      if (d) sp(vr, ctx, "not_valid");
      return back(vr, "readback", { f, t: typed ? 1 : undefined });
    }
    if (!yes) return back(vr, "ask", { f });
    const heard = ctx.session?.data.heard;
    if (!heard) return back(vr, "ask", { f });
    const quote = f === "address" ? await callQuote(ctx, heard, await getSettings()) : null;
    if (quote && !quote.ok && quote.reason === "not_found") {
      // The house could not be found on the map (Abraham, Nov 15, 2026): ask for the address again
      await updateSession(ctx.callSid, { data: { heard: undefined } }, ctx.session);
      // Hotline A item 6: address_not_found still waits for Abraham's OK (it played nothing); until then the approved
      // address-steps line "We are sorry, we could not find that address. Please try again." (addr_not_found)
      sp(vr, ctx, promptWaiting(ctx.prompts, "address_not_found") ? "addr_not_found" : "address_not_found");
      return back(vr, "ask", { f: "address" });
    }
    if (quote && !quote.ok) {
      // Outside every zone on the price map: we don't deliver there; the caller is asked for another address
      await updateSession(ctx.callSid, { data: { heard: undefined } }, ctx.session);
      // Batch 2 item 6 (Abraham, Nov 25, 2026): the approved step 5 line (addr_outside) replaces the old one
      return outsideArea(ctx, vr);
    }
    const wasRequired = f === "email" && Boolean(ctx.session?.data.emailRequired);
    await updateSession(ctx.callSid, { data: { [f]: heard, heard: undefined, ...(wasRequired ? { emailRequired: undefined } : {}) } }, ctx.session);
    return back(vr, wasRequired ? "finalize" : FIELDS[f].next);
  },

  /** The same read-back again after a wrong key (the answer is still in the session). */
  readback(ctx, vr) {
    const f = ctx.query.get("f") as Field;
    const heard = ctx.session?.data.heard;
    if (!heard || !FIELDS[f]) return back(vr, "ask", { f });
    const typed = ctx.query.get("t") === "1";
    const g = keypad(vr, url("confirm", { f, t: typed ? 1 : undefined, s: "rb" })); // s: the readback screen (S23)
    readBackLine(g, ctx, typed ? "typed_back" : "heard", f, heard);
    confirmEnd(g, ctx);
    backLine(g, ctx);
    return noInput(vr, ctx, "readback", { f, t: typed ? 1 : undefined });
  },

  /* ---- Terms: "By pressing #, you agree to our Terms and Conditions..." (logged with time, phone, order, version) ---- */

  async terms(ctx, vr) {
    const n = ctx.query.get("n") ?? undefined;
    const g = keypad(vr, url("terms-answer", { n }), { timeout: TC(vr, "timerTermsWait") });
    sp(g, ctx, await termsKeyFor(ctx)); // its recording when uploaded (Hark's bug 22); same words
    // Hotline A item 51: after a silence or a wrong key, the approved customer service line (bookings recording 3a, key 0)
    // too, so the caller can reach a person before the call ends
    if (Number(n || 0) > 0) sp(g, ctx, "book_r3a");
    backLine(g, ctx);
    return back(vr, "terms-answer", { n });
  },

  /** After the Terms link went out (text or email): the approved line; pound accepts and the booking goes on. */
  "terms-link-sent"(ctx, vr) {
    const n = ctx.query.get("n") ?? undefined;
    const g = keypad(vr, url("terms-answer", { n, ls: 1 }), { timeout: TC(vr, "timerTermsWait") });
    sp(g, ctx, "terms_link_sent");
    return back(vr, "terms-answer", { n, ls: 1 });
  },

  async "terms-answer"(ctx, vr) {
    // Hotline Deep Check A (star list, Dec 2026): star is one step back, the order-texts question (Box 49) when it was
    // asked on this call, else the directions step (Box 34) before it; it went to the cart, skipping the checkout steps
    if (ctx.body.Digits === "*") {
      const asked = ctx.session?.data.smsConsent === "yes" || ctx.session?.data.smsConsent === "no";
      // PH-16: with the Terms moved ("full"), the step before them in the order in use
      if ((await orderInUse(ctx)).includes("terms")) return stepBefore(vr, ctx, "terms");
      // audit (item 25): with Box 49 first, the step before the Terms is Box 34
      if (await smsFirst()) return back(vr, "directions");
      return asked ? back(vr, "sms-consent", { n: 1 }) : back(vr, "directions");
    }
    if (ctx.body.Digits === "0") return toCustomerService(vr); // item 51: a person (bookings key 0's rule)
    const order = (await callOrders(ctx))[0] ?? null; // the first day's order stands for the whole reservation
    if (!order) return cartGone(vr, ctx);
    const linkSent = ctx.query.get("ls") === "1"; // after terms_link_sent: its words were the notice heard
    if (ctx.body.Digits === "1" && ((await getSettings()) as Record<string, unknown>).termsLinkFlowV2 !== false) return termsLinkPress1(ctx, vr, order.order.id);
    if (ctx.body.Digits === "1") {
      // Text the Terms link (only with order-text consent from this call or before).
      const phone = ctx.session?.data.phone ?? usPhone(ctx.from);
      const consented = ctx.session?.data.smsConsent === "yes" || ctx.session?.data.smsConsent === "existing" || (phone ? (await consentState(phone)).transactional?.action === "opt_in" : false);
      // Deep check 09:00 P38: texted once per call; pressing 1 again plays the same "we just texted you the link" line
      // without another text (it used to send one more text on every press)
      const already = Boolean(ctx.session?.data.termsTexted);
      const r = already ? { sent: true } : phone && consented ? await sendSms(phone, promptText(ctx.prompts, "msg_terms_link", { link: `${config.siteUrl()}/terms` }), { kind: "transactional", event: "terms_link", orderId: order.order.id, callSid: ctx.callSid }) : null;
      if (r?.sent && !already) await updateSession(ctx.callSid, { data: { termsTexted: 1 } }, ctx.session);
      sp(vr, ctx, r?.sent ? "terms_link_sent" : "terms_link_no_text");
      return back(vr, "terms", { n: ctx.query.get("n") ?? undefined });
    }
    if (ctx.body.Digits === "#") {
      const notice = promptText(ctx.prompts, linkSent ? "terms_link_sent" : await termsKeyFor(ctx)); // the words the caller heard
      // One record per rental day on this call, each with the caller ID and the call id (Abraham: every reservation)
      const shown = await (await import("@/lib/terms-scope")).termsToRecord(); // WB-49: the text in force
      for (const day of await callOrders(ctx)) {
        await recordTermsAcceptance({
          orderId: day.order.id,
          phone: ctx.session?.data.phone ?? toE164(ctx.from),
          callerPhone: toE164(ctx.from) ?? (ctx.from || null),
          callSid: ctx.callSid,
          termsVersion: shown.version,
          termsText: shown.text,
          method: "phone_hash",
          acceptanceStatement: `Pressed "#" for reservation #${orderNumber(order.order.id)}${day.order.id !== order.order.id ? ` (rental day #${orderNumber(day.order.id)})` : ""} after hearing: "${notice}"`,
          amountCents: day.order.subtotalCents,
        });
      }
      // PH-16: with the Terms moved ("full"), on to the next step in the order in use (the total after the last)
      const moved = (await orderInUse(ctx)).includes("terms");
      await updateSession(ctx.callSid, { data: { termsAccepted: true } }, ctx.session);
      if (moved) return stepAfter(vr, ctx, "terms");
      return back(vr, "finalize");
    }
    const n = Number(ctx.query.get("n") || 0) + 1;
    const tries = NO_KEY.get(ctx.prompts)?.termsTries ?? 2; // new plan 9A item 6: tries from Admin (2 today)
    if (ctx.body.Digits && n < tries) sp(vr, ctx, "not_valid"); // wrong key: the shared line, then the terms again
    if (n >= tries) {
      sp(vr, ctx, "terms_required");
      vr.hangup(); // hanging up releases the held items
      return vr;
    }
    return back(vr, linkSent ? "terms-link-sent" : "terms", { n }); // after the link: never the full Terms line again
  },

  async phone(ctx, vr) {
    const from = usPhone(ctx.from ?? ctx.session?.fromNumber); // item 14: a hidden or foreign caller ID types a number
    if (!from) return back(vr, "phone-enter");
    const g = keypad(vr, url("phone-choice"));
    sp(g, ctx, "phone_confirm", { last4: spokenDigits(last4(from)).replace(/ /g, ", ") });
    backLine(g, ctx);
    return noInput(vr, ctx, "phone");
  },

  async "phone-choice"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "cart"); // star: one step back (Nov 20, 2026)
    if (d === "1") {
      const from = usPhone(ctx.from ?? ctx.session?.fromNumber);
      if (!from) return back(vr, "phone-enter");
      await updateSession(ctx.callSid, { data: { phone: from } }, ctx.session);
      return back(vr, "sms-consent");
    }
    if (d === "2") return back(vr, "phone-enter");
    if (d) {
      sp(vr, ctx, "not_valid"); // wrong key (Abraham, Nov 16, 2026): the shared line, then the same menu again
      return back(vr, "phone");
    }
    return noInput(vr, ctx, "phone");
  },

  "phone-enter"(ctx, vr) {
    const g = keypad(vr, url("phone-heard"), { numDigits: 11, timeout: T(vr, "timerPhoneDigits"), ...STAR_NOW }); // 10 digits + pound (audit M2); item 44: star at once
    sp(g, ctx, "phone_enter");
    spPreviewDraft(g, ctx, "press_pound_done");
    return noInput(vr, ctx, "phone-enter");
  },

  async "phone-heard"(ctx, vr) {
    if (String(ctx.body.Digits ?? "").includes("*")) return back(vr, "phone"); // A22: star is one step back (the shared rule)
    const e164 = toE164(ctx.body.Digits);
    if (!e164) {
      sp(vr, ctx, "phone_bad");
      return back(vr, "phone-enter");
    }
    await updateSession(ctx.callSid, { data: { heard: e164 } }, ctx.session);
    const g = keypad(vr, url("phone-confirm"));
    box48(g, ctx, e164);
    return noInput(vr, ctx, "phone-confirm");
  },

  async "phone-confirm"(ctx, vr) {
    const d = ctx.body.Digits;
    const heard = ctx.session?.data.heard;
    if (d === "*") return back(vr, "phone"); // star: one step back (Nov 20, 2026)
    // Nov 23, 2026: 1 confirms, 2 types it again; pound or another key: the wrong-key line; no key: the same read-back
    if (d === "2" || !heard) return back(vr, "phone-enter");
    if (d !== "1") {
      if (d) sp(vr, ctx, "not_valid"); // wrong key (Abraham, Nov 16, 2026): the shared line, then the same menu again
      const g = keypad(vr, url("phone-confirm"));
      box48(g, ctx, heard);
      return noInput(vr, ctx, "phone-confirm");
    }
    await updateSession(ctx.callSid, { data: { phone: heard, heard: undefined } }, ctx.session);
    return back(vr, "sms-consent");
  },

  /* ---- SMS consent: transactional (before the payment link), separate from promotional (after the order) ---- */

  /*
   * Box 49 (Abraham, Nov 24, 2026): "To receive text updates to your phone number, about your reservation, press 1."
   * Key 1 records the consent (transactional, number, time, exact wording) and plays the thank-you with the number
   * spoken between its two recordings. No key 2: no key = no texts, and checkout continues. Skipped (silently) when the
   * number already agreed or replied STOP. The number is not confirmed again here.
   */
  async "sms-consent"(ctx, vr) {
    // Abraham, Nov 27, 2026, 1:06 AM: Box 49 in every booking right after Box 34, for the calling number
    const phone = ctx.session?.data.phone ?? usPhone(ctx.session?.fromNumber ?? ctx.from) ?? undefined;
    if (!phone) return afterSms(vr, ctx);
    if (!ctx.session?.data.phone) await updateSession(ctx.callSid, { data: { phone } }, ctx.session);
    const ask = String(((await getSettings()) as Record<string, unknown>).smsConsentAsk ?? "not_opted"); // P70
    if (!ctx.query.get("n")) {
      if (await numberStopped(phone)) {
        // HU3: a STOP on any record with this number
        await spConsentStopped(vr, ctx); // Nov 25, 2026: the opt-out line, as in the other two places
        await updateSession(ctx.callSid, { data: { smsConsent: "stopped" } }, ctx.session);
        return afterSms(vr, ctx);
      }
      if (ask !== "always" && (await consentState(phone)).transactional?.action === "opt_in") {
        await updateSession(ctx.callSid, { data: { smsConsent: "existing" } }, ctx.session);
        return afterSms(vr, ctx);
      }
      if (ask === "never") return afterSms(vr, ctx); // P70: not asked on the phone (no texts unless signed up another way)
    }
    const g = keypad(vr, url("sms-consent-answer", { n: ctx.query.get("n") ?? undefined, w: ctx.query.get("w") ?? undefined, nc: ctx.query.get("nc") ?? undefined }), { timeout: TC(vr, "timerSmsConsentWait") });
    sp(g, ctx, "consent_transactional");
    return back(vr, "sms-consent-answer", { none: 1 }); // no key: no texts, on with checkout
  },

  async "sms-consent-answer"(ctx, vr) {
    const phone = ctx.session?.data.phone ?? usPhone(ctx.session?.fromNumber ?? ctx.from) ?? undefined;
    if (!phone) return afterSms(vr, ctx);
    const d = ctx.query.get("none") ? "" : ctx.body.Digits ?? "";
    if (d === "*") return stepBefore(vr, ctx, "sms"); // star: one step back, in the order in use (Box 34, or the address when Box 49 comes first)
    if (d === "1") {
      if (!(await recordPhoneOptIn(ctx, phone))) {
        await spConsentStopped(vr, ctx);
        await updateSession(ctx.callSid, { data: { smsConsent: "stopped" } }, ctx.session);
        return afterSms(vr, ctx);
      }
      await updateSession(ctx.callSid, { data: { smsConsent: "yes" } }, ctx.session);
      sp(vr, ctx, "consent_tx_thanks", { number: spokenPhone(phone) });
      return afterSms(vr, ctx);
    }
    // Another key (wrong key): the shared line, then Box 49 again (Nov 27, 2026); no key = no texts
    const n = Number(ctx.query.get("n") || 0);
    if (d) {
      // PH-03: Admin "smsConsentWrongKeys" (0 = no limit, today) and "smsConsentWrongThen". A wrong key never counts
      // as yes to texts (locked: texting law)
      const st = (await getSettings()) as Record<string, unknown>;
      const limit = Number(st.smsConsentWrongKeys ?? 0);
      const w = Number(ctx.query.get("w") || 0) + 1; // wrong keys so far, this one included
      if (Number.isInteger(limit) && limit >= 1 && limit <= 10 && w >= limit) {
        const then = String(st.smsConsentWrongThen ?? "no_texts");
        await track(ctx.callSid, "step", `Order texts question: ${w} wrong keys`, { then }, "sms-consent-answer");
        if (then === "operator") return back(vr, "ring", { k: "4" }); // customer service; the cart stays held
        if (then === "no_choice_once" && !ctx.query.get("nc")) {
          sp(vr, ctx, "no_choice");
          return back(vr, "sms-consent", { n: n + 1, w: w - 1, nc: 1 }); // one more chance, then no texts
        }
        await recordPhoneConsent(ctx, "transactional", "declined", phone);
        await updateSession(ctx.callSid, { data: { smsConsent: "no" } }, ctx.session);
        return afterSms(vr, ctx);
      }
      sp(vr, ctx, "not_valid");
      return back(vr, "sms-consent", { n: n + 1, w, nc: ctx.query.get("nc") ?? undefined });
    }
    // New plan 9A item 6: no key can ask once more (Admin); it never counts as yes (consent must be a key press)
    if (NO_KEY.get(ctx.prompts)?.smsConsentNoKey === "repeat" && n < 1) {
      sp(vr, ctx, "no_choice");
      return back(vr, "sms-consent", { n: n + 1 });
    }
    await recordPhoneConsent(ctx, "transactional", "declined", phone);
    await updateSession(ctx.callSid, { data: { smsConsent: "no" } }, ctx.session);
    return afterSms(vr, ctx);
  },

  async finalize(ctx, vr) {
    const stop = await shabbesStop(ctx, vr, "checkout");
    if (stop) return stop;
    const days = await callOrders(ctx);
    // Idea #15: a test call never places an order: the held items are released and the call goes back to the menu
    if (ctx.session?.data.testCall) {
      for (const d of days) await cancelHold(d.order.id).catch(() => undefined);
      await updateSession(ctx.callSid, { orderId: null, data: { dayOrderIds: [] } }, ctx.session);
      await track(ctx.callSid, "step", `Test call: checkout reached, no order placed (${days.length} held day(s) released)`, { days: days.length }, "finalize");
      sp(vr, ctx, "test_call_no_order", undefined, { draftOk: true });
      return back(vr, "menu");
    }
    const data = ctx.session?.data ?? {};
    if (!days.length) return cartGone(vr, ctx);
    if (!data.name || !data.address) return back(vr, "ask", { f: !data.name ? "name" : "address" });
    if ((await (await import("@/lib/terms-scope")).termsOnFor("phone")) && !data.termsAccepted) return back(vr, "terms"); // WB-49: today off on live until the final Terms are in, or the Owner's switch
    // Audit C2 (Nov 24, 2026): a hold may have run out while the caller answered; every line is checked again, locked.
    // A line someone else booked in the meantime is taken out of the cart and the caller hears the item-taken screen.
    {
      const { recheckHolds } = await import("@/lib/orders");
      const taken = await recheckHolds(days.map((d) => d.order.id));
      if (taken.length) {
        const t = taken[0];
        await track(ctx.callSid, "unavailable", `At checkout: ${taken.length === 1 ? "an item" : `${taken.length} items`} in the cart had been booked by someone else`, { taken });
        return back(vr, "booked", { p: t.productId, d: t.eventDate });
      }
    }
    // No email in the booking (Abraham, Nov 17, 2026): it is asked only for a payment link by email (box 145)
    const caller = ctx.session?.fromNumber ?? ctx.from;
    const settings = await getSettings();
    // Delivery fee by the price map (Abraham, Nov 15, 2026); no price = never guessed
    // Code audit L11 (Nov 24, 2026): the fee is checked for the first delivery day, so a date-based offer is right
    const quote = await callQuote(ctx, data.address, settings, days[0]?.order.eventDate ?? new Date());
    if (!quote.ok && quote.reason === "not_found") {
      // Code audit M10: an address the map could not find is not "outside the area". The approved addr_not_found line,
      // then only the street is asked again (house number, unit and zip are kept), as in the address steps.
      await updateSession(ctx.callSid, { data: { street: undefined, town: undefined, address: undefined, dirArea: undefined, dirPick: undefined } }, ctx.session);
      sp(vr, ctx, "addr_not_found");
      const over = await addressTryFailed(ctx, vr, "address not found on the map");
      if (over) return over;
      return back(vr, "addr-street");
    }
    if (!quote.ok) {
      return outsideArea(ctx, vr); // Batch 2 item 6: approved addr_outside line
    }
    const phone = data.phone || usPhone(ctx.from ?? ctx.session?.fromNumber); // item 15: never a hidden caller ID
    const customerId = await upsertCustomer(db, {
      name: data.name,
      phone,
      email: data.email ?? null,
      address: data.address,
    });
    // Offers need the customer (4th Sunday free counts their Sundays): attach, then the rentals totals again
    for (const o of days) {
      await db.update(orders).set({ customerId }).where(and(eq(orders.id, o.order.id), eq(orders.status, "HOLD")));
      await refreshOrderTotals(o.order.id);
    }
    const fresh = await db.select({ id: orders.id, subtotalCents: orders.subtotalCents, offerNote: orders.offerNote, offerDiscountCents: orders.offerDiscountCents }).from(orders).where(inArray(orders.id, days.map((d) => d.order.id)));
    for (const o of days) {
      const f = fresh.find((x) => x.id === o.order.id);
      if (f) Object.assign(o.order, { subtotalCents: f.subtotalCents, offerNote: f.offerNote, offerDiscountCents: f.offerDiscountCents });
    }
    // Each rental day is its own delivery: its own delivery fee and tax. One charge pays for all of them.
    // The free delivery promo counts by each day's delivery date; a free 4th Sunday has its own delivery (Nov 17, 2026)
    // Custom-amount services staff may have added to a held order (Nov 26, 2026) count in its total and tax
    const { servicesByOrder, sumServices, withServices } = await import("@/lib/order-services");
    const svc = await servicesByOrder(days.map((o) => o.order.id));
    // ONE delivery charge per booking (not per day), on the first day; the other days have none. The price: Abraham's
    // flat delivery (Nov 27, 2026, 10:13-10:30 AM ET, src/lib/delivery-flat.ts), the same as the pay link and New booking
    const { bookingFlatDelivery } = await import("@/lib/delivery-flat");
    const firstDay = days[0].order;
    void bookingFlatDelivery;
    // Payments decisions Y1, Y3, Y4 and Y20 (Owner options, each at today's value to start: then exactly the flat charge
    // on the first day, the rate as today): the same delivery and tax steps as saved orders (order-pricing.ts)
    const { bookingDeliveryCents } = await import("@/lib/order-pricing");
    const { yChoice, withTaxOn } = await import("@/lib/y-options");
    const everyDay = yChoice("deliveryChargeDays", settings as unknown as Record<string, unknown>) === "perDay";
    const rentals = days.reduce((n, o) => n + o.order.subtotalCents, 0);
    const feeFor = (ds: typeof days) => bookingDeliveryCents(ds.flatMap((o) => o.items.map((i) => ({ productId: i.productId, qty: i.qty, day: o.order.id }))), quote, settings, ds[0].order.eventDate, { offerNote: ds[0].order.offerNote ?? null, phone, rentalsCents: everyDay ? ds[0].order.subtotalCents : rentals });
    const bookingFee = everyDay ? 0 : await feeFor(days);
    const dayFees = everyDay ? await Promise.all(days.map((o) => feeFor([o]))) : days.map((_, i) => (i === 0 ? bookingFee : 0));
    // Payments deep check Dec 2 item 12: Admin taxRounding (per day = today, or once per booking, on items + delivery;
    // services keep their own tax)
    const { roundTaxPerBooking, taxRoundingOf } = await import("@/lib/pricing");
    // Books B4: the Owner's untaxed catalog items (blank list = 0, as today)
    const { orderUntaxedCents } = await import("@/lib/orders");
    const untaxedOn = (await import("@/lib/tax-categories")).untaxedActive(settings as unknown as Record<string, unknown>); // Books B4, WF-34 tax categories
    const untaxed = untaxedOn ? await Promise.all(days.map((o) => orderUntaxedCents(db, o.order.id, o.order.subtotalCents))) : days.map(() => 0);
    const base0 = days.map((o, i) => totalsWithFee(o.order.subtotalCents, quote.zone, dayFees[i], withTaxOn(settings, o.order.eventDate), data.address /* B-09: the county rate when that switch is on */, untaxed[i]));
    const base = taxRoundingOf(settings as Record<string, unknown>) === "perBooking" && !untaxed.some((u) => u > 0) ? roundTaxPerBooking(base0, settings as unknown as Record<string, unknown>) : base0;
    const perDay = days.map((o, i) => ({ o, t: withServices(base[i], sumServices(svc.get(o.order.id) ?? [])) }));
    const primary = days[0].order;
    const keepUntil = data.closingLine?.until ? new Date(data.closingLine.until) : null;
    // Deep check Nov 30 06:00 A2 (board items 24, 28.2, Abraham Nov 29, 10:29 / 10:45 PM: the Mutze Shabbos delivery
    // time "every place"): a Saturday-night day booked on the phone keeps the delivery time the caller heard. The label
    // comes from the one place New booking takes it (staffMutze's deliveryLabel, written "Shabbos", Abraham Nov 30,
    // 12:42 AM), so the order page and delivery list show the same words for both; the phone already offered this
    // Saturday (phoneMutzeSaturday), so the staff switch for regular weeks does not apply here
    const { phoneMutzeSaturday } = await import("@/lib/mutze-price");
    const { staffMutze } = await import("@/lib/staff-mutze");
    const mutzeTime = (date: string) => {
      if (!phoneMutzeSaturday(date, settings as never, (iso) => dayInfo(iso, settings).closed)) return null;
      const m = staffMutze(date, { ...(settings as object), staffMutzeEveryWeek: true } as never);
      return m.ok ? m.deliveryLabel : null;
    };
    for (const { o, t } of perDay) {
      const mt = mutzeTime(o.order.eventDate);
      await db
        .update(orders)
        .set({
          customerId,
          ...(mt ? { deliveryTime: mt } : {}),
          deliveryAddress: data.address,
          unitNotVerified: Boolean(data.unitUnverified), // Nov 25, 2026: staff confirm the unit before delivery
          ...(data.directions ? { notes: sql`COALESCE(${orders.notes}, '') || ${`Delivery directions (from the caller): ${data.directions}. `}` } : {}),
          status: "PENDING_PAYMENT",
          // the closing line's key 1 and the call-back line: the order stays reserved at least to its end time
          holdExpiresAt: keepUntil && keepUntil > minutesFromNow(await linkHoldMinutes("phone")) ? keepUntil : minutesFromNow(await linkHoldMinutes("phone")),
          deliveryZone: t!.zone,
          deliveryFeeCents: t!.deliveryFeeCents,
          taxPercent: t!.taxPercent,
          taxCents: t!.taxCents,
          totalCents: t!.totalCents,
          servicesCents: t!.servicesCents,
          servicesTaxCents: t!.servicesTaxCents,
          paymentGroupId: days.length > 1 ? primary.id : null,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, o.order.id), eq(orders.status, "HOLD")));
    }
    // New plan CR-12 (switch pricingOrderSpec71, Off = nothing): the document's pricing order; never stops a checkout
    {
      const { applyPricingOrderSpec71 } = await import("@/lib/price-pipeline");
      for (const { o } of perDay) await applyPricingOrderSpec71(db, o.order.id).catch((e) => console.error("pricingOrderSpec71", e));
    }
    await updateSession(ctx.callSid, { outcome: "checked_out" }, ctx.session);
    // Address check with two backups (Abraham, Nov 27, 2026): a house no map service could place is priced by its town
    // and marked "Address not confirmed yet"; it is checked again automatically
    {
      const { noteAddressCheck } = await import("@/lib/address-checks");
      for (const { o } of perDay) await noteAddressCheck(o.order.id);
    }
    // A number two directory entries share (Abraham, Nov 22, 2026): alert him right away
    const sharedOn = [ctx.from, data.dirPhone ?? null, phone].find(Boolean);
    const shared = (await isSharedNumber(ctx.from)) ? ctx.from : data.dirPhone && (await isSharedNumber(data.dirPhone)) ? data.dirPhone : sharedOn;
    await alertSharedPhoneOrder({ phone: shared ?? null, name: data.name ?? null, address: data.address ?? null, orderIds: days.map((x) => x.order.id), source: "phone", chosen: data.dirPick ?? null }).catch((e) => console.error("shared number alert", e));
    await track(ctx.callSid, "booking_finished", `Booking finished: order #${orderNumber(primary.id)}${days.length > 1 ? ` (${days.length} days)` : ""}`, { orderIds: days.map((x) => x.order.id), days: days.map((x) => x.order.eventDate) });
    const sum = (k: "subtotalCents" | "deliveryFeeCents" | "taxCents" | "totalCents") => perDay.reduce((n, x) => n + x.t![k], 0);
    const totals = { subtotalCents: sum("subtotalCents"), deliveryFeeCents: sum("deliveryFeeCents"), taxCents: sum("taxCents"), totalCents: sum("totalCents") };

    // Box 56 (Abraham, Nov 24, 2026, 21:02): the order number (one digit at a time), the total, and the breakdown by
    // rental type; no name. The hold line comes right before the secure payment line (below).
    await box56(vr, ctx, primary.id, days, perDay.map((x) => x.t!.subtotalCents), totals, days.flatMap((o) => svc.get(o.order.id) ?? []));
    // Box 156 (Abraham, Nov 19, 2026): the customer is always told when the Owner's discount was used
    // PA-07: the Owner's choice of when box 156 is said (always = today; percent discounts only; Admin only)
    const disc = (await import("@/lib/pa-options")).phoneDiscountAllowed(customerDiscountLine(perDay.map(({ o, t }) => ({ address: data.address, note: o.order.offerNote, discountCents: o.order.offerDiscountCents ?? 0, zone: t!.zone, feeCents: t!.deliveryFeeCents, subtotalCents: t!.subtotalCents, extraCents: (t!.servicesCents ?? 0) + (t!.servicesTaxCents ?? 0) })), settings), settings as unknown as Record<string, unknown>);
    // the Owner can turn box 156 off (Discounts page; on, as before, unless changed)
    if (disc && (settings as { phoneSaysDiscount?: unknown }).phoneSaysDiscount !== false) sp(vr, ctx, "box156", { amount: spokenMoney(disc.beforeCents), discount: disc.spoken, newtotal: spokenMoney(totals.totalCents) });
    // Pricing audit PA-10: which discount was used, two draft lines (pending: never played on the live phone until
    // Abraham approves them). The Owner's choice starts at "nothing" (today)
    {
      const { paChoice, whichDiscountLines } = await import("@/lib/pa-options");
      const mode = paChoice("phoneSaysWhichDiscount", settings as unknown as Record<string, unknown>);
      if (mode !== "nothing") {
        const firstOff = perDay.find(({ o }) => (o.order.offerDiscountCents ?? 0) > 0)?.o.order;
        const leftOut = firstOff ? (await db.execute(sql`SELECT 1 FROM app_settings WHERE key = ${`one_discount:order:${firstOff.id}`} LIMIT 1`)).rows.length > 0 : false;
        const w = whichDiscountLines(mode, firstOff?.offerNote, leftOut);
        if (w.used) spPreviewDraft(vr, ctx, "which_discount_used", { name: w.used });
        if (w.leftOut) spPreviewDraft(vr, ctx, "which_discount_left_out");
      }
    }
    await updateSession(ctx.callSid, { data: { placedOrderId: primary.id } }, ctx.session);
    // Pay by card through Sola PhonePay (Abraham, Nov 14, 2026), the main phone payment. Off until he switches it on in
    // Admin, and then only on his own test calls until he opens it to everyone and approves its lines.
    // Card payment plan (Abraham, Nov 15, 2026): straight to the card, no payment link in this flow. The Owner picks
    // Sola PhonePay (the default) or Stripe in Admin; callers not offered a card get the payment link, as before.
    const route = await cardPayRoute(ctx, caller);
    if (route === "pay-keypad") return back(vr, "pay-keypad", { o: primary.id });
    // Abraham, Nov 24, 2026: box 140 first (5 seconds), then the hold line and the payment line (phonepay-go)
    if (route === "phonepay-go") return back(vr, "phonepay-go", { o: primary.id, n: 1 });
    // Card on the phone not offered to this caller: the payment link, by text or email (box 141)
    await cardCutoffLine(ctx, vr);
    // New plan F6 (WF p.1, RS p.3): Admin "phonePayLinkMode" "send" (today) = the payment link; "staff_confirm" = the
    // order stays held and staff are alerted to call back before any link (only once its draft line is approved)
    const plm = String(((await getSettings()) as Record<string, unknown>).phonePayLinkMode ?? "send");
    if (staffCallBackFirst(plm, !promptWaiting(ctx.prompts, "paylink_staff_call") || DRAFT_TTS.has(ctx.prompts), ctx.session?.fromNumber ?? ctx.from)) return back(vr, "paylink-staff", { o: primary.id });
    return back(vr, "paylink", { o: primary.id });
  },

  /** New plan F6: staff confirm before a payment link. The order stays held (its usual hold time); staff are alerted. */
  async "paylink-staff"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (o && !ctx.session?.data.staffConfirmAlerted) {
      await updateSession(ctx.callSid, { data: { staffConfirmAlerted: true } }, ctx.session);
      const from = usPhone(ctx.session?.fromNumber ?? ctx.from);
      const { alertOwner } = await import("@/lib/ops-alerts");
      await alertOwner(`Phone order #${orderNumber(o)}: call back to confirm`, `A caller finished a phone order and is waiting for a call back before a payment link is sent (Admin setting: staff confirm first). Order #${orderNumber(o)}, caller ${from ? formatPhone(from) : "with a hidden number"}. The order stays held for its usual hold time.`, { type: "order", id: String(o) }).catch((e) => console.error("[paylink staff alert]", (e as Error).message));
      await track(ctx.callSid, "step", `Order #${orderNumber(o)} waits for staff to call back (no payment link sent)`, { orderId: o });
    }
    sp(vr, ctx, "paylink_staff_call");
    return back(vr, "goodbye");
  },

  /** Box 141: "To receive the payment link by text, press 1. To receive by email, press 2." */
  paylink(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o) return back(vr, "goodbye");
    const g = keypad(vr, url("paylink-choice", { o }));
    sp(g, ctx, "pay_link_how");
    return repeatMenu(vr, ctx, "paylink", { o });
  },

  /** Item 56: after the payment link email failed: 1 = pay now on the call (PhonePay); any other key or none: on. */
  async "email-failed-pay"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (ctx.body.Digits === "1" && o && emailFailPayNowOn(ctx)) {
      // back from On Hold to Payment pending (the card steps take only orders waiting for payment), then the usual
      // PhonePay steps (their own hold renewal and checks)
      await resumeFromEmailHold(o, ctx.callSid);
      await track(ctx.callSid, "step", `Payment link email failed: the caller chose to pay now by card (order #${orderNumber(o)})`, { orderId: o });
      return back(vr, "phonepay-go", { o, n: 1 });
    }
    return back(vr, "promo-consent");
  },

  async "paylink-choice"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o) return back(vr, "goodbye");
    const stop = await shabbesStop(ctx, vr, "payment link");
    if (stop) return stop;
    const d = ctx.body.Digits;
    if (d === "1") return back(vr, "tx-which", { p: "pay", o }); // texting approved (Nov 15, 2026)
    if (d === "2") return back(vr, "catalog-email", { p: "pay", o });
    // Abraham (Nov 27, 2026, 12:47 AM): star goes back to the card payment offer (box 140: "If you would like to pay
    // by credit or debit card, please stay on the line. To receive a payment link instead, press 0."); the order stays
    // Deep check 06:00 M6: only when a card payment on the phone is offered to this caller (the same rule as checkout);
    // with phone cards off, Stripe chosen or Owner-test only, star never dials Sola
    // Y30 (Dec 3, 2026): the Owner's option, Off by default: star goes to the main menu instead (no new words)
    if (d === "*" && (await import("@/lib/pay-alternatives")).starToMainMenu((await getSettings()) as Record<string, unknown>)) {
      await track(ctx.callSid, "step", `Payment link menu: star, to the main menu (order #${orderNumber(o)} stays held until its hold ends)`).catch(() => undefined);
      return back(vr, "menu");
    }
    const route = d === "*" ? await cardPayRoute(ctx, ctx.session?.fromNumber ?? ctx.from) : null;
    if (route === "pay-keypad") return back(vr, "pay-keypad", { o });
    if (route === "phonepay-go") {
      const g = keypad(vr, url("phonepay-option", { o }), { numDigits: 1, timeout: T(vr, "timerPhonePayOption") });
      sp(g, ctx, "pay_card_line");
      // New plan 9A item 6 (Main's check, Dec 2, 2026): silence follows the Owner's choice (the card today, or the link)
      if (NO_KEY.get(ctx.prompts)?.cardOptionNoKey === "link") return back(vr, "paylink", { o });
      return back(vr, "phonepay-go", { o, c: 1 }); // no key: straight on to the payment line, as in box 140
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "paylink", { o });
  },

  /** Texts need the caller's OK for order texts first (the approved consent line); no means the email steps. */
  "pay-consent"(ctx, vr) {
    const o = ctx.query.get("o") ?? undefined;
    const g = keypad(vr, url("pay-consent-answer", { o, n: ctx.query.get("n") ?? undefined }), { timeout: TC(vr, "timerPayConsentWait") });
    if (Number(ctx.query.get("n") || 0) > 0) sp(g, ctx, "no_choice"); // Nov 22, 2026: the system-wide no-choice line
    sp(g, ctx, "consent_transactional");
    return back(vr, "pay-consent-answer", { o, n: ctx.query.get("n") ?? undefined });
  },

  async "pay-consent-answer"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const to = ctx.session?.data.txPhone;
    if (!o || !to) return back(vr, "paylink", { o: o || undefined });
    const n = Number(ctx.query.get("n") || 0);
    // Hotline Deep Check A (star list, Dec 2026): star is one step back, the "this number or another" step; it counted as
    // an unclear answer and, the second time, was recorded as declining order texts
    if (ctx.body.Digits === "*") return back(vr, "tx-which", { p: "pay", o });
    const answer = parseConsentAnswer({ digits: ctx.body.Digits, speech: ctx.body.SpeechResult, confidence: ctx.body.Confidence });
    if (answer === "unclear" && n < 1) {
      if (ctx.body.Digits) sp(vr, ctx, "not_valid");
      return back(vr, "pay-consent", { o, n: n + 1 });
    }
    if (answer === "yes" && !(await recordPhoneOptIn(ctx, to))) {
      await spConsentStopped(vr, ctx); // HU3: STOP on another record with this number: the email steps, as for no texts
      await updateSession(ctx.callSid, { data: { smsConsent: "stopped" } }, ctx.session);
      return back(vr, "catalog-email", { p: "pay", o });
    }
    if (answer !== "yes") await recordPhoneConsent(ctx, "transactional", "declined", to);
    await updateSession(ctx.callSid, { data: { smsConsent: answer === "yes" ? "yes" : "no" } }, ctx.session);
    if (answer !== "yes") return back(vr, "catalog-email", { p: "pay", o });
    return payTextTo(ctx, vr, o, to, true);
  },

  /* ---- Sola PhonePay (Abraham, Nov 14, 2026) ---- */

  /** "Press 1 to pay now by card. Press 2 to get a secure payment link instead." Nothing pressed = the link. */
  "pay-choice"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o) return back(vr, "goodbye");
    const g = keypad(vr, url("pay-choice-answer", { o }), { numDigits: 1, timeout: TC(vr, "timerPayChoiceWait") });
    sp(g, ctx, "phonepay_choice", undefined, { draftOk: true });
    return back(vr, "pay-choice-answer", { o, none: 1 });
  },

  async "pay-choice-answer"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o) return back(vr, "goodbye");
    if (ctx.body.Digits === "1" && !ctx.query.get("none")) return back(vr, "phonepay-go", { o });
    if (ctx.body.Digits && !["1", "2"].includes(ctx.body.Digits)) {
      sp(vr, ctx, "not_valid");
      return back(vr, "pay-choice", { o });
    }
    // New plan 9A item 6: nothing pressed = the payment link (today) or the card, from Admin
    if (!ctx.body.Digits && NO_KEY.get(ctx.prompts)?.payChoiceNoKey === "card") return back(vr, "phonepay-go", { o });
    return back(vr, "pay-done", { o }); // 2 or nothing: the secure payment link
  },

  /**
   * One card try (Abraham, Nov 15, 2026): hand the call to the payment subaccount, which dials Sola PhonePay and sends
   * the PIN, the exact order amount (from the order, never the caller) and 1 by itself. The caller only keys the card.
   * Star brings the caller back here at any time. Card tones never touch the main account.
   */
  async "phonepay-go"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const group = o ? await getPaymentGroup(o) : null;
    if (await paidOnPhone(ctx, group)) return back(vr, "promo-consent");
    const stop = await shabbesStop(ctx, vr, "payment");
    if (stop) return stop;
    // Hark's 2nd check, A2: the hold ran out during payment (nothing due, nothing paid): no new try, the unpaid goodbye
    if (!group || group.due <= 0) return back(vr, "goodbye");
    // Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): no new card try in the last minutes before the Shabbos / Yom Tov cut-off:
    // the order stays held and the caller gets the payment link (it pauses over Shabbos and reopens after it)
    if (await (await import("@/lib/payments-closed")).cardPayStopsSoon()) {
      await track(ctx.callSid, "step", `Card payment not started: too close to the Shabbos or Yom Tov cut-off; payment link instead (order #${orderNumber(o)})`);
      await cardCutoffLine(ctx, vr);
      return back(vr, "paylink", { o });
    }
    // Any Sola call from an earlier try is hung up first
    const earlier = await db.select().from(schema.phonepayAttempts).where(and(eq(schema.phonepayAttempts.callSid, ctx.callSid), eq(schema.phonepayAttempts.orderId, o)));
    // Box 140 (Abraham, Nov 17, 2026): card on the call is the default; 0 = a payment link (text or email) instead
    if (!earlier.length && ctx.query.get("c") !== "1") {
      // B-20 phone: the approved deposit line first (heard in full, before the keys), only while the phone takes the
      // deposit; otherwise nothing new is said
      await depositLine(ctx, vr, group);
      const g = keypad(vr, url("phonepay-option", { o }), { numDigits: 1, timeout: T(vr, "timerPhonePayOption") });
      sp(g, ctx, "pay_card_line");
      // New plan 9A item 6 (Main's check, Dec 2, 2026): silence follows the Owner's choice (the card today, or the link);
      // the Gather falls through on silence, so the choice is made here as well as in phonepay-option
      if (NO_KEY.get(ctx.prompts)?.cardOptionNoKey === "link") return back(vr, "paylink", { o });
      return back(vr, "phonepay-go", { o, c: 1 }); // no key: straight on to the payment line
    }
    // Earlier Sola calls end on the main account (Nov 23, 2026: the subaccount gave Twilio error 21220)
    for (const a of earlier) if (a.payLegSid?.startsWith("CA")) await endMainPayLeg(a.payLegSid);
    // Abraham, Dec 1, 2026, 12:17 PM ET (card does not go through = back to the payment line): a try that never reached
    // Sola (no answer, SIP failure, the queue left) does not count as a try; only tries that reached Sola count
    const notConnected = earlier.filter((e) => e.result === NOT_CONNECTED).length;
    const n = earlier.length - notConnected + 1;
    const limits = phonePayLimits(await getSettings());
    // Never a loop when Sola cannot be reached at all: after as many tries that never connected as tries per call, the
    // approved "card payment not confirmed" line (Sola did not pick up), with the payment link on key 1
    if (notConnected >= limits.triesPerCall) {
      await track(ctx.callSid, "step", `Card payment: the payment line could not be reached ${notConnected} times; card payment not confirmed line`);
      return back(vr, "pay-unconfirmed", { o, nr: 1 });
    }
    // Before a new try (Dec 1, 2026): an earlier try of this call that could not be confirmed is looked up in Sola again
    // first; a charge found counts (paid), so the caller is never charged twice
    const prev = [...earlier].filter((e) => e.result !== NOT_CONNECTED).sort((x, y) => y.id - x.id)[0];
    if (prev) {
      // only the previous try (one check, under 10 seconds: Twilio waits 15); earlier unclear tries are looked at by the
      // new try's own check and voided after a paid try, as before
      const { recheckUnconfirmedPhoneTries } = await import("@/lib/sola-phonepay");
      if (await recheckUnconfirmedPhoneTries(group.orders.map((d) => d.order.id), { onlyTryIds: [prev.id] }).catch(() => false)) {
        await track(ctx.callSid, "step", "Card payment: an earlier try was found approved in Sola before the next try; paid");
        return back(vr, "pay-approved", { o });
      }
    }
    if (n > limits.triesPerCall) {
      await track(ctx.callSid, "step", `Card payment try ${n}: not started (limit of ${limits.triesPerCall} tries per call)`);
      return back(vr, "phonepay-done", { o, a: 0 });
    }
    // A blocked number gets the payment link instead (Abraham, Nov 17-18, 2026). A new call's first card try checks the
    // limit of calls with card tries per caller number in 24 hours (the line for a blocked number is not approved yet)
    if (await isPhonePayBlocked(callerPhoneOf(ctx))) {
      await track(ctx.callSid, "step", `Card payment try ${n}: not started (this number is blocked for card payments; payment link instead)`);
      return back(vr, "paylink", { o });
    }
    if (!earlier.length && (await blockIfTooManyCalls(callerPhoneOf(ctx), ctx.callSid, limits.callsPerDay, `order #${orderNumber(o)}`))) {
      await track(ctx.callSid, "step", "Card payment by phone blocked for this number (too many calls with card tries in 24 hours)");
      return back(vr, "paylink", { o });
    }
    // The rentals stay held for the whole payment
    const waiting = group.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id);
    // Hark's 2nd check, A3: a hold that ran out is renewed only when its items are still free; otherwise no card try
    if ((await renewPaymentHold(waiting, await linkHoldMinutes("phone"))).length) {
      await track(ctx.callSid, "step", "Card payment stopped: the hold had run out and an item was booked by someone else meanwhile").catch(() => undefined);
      return back(vr, "goodbye");
    }
    // Never record card tones: pause a running call recording first (resumed when the caller comes back)
    if (ctx.session?.data.recording) {
      try {
        await pauseRecording(ctx.callSid);
      } catch {
        // Hotline A item 12: the pause failed, so no card entry (card tones are never recorded); the payment link menu
        // instead, as the keypad path does (it ended the call)
        await track(ctx.callSid, "step", "Card payment not started: the call recording could not be paused; payment link instead").catch(() => undefined);
        return back(vr, "paylink", { o });
      }
    }
    // B-20 phone: the deposit still missing while the phone deposit is live (Admin switch, deposits on, line approved);
    // otherwise the whole amount due, as today. From the order on the server, never from the caller
    const charge = await phoneCharge(ctx, group);
    const attempt = await startAttempt(o, ctx.callSid, charge);
    await db.update(schema.phonepayAttempts).set({ tryNumber: n, callerPhone: callerPhoneOf(ctx) }).where(eq(schema.phonepayAttempts.id, attempt.id));
    await track(ctx.callSid, "step", `Card payment try ${n} of ${limits.triesPerCall} started for order #${orderNumber(o)}`, { attempt: attempt.id });
    // Watch Sola every second while the call to Sola is up (no time limit, Abraham, Nov 18, 2026)
    await startPayWatch(attempt.id);
    // Box 140 already told the caller they are being connected; later tries keep the "please hold" line
    // Straight from the hotline to Sola PhonePay (Abraham, Nov 17, 2026): PIN, the order amount (from the order, never
    // the caller) and 1, sent once PhonePay answers. Star brings the caller back at any time.
    const s = await getSettings();
    const digits = buildSendDigits(s.solaPhonePayDigits, { pin: process.env.SOLA_PHONEPAY_PIN ?? "", amountCents: charge, orderNumber: orderNumber(o) });
    // Music while connecting (Abraham, Nov 17, 2026): when songs are chosen for the payment line, the caller waits with
    // them while a separate call enters the merchant code and amount, then joins the caller to Sola.
    // Connect timing (Abraham, Nov 25, 2026): the call to Sola starts BEFORE the hold line; the caller is put in the pay
    // queue right away and hears the hold line there first (music route), then music until Sola joins (never cutting
    // the line). A retry keeps its 3-second wait before calling Sola again (Nov 23, 2026), overlapped with the line.
    let musicPath = (await placeTracks("pay")).length > 0;
    // Payments open question PA-05 (Dec 2, 2026): the music path shows our hotline number to Sola, so two tries of the
    // same amount cannot be told apart; Admin can send such a try the direct way (the caller's own number). Default: today.
    const sameAmountRoute = (s as unknown as Record<string, unknown>).phonePaySameAmountRoute;
    if (musicPath && (await sameAmountGoesDirect(sameAmountRoute, { callSid: ctx.callSid, attemptId: attempt.id, amountCents: charge, earlierAmounts: earlier.map((e) => e.amountCents) }))) {
      musicPath = false;
      await track(ctx.callSid, "step", `Card payment try ${n}: the direct way, because a try of the same amount is open (Admin setting)`, { attempt: attempt.id });
    }
    const enqueue = () => {
      vr.enqueue({ waitUrl: url("music", { place: "pay", a: attempt.id }), waitUrlMethod: "POST", action: url("phonepay-done", { o, a: attempt.id }), method: "POST" }, payQueueName(ctx.callSid));
      return vr;
    };
    const legInput = { callerSid: ctx.callSid, number: s.solaPhonePayNumber, attemptId: attempt.id, baseUrl: config.baseUrl() };
    if (musicPath && !earlier.length && (await startPayLegWithMusic({ ...legInput, waitMs: 0 }))) {
      await track(ctx.callSid, "step", `Card payment try ${n}: call to Sola started before the hold line`, { attempt: attempt.id });
      return enqueue();
    }
    if (musicPath && earlier.length && (await payLegPossible())) {
      const callerSid = ctx.callSid;
      const done = url("phonepay-done", { o, a: attempt.id, nr: 1 });
      runLater(async () => {
        const ok = await startPayLegWithMusic({ ...legInput, waitMs: process.env.VITEST ? 0 : payRetryWaitMs(s) });
        if (ok) return;
        // Sola could not be called: the waiting caller goes on (the backup number), never left in the queue
        const { getTwilio } = await import("@/lib/twilio-client");
        await getTwilio()?.calls(callerSid).update({ url: done, method: "POST" }).catch(() => null);
      });
      await track(ctx.callSid, "step", `Card payment try ${n}: call to Sola starts after the 3-second wait, during the hold line`, { attempt: attempt.id });
      return enqueue();
    }
    // The direct way (no songs for the payment line): the hold line (item 17: on or off, which recording), then the dial
    const holdLine = payHoldLine(s);
    if (holdLine) sp(vr, ctx, holdLine, undefined, { draftOk: holdLine === "pay_hold_secure" });
    // Sola hang-up helper (option a, once the Owner turns it on after the real test call): Sola's voice is what we send
    // to the caller on this call
    const listenD = listenOn(s as never, "direct"); // P1 item 4: the steps the helper listens on (Admin)
    if (listenD) await startSolaListen(vr, attempt.id, "outbound", s as never);
    await track(ctx.callSid, "step", `Card payment try ${n}: dialing the Sola line (no music: no songs set for the payment line)`, { attempt: attempt.id });
    phonePayDirectDial(vr, { number: s.solaPhonePayNumber, digits, action: url("phonepay-done", { o, a: attempt.id, ...(listenD ? { ls: 1 } : {}) }), hangupOnStar: true, digitsUrl: s.phonePayPinOneTimeUrl ? url("pay-digits", oneTimeDigitsParams(attempt.id, "dial")) : null });
    return vr;
  },

  /** The separate call to Sola (with music): enter the merchant code and amount, then join the waiting caller. */
  async "pay-leg"(ctx, vr) {
    const a = Number(ctx.query.get("a"));
    const [attempt] = a ? await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1) : [];
    if (!attempt?.orderId) {
      vr.hangup();
      return vr;
    }
    const s = await getSettings();
    const digits = buildSendDigits(s.solaPhonePayDigits, { pin: process.env.SOLA_PHONEPAY_PIN ?? "", amountCents: attempt.amountCents, orderNumber: orderNumber(attempt.orderId) });
    // Sola hang-up helper (option a): on this call Sola is who answered, so Sola's voice is the incoming audio
    if (listenOn(s as never, "music")) await startSolaListen(vr, a, "inbound", s as never);
    // Payments deep check item 18: with the one-time URL on, the key tones are fetched once from a signed URL
    if (s.phonePayPinOneTimeUrl) {
      vr.redirect({ method: "POST" }, url("pay-digits", oneTimeDigitsParams(attempt.id, "leg")));
      return vr;
    }
    vr.play({ digits }); // the key tones go to Sola only; the caller is still on hold with the music
    return back(vr, "pay-leg-wait", { a: attempt.id });
  },

  /** Payments deep check item 18: the key tones for Sola, once (a second fetch, a bad or late link: hang up). */
  async "pay-digits"(ctx, vr) {
    const v = verifyOneTimeDigits(ctx.query);
    if (!v || !(await claimOneTimeDigits(v).catch(() => false))) {
      vr.hangup();
      return vr;
    }
    const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, v.attemptId)).limit(1);
    if (!attempt || (v.kind !== "custom" && !attempt.orderId)) {
      vr.hangup();
      return vr;
    }
    const s = await getSettings();
    const pin = process.env.SOLA_PHONEPAY_PIN ?? "";
    const digits =
      v.kind === "custom"
        ? buildSendDigits(s.solaPhonePayCustomDigits, { pin, amountCents: 0, orderNumber: attempt.orderId ? orderNumber(attempt.orderId) : "" })
        : buildSendDigits(s.solaPhonePayDigits, { pin, amountCents: attempt.amountCents, orderNumber: orderNumber(attempt.orderId ?? 0) });
    vr.play({ digits });
    if (v.kind === "leg") return back(vr, "pay-leg-wait", { a: attempt.id });
    return vr; // on the answered Sola call (Number url): the call joins the caller when this ends
  },

  /** The call to Sola is ready: join the waiting caller once the hold line has finished (checked every second). */
  async "pay-leg-wait"(ctx, vr) {
    const a = Number(ctx.query.get("a"));
    const n = Number(ctx.query.get("n") || 0);
    const [attempt] = a ? await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1) : [];
    if (!attempt) {
      vr.hangup();
      return vr;
    }
    // Still in the hold line (an older try with no line in the queue joins right away; at most 60 seconds of waiting,
    // the Sola PhonePay page, new plan 9B item 17)
    const max = payHoldMaxWait(await getSettings());
    if (attempt.holdStartedAt && !attempt.holdDoneAt && n < max) {
      // Deep check Dec 2 item 12: in "push" mode the hold line's end moves this call on by itself (pushPayLegJoin), so
      // it checks only every 5 seconds in case that is lost; "poll" (today) checks every second. n counts seconds
      const push = (await getSettings()).payLegJoinMode === "push";
      // The call to Sola has finished its key tones and waits: only now may the hold line's end move it on
      if (push && n === 0) await track(attempt.callSid, "step", PAY_LEG_WAITING, { attempt: a });
      const step = push ? Math.min(PUSH_CHECK_SECONDS, max - n) : 1;
      vr.pause({ length: step });
      return back(vr, "pay-leg-wait", { a, n: n + step });
    }
    const dial = vr.dial({ record: "do-not-record", timeLimit: (await import("@/lib/payment-timing")).paymentTiming("payDialTimeLimitSeconds") });
    // The queue's url runs for the waiting caller right as the two calls join: that marks the try as joined
    dial.queue({ url: url("pay-leg-joined", { a: attempt.id }), method: "POST" }, payQueueName(attempt.callSid));
    return vr;
  },

  /** The call to Sola just joined the waiting caller (nothing is played). */
  async "pay-leg-joined"(ctx, vr) {
    const a = Number(ctx.query.get("a"));
    if (!a) return vr;
    const now = new Date();
    const [attempt] = await db.update(schema.phonepayAttempts).set({ bridgedAt: now }).where(eq(schema.phonepayAttempts.id, a)).returning();
    // Abraham, Nov 25, 2026: how long the caller heard music after the hold line (target: 5 seconds at most)
    if (attempt?.holdDoneAt) {
      const secs = Math.max(0, Math.round((now.getTime() - attempt.holdDoneAt.getTime()) / 1000));
      await track(attempt.callSid, "step", `Payment line joined: ${secs} seconds of music after the hold line (try ${attempt.tryNumber ?? "?"})`, { attempt: a, musicSeconds: secs });
    }
    return vr;
  },

  /**
   * The call to Sola ended (Abraham, Nov 23, 2026). If it never joined the waiting caller, the caller is moved right
   * away: one redial after a short wait, then the backup number (Sola never answered) or the try-again menu. Main
   * Twilio account only.
   */
  async "pay-leg-status"(ctx, vr) {
    const a = Number(ctx.query.get("a"));
    const status = ctx.body.CallStatus ?? "";
    const [attempt] = a ? await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1) : [];
    if (!attempt?.orderId || attempt.bridgedAt || attempt.endedAt || attempt.result) return vr;
    const redialed = ctx.query.get("r") === "1";
    const moveCaller = async (params: Record<string, string | number>) => {
      try {
        const { getTwilio } = await import("@/lib/twilio-client");
        await getTwilio()?.calls(attempt.callSid).update({ url: url("phonepay-done", params), method: "POST" });
      } catch {
        /* the caller already left */
      }
    };
    await track(attempt.callSid, "step", `Payment line call ended before joining the caller (${status || "no status"}${ctx.body.CallDuration ? `, ${ctx.body.CallDuration} seconds` : ""})${redialed ? " on the redial" : ""}`, { attempt: a });
    // Deep check Nov 30 15:00 C14: the caller hung up in the queue (phonepay-done is still checking Sola): Sola is
    // never called again for a caller who is gone (it would get the PIN, the amount and 1 with nobody there)
    let callerGone = false;
    try {
      const { getTwilio } = await import("@/lib/twilio-client");
      const c = getTwilio();
      const caller = c ? await c.calls(attempt.callSid).fetch() : null;
      callerGone = Boolean(caller && ["completed", "canceled", "failed", "busy", "no-answer"].includes(caller.status));
    } catch {
      /* not known: as before */
    }
    if (callerGone) {
      await track(attempt.callSid, "step", "Payment line: the caller had already hung up, Sola not called again", { attempt: a }).catch(() => undefined);
      return vr;
    }
    if (!redialed) {
      const s = await getSettings();
      const ok = await startPayLegWithMusic({ callerSid: attempt.callSid, number: s.solaPhonePayNumber, attemptId: a, baseUrl: config.baseUrl(), redial: true, waitMs: process.env.VITEST ? 0 : payRetryWaitMs(s) });
      if (ok) {
        await track(attempt.callSid, "step", "Payment line: calling Sola again once", { attempt: a });
        return vr;
      }
    }
    // Sola never answered: the backup number (as before); answered but dropped: the try-again menu
    // Hotline deep check B item 4 (Dec 1, 2026): answered but dropped before joining the caller: no card was typed, so it
    // is handled as "never joined" (looked up in Sola, then back to the payment line without using a try)
    await moveCaller(PHONEPAY_NOT_REACHED.includes(status) ? { o: attempt.orderId, a, nr: 1 } : { o: attempt.orderId, a, nj: 1 });
    return vr;
  },

  /**
   * Box 148 (Abraham, Nov 18, 2026), only after Sola shows the payment approved: "You are all set, {name}! ... Your order
   * number is {number}. ... To send it to a different number, press 1. ..." No key: on with the call.
   */
  /*
   * After a card payment (Abraham, Nov 26, 2026, 09:38 to 09:45 ET; replaces the Box 148 ending): Line 1 "Thank you!
   * Your payment was approved, and your booking is confirmed. Your order number is {number}." (the only place the order
   * number is spoken), Line 2 "We will deliver on {date} and pick up on {pickup}." (pieces 2a and 2b around the system
   * dates), Line 3 the pickup note, Line 4 "To hear it again, press star." with about 3 seconds for a key (star = from
   * Line 1). Then Line 5a or 5b (pay-approved-text), box 35 (receipt by email), Line 8 (promo-consent) and Line 7
   * (goodbye), then the call hangs up. The old Line 6 and goodbye_order no longer play.
   */
  /*
   * After a card payment (Hark for Abraham, Nov 26, 2026, 3:56 PM ET, exact words): 1 "Thank you! Your payment was
   * approved ... Your order number is {number}." 2 "We will deliver on {date} and pick up on {pickup}." 3 "To hear it
   * again, press star." with about 3 seconds for a key (star replays 1 and 2). Then (pay-approved-text) 4 the pickup
   * note, 5 the confirmation and receipt line with no wait, 6 Line 8 (seasonal offers) and 7 the goodbye.
   */
  async "pay-approved"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const group = o ? await getPaymentGroup(o) : null;
    if (!group) return back(vr, "promo-consent");
    if (!(await paidOnPhone(ctx, group))) return back(vr, "goodbye"); // Hark's 2nd check, A2: "approved" only after a real payment (B-20 phone: or confirmed at the deposit)
    // Deep check 09:00 P3: a late payment whose items were taken (Needs attention) is paid but not booked: never "your
    // booking is confirmed"; the Owner was emailed to call the customer (late payment rule, Abraham, Nov 13, 2026)
    if (group.orders.some((x) => x.order.status === "NEEDS_ATTENTION")) return back(vr, "goodbye");
    const number = spokenDigits(orderNumber(o));
    const g = keypad(vr, url("pay-approved-choice", { o }), { numDigits: 1, timeout: T(vr, "timerPaidWait") });
    sp(g, ctx, "phonepay_approved", { number });
    if (codeSwitch("pay_dates", PAY_DATES_LIVE)) {
      // Extra check HT6 (Nov 27, 2026): only the days this payment is for (a day cancelled meanwhile is left out, like the
      // paid text and email, deep check 0600 M17)
      const { payingDays } = await import("@/lib/orders");
      const days = payingDays(group.orders, group.primary).map((x) => x.order); // sorted by date: the first delivery and the last pickup
      sp(g, ctx, "pay_approved_dates", { date: spokenDate(days[0].eventDate), pickup: spokenDate(days.map((x) => x.pickupDate).sort().at(-1)!) });
    }
    sp(g, ctx, "phonepay_approved_star");
    return back(vr, "pay-approved-text", { o }); // no key: on to line 4
  },

  /** Line 3's key: star = lines 1 and 2 again; anything else = the shared line, then on to line 4. */
  async "pay-approved-choice"(ctx, vr) {
    const o = ctx.query.get("o") ?? undefined;
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "pay-approved", { o });
    if (d && d !== "#") sp(vr, ctx, "not_valid");
    return back(vr, "pay-approved-text", { o });
  },

  /**
   * Line 4 (the pickup note), then line 5 with no wait: key 1 works while it plays, otherwise straight on to Line 8.
   * Callers signed up for text updates hear the texted variant (1 = the receipt by email); everyone else hears the
   * text-or-email offer (1 = the sub-menu). This replaces the old separate text line and the old box 35 receipt line.
   */
  async "pay-approved-text"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o || !(await getPaymentGroup(o))) return back(vr, "promo-consent");
    if (codeSwitch("pay_dates", PAY_DATES_LIVE)) sp(vr, ctx, "pay_approved_pickup_note");
    const g = keypad(vr, url("pay-approved-text-choice", { o }), { numDigits: 1, timeout: T(vr, "timerPaidLine5") });
    sp(g, ctx, (await orderTextsAgreed(ctx, o)) ? "pay_texted_receipt" : "pay_confirm_offer");
    return back(vr, "promo-consent"); // no key: straight on
  },

  async "pay-approved-text-choice"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "pay-approved", { o }); // star: back to line 1
    if (d === "1") {
      await updateSession(ctx.callSid, { data: { confBoth: undefined } }, ctx.session);
      // Signed up for text updates: the confirmation was texted; 1 = the receipt by email (the email steps)
      if (await orderTextsAgreed(ctx, o)) return back(vr, "catalog-email", { p: "rcpt", o });
      return back(vr, "pay-confirm-how", { o });
    }
    return back(vr, "promo-consent"); // no wait: any other key or none moves on
  },

  /** Line 5's sub-menu: 1 text (which number, then the read-back), 2 email (the email steps), 3 both (text, then email). */
  async "pay-confirm-how"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const g = keypad(vr, url("pay-confirm-how-choice", { o }), { numDigits: 1, timeout: T(vr, "timerPaidWait") });
    sp(g, ctx, "pay_confirm_how");
    backLine(g, ctx);
    return back(vr, "promo-consent"); // no key: on to Line 8
  },

  async "pay-confirm-how-choice"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const d = ctx.body.Digits;
    if (d === "*") return back(vr, "pay-approved-text", { o });
    if (d === "1" || d === "3") {
      await updateSession(ctx.callSid, { data: { confBoth: d === "3" ? 1 : undefined } }, ctx.session);
      return back(vr, "tx-which", { p: "conf", o });
    }
    if (d === "2") return back(vr, "catalog-email", { p: "rcpt", o });
    if (d) {
      sp(vr, ctx, "not_valid");
      return back(vr, "pay-confirm-how", { o });
    }
    return back(vr, "promo-consent");
  },

  /** Before the first card try: 0 = a payment link (box 141) instead; any other key = the shared line, then box 140 again. */
  async "phonepay-option"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o) return back(vr, "goodbye");
    if (ctx.body.Digits === "0") {
      await track(ctx.callSid, "step", `Asked for a payment link instead of the card (order #${orderNumber(o)})`);
      return back(vr, "paylink", { o });
    }
    if (ctx.body.Digits) {
      sp(vr, ctx, "not_valid");
      return back(vr, "phonepay-go", { o });
    }
    // New plan 9A item 6: no key = the card (today) or the payment link, from Admin
    if (NO_KEY.get(ctx.prompts)?.cardOptionNoKey === "link") return back(vr, "paylink", { o });
    return back(vr, "phonepay-go", { o, c: 1 });
  },

  /** Back on our line (star, or Sola hung up): Sola call hung up for sure, then this try's charge is checked in Sola. */
  async "phonepay-done"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const a = Number(ctx.query.get("a"));
    // The helper stops listening once the caller is back on our line (it never hears our own prompts)
    const listening = ctx.query.get("ls") === "1";
    if (a && listening) vr.stop().stream({ name: `sola-${a}` });
    const group = o ? await getPaymentGroup(o) : null;
    // Hark's backend list 3 (Nov 26, 2026, card security): when PhonePay did not answer, the backup number is dialed
    // for the same card try, so the call recording stays paused (the caller types the card there). It resumes only
    // on the paths that do not dial Sola again.
    const dialsBackup = Boolean(a && (PHONEPAY_NOT_REACHED.includes(ctx.body.DialCallStatus ?? "") || ctx.query.get("nr") === "1") && ctx.query.get("b") !== "1" && group && !group.paid && group.due > 0);
    if (ctx.session?.data.recording && !dialsBackup) await resumeRecording(ctx.callSid).catch(() => null);
    if (!group) return back(vr, "goodbye");
    if (await paidOnPhone(ctx, group)) {
      // Phone pass 4 #1: the order was paid another way (the payment link, Admin) while the caller was on Sola's line.
      // This try's own charge is still looked up first, so it is recorded (as an overpayment: the Owner is emailed to
      // refund it) and never left in Sola with no record
      const [open] = a ? await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1) : [];
      if (open && !open.result && !open.endedAt) {
        if (ctx.body.DialCallSid) await db.update(schema.phonepayAttempts).set({ payLegSid: ctx.body.DialCallSid }).where(eq(schema.phonepayAttempts.id, a));
        await endMainPayLeg(open.payLegSid ?? ctx.body.DialCallSid);
        const r = await checkPhonePayTry(o, a, open.amountCents);
        await track(ctx.callSid, "step", `Card payment try ${open.tryNumber ?? "?"} after the order was already paid: ${r.result}`, { attempt: a });
      }
      return back(vr, "pay-approved", { o });
    }
    // Hark's 2nd check, A2: the hold ran out during payment and nothing was paid: never "approved", no new try
    if (group.due <= 0) {
      // Deep check 09:00 P3: the hold ran out (released) while the caller was on the Sola line. The charge of this try is
      // still looked for: found = a late payment (confirmed when the items are still free, else Needs attention and
      // the Owner told), never a charge left unseen. Only a booking that is now paid hears the approved lines.
      if (a) {
        const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
        if (attempt && !attempt.result && attempt.amountCents > 0) {
          if (ctx.body.DialCallSid) await db.update(schema.phonepayAttempts).set({ payLegSid: ctx.body.DialCallSid }).where(eq(schema.phonepayAttempts.id, a));
          await endMainPayLeg(ctx.body.DialCallSid ?? attempt.payLegSid);
          const r = await checkPhonePayTry(o, a, attempt.amountCents);
          await track(ctx.callSid, "step", `Card payment try ${attempt.tryNumber} after the hold ran out: ${r.result}`, { attempt: a }).catch(() => undefined);
          if (r.result === "paid") return back(vr, "pay-approved", { o }); // it checks paid and booked (not Needs attention)
        }
      }
      await track(ctx.callSid, "step", "Payment step reached after the hold ran out (nothing paid): unpaid goodbye").catch(() => undefined);
      return back(vr, "goodbye");
    }
    let n = await triesSoFar(ctx.callSid, o);
    // PhonePay never answered: the backup number once, on the same card try (no "try" is used up)
    const status = ctx.body.DialCallStatus ?? "";
    if (a && (PHONEPAY_NOT_REACHED.includes(status) || ctx.query.get("nr") === "1") && ctx.query.get("b") !== "1") {
      // Deep check Nov 29 14:58 V25: the try started before the Shabbes / Yom Tov cut-off and the main line never
      // answered (nothing was charged): past the cut-off the backup number is not dialed; the cart is saved as at any step
      if ((await phoneCutoff()).cut.cut) {
        await db.update(schema.phonepayAttempts).set({ endedAt: new Date(), matched: false, note: `Payment line did not answer (${status}); backup not dialed: Shabbes / Yom Tov cut-off` }).where(eq(schema.phonepayAttempts.id, a));
        const stop = await shabbesStop(ctx, vr, "payment backup number");
        if (stop) return stop;
      }
      await track(ctx.callSid, "step", `Payment line did not answer (${status}); trying the backup number`, { attempt: a });
      const s = await getSettings();
      // B-20 phone: the backup number charges this try's own amount (the deposit when the try was started for it)
      const [thisTry] = await db.select({ amountCents: schema.phonepayAttempts.amountCents }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
      const digits = buildSendDigits(s.solaPhonePayDigits, { pin: process.env.SOLA_PHONEPAY_PIN ?? "", amountCents: thisTry?.amountCents && thisTry.amountCents > 0 ? thisTry.amountCents : group.due, orderNumber: orderNumber(o) });
      const listenB = listenOn(s as never, "backup"); // P1 item 4
      if (listenB) await startSolaListen(vr, a, "outbound", s as never); // a new stream for the backup number
      // never dial Sola while the call is being recorded (the recording is paused for card tones)
      if (ctx.session?.data.recording) await pauseRecording(ctx.callSid).catch(() => null);
      phonePayDirectDial(vr, { number: s.solaPhonePayBackup, digits, action: url("phonepay-done", { o, a, b: 1, ...(listenB ? { ls: 1 } : {}) }), hangupOnStar: true, digitsUrl: s.phonePayPinOneTimeUrl ? url("pay-digits", oneTimeDigitsParams(a, "dial")) : null });
      return vr;
    }
    // Phone pass 2 #4: the backup number did not answer either: no card was typed, so nothing is recorded as declined
    // and the caller is not told "did not go through"; they get the payment link menu (box 141), existing lines
    if (a && ctx.query.get("b") === "1" && PHONEPAY_NOT_REACHED.includes(status)) {
      await db.update(schema.phonepayAttempts).set({ endedAt: new Date(), matched: false, result: NOT_CONNECTED, note: `Payment line and backup did not answer (${status})` }).where(eq(schema.phonepayAttempts.id, a));
      // Abraham, Dec 1, 2026, 12:17 PM ET: the card did not go through = back to the payment line, every time. The payment
      // line never answered, so no card was typed and this does not count as a try (the retry line, then Sola again)
      // Q22 (Abraham, Dec 1, 2026, 11:38 PM ET): Sola's payment line is down: with the Stripe backup On, the card is taken
      // on the keypad through Twilio Pay with the Stripe connector (the keypad lines approved Nov 13, 2026); Off, as before
      // and the Owner is emailed
      const viaStripe = await stripeBackupRoute(ctx, o, status);
      if (viaStripe) return back(vr, "pay-keypad", { o });
      await track(ctx.callSid, "step", `Payment line and backup did not answer (${status}): not counted as a try; back to the payment line`, { attempt: a });
      return back(vr, "phonepay-retry", { o, n: await connectedTries(ctx.callSid, o), nc: 1 });
    }
    if (a) {
      if (ctx.body.DialCallSid) await db.update(schema.phonepayAttempts).set({ payLegSid: ctx.body.DialCallSid }).where(eq(schema.phonepayAttempts.id, a));
      const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
      await endMainPayLeg(attempt?.payLegSid);
      // Deep check Nov 30 21:00 E16 (C9 side effect): the caller was let out of the card queue after 5 minutes and the
      // Sola line never joined them, so no card was typed: never "did not go through", no try used, never "declined".
      // The card-payment-not-confirmed step looks in Sola once more first (a join whose notice was lost is still found)
      if ((ctx.query.get("nj") === "1" || (ctx.body.QueueResult && ctx.body.QueueResult !== "bridged")) && attempt && !attempt.bridgedAt && !attempt.result) {
        // Abraham, Dec 1, 2026, 12:17 PM ET: the Sola line never joined the caller (the queue left, full or an error), so no
        // card was typed. Sola is looked at first (a join whose notice was lost is still found); otherwise this does not
        // count as a try and the caller goes back to the payment line
        const r0 = await checkPhonePayTry(o, a, attempt.amountCents);
        if (r0.result === "paid") return back(vr, "pay-approved", { o });
        if (r0.result === "unclear" || r0.result === "check_failed") return back(vr, "pay-unconfirmed", { o, a, n: attempt.tryNumber ?? n });
        await db.update(schema.phonepayAttempts).set({ result: NOT_CONNECTED, endedAt: new Date(), note: `The Sola line never joined the caller (${ctx.body.QueueResult ? `queue: ${ctx.body.QueueResult}` : "Sola call dropped before joining"}); not counted as a try` }).where(eq(schema.phonepayAttempts.id, a));
        await track(ctx.callSid, "step", `Card payment try ${attempt.tryNumber ?? n}: the Sola line never joined (queue: ${ctx.body.QueueResult}); not counted as a try; back to the payment line`, { attempt: a }).catch(() => undefined);
        return back(vr, "phonepay-retry", { o, n: await connectedTries(ctx.callSid, o), nc: 1 });
      }
      // Abraham, Nov 25, 2026, 12:27: no line here; straight to the result (box 148, 58, 147 ...)
      // Wait for Sola (Abraham, Dec 3, 2026, 3:19 PM ET; Admin solaWaitBeforeDeclineOn, Off = today): nothing found yet is
      // not said as not approved; the caller waits with the hold music while Sola is looked at (pay-wait)
      const st0 = (await getSettings()) as unknown as Record<string, unknown>;
      const waitOn = solaWaitOn(st0);
      // Sola word listener (Abraham, Dec 3, 2026, 7:58 PM ET; Admin solaWordsOn, Off = today exactly): what Sola SAID on
      // the call, heard by the helper. Declined: no wait for Sola's record (today's decline flow at once). Approved with
      // the reference number: Sola's record still comes first; when it does not show the charge yet, the try is paid on
      // the heard number (today's approved line) and the safety check matches it later (the Owner emailed if not).
      const W2 = await import("@/lib/sola-words");
      const heard = W2.solaWordsOn(st0) ? await W2.heardFor(a) : null;
      const heardRef = heard?.word === "approved" && attempt?.orderId === o ? heard.ref : null;
      let r: Awaited<ReturnType<typeof checkPhonePayTry>>;
      try {
        r = await checkPhonePayTry(o, a, attempt?.amountCents ?? group.due, (waitOn && heard?.word !== "declined") || heardRef ? { holdDecline: true, extraTxns: await recentPhoneNotices() } : {});
      } catch (e) {
        return approvedButNotSaved(ctx, vr, o, a, e); // P5: Sola approved but our save failed
      }
      if (r.held && heardRef) {
        if (await (await import("@/lib/sola-phonepay")).recordHeardApproval(o, a, heardRef)) {
          await W2.queueHeardCheck(a, st0);
          await track(ctx.callSid, "step", `Card payment try ${attempt?.tryNumber ?? n}: Sola said approved (reference number ${heardRef}); not in Sola's report yet, paid on the heard number (safety check queued)`, { attempt: a });
          return back(vr, "pay-approved", { o });
        }
        // not recorded (the try already has a result): today's way
        if (!waitOn) r = await checkPhonePayTry(o, a, attempt?.amountCents ?? group.due, {});
      }
      if (r.held) {
        await track(ctx.callSid, "step", `Card payment try ${attempt?.tryNumber ?? n}: nothing in Sola yet; waiting with the hold music (Wait for Sola)`, { attempt: a });
        return back(vr, "pay-wait", { o, a, n: attempt?.tryNumber ?? n });
      }
      await track(ctx.callSid, "step", `Card payment try ${attempt?.tryNumber ?? n}: ${r.result === "paid" ? "paid" : r.result === "wrong_amount" ? "wrong amount, voided" : r.result === "check_failed" ? "Sola could not be checked" : r.result === "unclear" ? "could not be confirmed (box 147)" : "no charge"}`, { attempt: a });
      if (r.result === "paid") return back(vr, "pay-approved", { o });
      n = attempt?.tryNumber ?? n;
      // Box 147 (Abraham, Nov 18, 2026): not certain which charge is this caller's: "Sorry, we could not confirm your
      // payment. To try again, press 1."
      // Hark's 2nd phone check, A1: Sola could not be checked = the same box 147 line ("could not confirm"), never the
      // declined line and never an automatic new try (the first charge may have gone through)
      // Abraham y, Nov 29, 2026, 12:01 AM ET: Sola took the card but gave neither approved nor declined (unclear, Sola
      // could not be checked, or the silence check): Sola is looked at once more, with hold music, before anything is said
      if (r.result === "unclear" || r.result === "check_failed" || attempt?.solaSeen === "silence") return back(vr, "pay-unconfirmed", { o, a, n });
    }
    return back(vr, "phonepay-retry", { o, n });
  },

  /** Try again: a menu on our line, never on Sola's. Tries 1 to 4, try 5 (last chance, Owner emailed), try 6 (call ends). */
  async "phonepay-retry"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!(Number.isInteger(o) && o > 0)) return back(vr, "menu"); // phone audit: no order number (a cut-off link)
    const n = Number(ctx.query.get("n") || 1);
    const asked = Number(ctx.query.get("r") || 0);
    const num = orderNumber(o);
    const due = (await getPaymentGroup(o))?.due ?? 0;
    const tellOwner = async (subject: string, text: string) => {
      const to = config.adminEmail();
      if (to) await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("card_failed", to, subject, `${text}\n\n${config.baseUrl()}${orderPath(o)}`).catch(() => null);
    };
    const rs = await getSettings();
    const max = phonePayLimits(rs).triesPerCall;
    // Payments deep check Dec 2 item 14: what happens after the last try, and after no key twice (Admin > Payments).
    // "end" (the default) is today's behavior. A pay link is never offered when a charge may have gone through.
    const afterLast = rs.afterLastTry === "paylink" ? "paylink" : "end";
    const noKeyTwice = rs.cardRetryNoKey === "paylink" || rs.cardRetryNoKey === "operator" ? rs.cardRetryNoKey : "end";
    if (n >= max) {
      // Extra check (09:00 P13): when the last try could not be confirmed (unclear, or Sola could not be checked), a charge
      // may have gone through: the Owner email says so plainly instead of "it did not go through" (Owner email only)
      const maybeCharged = ctx.query.get("u") === "1";
      const toLink = afterLast === "paylink" && !maybeCharged;
      // Deep check Nov 30 11:58 B35: every try clearly declined: the order goes back to the caller's cart, as when a caller
      // hangs up with a cart, so calling back as told ("call us back later to complete your order") offers it again
      // (welcome back) instead of "that item is not available" (the order's own payment hold blocked it)
      const backToCart = !maybeCharged && !toLink && (await declinedBackToCart(ctx, o));
      // item 61: the plain "every try failed" email can be turned off in Admin; "could not be confirmed" always goes
      if (!asked && (maybeCharged || (await failEmailOnNow("allTriesFailed"))))
        await tellOwner(
          `Hup Up Attractions: phone card payment ${maybeCharged ? "could not be confirmed" : "failed"} ${max} times, order #${num}`,
          maybeCharged
            ? `The caller tried to pay order #${num} ($${(due / 100).toFixed(2)}) by card ${max} times on the phone. The last try could not be confirmed in Sola, so a charge may have gone through. Please check Sola for this amount before calling the customer back. The call ended and the caller was asked to call back. The order is still Payment pending.`
            : `The caller tried to pay order #${num} ($${(due / 100).toFixed(2)}) by card ${max} times on the phone and it did not go through. ${toLink ? "The caller was offered the payment link (Admin > Payments: after the last card try). The order is still Payment pending." : `The call ended and the caller was asked to call back. ${backToCart ? "The items went back to the caller's cart: calling back from the same number offers them again." : "The order is still Payment pending."}`}`,
        );
      if (toLink) {
        await track(ctx.callSid, "step", `Card try ${n} of ${max} did not go through: the payment link menu (after the last try: paylink)`).catch(() => undefined);
        return back(vr, "paylink", { o });
      }
      endUnpaidCard(vr, ctx);
      return vr;
    }
    const nc = ctx.query.get("nc") === "1"; // a try that never reached Sola: not counted, no Owner email
    if (n === max - 1 && max > 1 && !asked && !nc && (await failEmailOnNow("oneTryLeft")))
      await tellOwner(`Hup Up Attractions: phone card payment failed ${max - 1} times, order #${num}`, `The caller tried to pay order #${num} ($${(due / 100).toFixed(2)}) by card ${max - 1} times on the phone and it did not go through. They have one more try.`);
    if (asked >= 2) {
      // Deep check item 14: no key twice: the payment link menu, or the operator, when chosen in Admin (default: end)
      const sure = ctx.query.get("u") !== "1";
      if (noKeyTwice === "paylink" && sure) {
        await track(ctx.callSid, "step", "No key after the card retry line twice: the payment link menu (Admin choice)").catch(() => undefined);
        return back(vr, "paylink", { o });
      }
      if (noKeyTwice === "operator") {
        await track(ctx.callSid, "step", "No key after the card retry line twice: ring the operator (Admin choice)").catch(() => undefined);
        vr.redirect({ method: "POST" }, url("ring", { k: "0" }));
        return vr;
      }
      // No key after the menu twice: the call ends with the same line as the sixth try
      if (ctx.query.get("u") !== "1" && !nc) await declinedBackToCart(ctx, o); // B35, as above (never after tries that never reached Sola)
      endUnpaidCard(vr, ctx);
      return vr;
    }
    // Abraham, Dec 1, 2026, 12:17 PM ET: "If a person's card does not go through, it would come back to the payment line
    // and it should say the amount they have to pay, and ask to put in the credit card number." Every failure (declined,
    // wrong card details, Sola error or no answer, an unclear result, silence on Sola, a line that never connected) plays
    // the approved retry line once (tries 1 to 4 phonepay_retry, the last chance phonepay_retry_last), then the caller goes
    // back to Sola PhonePay for the same order and amount (key 1, any other key or none). Never a goodbye before the last try.
    // Hotline deep check B item 10 (Hark for Abraham, Dec 1, 2026): the caller presses 1 to try again (no automatic
    // redial); a wrong key: the shared line and the same question; no key: the question again, twice at most
    const keep = { ...(nc ? { nc: 1 } : {}), ...(ctx.query.get("u") === "1" ? { u: 1 } : {}) };
    const g = keypad(vr, url("phonepay-retry-answer", { o, n, r: asked, ...keep }), { numDigits: 1, timeout: TC(vr, "timerCardRetryWait") }); // the caller presses 1 now: the checkout answer time (8 s), not the 1-second pause before an automatic redial
    sp(g, ctx, n === max - 1 ? "phonepay_retry_last" : "phonepay_retry", undefined, { draftOk: true });
    if (!asked) await track(ctx.callSid, "step", `Card try ${n}${nc ? " (never reached Sola, not counted)" : ""} did not go through${ctx.query.get("u") === "1" ? " (could not be confirmed)" : ""}: retry line (press 1 to try again)`);
    return back(vr, "phonepay-retry", { o, n, r: asked + 1, ...keep });
  },

  /**
   * Card payment not confirmed (Abraham y, Nov 29, 2026, 12:01 AM ET). After a card try with no clear answer, Sola is
   * looked at once more while hold music plays: approved = paid (the usual approved lines and order number), declined
   * (no charge) = the usual declined / try-again path, and only with no answer or no record the approved line:
   * "We apologize, but we are unable to process your payment at this time. ... please press 1 now. ..." The same line
   * when Sola PhonePay did not pick up (nr=1, nothing to look up). The items stay reserved, staff get an alert (a text,
   * held over Shabbes and Yom Tov like every staff text, and an email) to call back; key 1 texts the payment link; no key
   * in 5 seconds: the call ends (the goodbye is in the line). No card number is ever stored or logged.
   */
  async "pay-unconfirmed"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const a = Number(ctx.query.get("a"));
    const n = Number(ctx.query.get("n") || 1);
    const group = o ? await getPaymentGroup(o) : null;
    if (!group) return back(vr, "goodbye");
    if (await paidOnPhone(ctx, group)) return back(vr, "pay-approved", { o });
    let retry: Record<string, number> | null = null; // Abraham, Dec 1, 2026: back to the payment line after the hold check
    if (ctx.query.get("nr") !== "1" && a) {
      if (ctx.query.get("c") !== "1") {
        // hold music while Sola is checked again (one piece), then the check
        const { nextPiece } = await import("@/lib/music");
        const piece = await nextPiece("pay").catch(() => null);
        if (piece) vr.play(piece.url);
        else vr.pause({ length: T(vr, "timerNoMusicPause") });
        return back(vr, "pay-unconfirmed", { o, a, n, c: 1 });
      }
      const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
      // Deep check Nov 30 15:00 C13: the second look does not email the Owner the same "could not be confirmed / checked"
      // news again (alertUnconfirmed below tells them once more, with the hold)
      const r = await checkPhonePayTry(o, a, attempt?.amountCents ?? group.due, { recheck: true });
      await track(ctx.callSid, "step", `Card payment try ${attempt?.tryNumber ?? n}, second look in Sola: ${r.result}`, { attempt: a });
      if (r.result === "paid") return back(vr, "pay-approved", { o });
      // Abraham, Dec 1, 2026, 12:17 PM ET: not paid after the second look (declined, silence on Sola, Sola error or no
      // answer, still unclear) = the card did not go through: back to the payment line with the retry line (counted as a
      // try). A charge that later shows up is found before the next try and before the call ends (never charged twice)
      // The try keeps its own result (unclear / check_failed), so a later try or the payment link still finds its charge
      const unclearStill = r.result === "unclear" || r.result === "check_failed";
      if (unclearStill) await db.update(schema.phonepayAttempts).set({ note: `Card payment not confirmed (second look: ${r.result}); back to the payment line` }).where(eq(schema.phonepayAttempts.id, a));
      retry = { o, n, ...(unclearStill ? { u: 1 } : {}) };
    }
    // the items stay reserved for staff to call back (at least the phone payment link's hold from now). Deep check
    // Nov 29 (new code review, high): a hold that already ended during the Sola call is held again only if the whole
    // order is still free (renewPaymentHold: locked, shared units and laser pools counted), never just extended over
    // someone else's booking of the last unit
    const minutes = await linkHoldMinutes("phone");
    const until = new Date(Date.now() + minutes * 60_000);
    // S45 re-opened: a day released during the call (unpaid) is checked too, counted taken unless claimed back
    const short = group.orders
      .filter((d) => (d.order.status === "PENDING_PAYMENT" && (!d.order.holdExpiresAt || d.order.holdExpiresAt < until)) || (d.order.paidCents === 0 && releasedHold(d.order)))
      .map((d) => d.order.id);
    const taken = ctx.query.get("k") ? [] : await renewPaymentHold(short, minutes);
    // Abraham, Dec 1, 2026: the items are still held, so the caller goes back to the payment line (the retry line, press
    // 1); staff are alerted only when the call cannot go on (an item was taken) or on the not-confirmed line below
    if (retry && !taken.length) return back(vr, "phonepay-retry", retry);
    if (!ctx.query.get("k")) await alertUnconfirmed(ctx, group, taken.length > 0);
    // an item someone else booked meanwhile: "your items have been reserved" would be untrue; the goodbye, and the
    // Owner (alerted above) calls back (as for a payment that came in after the hold ran out, 09:00 P23)
    if (taken.length) return back(vr, "goodbye");
    const g = keypad(vr, url("pay-unconfirmed-key", { o }), { numDigits: 1, timeout: T(vr, "timerCardNotConfirmedKey") });
    sp(g, ctx, "card_not_confirmed");
    // Q-P4b (parked for Abraham; Off = today): no key, then the P4 pieces before the call ends
    if ((await getSettings() as Record<string, unknown>).unconfirmedTryAgainEnding === true) {
      sp(vr, ctx, "pay_try_again_later");
      sp(vr, ctx, "goodbye_thanks_calling");
      sp(vr, ctx, BYE_FOR_NOW_KEY);
    }
    vr.hangup(); // no key in 5 seconds: the line already ends with the goodbye
    return vr;
  },

  "pay-unconfirmed-key"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (ctx.body.Digits === "1") return back(vr, "tx-which", { p: "pay", o }); // the payment link by text, the usual steps and link rules
    if (ctx.body.Digits) {
      sp(vr, ctx, "not_valid");
      return back(vr, "pay-unconfirmed", { o, nr: 1, k: 1 }); // the line again (no second alert)
    }
    vr.hangup();
    return vr;
  },

  /**
   * Wait for Sola (Abraham, Dec 3, 2026, 3:19 PM ET; Off by default): the hold music, piece by piece, while the
   * background look (src/lib/sola-wait.ts) checks Sola about every 2 seconds. It sends the call to pay-wait-done the
   * moment the charge shows up (the music stops at once); otherwise each piece ends here and the next one plays until
   * the wait is over. No new spoken line.
   */
  async "pay-wait"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const a = Number(ctx.query.get("a"));
    const n = Number(ctx.query.get("n") || 1);
    if (!(o > 0 && a > 0)) return back(vr, "menu");
    const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
    if (!attempt || attempt.orderId !== o) return back(vr, "phonepay-retry", { o, n });
    if (attempt.result === "paid") return back(vr, "pay-approved", { o });
    const W = await import("@/lib/sola-wait");
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    const w = await W.startWait(a, W.solaWaitSeconds(st));
    if (w.started) {
      const { runLater } = await import("@/lib/speech-to-text");
      runLater(() => W.pollWaitingTry({ orderId: o, attemptId: a, callSid: ctx.callSid, n, cents: attempt.amountCents, until: w.until }).catch((e) => console.error("[sola wait]", (e as Error).message)));
    } else {
      const now = await W.waitState(a);
      if (!now || now.done || Date.now() >= w.until) return back(vr, "pay-wait-done", { o, a, n });
    }
    const { nextPiece } = await import("@/lib/music");
    const piece = await nextPiece("pay").catch(() => null);
    if (piece) vr.play(piece.url);
    else vr.pause({ length: T(vr, "timerNoMusicPause") }); // no music chosen: quiet (Admin timer)
    return back(vr, "pay-wait", { o, a, n });
  },

  /** Wait for Sola: the result, with today's lines only (approved; not confirmed; or the retry line). */
  async "pay-wait-done"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const a = Number(ctx.query.get("a"));
    const n = Number(ctx.query.get("n") || 1);
    if (!(o > 0 && a > 0)) return back(vr, "menu");
    const W = await import("@/lib/sola-wait");
    await W.endWait(a); // the background look stops
    const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)).limit(1);
    if (!attempt || attempt.orderId !== o) return back(vr, "phonepay-retry", { o, n });
    if (attempt.result === "paid") {
      await track(ctx.callSid, "step", `Card payment try ${attempt.tryNumber ?? n}: found in Sola during the wait; paid`, { attempt: a });
      return back(vr, "pay-approved", { o });
    }
    // the background look already recorded another result (unclear, Sola not answering, a wrong amount handled as
    // today): that result's existing line, never a second check (a wrong amount is never voided twice)
    if (attempt.result !== null) {
      await track(ctx.callSid, "step", `Card payment try ${attempt.tryNumber ?? n} after the wait for Sola: ${attempt.result}`, { attempt: a });
      if (attempt.result === "unclear" || attempt.result === "check_failed") return back(vr, "pay-unconfirmed", { o, a, n });
      return back(vr, "phonepay-retry", { o, n });
    }
    // the last look (the whole wait found nothing): recorded as today
    let r: Awaited<ReturnType<typeof checkPhonePayTry>>;
    try {
      r = await checkPhonePayTry(o, a, attempt.amountCents, { extraTxns: await W.recentPhoneNotices() });
    } catch (e) {
      return approvedButNotSaved(ctx, vr, o, a, e); // P5
    }
    await track(ctx.callSid, "step", `Card payment try ${attempt.tryNumber ?? n} after the wait for Sola: ${r.result}`, { attempt: a });
    if (r.result === "paid") return back(vr, "pay-approved", { o });
    if (r.result === "unclear" || r.result === "check_failed") return back(vr, "pay-unconfirmed", { o, a, n });
    return back(vr, "phonepay-retry", { o, n });
  },

  "phonepay-retry-answer"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    const n = Number(ctx.query.get("n") || 1);
    // Hotline deep check B item 10 (Dec 1, 2026): only 1 goes back to the payment line (the approved "To try again,
    // press 1"); a wrong key: the shared line, then the same question again (it counts as asking once more)
    if (ctx.body.Digits === "1") return back(vr, "phonepay-go", { o });
    if (ctx.body.Digits) sp(vr, ctx, "not_valid");
    return back(vr, "phonepay-retry", { o, n, r: Number(ctx.query.get("r") || 0) + 1, ...(ctx.query.get("u") === "1" ? { u: 1 } : {}), ...(ctx.query.get("nc") === "1" ? { nc: 1 } : {}) });
  },

  /** Hand the call to the payment subaccount (Twilio Pay + Stripe). The main account never collects card digits. */
  async "pay-keypad"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    if (!o) return back(vr, "goodbye");
    const stop = await shabbesStop(ctx, vr, "card payment");
    if (stop) return stop;
    // The rentals stay held for the whole payment (a fresh hold now; each try in the payment line renews it)
    const group = await getPaymentGroup(o);
    const waiting = group?.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id) ?? [];
    if ((await renewPaymentHold(waiting, await linkHoldMinutes("phone"))).length) {
      await track(ctx.callSid, "step", "Card payment stopped: the hold had run out and an item was booked by someone else meanwhile").catch(() => undefined);
      return back(vr, "goodbye"); // Hark's 2nd check, A3
    }
    if (group) await depositLine(ctx, vr, group); // B-20 phone: only while the phone takes the deposit (approved line)
    sp(vr, ctx, "pay_start", undefined, { draftOk: true });
    // Deep check 09:00 P5 (M19): never record card numbers. The call recording (when on) runs on this hotline call: it is
    // paused before the card entry is dialed, and resumed back on our line (pay-done). A pause that fails: no card entry
    if (ctx.session?.data.recording && !(await pauseRecording(ctx.callSid).then(() => true).catch(() => false))) {
      await track(ctx.callSid, "step", "Card payment by keypad not started: the call recording could not be paused").catch(() => undefined);
      return back(vr, "paylink", { o });
    }
    const handoffs = Number(ctx.session?.data.stripeHandoffs ?? 0);
    await updateSession(ctx.callSid, { data: { stripeHandoffs: handoffs + 1 } }, ctx.session); // phone pass 2 #3; counted only once the card entry is dialed (focused-darwin 7a4e159)
    // Deep check T31: this hand-off allows only the card tries the call has left (the Owner's tries per call 1 or 2,
    // or 4 or 5 after a first hand-off of 3), never the keypad's own 3 when fewer are left
    const { MAX_TRIES: perHandoff } = await import("@/lib/stripe-pay-voice");
    const left = Math.max(1, Math.min(perHandoff, phonePayLimits(await getSettings()).triesPerCall - handoffs * perHandoff));
    const dial = vr.dial({ action: url("pay-done", { o }), method: "POST", timeLimit: (await import("@/lib/payment-timing")).paymentTiming("payDialTimeLimitSeconds"), answerOnBridge: true, record: "do-not-record" });
    dial.sip({ username: process.env.TWILIO_PAY_SIP_USERNAME, password: process.env.TWILIO_PAY_SIP_PASSWORD }, paySipUri(o, ctx.callSid, process.env, left));
    return vr;
  },

  /** Back from the payment line: paid, then on as usual; not paid (declined, chose the link, hung up), the link. */
  async "pay-done"(ctx, vr) {
    const o = Number(ctx.query.get("o"));
    // Deep check 09:00 P5 (M19): back on our line, the call recording (paused for the card entry) goes on
    if (ctx.session?.data.recording) await resumeRecording(ctx.callSid).catch(() => null);
    const group = o ? await getPaymentGroup(o) : null;
    if (!group) return back(vr, "goodbye");
    if (group.due > 0) return back(vr, "paylink", { o }); // not paid: the payment link, text or email (box 141)
    // Hark's 2nd check, A5: paid by card (Stripe) = the same after-payment lines as Sola (Lines 1 to 5); A2: really paid
    if (!group.paid && (await paidOnPhone(ctx, group))) return back(vr, "pay-approved", { o }); // B-20 phone: confirmed at the deposit
    if (group.paid) return back(vr, "pay-approved", { o });
    return back(vr, "goodbye");
  },

  /*
   * Promo texts by phone, keys only (Abraham, Nov 10, 2026). Step 1 after the order: press 1 for promo texts, pound
   * (or nothing) skips. Step 2: the number you're calling from (1) or a different one (2). Step 3: type the 10-digit
   * mobile number, hear it read back, press 1 to confirm. Then the approved confirmation text goes to the chosen
   * number; only a YES from that number within 24 hours signs it up. Who hears it: PHONE_PROMO_MODE.
   */
  /**
   * The promo question after a paid order (Abraham, Nov 26, 2026, approved wording): right after the payment and order
   * number lines, before the thank-you and goodbye. 1 = this number opted in to promotional texts only (nothing more
   * is played); pound or no key in 5 seconds = skip, no change. Not asked when the number already gets promotions,
   * replied STOP, or the order is not paid. Order-text consent and STOP rules are unchanged; the JOIN invite stays off.
   */
  async "promo-consent"(ctx, vr) {
    const caller = usPhone(ctx.from ?? ctx.session?.fromNumber);
    const id = ctx.session?.data.placedOrderId;
    const group = id ? await getPaymentGroup(id) : null;
    if (!caller || !group || !(await paidOnPhone(ctx, group))) return back(vr, "goodbye"); // only after a real payment (Hark's 2nd check, A2)
    const customer = await customerByPhone(caller);
    if (customer?.smsOptOut || (await numberStopped(caller))) return back(vr, "goodbye"); // HU3: any record with this number
    // Already gets promotions: skipped while the Admin switch is on (the default; Abraham has not decided, Nov 26, 2026)
    if (customer?.marketingOptIn && (await getSettings()).paidPromoSkipOptedIn) return back(vr, "goodbye");
    const g = keypad(vr, url("promo-consent-answer"), { numDigits: 1, timeout: T(vr, "timerPaidWait") });
    sp(g, ctx, "paid_promo_offer");
    return back(vr, "goodbye"); // no key within the wait: on to the goodbye (Line 7), no change
  },

  /**
   * Line 8 (Abraham, Nov 26, 2026, 15:00 ET): 1 = sign up, then step 2, the shared "which number" steps (boxes 142 to
   * 144, the same as key 8 and the payment link; star goes back here). No pound key any more: any other key is not
   * valid and the question plays again; no key moves on to the goodbye.
   */
  async "promo-consent-answer"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "1") {
      // Abraham, Dec 1, 2026, 4:47 PM ET: only the number calling (after the caller agrees) can join promotions; a number
      // typed in was never agreed to by its owner. So 1 signs up the calling number at once (promo-consent offers this
      // only to a usable caller ID), with no "which number" step; a typed number still gets its order texts
      const caller = usPhone(ctx.from ?? ctx.session?.fromNumber);
      if (!caller) return back(vr, "goodbye");
      return promoJoin(ctx, vr, caller);
    }
    return back(vr, "goodbye"); // Hark for Abraham, Nov 26, 2026, 3:56 PM ET: any other key or no key moves on to the goodbye
  },

  "promo-which"(ctx, vr) {
    const g = keypad(vr, url("promo-which-answer"), { numDigits: 1, timeout: T(vr, "timerPromoSteps") });
    sp(g, ctx, "promo_which");
    return back(vr, "goodbye"); // nothing pressed: skip and end the call normally
  },

  async "promo-which-answer"(ctx, vr) {
    const d = ctx.body.Digits;
    if (d === "1") {
      const caller = usPhone(ctx.from ?? ctx.session?.fromNumber);
      if (!caller) return back(vr, "promo-enter"); // caller ID withheld: type the number instead
      return promoSend(ctx, vr, caller, "caller");
    }
    if (d === "2") return back(vr, "promo-enter");
    if (d) {
      sp(vr, ctx, "not_valid"); // wrong key (Abraham, Nov 16, 2026): the shared line, then the same menu again
      return back(vr, "promo-which");
    }
    return back(vr, "goodbye");
  },

  "promo-enter"(ctx, vr) {
    const tries = Number(ctx.query.get("t") || 0);
    const g = keypad(vr, url("promo-heard", { t: tries }), { numDigits: 11, timeout: T(vr, "timerPhoneDigits"), finishOnKey: "#" }); // 10 digits + pound (audit M2)
    sp(g, ctx, "text_enter"); // box 143, the same line in every flow that texts the caller
    vr.redirect({ method: "POST" }, url("promo-heard", { t: tries })); // nothing typed counts as a try
    return vr;
  },

  async "promo-heard"(ctx, vr) {
    const tries = Number(ctx.query.get("t") || 0);
    const e164 = tenDigitNumber(ctx.body.Digits);
    if (!e164) {
      if (tries + 1 >= 2) return back(vr, "goodbye"); // two tries that didn't work: skip
      sp(vr, ctx, "promo_bad");
      return back(vr, "promo-enter", { t: tries + 1 });
    }
    await updateSession(ctx.callSid, { data: { promoHeard: e164 } }, ctx.session);
    const g = keypad(vr, url("promo-confirm"), { numDigits: 1, timeout: T(vr, "timerPromoSteps") });
    sp(g, ctx, "text_heard", { number: readBack(e164) }); // box 144: 1 correct, 2 a different number
    return back(vr, "goodbye");
  },

  async "promo-confirm"(ctx, vr) {
    const heard = ctx.session?.data.promoHeard;
    if (ctx.body.Digits === "1" && heard) {
      await updateSession(ctx.callSid, { data: { promoHeard: undefined } }, ctx.session);
      return promoSend(ctx, vr, heard, "entered");
    }
    if (ctx.body.Digits === "2") return back(vr, "promo-enter");
    if (ctx.body.Digits && heard) {
      sp(vr, ctx, "not_valid"); // wrong key (Abraham, Nov 16, 2026): the shared line, then the same menu again
      const g = keypad(vr, url("promo-confirm"), { numDigits: 1, timeout: T(vr, "timerPromoSteps") });
      sp(g, ctx, "text_heard", { number: readBack(heard) });
    }
    return back(vr, "goodbye");
  },

  async goodbye(ctx, vr) {
    const id = ctx.session?.data.placedOrderId;
    // After a paid order, Line 7 ends the call (Abraham, Nov 26, 2026, 09:45 ET); goodbye_order no longer plays
    const group = id ? await getPaymentGroup(id) : null;
    // Abraham, Nov 30, 2026, 12:56 PM ET (final): "Please make sure someone is home to receive it." plays once, here,
    // after a real payment and before the goodbye, for a delivery booking only (never a pickup), never twice in a call
    // Hotline A item 2: charged, but an item was booked by someone else meanwhile (Needs attention): never the paid
    // ending or the someone-home line; its own line (waiting for Abraham's words), then the before-payment goodbye
    const attention = Boolean(group?.orders.some((x) => x.order.status === "NEEDS_ATTENTION"));
    // B-20 phone: paid in full, or confirmed at the deposit while live (every day Confirmed, so never Needs attention)
    const paidNow = await paidOnPhone(ctx, group);
    const atDeposit = paidNow && !group?.paid;
    const homeLine = ((await getSettings()) as Record<string, unknown>).someoneHomeLineOn !== false; // P62: Owner can turn it off (on, decided)
    if (homeLine && paidNow && group && !attention && group.orders.some((x) => x.order.deliveryAddress) && !ctx.session?.data.someoneHomeSaid && !SOMEONE_HOME.has(ctx.prompts)) {
      spLine(vr, ctx, "delivery_someone_home");
      SOMEONE_HOME.set(ctx.prompts, true);
    }
    if (atDeposit || group?.paid && !attention) sp(vr, ctx, "disconnect_goodbye"); // the paid goodbye only after a real payment (Hark's 2nd check, A2)
    else {
      if (attention) sp(vr, ctx, "paid_not_booked");
      // PH-19 (Admin "unpaidExitGoodbye"): "thanks_bye" (default, today: Hotline A item 1, the before-payment goodbye
      // of Nov 27, 2026 and the shared "Bye for now!"), "silent", "disconnect" (the approved disconnect_goodbye) or
      // "offer_link" (the approved payment link steps once, then today's goodbye)
      const how = attention ? "thanks_bye" : String((await getSettings()).unpaidExitGoodbye ?? "thanks_bye");
      if (how === "offer_link" && group && !group.paid && !ctx.session?.data.unpaidLinkOffered) {
        await updateSession(ctx.callSid, { data: { unpaidLinkOffered: true } }, ctx.session);
        return back(vr, "tx-which", { p: "pay", o: id ?? undefined });
      }
      if (how === "disconnect") sp(vr, ctx, "disconnect_goodbye");
      else if (how !== "silent") {
        sp(vr, ctx, "goodbye_thanks_calling");
        sp(vr, ctx, BYE_FOR_NOW_KEY);
      }
    }
    vr.hangup();
    return vr;
  },

  /**
   * Ring a live employee for main-menu key k (2, 4, 5, 6, 8 or 0), using that key's list from Settings (an empty list
   * rings the operator list). Each person must press 1 to take the call. Office closed or no one to ring: Abraham's
   * missed-call line, then the general voicemail.
   */
  async ring(ctx, vr) {
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    const settings = await getSettings();
    // Idea #15: a test call with "skip" says which line would ring, then the main menu (nobody is rung)
    if (ctx.session?.data.testCall && testRingSkip(settings as Record<string, unknown>)) {
      await track(ctx.callSid, "step", `Test call: ringing line ${k} skipped`, { k }, "ring");
      sp(vr, ctx, "test_call_ring", { key: k }, { draftOk: true });
      return back(vr, "menu");
    }
    // New plan F9/F10 (RS #2, #3): the caller's assigned staff member or event-day driver, found once per call (off)
    if (ctx.session && (ctx.session.data.ringFirst === undefined || ctx.session.data.ringFirstKey !== k)) {
      const first = await (await import("@/lib/ring-first")).ringFirstFor(settings as Record<string, unknown>, ctx.session.fromNumber ?? ctx.from, k).catch(() => null);
      await updateSession(ctx.callSid, { data: { ringFirst: first ?? "", ringFirstKey: k } }, ctx.session);
    }
    const list = ringListFor(settings, k, ctx.session?.data.ringFirst);
    // Deep check Nov 29 14:58 V6: the line rung is kept, so a missed-call alert names it (bookings 9 = schools, line 8)
    if (!list.targets.length || !(await lineRingsNowFor(k, settings))) {
      await updateSession(ctx.callSid, { data: { missed: "closed", ringLine: k } }, ctx.session); // dashboard: missed call
      return back(vr, "voicemail", { x: k }); // the extension's own box, with the approved greeting
    }
    const rangNow = list.targets.map((t) => ({ label: t.label, phone: t.phone, line: String(k), at: Date.now() })); // new plan RS #28
    await updateSession(ctx.callSid, { outcome: ctx.session?.outcome === "carted" ? "carted" : "forwarded", data: { ringStart: Date.now(), ringLine: k, staffQueueDone: undefined, firstRingAt: ctx.session?.data.firstRingAt ?? Date.now(), rang: [...(ctx.session?.data.rang ?? []), ...rangNow].slice(-40) } }, ctx.session);
    // Abraham, Nov 27, 2026, 1:20 AM: customer service (main menu key 3, bookings key 0) has its own connecting line
    // P22 alternative (Admin "transferLineSilentLines", empty = today): the lines listed skip the connecting line
    if (!silentTransferLine(settings as Record<string, unknown>, k)) sp(vr, ctx, k === "4" ? "transfer_connecting_cs" : "transfer_connecting");
    // Hold music while staff are rung (Abraham, Nov 27, 2026, 1:20 AM; Owner switch): the caller waits in a private
    // queue with the "Waiting for staff" songs; staff phones are called from the hotline number
    if (settings.staffHoldMusicOn && holdMusicLine(settings, k) && (await staffHoldReady())) {
      const p29 = staffWaitP29On(settings as Record<string, unknown>);
      // phone audit (Dec 4, 2026): a fresh start for this line (a caller sent on to a second line in the same call
      // never carries the first line's phones or finished turns)
      if (p29) {
        await db.execute(sql`UPDATE call_sessions SET data = COALESCE(data, '{}'::jsonb) - 'p29Done' - 'p29Phones' - 'p29I' - 'p29At' WHERE call_sid = ${ctx.callSid}`);
        if (ctx.session?.data) for (const key of ["p29Done", "p29Phones", "p29I", "p29At"]) delete (ctx.session.data as Record<string, unknown>)[key];
      }
      // P29: the first phone that can be rung (a bad number is skipped); the music from the first second
      let started = false;
      const n = p29 ? p29Phones(ctx.session?.data, settings, k, ctx.session?.fromNumber ?? ctx.from).length : 1;
      for (let j = 0; j < n && !started; j++) started = await startStaffLegs(ctx.callSid, k, j, settings, p29);
      if (started) {
        vr.enqueue({ waitUrl: url("staff-hold", { k }), waitUrlMethod: "POST", action: url("staff-queue-exit", { k }), method: "POST" }, staffQueueName(ctx.callSid));
        return vr;
      }
    }
    // Hotline A item 21: "ring all" with several phones and no hold music. In one Dial, the first phone that answers
    // stops every other phone, so a staff phone's own voicemail answering ended the ring for everyone. Each phone is
    // called on its own instead (the staff-call path); the caller hears the usual ringing while waiting
    if (list.mode === "simultaneous" && ringableTargets(list, ctx.session?.fromNumber ?? ctx.from).length > 1 && (await startStaffLegs(ctx.callSid, k, 0, settings, false))) {
      vr.enqueue({ waitUrl: url("staff-hold", { k, rb: 1 }), waitUrlMethod: "POST", action: url("staff-queue-exit", { k }), method: "POST" }, staffQueueName(ctx.callSid));
      return vr;
    }
    return dialTargets(vr, list, k, 0, ctx.session?.fromNumber ?? ctx.from);
  },

  /**
   * Parked question for Abraham (Dec 2, 2026): an added extension (n = its number). It rings the line the Owner chose
   * for it (Phone settings); not connected: the general voicemail (key 9). No menu leads here until Abraham chooses
   * how callers reach added extensions.
   */
  async ext(ctx, vr) {
    const k = extraRoute((await getSettings()) as Record<string, unknown>, ctx.query.get("n") ?? "");
    return k ? back(vr, "ring", { k }) : back(vr, "voicemail", { x: "9" });
  },

  /**
   * PH-15 (b) "key": type the extension number, then pound. (d) "submenu": one key for each added extension (the
   * first nine). Each extension rings its line through "ring", so closed hours and Shabbos apply as for every line.
   */
  async "ext-pick"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const lines = parseExtraLines(s.ringExtraLines).lines;
    if (!lines.length) {
      sp(vr, ctx, "not_valid");
      return back(vr, "menu");
    }
    const sub = s.extReachedBy === "submenu";
    const g = vr.gather({ input: ["dtmf"], ...(sub ? { numDigits: 1, finishOnKey: "" } : { finishOnKey: "#" }), timeout: T(vr, "timerMenuWait") + (sub ? 0 : 2), action: url("ext-pick-choice", { r: ctx.query.get("r") || undefined }), method: "POST" });
    if (sub) lines.slice(0, 9).forEach((l, i) => sp(g, ctx, "ext_submenu_entry", { name: l.name, key: i + 1 }));
    else sp(g, ctx, "ext_enter_number");
    return back(vr, "ext-pick-choice", { r: ctx.query.get("r") || undefined });
  },

  /** P33 option 2: after the extensions key, the caller types the number then pound (Abraham's approved words). */
  async "ext33-pick"(ctx, vr) {
    const g = vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerMenuWait") + 2, action: url("ext33-choice", { r: ctx.query.get("r") || undefined }), method: "POST" });
    sp(g, ctx, "ext33_enter_number");
    return back(vr, "ext33-choice", { r: ctx.query.get("r") || undefined });
  },

  async "ext33-choice"(ctx, vr) {
    const d = (ctx.body.Digits ?? "").replace(/#$/, "");
    const n = d && extraRoute((await getSettings()) as Record<string, unknown>, d) ? d : undefined; // phone audit: only a routed extension
    await track(ctx.callSid, "step", `New extensions key: ${n ? `extension ${n}` : d === "*" ? "back to the main menu" : d ? "not an extension" : "no key"}`, { key: d }, "ext33-choice");
    if (n) return back(vr, "ext", { n });
    // star, or a second miss: the main menu (as the PH-15 extensions step)
    if (d === "*" || Number(ctx.query.get("r") || 0) >= 1) return back(vr, "menu");
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "ext33-pick", { r: 1 });
  },

  async "ext-pick-choice"(ctx, vr) {
    const s = (await getSettings()) as Record<string, unknown>;
    const lines = parseExtraLines(s.ringExtraLines).lines;
    const d = (ctx.body.Digits ?? "").replace(/#$/, "");
    const n = s.extReachedBy === "submenu" ? lines.slice(0, 9)[Number(d) - 1]?.number : lines.find((l) => l.number === d)?.number;
    await track(ctx.callSid, "step", `Added extensions: ${n ? `extension ${n}` : d === "*" ? "back to the main menu" : d ? "not an extension" : "no key"}`, { key: d }, "ext-pick-choice");
    if (n) return back(vr, "ext", { n });
    if (d === "*" || Number(ctx.query.get("r") || 0) >= 1) return back(vr, "menu");
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "ext-pick", { r: 1 });
  },

  /** The waiting caller's music (Enqueue waitUrl): the next piece of the staff-wait songs; Twilio asks again after it. */
  async "staff-hold"(ctx, vr) {
    const settings = await getSettings();
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    // Safety: never wait longer than every round of ringing plus a minute (then the voicemail path, as today)
    const list = ringListFor(settings, k, ctx.session?.data.ringFirst);
    // Phone audit: each timer within its limits (a stored value that is not a number would make the wait endless)
    const tv = timerValues(settings as Record<string, unknown>);
    // Deep check Nov 27 (item 26): each round also counts the staff member's announcement and press-1 waits
    const p29 = Boolean((ctx.session?.data as { p29Mode?: boolean } | undefined)?.p29Mode);
    const perRound = Math.max(20, ...list.targets.map((t) => t.ringSeconds), p29 ? tv.timerStaffP29Ring + tv.timerStaffP29Gap : 0) + tv.timerStaffAccept + tv.timerStaffAcceptAgain + 10;
    const most = perRound * Math.max(1, p29 ? list.targets.length : ringSteps(settings, k, ctx.from, ctx.session?.data.ringFirst)) + 60;
    if (Number(ctx.body.QueueTime ?? 0) > most) {
      vr.leave();
      return vr;
    }
    // New plan 9B item 12 (Abraham, Dec 2, 2026): ringing for the first N seconds, then the music (0 = music at once)
    // P29: the music from second 0, never a ringing sound
    const ringFirst = p29 ? 0 : tv.timerStaffRingBeforeMusic;
    if (p29) {
      // backup for the wait after a leg ended: if its time and the gap are long over and nothing rings, move on now
      const d = ctx.session?.data as { p29At?: number; p29I?: number; staffLegs?: string[] } | undefined;
      // phone audit (Dec 4, 2026): after the last phone there is no gap, so its backup comes 5 seconds after its ring time
      const lastPhone = d?.p29I !== undefined && d.p29I + 1 >= p29Phones(ctx.session?.data, settings, k, ctx.session?.fromNumber ?? ctx.from).length;
      if (d?.p29At && d.p29I !== undefined && !d.staffLegs?.length && Date.now() - d.p29At > (tv.timerStaffP29Ring + (lastPhone ? 0 : tv.timerStaffP29Gap) + 5) * 1000) await p29Next(ctx.callSid, k, d.p29I).catch(() => undefined);
    }
    // P-B (Admin "phoneCallbackOffer", off): after the set wait, "To get a call back instead of waiting, press 1." (again
    // each minute); key 1 leaves the queue for the number steps, keeping the caller's place in the call back list
    const sx = settings as Record<string, unknown>;
    const waited = Number(ctx.body.QueueTime ?? 0);
    if (sx.phoneCallbackOffer === true && CALLBACK_LINES.every((key) => !promptWaiting(ctx.prompts, key)) && callbackLines(sx).includes(k) && waited >= callbackOfferSeconds(sx) && Date.now() - Number(ctx.session?.data.cbOfferedAt ?? 0) >= 60_000) {
      await updateSession(ctx.callSid, { data: { cbOfferedAt: Date.now() } }, ctx.session);
      await track(ctx.callSid, "step", "Waiting for staff: call back offer", { waited }, "staff-hold");
      const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("cb-key", { k }), method: "POST" });
      sp(g, ctx, "cb_offer");
      return vr; // no key: Twilio asks for the wait music again
    }
    if ((!p29 && ctx.query.get("rb") === "1") || Number(ctx.body.QueueTime ?? 0) < ringFirst) {
      // item 21: no hold music chosen for this wait: the usual US ringing (2 s on, 4 s off), as while a phone rings
      for (let sec = 0; sec < 6; sec++) vr.play(`${config.baseUrl()}/audio/${sec < 2 ? "ring-on-1s" : "ring-off-1s"}.wav`);
      return vr;
    }
    return musicTurn(ctx, vr, "staff");
  },

  /** The caller left the staff queue: after a conversation the call ends; no answer at all (safety leave): voicemail. */
  async "staff-queue-exit"(ctx, vr) {
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    const result = ctx.body.QueueResult ?? "";
    // Deep check Nov 28 S9/S10: a caller who hung up in the queue is marked first, so the staff calls ended next never
    // start another ring round, and the hang-up handling sends the missed-call alert ("hung up while ringing")
    if (result === "hangup") await updateSession(ctx.callSid, { data: { callerLeftQueue: true } }, ctx.session).catch(() => undefined);
    // Hotline A item 19: whatever the result (the time limit's leave, an error), the queue is done before the staff
    // calls are ended, so their ending never starts another ring round that pulls the caller out of the voicemail
    if (result !== "bridged") await updateSession(ctx.callSid, { data: { staffQueueDone: true } }, ctx.session).catch(() => undefined);
    await endStaffLegs(ctx.callSid).catch(() => undefined);
    if (result === "bridged" || result === "hangup") {
      vr.hangup();
      return vr;
    }
    // P-B: the caller pressed 1 for a call back: the number steps (never the voicemail)
    if (result === "leave" && ctx.session?.data.cbLeaving) return back(vr, "cb-which", { k });
    await updateSession(ctx.callSid, { data: { missed: "no_answer" } }, ctx.session);
    return back(vr, "voicemail", { x: k });
  },

  /** P-B: a key during the call back offer: 1 leaves the queue (the number steps next); any other key, the wait goes on. */
  async "cb-key"(ctx, vr) {
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "4";
    await track(ctx.callSid, "step", ctx.body.Digits === "1" ? "Waiting for staff: call back chosen" : "Waiting for staff: not a call back key", { key: ctx.body.Digits ?? "" }, "cb-key");
    if (ctx.body.Digits !== "1") return back(vr, "staff-hold", { k });
    await updateSession(ctx.callSid, { data: { cbLeaving: k } }, ctx.session);
    vr.leave(); // the queue's end step (staff-queue-exit) sends the caller to cb-which
    return vr;
  },

  /** P-B: which number to call back: the calling number (1) or another (2); a hidden number types one. */
  "cb-which"(ctx, vr) {
    const k = ctx.query.get("k") ?? "4";
    if (!usPhone(ctx.session?.fromNumber ?? ctx.from)) return back(vr, "cb-enter", { k });
    const g = keypad(vr, url("cb-which-choice", { k }));
    sp(g, ctx, "cb_which");
    return repeatMenu(vr, ctx, "cb-which", { k });
  },

  async "cb-which-choice"(ctx, vr) {
    const k = ctx.query.get("k") ?? "4";
    const d = ctx.body.Digits;
    if (d === "1") {
      const to = usPhone(ctx.session?.fromNumber ?? ctx.from);
      return to ? callbackSave(ctx, vr, to, k) : back(vr, "cb-enter", { k });
    }
    if (d === "2") return back(vr, "cb-enter", { k });
    if (d === "*") return back(vr, "ring", { k }); // star: back to waiting (the ringing starts again)
    sp(vr, ctx, "not_valid");
    return back(vr, "cb-which", { k });
  },

  /** P-B: the approved shared number steps (box 143 and 144): type the number, then the read-back. */
  "cb-enter"(ctx, vr) {
    const k = ctx.query.get("k") ?? "4";
    const t = ctx.query.get("t") ?? undefined;
    const g = keypad(vr, url("cb-heard", { k, t }), { numDigits: 11, timeout: T(vr, "timerPhoneDigits"), ...STAR_NOW });
    sp(g, ctx, "text_enter");
    return repeatMenu(vr, ctx, "cb-enter", { k, t });
  },

  async "cb-heard"(ctx, vr) {
    const k = ctx.query.get("k") ?? "4";
    const digits = ctx.body.Digits || "";
    if (digits.includes("*")) return usPhone(ctx.session?.fromNumber ?? ctx.from) ? back(vr, "cb-which", { k }) : back(vr, "ring", { k });
    const e164 = tenDigitNumber(digits);
    if (!e164) {
      sp(vr, ctx, "not_valid");
      const t = Number(ctx.query.get("t") || 0) + 1;
      if (t >= T(vr, "timerTypedNumberTries")) return back(vr, "ring", { k }); // three wrong numbers: back to waiting
      return back(vr, "cb-enter", { k, t });
    }
    await updateSession(ctx.callSid, { data: { cbPhone: e164 } }, ctx.session);
    return back(vr, "cb-heard-again", { k });
  },

  "cb-heard-again"(ctx, vr) {
    const k = ctx.query.get("k") ?? "4";
    const n = ctx.session?.data.cbPhone;
    if (!n) return back(vr, "cb-enter", { k });
    const g = keypad(vr, url("cb-confirm", { k }));
    sp(g, ctx, "text_heard", { number: readBack(n) });
    return repeatMenu(vr, ctx, "cb-heard-again", { k });
  },

  async "cb-confirm"(ctx, vr) {
    const k = ctx.query.get("k") ?? "4";
    const d = ctx.body.Digits;
    const to = ctx.session?.data.cbPhone;
    if (d === "1" && to) return callbackSave(ctx, vr, to, k);
    if (d === "2") return back(vr, "cb-enter", { k });
    if (d === "*") return back(vr, "cb-which", { k });
    sp(vr, ctx, "not_valid");
    return back(vr, "cb-heard-again", { k });
  },

  /** A staff phone answered a held call: the announcement (press 1 to take it), or straight through without it. */
  async "staff-leg"(ctx, vr) {
    const settings = await getSettings();
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    const c = ctx.query.get("c") ?? "";
    if (!ringListFor(settings, k).accept) return bridgeStaff(vr, c, ctx.body.CallSid ?? "");
    let text = staffAnnouncement(k, extensionName(settings, k), settings[`ringAnnounce${k}`], {
      withNumber: promptText(ctx.prompts, "staff_whisper"),
      noNumber: promptText(ctx.prompts, "staff_whisper_no_number"),
    }, extensionNumber(settings, k));
    const who = await callerForStaff(ctx, settings, c); // PH-25 (b)
    if (who) text = `${who} ${text}`;
    // New plan 9A item 9: how many times the announcement plays (2 today): the first wait, then the repeat wait
    const plays = T(vr, "timerStaffAcceptPlays");
    for (const t of Array.from({ length: plays }, (_, j) => (j === 0 ? T(vr, "timerStaffAccept") : T(vr, "timerStaffAcceptAgain")))) {
      const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: t, action: url("staff-leg-accept", { c, k }), method: "POST" });
      say(g, text);
    }
    vr.hangup(); // no answer from the staff member (or their voicemail): this leg ends; the status call moves on
    return vr;
  },

  /** Press 1: this staff member takes the call (the others stop ringing); 2 or anything else passes it on. */
  async "staff-leg-accept"(ctx, vr) {
    const c = ctx.query.get("c") ?? "";
    if (ctx.body.Digits === "1") return bridgeStaff(vr, c, ctx.body.CallSid ?? "");
    vr.hangup();
    return vr;
  },

  /** A staff leg ended (Twilio status): when every leg of this round ended with nobody taking the call, the next round. */
  async "staff-leg-status"(ctx, vr) {
    const c = ctx.query.get("c") ?? "";
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    const i = Number(ctx.query.get("i") ?? 0);
    await staffLegEnded(c, k, i, ctx.body.CallSid ?? "");
    return vr;
  },

  /**
   * Key 7 (Abraham, Nov 9, 2026): our hours, built from the same Admin settings as the website (Business hours &
   * holidays), word for word as Abraham approved them for the website; dashes are read as "to". If the office is closed
   * right now, the approved "office closed" line plays first. Then the main menu again.
   */
  /**
   * The Owner's own screen (new plan 9C item 19): its lines (each on, and its "when it plays" case holds), then a key.
   * Reached only from a key set in Admin, and only with the Use the Phone screens editor switch on; otherwise the
   * main menu. No key: the screen again, three times at most, then the main menu.
   */
  async "own-screen"(ctx, vr) {
    const id = String(ctx.query.get("s") ?? "");
    const e = editorOf(ctx).e;
    const sc = e.own?.[id];
    if (!sc?.on) return back(vr, "menu");
    const n = Number(ctx.query.get("n") ?? "0") || 0;
    if (n >= 3) return back(vr, "menu");
    await track(ctx.callSid, "step", `Own screen: ${sc.name}`);
    const g = keypad(vr, url("own-screen-choice", { s: id }));
    const facts = whenOf(ctx);
    for (const l of e.extra[`own:${id}`] ?? []) {
      if (!l.on) continue;
      if (facts && l.when && (l.when === "switchOn" ? facts.switches?.[l.switchKey ?? ""] === false : l.when !== "firstTime" && facts[l.when] === false)) continue;
      playRef(g, ctx, l.ref);
      if (l.pause) linePause(g, `pause:${l.pause}`);
    }
    vr.redirect({ method: "POST" }, url("own-screen", { s: id, n: n + 1 }));
    return vr;
  },

  /** A key on the Owner's own screen: star = the main menu; a key set in Admin; any other key: not valid, the screen again. */
  async "own-screen-choice"(ctx, vr) {
    const id = String(ctx.query.get("s") ?? "");
    const d = ctx.body.Digits ?? "";
    if (d === "*" || !editorOf(ctx).e.own?.[id]?.on) return back(vr, "menu");
    const k = (editorOf(ctx).e.keys[`own:${id}`] ?? []).find((x) => x.key === d && x.on);
    if (k) {
      await track(ctx.callSid, "step", `Key ${k.key} on own screen ${editorOf(ctx).e.own?.[id]?.name ?? id}: ${k.action.type}`);
      return ownKey(ctx, vr, `own:${id}`, k);
    }
    sp(vr, ctx, "not_valid");
    return back(vr, "own-screen", { s: id });
  },

  async hours(ctx, vr) {
    const settings = await getSettings();
    const open = officeOpenNow(new Date(), settings);
    await track(ctx.callSid, "step", open ? "Office open" : "Office closed", { open, key: "7" });
    // Key 7 (Abraham, Nov 26, 2026): the customer service hours with Friday (its recording, else the Google voice reads
    // its text), plus any lines added in Admin > Phone > Screens; then, as before, a short pause and the main menu
    // Delivery charges (Abraham y, Nov 27, 2026, 10:30 AM ET): right after the hours, where the phone gives information
    const parts = ["key7_cs_hours", "delivery_charges"];
    // WF-31 (Off to start): while the two-zone delivery fee is on, the per-item delivery charges are never spoken; the
    // Owner's own words are read instead ({kj} {area} in dollars), or nothing while they are empty
    const sx = settings as unknown as Record<string, unknown>;
    const twoZone = sx.deliveryTwoZoneOnly === true || sx.deliveryTwoZoneOnly === "true";
    // P15 (Abraham, Dec 3, 2026; Admin "key7DeliveryFromPieces"): the current Admin prices, pieces and number clips
    const fromPieces = !twoZone && sx.key7DeliveryFromPieces !== false;
    const deliveryCharges = () => {
      if (fromPieces) {
        const fp = flatPricesOf(sx);
        // Dec 4 question (Admin "key7OceanLineP14", off): the draft line with ocean balls alone, once approved and P14 is on
        const p14 = sx.key7OceanLineP14 === true && sx.deliveryOceanAloneAsBalloon !== false && !promptWaiting(ctx.prompts, "delivery_charges_live_p14");
        // Dec 4 question (Admin "key7NoBoatLine", off): with no extra-boat charge, the draft line without "plus 0 dollars
        // for each extra boat", once approved
        const noBoat = !p14 && fp.extraBoat === 0 && sx.key7NoBoatLine === true && !promptWaiting(ctx.prompts, "delivery_charges_live_noboat");
        return sp(vr, ctx, p14 ? "delivery_charges_live_p14" : noBoat ? "delivery_charges_live_noboat" : "delivery_charges_live", { bkj: spokenMoney(fp.bounce.kj), bout: spokenMoney(fp.bounce.out), lkj: spokenMoney(fp.laser.kj), lout: spokenMoney(fp.laser.out), pkj: spokenMoney(fp.paddle.kj), pout: spokenMoney(fp.paddle.out), boat: spokenMoney(fp.extraBoat) });
      }
      if (!twoZone) return playRef(vr, ctx, "delivery_charges");
      const dollars = (v: unknown, d: number) => {
        const c = Number(v);
        const n = Number.isInteger(c) && c >= 0 ? c : d;
        return n % 100 === 0 ? `${n / 100} dollars` : `${(n / 100).toFixed(2)} dollars`;
      };
      const words = String(sx.deliveryTwoZonePhoneWords ?? "").replace(/\{kj\}/g, dollars(sx.deliveryFeeKjCents, 1000)).replace(/\{area\}/g, dollars(sx.deliveryFeeAreaCents, 1500)).trim();
      if (words) playText(vr, ctx, words, "delivery_charges_two_zone");
    };
    // Deep check MN-03 (Dec 3, 2026): the Owner's choice of what key 7 says; "recording" (the starting value) is today
    const source = String((settings as Record<string, unknown>).key7HoursSource ?? "recording");
    // Idea #3 (Dec 4, 2026, off): today's hours and the next open day, from the Hours page; until every line is
    // approved, the recording as today
    if ((source === "today_next" || source === "today_next_full") && HOURS_TODAY_LINES.every((k) => !promptWaiting(ctx.prompts, k))) {
      const h = hoursToday(sx, hoursTodayLine(sx), calendarNow());
      for (const [key, vars] of hoursTodayParts(h, sx, spokenDate)) sp(vr, ctx, key as PromptKey, vars);
      if (source === "today_next_full") for (const line of key7ReadLines(hoursTodayLine(sx) === "office" ? "office" : "cs_read", settings as never)) playText(vr, ctx, line, "key7_hours");
      await track(ctx.callSid, "step", "Hours today heard", { line: hoursTodayLine(sx), open: h.stillOpenToday, next: h.next?.iso ?? null }, "hours");
      deliveryCharges();
      return hoursEnd(vr, ctx);
    }
    if (source !== "recording" && source !== "today_next" && source !== "today_next_full") {
      for (const line of key7ReadLines(source, settings as never)) playText(vr, ctx, line, "key7_hours");
      deliveryCharges();
      return hoursEnd(vr, ctx);
    }
    // New plan 3I (Dec 2, 2026): the key 7 combined recording, only once one is chosen and only while it still matches
    // exactly these lines (none off, moved or added); else the separate lines, as before
    // (WF-31: never the combined recording while the two-zone fee is on: it has the per-item delivery charges in it)
    if (!twoZone && !fromPieces && wholeFits("hours", parts, editorOf(ctx).e.layouts.hours, ctx.prompts) && wholeByeReady(ctx, "whole_hours")) sp(vr, ctx, "whole_hours");
    else
      for (const part of applyLayout(editorOf(ctx).e.layouts.hours, parts, whenOf(ctx), "hours")) {
        if (part.startsWith("pause:")) linePause(vr, part);
        else if (part === "delivery_charges") deliveryCharges();
        else if (part !== "pause" && part !== "star" && part !== "hours_lines") playRef(vr, ctx, part);
      }
    return hoursEnd(vr, ctx);
  },

  /** Idea #5 (off; needs Abraham's approval): the new date for the order, typed as month and day. */
  async "rs-date"(ctx, vr) {
    const i = Math.max(0, Number(ctx.query.get("i") || 0));
    const n = Number(ctx.query.get("n") || 0);
    const g = keypad(vr, url("rs-date-got", { i, n }), { numDigits: 4, timeout: T(vr, "timerPhoneDigits"), ...STAR_NOW });
    sp(g, ctx, "rs_enter");
    return back(vr, "order-status", { i });
  },
  async "rs-date-got"(ctx, vr) {
    const i = Math.max(0, Number(ctx.query.get("i") || 0));
    const n = Number(ctx.query.get("n") || 0);
    const digits = (ctx.body.Digits ?? "").replace(/#/g, "");
    if (!digits || digits.includes("*") || ctx.body.FinishedOnKey === "*") return back(vr, "order-status", { i });
    const id = (ctx.session?.data.orderStatusIds ?? [])[i];
    const sx = (await getSettings()) as Record<string, unknown>;
    const parsed = parseDateInput({ digits }, todayISO(), { threeDigits: String(sx.threeDigitDate ?? "mdd") });
    if (!id || !(await rescheduleLive(ctx, id))) return back(vr, "order-status", { i });
    const c = parsed.ok ? await rescheduleCheck(id, parsed.date, sx) : null;
    await track(ctx.callSid, "step", `Move order ${id}: ${parsed.ok ? parsed.date : "not a date"} ${c?.ok ? "free" : `not free (${c && !c.ok ? c.reason : "not a date"})`}`, { o: id, to: parsed.ok ? parsed.date : null }, "rs-date-got");
    if (parsed.ok && c?.ok) {
      const g = keypad(vr, url("rs-confirm", { i, d: parsed.date }));
      sp(g, ctx, "rs_free", { date: spokenDate(parsed.date) });
      backLine(g, ctx);
      return back(vr, "order-status", { i });
    }
    if (parsed.ok) sp(vr, ctx, "rs_not_free", { date: spokenDate(parsed.date) });
    else sp(vr, ctx, "not_valid");
    return n < 2 ? back(vr, "rs-date", { i, n: n + 1 }) : back(vr, "order-status", { i });
  },
  async "rs-confirm"(ctx, vr) {
    const i = Math.max(0, Number(ctx.query.get("i") || 0));
    const to = isoDay(ctx.query.get("d"));
    const d = ctx.body.Digits;
    if (d === "2") return back(vr, "rs-date", { i });
    if (d !== "1" || !to) return back(vr, "order-status", { i });
    const id = (ctx.session?.data.orderStatusIds ?? [])[i];
    const sx = (await getSettings()) as Record<string, unknown>;
    if (!id || !(await rescheduleLive(ctx, id))) return back(vr, "order-status", { i });
    const who = formatPhone(ctx.session?.fromNumber ?? ctx.from ?? "") || "a hidden number";
    if (rescheduleMode(sx) === "move") {
      const m = await moveOrder(id, to, sx);
      if (!m.ok) {
        sp(vr, ctx, "rs_not_free", { date: spokenDate(to) });
        return back(vr, "rs-date", { i });
      }
      await track(ctx.callSid, "step", `Order ${id} moved by the caller from ${m.from} to ${to}`, { o: id, from: m.from, to }, "rs-confirm");
      await alertStaff(`Order ${id} was moved by phone from ${m.from} to ${to} by ${who}. Prices stay as booked; please check the delivery and charges.`, sx, ctx.callSid);
      sp(vr, ctx, "rs_moved", { date: spokenDate(to) });
      return back(vr, "menu");
    }
    const c = await rescheduleCheck(id, to, sx);
    if (!c.ok) {
      sp(vr, ctx, "rs_not_free", { date: spokenDate(to) });
      return back(vr, "rs-date", { i });
    }
    await updateSession(ctx.callSid, { data: { rsReq: { orderId: id, to, at: Date.now() } } }, ctx.session);
    await track(ctx.callSid, "step", `Order ${id}: the caller asks to move it to ${to}`, { o: id, to }, "rs-confirm");
    await alertStaff(`${who} asks by phone to move order ${id} to ${to}. The date was free for the whole order when asked. Nothing was changed: please confirm with the caller.`, sx, ctx.callSid);
    sp(vr, ctx, "rs_requested", { date: spokenDate(to) });
    return back(vr, "menu");
  },

  /** Idea #4 (Admin "phoneZipCheck", off): key 1 after the hours checks a ZIP code; no key: the main menu as today. */
  async "zip-check-key"(ctx, vr) {
    const d = ctx.body.Digits;
    await track(ctx.callSid, "step", `ZIP check offer: ${d === "1" ? "check a zip code" : d ? "other key" : "no key"}`, { key: d ?? "" }, "zip-check-key");
    if (d === "1") return back(vr, "zip-check");
    return back(vr, "menu");
  },
  async "zip-check"(ctx, vr) {
    const g = keypad(vr, url("zip-check-got"), { numDigits: 5, timeout: T(vr, "timerPhoneDigits"), ...STAR_NOW });
    sp(g, ctx, "zipchk_enter");
    return back(vr, "menu");
  },
  async "zip-check-got"(ctx, vr) {
    const zip = String(ctx.body.Digits ?? "").replace(/\D/g, "");
    if (String(ctx.body.Digits ?? "").includes("*")) return back(vr, "menu");
    const sx = (await getSettings()) as Record<string, unknown>;
    const a = await zipCheck(zip, sx, calendarNow());
    const [key, vars] = zipAnswerLine(a, sx);
    await track(ctx.callSid, "step", `ZIP check: ${a.kind === "invalid" ? "not a zip code" : a.kind === "no" ? "not delivered" : "delivered"}`, { zip, answer: a.kind }, "zip-check-got");
    sp(vr, ctx, key as PromptKey, vars);
    shortPause(vr);
    if (a.kind === "invalid" && Number(ctx.query.get("n") ?? 0) < 1) return back(vr, "zip-check", { n: 1 });
    return back(vr, "menu");
  },

  /** Older links and voice commands ("operator"): same as key 0. */
  async operator(ctx, vr) {
    return back(vr, "ring", { k: "0" });
  },

  /** After a ring attempt: a finished conversation ends the call; otherwise try the next number, then voicemail. */
  async "operator-done"(ctx, vr) {
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    // Abraham, Nov 14, 2026, every line: staff pressed 2 = pass the call on to the next number or round, exactly like
    // no answer; voicemail only after the last round. Checked first: Twilio may report that leg as completed.
    const rejectedAt = ctx.session?.data.rejectedAt;
    const acceptedAt = Number(ctx.session?.data.acceptedAt ?? 0);
    // Deep check M18: a staff member who pressed 1 took the call; the conversation is what ended. Board item 5 (Nov 29,
    // 2026): in either order (another phone's "press 2" can arrive after the "press 1"); both marks are cleared below
    // at the end of every ring round, so a press 1 from an earlier round never counts
    const rejected = Boolean(rejectedAt && Date.now() - rejectedAt < T(vr, "timerStaffPassMinutes") * 60_000) && !acceptedAt; // item 9: Admin, 10
    if (rejectedAt || acceptedAt) await updateSession(ctx.callSid, { data: { rejectedAt: undefined, acceptedAt: undefined } }, ctx.session);
    const settings = await getSettings();
    const list = ringListFor(settings, k, ctx.session?.data.ringFirst);
    // Deep check Nov 29 08:58 D2: with the press-1 announcement on, a call counts as taken only after a press 1. A staff
    // phone that answered and pressed nothing (its own voicemail picked up) ends with the announcement's hang-up, which
    // Twilio also reports as completed: that is no answer (next number, round, then voicemail), never a conversation.
    if (!rejected && ctx.body.DialCallStatus === "completed" && (!list.accept || acceptedAt)) {
      await updateSession(ctx.callSid, { data: { staffTalked: true } }, ctx.session); // T5: never a missed call after this
      vr.hangup();
      return vr;
    }
    const i = Number(ctx.query.get("i") ?? -1);
    const next = i + 1;
    const steps = ringSteps(settings, k, ctx.from, ctx.session?.data.ringFirst);
    // Customer service (Abraham, Nov 25, 2026, 4:14 PM): every call lasts its full ring time; a call that ends early
    // (rejected, key 2, busy, failed) is waited out with the same ringing, then a new call
    // New plan 9A item 9: the lines that wait out a short call are chosen in Admin (customer service, ring key 4, today)
    if (waitOutLines(settings).includes(k) && ctx.query.get("w") !== "1" && i >= 0 && list.targets.length) {
      const can = ringableTargets(list, ctx.from);
      const ring = ringStepPhones(list.mode, can, i, false);
      const perCall = Math.max(...ring.map((t) => t.ringSeconds));
      const started = Number(ctx.session?.data.ringStart ?? 0);
      const elapsed = started ? Math.floor((Date.now() - started) / 1000) : perCall;
      if (elapsed < perCall) {
        for (let sec = Math.max(0, elapsed); sec < perCall; sec++) vr.play(`${config.baseUrl()}/audio/${sec % 6 < 2 ? "ring-on-1s" : "ring-off-1s"}.wav`); // US ringing: 2 s on, 4 s off
        return back(vr, "operator-done", { i, k, w: 1, r: rejected ? 1 : undefined });
      }
    }
    if (next > 0 && next < steps && (await lineRingsNowFor(k, settings))) {
      await updateSession(ctx.callSid, { data: { ringStart: Date.now() } }, ctx.session);
      return dialTargets(vr, list, k, next, ctx.session?.fromNumber ?? ctx.from);
    }
    // Abraham's missed-call line, then straight to the voicemail beep
    await updateSession(ctx.callSid, { data: { missed: rejected || ctx.query.get("r") === "1" ? "rejected" : "no_answer" } }, ctx.session); // dashboard: missed call
    return back(vr, "voicemail", { x: k }); // passed (2) or no answer on every number and round: the extension's voicemail
  },

  /**
   * Plays only to the staff member who answered; the caller keeps hearing ringing meanwhile. Abraham's approved
   * announcement with the extension number and its name from Admin: press 1 to take the call, 2 to pass it on.
   */
  async whisper(ctx, vr) {
    const settings = await getSettings();
    const k = (RING_KEYS as readonly string[]).includes(ctx.query.get("k") ?? "") ? (ctx.query.get("k") as RingKey) : "0";
    const text = staffAnnouncement(k, extensionName(settings, k), settings[`ringAnnounce${k}`], {
      withNumber: promptText(ctx.prompts, "staff_whisper"),
      noNumber: promptText(ctx.prompts, "staff_whisper_no_number"),
    }, extensionNumber(settings, k));
    const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerStaffAccept"), action: url("whisper-accept"), method: "POST" });
    say(g, text);
    const again = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: T(vr, "timerStaffAcceptAgain"), action: url("whisper-accept"), method: "POST" });
    say(again, text);
    vr.hangup(); // no answer from the staff member (or their voicemail): this leg ends and routing moves on
    return vr;
  },

  async "whisper-accept"(ctx, vr) {
    if (ctx.body.Digits === "1") {
      // Deep check M18 (Nov 27, 2026): in "ring all", someone took the call; remembered on the caller's call so an
      // earlier "press 2" from another staff phone can't send the caller back to ringing after the conversation
      const parent = ctx.body.ParentCallSid;
      if (parent) {
        const s = await getSession(parent);
        // new plan RS #26-28: who took the call and when, kept for the call log and statistics
        if (s) await updateSession(parent, { data: { acceptedAt: Date.now(), answeredAt: s.data.answeredAt ?? Date.now(), answeredBy: s.data.answeredBy ?? (usPhone(ctx.body.To ?? ctx.body.Called ?? null) ?? undefined) } }, s);
      }
      return vr; // empty response = connect the caller
    }
    // Abraham (Nov 14, 2026): press 2 passes the call on to the next number or round (voicemail only after the last
    // round). Marked on the caller's call, so the next step moves on whatever Twilio reports for this leg.
    const parent = ctx.body.ParentCallSid;
    if (ctx.body.Digits === "2" && parent) {
      const s = await getSession(parent);
      if (s) await updateSession(parent, { data: { rejectedAt: Date.now() } }, s);
    }
    vr.hangup();
    return vr;
  },

  async "voicemail-offer"(ctx, vr) {
    if (ctx.body.Digits === "1") return back(vr, "voicemail");
    return back(vr, "menu");
  },

  /**
   * Voicemail (Abraham, Nov 11, 2026), every box: the approved greeting, the tone, then recording. The caller hangs
   * up or presses # to finish. Extension keys use their own box (x = the key); key 0, 9 and the rest use Main.
   */
  async voicemail(ctx, vr) {
    let x = ctx.query.get("x");
    // Deep check Nov 29 03:00 T19: key 9 (a message box only) stays key 9 for the missed-call rule when its own box is
    // switched off and Main takes the message (never a missed-call alert from key 9)
    const entry = x;
    let box = await vmBox(x);
    if (!box.enabled && x) {
      // Batch 3 item 26b (Nov 25, 2026): a switched-off extension box uses the Main box, with its greeting
      const main = await mainBox();
      if (main.enabled) {
        box = main;
        x = null;
      }
    }
    if (!box.enabled && !x) {
      const main = await mainBox(); // a box that falls back to Main (key 0, 9 and the rest) is only off if Main is off
      if (main.enabled) box = main;
    }
    if (!box.enabled) {
      // Abraham y, Nov 27, 2026, 10:34 AM ET: the main voicemail is switched off too: the safety line, then hang up
      await track(ctx.callSid, "step", "Voicemail switched off (and the main voicemail too): safety line, call ended").catch(() => undefined);
      sp(vr, ctx, "voicemail_off");
      vr.hangup();
      return vr;
    }
    await updateSession(ctx.callSid, { outcome: ctx.session?.outcome === "carted" ? "carted" : "voicemail", data: { vmEntry: (entry === "9" ? "9" : x) ?? undefined, vmReached: true } }, ctx.session);
    // Deep check Nov 29 08:58 D13 (T20 completed): the greeting follows the line the caller rang, also when that line's
    // own box is off and Main takes the message (key 9 keeps Main's greeting then, T19)
    return vmGreetingThenTone(vr, ctx, box, x, await vmGreetingFor(box.id, x ?? (entry !== "9" ? entry : null), ctx.prompts));
  },

  /** A key during the Shabbes / Yom Tov closed message: pound or the end = the tone; any other key = the message again. */
  async "closed-key"(ctx, vr) {
    const d = ctx.body.Digits ?? "";
    const n = Number(ctx.query.get("n") || 0);
    if (d && n < VM_GREETING_REPLAYS(vr)) {
      // Deep check Nov 30 15:00 C12: in the 15 minutes before candle lighting the message was played by the cut-off (not
      // yet the lock), so it plays again from the same cut-off, never straight to the tone
      const { cut } = await phoneCutoff();
      const again = await hotlineClosed(ctx, vr, n + 1, cut.cut ? { locked: true, reason: cut.reason, opensAt: cut.opensAt } : undefined);
      if (again) return again;
    }
    const live = await vmBoxLive("9");
    if (!live.box.enabled) return vmOffLine(ctx, vr); // T17: box 9 and Main both switched off
    return vmRecord(vr, live.box, "closed");
  },

  /**
   * A key during a voicemail greeting (Hark for Abraham, Nov 19, 2026): pound skips to the tone (the only skip). The
   * greeting has no keys, so any other key is not acted on: the greeting starts over. Staff access (star 7 4, general
   * voicemail only, never announced) stays as before.
   */
  async "vm-greeting-key"(ctx, vr) {
    const x = ctx.query.get("x");
    const d = ctx.body.Digits ?? "";
    if (d === accessCodeOf(ctx) && x === "9" && vmAccessActive()) return back(vr, "vm-start"); // the full voicemail (Nov 23, 2026)
    const box = await vmBox(x);
    const n = Number(ctx.query.get("n") || 0);
    // pound (no other key) or the greeting ended: the tone. Another key: the greeting again (at most 3 times).
    if (!d || n >= (VM_RULES.get(vr)?.boxes[String(box.id)]?.restarts ?? VM_GREETING_REPLAYS(vr))) return vmRecord(vr, box, x); // item 20: per box
    const gq = ctx.query.get("g");
    const greet = gq && gq in PROMPTS ? (gq as PromptKey) : await vmGreetingFor(box.id, x, ctx.prompts);
    return vmGreetingThenTone(vr, ctx, box, x, greet, n + 1);
  },

  /* ---- Staff voicemail access by phone (Abraham, Nov 13, 2026; preview only; every line a draft) ---- */

  /* Hotline A item 27 (Dec 1, 2026; cleanup Dec 2): the old staff-access steps (one shared password, its own box menu,
     message playing, password change) were replaced by the full voicemail on Nov 23, 2026 and are removed, with their
     last hand-offs (vma-pin, vma-box): the Owner charge and call-out steps go straight back to the full voicemail. */

  /*
   * Owner custom charge (Abraham, Nov 24, 2026): no amount on our line (Sola PhonePay asks for it itself) and no hold
   * line. The optional order number, then Sola; the charge made during this call to Sola is matched by its time.
   */
  async "vma-charge"(ctx, vr) {
    if (!vmaSignedIn(ctx)) return back(vr, "vm-start");
    const settings = await getSettings();
    if (!phonePayOffered(ctx.session?.fromNumber ?? ctx.from, { ...settings, solaPhonePayOwnerOnly: false })) {
      sp(vr, ctx, "not_valid"); // PhonePay is switched off (or not set up): this key does nothing
      return vmHome(vr, ctx);
    }
    const g = vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerStaffDigits"), action: url("vma-charge-go"), method: "POST", actionOnEmptyResult: true });
    sp(g, ctx, "vma_charge_note", undefined, { draftOk: true });
    return back(vr, "vma-charge-go");
  },

  async "vma-charge-go"(ctx, vr) {
    if (!vmaSignedIn(ctx)) return back(vr, "vm-start");
    // An order number is attached only if it is a real order
    const typed = (ctx.body.Digits || "").replace(/\D/g, "");
    const id = typed ? Number(typed) - ORDER_NUMBER_OFFSET : 0;
    const [order] = id > 0 ? await db.select({ id: orders.id }).from(orders).where(eq(orders.id, id)).limit(1) : [];
    if (ctx.session?.data.recording) {
      try {
        await pauseRecording(ctx.callSid);
      } catch {
        sp(vr, ctx, "vma_charge_back", undefined, { draftOk: true });
        return vmHome(vr, ctx);
      }
    }
    const attempt = await startAttempt(order?.id ?? null, ctx.callSid, 0, "custom");
    await track(ctx.callSid, "vm_access", `Owner custom charge started${order ? ` for order #${orderNumber(order.id)}` : ""} (the amount is typed on Sola's line)`, { attempt: attempt.id });
    const s = await getSettings();
    const digits = buildSendDigits(s.solaPhonePayCustomDigits, { pin: process.env.SOLA_PHONEPAY_PIN ?? "", amountCents: 0, orderNumber: order ? orderNumber(order.id) : "" });
    phonePayDirectDial(vr, { number: s.solaPhonePayNumber, digits, action: url("vma-charge-done", { a: attempt.id, o: order?.id ?? 0 }), digitsUrl: s.phonePayPinOneTimeUrl ? url("pay-digits", oneTimeDigitsParams(attempt.id, "custom")) : null });
    return vr;
  },

  async "vma-charge-done"(ctx, vr) {
    if (ctx.session?.data.recording) await resumeRecording(ctx.callSid).catch(() => null);
    const a = Number(ctx.query.get("a"));
    const o = Number(ctx.query.get("o")) || null;
    // Payments deep check Dec 2 item 4: the check stays inside Twilio's 15 seconds; a slow Sola is finished after the
    // reply and the Owner is emailed the result (the caller hears the same line as today)
    if (a)
      await matchCustomCharge(a, null, o, {
        madeBy: await customChargeMadeBy(ctx.session?.fromNumber ?? ctx.from),
        budgetMs: (await import("@/lib/payment-timing")).paymentTiming("payCheckBudgetMs"),
        onLater: async (r) => {
          const { config } = await import("@/lib/config");
          const to = config.adminEmail();
          if (!to) return;
          const { orderNumber } = await import("@/lib/orders");
          const subject = r.found ? `Hup Up Attractions: hotline custom charge found in Sola${r.orderId ? `, order #${orderNumber(r.orderId)}` : ""}` : "Hup Up Attractions: hotline custom charge NOT found in Sola";
          const text = r.found ? `A custom charge made on the hotline was found in Sola after the call and recorded${r.orderId ? ` on order #${orderNumber(r.orderId)} (${config.baseUrl()}/admin/orders/${r.orderId})` : ""}.` : `A custom charge made on the hotline could not be found in Sola (${r.reason}). Please check Sola and record it by hand if the card was charged.`;
          await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("phone_payment_check", to, subject, text).catch(() => null);
        },
      });
    sp(vr, ctx, "vma_charge_back", undefined, { draftOk: true });
    if (!vmaSignedIn(ctx)) return back(vr, "vm-start");
    return vmHome(vr, ctx);
  },

  /** Call a customer out (Abraham, Nov 15, 2026): the number, then pound; the customer sees (845) 777-7585. */
  "vma-out"(ctx, vr) {
    if (!vmaSignedIn(ctx)) return back(vr, "vm-start");
    if (!callOutActive()) return vmHome(vr, ctx);
    const n = Number(ctx.query.get("n") || 0);
    if (n >= 3) return vmHome(vr, ctx);
    const g = vr.gather({ input: ["dtmf"], finishOnKey: "#", timeout: T(vr, "timerStaffDigits"), action: url("vma-out-dial"), method: "POST" });
    sp(g, ctx, "vma_out_enter");
    return back(vr, "vma-out", { n: n + 1 });
  },

  async "vma-out-dial"(ctx, vr) {
    if (!vmaSignedIn(ctx)) return back(vr, "vm-start");
    if (!callOutActive()) return vmHome(vr, ctx);
    const to = callOutNumber(ctx.body.Digits);
    if (!to) {
      sp(vr, ctx, "vma_out_bad");
      return back(vr, "vma-out");
    }
    await track(ctx.callSid, "vm_access", `Called out to ${to} from voicemail by phone`, { to });
    // Shows (845) 777-7585, or the call-back number set in Admin (deep check A-24: Business Numbers, checked on the
    // Twilio account when saved); after the call, back to the box menu
    const shown = await (async () => {
      try {
        const { businessNumber } = await import("@/lib/business-numbers");
        return businessNumber((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, "callbackCallerId");
      } catch {
        return CALLBACK_CALLER_ID;
      }
    })();
    vr.dial({ callerId: shown, action: ctx.session?.data.vmMine ? url("vm-main", { s: 1 }) : url("vm-start"), method: "POST", timeout: T(vr, "timerCallbackRing") }, to);
    return vr;
  },

  /**
   * The Record action: the caller pressed #, stayed silent, or hung up. Hung up = sent as is. # = the review menu;
   * nothing is sent until they press 1 (or hang up). Nothing recorded = no confirmation, ever.
   */
  async "vm-recorded"(ctx, vr) {
    const b = ctx.body;
    const box = await boxById(Number(ctx.query.get("b")) || null);
    const x = ctx.query.get("x");
    const hungUp = b.Digits === "hangup";
    const has = Boolean(b.RecordingSid && b.RecordingUrl) && Number(b.RecordingDuration || 0) >= 1;
    if (!has) {
      if (hungUp) return vr;
      return back(vr, "vm-none", { b: box.id, x: x ?? undefined }); // never the confirmation
    }
    // Pressing 3 replaced the earlier take
    const previous = ctx.session?.data.vmSid;
    if (previous && previous !== b.RecordingSid) await setRecordingState(previous, "replaced");
    await recordingFinished({
      boxId: box.id,
      callSid: ctx.callSid,
      from: ctx.session?.fromNumber ?? ctx.from,
      recordingSid: b.RecordingSid!,
      recordingUrl: b.RecordingUrl!,
      durationSec: Number(b.RecordingDuration || 0),
      transcribe: ctx.query.get("t") === "1",
      state: hungUp ? "submitted" : "reviewing",
    });
    await updateSession(ctx.callSid, { data: { vmSid: b.RecordingSid, vmUrl: b.RecordingUrl, vmBox: box.id, vmKey: x ?? undefined, leftMessage: true } }, ctx.session);
    if (hungUp) return vr;
    // P83 (Voicemail Boxes page, "Review before sending", on as decided): off = pound sends the message at once
    if (boxRule((await getSettings()) as Record<string, unknown>, box.id).review === false) {
      await setRecordingState(b.RecordingSid!, "submitted");
      sp(vr, ctx, vmSent(x));
      vr.hangup();
      return vr;
    }
    return back(vr, "vm-options");
  },

  /**
   * "Thank you! To send your message, press 1. To listen to it, press 2. To delete and re-record, press 3."
   * Abraham: repeats until the caller presses a valid key or hangs up (hanging up keeps the message).
   */
  "vm-options"(ctx, vr) {
    const g = keypad(vr, url("vm-option"), { numDigits: 1, timeout: T(vr, "timerVoicemailOptions") });
    sp(g, ctx, "vm_options");
    repeatMenu(vr, ctx, "vm-options"); // 3 plays and 20 seconds, then the call ends (the message is kept)
    return vr;
  },

  /** Nothing was recorded (Abraham): "We didn't receive a message. To try again, press 3. Otherwise, you may hang up." */
  "vm-none"(ctx, vr) {
    const b = ctx.query.get("b") ?? undefined;
    const x = ctx.query.get("x") ?? undefined;
    const g = keypad(vr, url("vm-none-choice", { b, x }), { numDigits: 1, timeout: T(vr, "timerVoicemailOptions") });
    sp(g, ctx, "vm_none_retry");
    repeatMenu(vr, ctx, "vm-none", { b, x });
    return vr;
  },

  async "vm-none-choice"(ctx, vr) {
    const b = ctx.query.get("b") ?? undefined;
    const x = ctx.query.get("x") ?? undefined;
    if (ctx.body.Digits === "3") {
      sp(vr, ctx, "vm_rerecord");
      return vmRecord(vr, await boxById(Number(b) || null), x);
    }
    if (ctx.body.Digits) sp(vr, ctx, "not_valid"); // wrong key: the shared line, then the same options again
    return back(vr, "vm-none", { b, x });
  },

  async "vm-option"(ctx, vr) {
    const sid = ctx.session?.data.vmSid;
    if (!sid) return back(vr, "vm-none", { b: ctx.session?.data.vmBox, x: ctx.session?.data.vmKey });
    const d = ctx.body.Digits;
    if (d === "1") {
      const row = await setRecordingState(sid, "submitted");
      const [kept] = row ? [row] : await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, sid)).limit(1);
      if (!kept || kept.state !== "submitted") return back(vr, "vm-none", { b: ctx.session?.data.vmBox, x: ctx.session?.data.vmKey });
      sp(vr, ctx, vmSent(ctx.session?.data.vmKey)); // only once the message is really saved
      vr.hangup();
      return vr;
    }
    if (d === "2") {
      // Played through our own server with the Twilio account login (works even if Twilio locks recordings).
      const [row] = await db.select({ id: schema.voicemails.id }).from(schema.voicemails).where(eq(schema.voicemails.recordingSid, sid)).limit(1);
      if (row) vr.play(voicemailPlayLink(row.id));
      return back(vr, "vm-options");
    }
    if (d === "3") {
      // Hotline A item 20: "delete and re-record" deletes the message now; if the caller then records nothing and hangs
      // up, the deleted message is never sent to staff (it was kept as unconfirmed at the call's end)
      await setRecordingState(sid, "replaced");
      await updateSession(ctx.callSid, { data: { vmSid: undefined, vmUrl: undefined, leftMessage: undefined } }, ctx.session);
      const box = await boxById(ctx.session?.data.vmBox ?? null);
      sp(vr, ctx, "vm_rerecord");
      return vmRecord(vr, box, ctx.session?.data.vmKey ?? null);
    }
    // Wrong key (Abraham, Nov 16, 2026): the shared line, then the same options again
    if (d) sp(vr, ctx, "not_valid");
    return back(vr, "vm-options");
  },

  /** Hotline A item 23: an Admin "Forward the call" key's call ended. Talked: the call ends; busy, no answer or failed:
   *  back to the screen the key was pressed on, so the call never just ends. */
  "forward-done"(ctx, vr) {
    if (ctx.body.DialCallStatus === "completed") {
      vr.hangup();
      return vr;
    }
    const { fwdFrom, ...rest } = Object.fromEntries(ctx.query.entries());
    return back(vr, fwdFrom && fwdFrom in handlers && fwdFrom !== "forward-done" ? fwdFrom : "menu", rest);
  },

  /** Older link: the message was saved when the recording finished. */
  async "voicemail-done"(ctx, vr) {
    vr.hangup();
    return vr;
  },

  /** Twilio recording status callback (no caller on the line; returns empty TwiML). */
  async "vm-recording"(ctx, vr) {
    const b = ctx.body;
    if (b.RecordingStatus === "completed" && b.RecordingSid && b.RecordingUrl && Number(b.RecordingDuration || 0) >= 1) {
      const box = await boxById(Number(ctx.query.get("b")) || null);
      await saveRecording({
        boxId: box.id,
        callSid: ctx.callSid,
        from: ctx.session?.fromNumber ?? ctx.from,
        recordingSid: b.RecordingSid,
        recordingUrl: b.RecordingUrl,
        durationSec: Number(b.RecordingDuration || 0),
        transcribe: ctx.query.get("t") === "1",
        callEnded: ctx.session?.status === "completed" || !ctx.session,
      });
    }
    return vr;
  },

  /** Twilio transcription callback (returns empty TwiML). */
  async "vm-transcription"(ctx, vr) {
    if (ctx.body.RecordingSid) await saveTranscription(ctx.body.RecordingSid, ctx.body.TranscriptionStatus || "failed", ctx.body.TranscriptionText || null);
    return vr;
  },
};

/* ------------------------------------------------------------------ checkout fields */

type Field = "name" | "address" | "email" | "street" | "unit" | "directions";
/** The step before a question, for star (Abraham, Nov 24, 2026: star = go back everywhere). */
function prevStep(f: Field): [string, Record<string, string>] {
  return f === "street" ? ["addr-street", {}] : f === "unit" ? ["addr-street", {}] : f === "address" ? ["ask", { f: "name" }] : ["cart", {}];
}
const FIELDS: Record<
  Field,
  { prompt: PromptKey; hints: string; normalize: (s: string) => string | null; readBack: (v: string) => string; next: string }
> = {
  name: {
    prompt: "ask_name",
    hints: "Friedman, Weiss, Schwartz, Klein, Gross, Teitelbaum, Goldberger, Weinberger, Rosenberg, Stein",
    normalize: (s) => normalizeSpokenName(s) || null,
    readBack: (v) => v,
    next: "addr", // the address: in steps (Abraham, Nov 17, 2026) once approved, else the one question
  },
  street: {
    prompt: "addr_street",
    hints: "Forest Road, Garfield Road, Bakertown Road, Mountain Road, Acres Road, Quickway Road, Seven Springs Road, Schunnemunk Road, Larkin Drive, Satmar Drive, Van Buren Drive",
    normalize: (s) => titleCase(s.replace(/[.,!?;:]+$/g, "").trim()) || null,
    readBack: (v) => v,
    next: "addr-unit-ask",
  },
  unit: {
    prompt: "addr_unit",
    hints: "apartment, unit, suite, A, B, C, 1, 2, 3",
    normalize: (s) => s.replace(/[.,!?;:]+$/g, "").trim().toUpperCase() || null,
    readBack: (v) => v,
    next: "addr-zip",
  },
  directions: {
    prompt: "ask_directions",
    hints: "gate code, park, driveway, backyard, side door",
    normalize: (s) => s.trim().slice(0, 500) || null,
    readBack: (v) => v,
    next: "finalize",
  },
  address: {
    prompt: "ask_address",
    hints: "Kiryas Joel, Monroe, Palm Tree, Forest Road, Garfield Road, Bakertown Road, Mountain Road, Acres Road, Schunnemunk, Quickway Road, Seven Springs Road, Harriman, Chester, Blooming Grove",
    normalize: (s) => normalizeSpokenAddress(s) || null,
    readBack: (v) => v,
    next: "directions", // Abraham, Nov 15, 2026: then any directions for the driver (pound skips)
  },
  email: {
    prompt: "ask_email",
    hints: "at, dot, gmail dot com, yahoo dot com, outlook dot com, hotmail dot com, aol dot com, icloud dot com",
    normalize: normalizeSpokenEmail,
    readBack: (v) => {
      const [user, domain] = v.split("@");
      return `${user.split("").join(" ")}, at ${domain.replace(/\./g, " dot ")}`;
    },
    next: "finalize",
  },
};

/* ------------------------------------------------------------------ dispatcher */

/** Star from an item's step: one menu back, the item's list (its category), else the bookings menu. */
async function starToCategory(vr: VR, productId: number) {
  const p = productId ? await getProduct(productId) : null;
  return p ? back(vr, "category", { c: p.categoryId }) : back(vr, "book");
}

/** The caller's phone (E.164), for the card payment limits. */
function callerPhoneOf(ctx: { session?: { fromNumber?: string | null } | null; from: string | null }): string | null {
  return toE164(ctx.session?.fromNumber ?? ctx.from ?? "") || null;
}

// Deep check 06:00 M41: "pay-leg-wait" runs on our call to Sola (not the caller's), so it never makes a caller session
const STAFF_LEG_ACTIONS = new Set(["whisper", "whisper-accept", "music", "pay-leg", "pay-leg-wait", "pay-leg-status", "pay-digits", "staff-leg", "staff-leg-accept", "staff-leg-status"]); // music: wait music pieces, not a step of the caller's journey

/** What a key set in Admin does (Nov 26, 2026). */
async function ownKey(ctx: Ctx, vr: VR, screen: string, k: KeyDef) {
  const here = Object.fromEntries(ctx.query.entries());
  const a = k.action;
  // On the Owner's own screen (new plan 9C item 19) "this screen again" is the own-screen step
  const again = () => (screen.startsWith("own:") ? back(vr, "own-screen", { s: screen.slice(4) }) : back(vr, screen, here));
  switch (a.type) {
    case "screen":
      if (a.target.startsWith("own:")) return back(vr, "own-screen", { s: a.target.slice(4) });
      return back(vr, (GO_TO_SCREENS as readonly string[]).includes(a.target) ? a.target : "menu");
    case "ring":
      return back(vr, "ring", { k: (RING_KEYS as readonly string[]).includes(a.ext) ? a.ext : "0" });
    case "voicemail":
      // Deep check Nov 30 W (V6 rest): a missed-call alert from this box names its line, as a ringing key does
      if ((RING_KEYS as readonly string[]).includes(a.box)) await updateSession(ctx.callSid, { data: { ringLine: a.box } }, ctx.session);
      return back(vr, "voicemail", { x: a.box });
    case "play":
      for (const ref of a.lines) playRef(vr, ctx, ref);
      return again();
    case "text": {
      const to = toE164(ctx.session?.fromNumber ?? ctx.from);
      const r = to && a.text.trim() ? await sendMessage({ to, body: a.text, ...(a.picture ? { mediaUrls: [a.picture] } : {}), kind: "system", event: "menu_key_request", callSid: ctx.callSid }) : null;
      await track(ctx.callSid, "step", r?.sent ? `Texted the caller (key ${k.key} on ${screen})` : `Text not sent (key ${k.key} on ${screen})`, { to });
      return again();
    }
    case "forward": {
      const n = toE164(a.phone);
      if (!n) return again();
      // Audit C1: a staff phone on Do Not Disturb is never rung, also by a screen key that forwards to it; as no answer
      // (busy or no answer comes back to the same screen)
      if (dndPhones((await getSettings()) as never).has(n)) {
        await track(ctx.callSid, "step", `Forward not rung: that phone is on Do Not Disturb (key ${k.key} on ${screen})`, {});
        return back(vr, "forward-done", { ...here, fwdFrom: screen.startsWith("own:") ? "own-screen" : screen });
      }
      // Hotline A item 23: busy or no answer used to end the call (the Dial had no next step); now the caller comes
      // back to the same screen (its own lines play again)
      vr.dial({ callerId: staffCallerId(ctx.session?.fromNumber ?? ctx.from), action: url("forward-done", { ...here, fwdFrom: screen.startsWith("own:") ? "own-screen" : screen }), method: "POST" }, n);
      return vr;
    }
    case "item": {
      const day = ctx.session?.data.day;
      return day ? sameDayItem(ctx, vr, a.productId, day) : back(vr, "date", { p: a.productId });
    }
    case "back":
      return handlers[ctx.action]({ ...ctx, body: { ...ctx.body, Digits: "*" } }, vr);
    // New plan 3D item 4 (only with the Owner's switch on; see loadEditor)
    case "category":
      return back(vr, "category", { c: a.categoryId });
    case "hangup":
      if (a.line) playRef(vr, ctx, a.line);
      await track(ctx.callSid, "step", `Hung up (key ${k.key} on ${screen})`, {});
      vr.hangup();
      return vr;
  }
}

/** Every phone step's name (the baseline snapshot test and the Admin screen inventory read it). */
export const handlerNames = () => Object.keys(handlers);

/**
 * Hark's 2nd phone check, B11: a database or server problem in the set-up of a step (settings, prompts, session) gets
 * our own tech_error line and a hang-up, never Twilio's "An application error has occurred".
 */
/**
 * Where a card payment on the phone goes for this caller (Abraham, Nov 15, 2026 card plan): Stripe's keypad, Sola
 * PhonePay, or null (not offered: the payment link). One rule for checkout and the star key on box 141 (deep check M6).
 */
/** Q19: the line before the payment link near the cut-off, played only once Abraham approves its words (Admin). */
async function cardCutoffLine(ctx: Ctx, vr: VR) {
  if (promptWaiting(ctx.prompts, "card_cutoff_soon")) return;
  // Deep check Dec 2 item 14: the line names the day (spoken "Shabbes" or "Yom Tov"), never the written "Shabbos"
  const reason = await (await import("@/lib/payments-closed")).cardPayStopsSoonFor();
  if (reason) sp(vr, ctx, "card_cutoff_soon", { reason });
}

type CardGroup = Awaited<ReturnType<typeof getPaymentGroup>>;
const settingsRecord = async () => (await getSettings()) as unknown as Record<string, unknown>;
/**
 * Books request B-20, phone (Dec 3, 2026): paid in full (today), or confirmed at the deposit while the phone deposit is
 * live (Admin "Phone Card Payment Takes the Deposit" on, deposits on, the spoken deposit line approved). Off: group.paid.
 */
async function paidOnPhone(ctx: Ctx, group: CardGroup): Promise<boolean> {
  if (!group) return false;
  if (group.paid) return true;
  return phonePaidEnough(group, await settingsRecord(), ctx.prompts);
}
/** B-20 phone: what the phone card payment charges (the deposit still missing while live; else the amount due, today). */
async function phoneCharge(ctx: Ctx, group: NonNullable<CardGroup>): Promise<number> {
  return phoneChargeCents(group, await settingsRecord(), ctx.prompts);
}
/** B-20 phone: the approved deposit line before the card (nothing while the phone charges the whole amount). */
async function depositLine(ctx: Ctx, target: VR | Gather, group: NonNullable<CardGroup>) {
  const w = phoneDepositWords(group, await settingsRecord(), ctx.prompts);
  if (!w) return;
  return void sp(target, ctx, "pay_deposit_line", { deposit: spokenMoney(w.depositCents), balance: spokenMoney(w.balanceCents), date: spokenDate(w.dueDate) });
}

/**
 * Q22: Sola PhonePay could not be reached on either number. Stripe backup On (keys saved, the failure switched on in
 * Admin), the payment subaccount set up, the Stripe keypad tries not used up and Sola has nothing paid or going for the
 * order: true = the Stripe keypad. Every Sola failure is logged and the Owner emailed (at most every 30 minutes).
 */
async function stripeBackupRoute(ctx: Ctx, o: number, status: string): Promise<boolean> {
  const sb = await import("@/lib/stripe-backup");
  const failure = status === "no-answer" ? "timeout" : "down";
  const b = await sb.getBackup();
  const { phonePayConfigured } = await import("@/lib/phone-pay");
  const handoffs = Number(ctx.session?.data.stripeHandoffs ?? 0);
  const { MAX_TRIES: perHandoff } = await import("@/lib/stripe-pay-voice");
  const use =
    b.on &&
    sb.backupReadyFrom(b).ready &&
    sb.switchesFor(b, failure) &&
    phonePayConfigured() &&
    handoffs * perHandoff < phonePayLimits(await getSettings()).triesPerCall &&
    !(await sb.solaPaidOrPending(o));
  await sb.solaFailed("phone", failure, { orderId: o, backupUsed: use });
  if (use) await track(ctx.callSid, "step", `Sola's payment line did not answer (${status}): Stripe backup, card by keypad (order #${orderNumber(o)})`).catch(() => undefined);
  return use;
}

async function cardPayRoute(ctx: Ctx, caller: string | null | undefined): Promise<"pay-keypad" | "phonepay-go" | null> {
  // Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): no new card payment in the last minutes before the Shabbos cut-off: the link
  if (await (await import("@/lib/payments-closed")).cardPayStopsSoon()) return null;
  // the closing line's key 1 (Abraham, Dec 1, 2026): the payment link only, never a card payment
  if (ctx.session?.data.closingLink && (await phoneCutoff()).cut.cut) return null;
  const payCfg = await getSettings();
  if (payCfg.phoneCardProvider === "stripe") {
    const mode = stripePhonePayMode(process.env, payCfg);
    // Phone pass 2 #3: the same limits as Sola: the tries per call (each hand-off to the Stripe keypad, whose own
    // retries are counted inside it) and the per-number block, so the line can't be used to try card after card
    // Board item 4 (Nov 29, 2026): each hand-off allows MAX_TRIES card tries inside the keypad, so a new hand-off is
    // allowed only while hand-offs x MAX_TRIES is below the tries per call (3 tries per call = one hand-off, not 9 cards)
    const handoffs = Number(ctx.session?.data.stripeHandoffs ?? 0);
    const { MAX_TRIES: perHandoff } = await import("@/lib/stripe-pay-voice");
    if (handoffs * perHandoff >= phonePayLimits(payCfg).triesPerCall || (await isPhonePayBlocked(callerPhoneOf(ctx)))) return null;
    return keypadPayFor(caller, mode, process.env, payCfg.paymentTestNumbers, String((payCfg as Record<string, unknown>).ownerPhoneFallback ?? "")) && PAY_PROMPTS.every((k) => mode !== "live" || !promptWaiting(ctx.prompts, k)) ? "pay-keypad" : null;
  }
  if (phonePayOffered(caller, payCfg) && !(await isPhonePayBlocked(callerPhoneOf(ctx))) && (payCfg.solaPhonePayOwnerOnly || PHONEPAY_PROMPTS.every((k) => !promptWaiting(ctx.prompts, k)))) return "phonepay-go";
  return null;
}

/** Item 9: the ring lines (by key) that wait out a call ended early with ringing, from Admin (phoneWaitOutLines). */
function waitOutLines(settings: Record<string, unknown>): string[] {
  const raw = String(settings.phoneWaitOutLines ?? "4");
  return raw.split(/[\s,]+/).filter((k) => (RING_KEYS as readonly string[]).includes(k));
}

/**
 * New plan 9C item 31 (Abraham, Dec 2, 2026): a step that fails gets the line and action from Phone settings > Errors.
 * Default (today): tech_error, the goodbye lines and a hang-up. Any other action goes there with er=1, so a second
 * failure in the same call (the database still down) always hangs up and never loops.
 */
/** PH-30: this call's paid order number, spoken (null when nothing was paid, or it cannot be read in the error path). */
async function paidOrderNumberOf(callSid: string): Promise<string | null> {
  try {
    const s = await getSession(callSid);
    const o = s?.orderId;
    if (!o) return null;
    const group = await getPaymentGroup(o);
    if (!group?.paid || group.orders.some((x) => x.order.status === "NEEDS_ATTENTION")) return null;
    return spokenDigits(orderNumber(o));
  } catch {
    return null;
  }
}

async function errorEnding(err: VR, ctx: Omit<Ctx, "session">) {
  const st = (await getSettings().catch(() => ({}))) as Record<string, unknown>;
  if (!VOICE_OF.has(err)) VOICE_OF.set(err, { voice: typeof st.hotlineVoice === "string" && st.hotlineVoice.trim() ? safeVoice(st.hotlineVoice) : null, rate: voiceRate(st.hotlineVoiceRate) });
  const e = errorSteps(st);
  const line = e.line in PROMPTS ? e.line : "tech_error";
  // PH-30: the card was already approved on this call: the Owner's choice (today: the lines below, as before payment)
  const paidNumber = String(st.errorAfterPaid ?? "today") === "today" ? null : await paidOrderNumberOf(ctx.callSid);
  if (paidNumber) {
    const own = String(st.errorAfterPaid) === "own_words" && !promptWaiting(ctx.prompts, "tech_error_paid");
    if (own || String(st.errorAfterPaid) === "approved") {
      sp(err, ctx, own ? "tech_error_paid" : "phonepay_approved", { number: paidNumber });
      sp(err, ctx, BYE_FOR_NOW_KEY);
      err.hangup(); // never back to a payment step: the card is not charged again
      await track(ctx.callSid, "step", "System error after the payment was approved: the approved line, call ended").catch(() => undefined);
      return;
    }
  }
  const again = !!ctx.query?.get("er");
  if (e.action === "hangup" || again) {
    sp(err, ctx, line as PromptKey);
    sp(err, ctx, "goodbye_thanks_calling"); // Abraham, Nov 27, 2026: the before-payment goodbye, then hang up
    sp(err, ctx, BYE_FOR_NOW_KEY); // decision 45 (Abraham, Nov 29, 2026, 10:14 PM): the shared "Bye for now!" recording
    err.hangup();
    return;
  }
  await errorRedirect(err, ctx, line, e.action, "System error");
}
/**
 * Deep check Dec 2 item 4 (H): Twilio waits 15 seconds for a step, then plays its own error and hangs up. With
 * phoneStepDeadlineSeconds set (0 = off, today), a step still working at that time answers on its own: a short pause
 * and the same step once more (rt=1); a cart or payment step goes to the cart instead (never added or charged twice);
 * a second slow answer (rt=1) plays the system error lines. The slow run keeps going (`keep` lets the route finish it).
 */
const NO_REPEAT = (action: string) => CART_ADD_ACTIONS.has(action) || /^(pay|phonepay|paylink|finalize|sola|card)/.test(action);
export async function handleVoiceWithDeadline(input: Omit<Ctx, "session" | "prompts">, keep: (p: Promise<unknown>) => void = () => undefined): Promise<string> {
  const run = handleVoice(input);
  const st = (await getSettings().catch(() => ({}))) as Record<string, unknown>;
  const n = Number(st.phoneStepDeadlineSeconds ?? 0);
  const secs = Number.isFinite(n) && n >= 1 && n <= 14 ? n : 0;
  if (!secs) return run;
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), secs * 1000)));
  const xml = await Promise.race([run, late]).finally(() => clearTimeout(timer));
  if (xml !== null) return xml;
  void keep(run.catch(() => undefined)); // the slow step still finishes after the answer
  console.error(`[voice] step over deadline: ${input.action} ${Date.now() - started} ms`);
  const vr = new twilio.twiml.VoiceResponse();
  if (input.query.get("rt") === "1") {
    const prompts = await loadPromptOverrides().catch(() => ({}) as PromptOverrides);
    await errorEnding(vr, { ...input, prompts });
    return vr.toString();
  }
  vr.pause({ length: 1 });
  if (NO_REPEAT(input.action)) vr.redirect({ method: "POST" }, url("cart", { rt: 1 }));
  else {
    const q = Object.fromEntries(input.query.entries()) as Record<string, string>;
    vr.redirect({ method: "POST" }, url(input.action, { ...q, rt: 1 }));
  }
  return vr.toString();
}

async function errorRedirect(vr: VR, ctx: Omit<Ctx, "session">, line: string, action: ErrorAction, why: string) {
  // PH-21 (Admin "wentWrongMode"): went_wrong says "Let us head back to the main menu". With another action chosen in
  // Phone settings > Errors: "today" plays it as is; "menu" goes to the main menu as the words say; "plain" plays the
  // draft "Sorry, something went wrong." instead (today's until approved)
  if (line === "went_wrong" && action !== "menu") {
    const mode = String(((await getSettings()) as Record<string, unknown>).wentWrongMode ?? "today");
    if (mode === "menu") action = "menu";
    else if (mode === "plain" && !promptWaiting(ctx.prompts, "went_wrong_plain")) line = "went_wrong_plain";
  }
  if (line) sp(vr, ctx, line as PromptKey);
  await track(ctx.callSid, "step", `${why}: ${action === "voicemail" ? "voicemail" : action === "operator" ? "ring the operator" : action === "menu" ? "the main menu" : "call ended"}`).catch(() => undefined);
  if (action === "operator") vr.redirect({ method: "POST" }, url("ring", { k: "0", er: "1" }));
  else if (action === "voicemail") vr.redirect({ method: "POST" }, url("voicemail", { er: "1" }));
  else if (action === "menu") vr.redirect({ method: "POST" }, url("menu", { er: "1" }));
  else vr.hangup();
}

/**
 * Item 44: a star screen's answer (ks=1). Star (Twilio's FinishedOnKey) reaches the step as a star key, so its own star
 * rule goes back at once. No key at all: the screen's own no-key step, exactly what Twilio ran before (nk).
 */
function starKeys(raw: Omit<Ctx, "session" | "prompts">): Omit<Ctx, "session" | "prompts"> | string {
  if (raw.query.get("ks") !== "1") return raw;
  const query = new URLSearchParams(raw.query);
  const nk = query.get("nk");
  query.delete("ks");
  query.delete("nk");
  const digits = raw.body.Digits ?? "";
  const star = raw.body.FinishedOnKey === "*";
  if (!digits && !star) {
    const out = new twilio.twiml.VoiceResponse();
    out.redirect({ method: "POST" }, nk && nk.startsWith(`${config.baseUrl()}/api/voice/`) ? nk : url("menu"));
    return out.toString();
  }
  return { ...raw, query, body: star && !digits.includes("*") ? { ...raw.body, Digits: `${digits}*` } : raw.body };
}
/** Item 44: each star screen's no-key step (the Redirect after its key wait) goes on its action as nk. */
function starFallthrough(xml: string): string {
  if (!xml.includes("ks=1")) return xml;
  return xml.replace(/(<Gather [^>]*action="[^"]*?ks=1)("[^>]*>[\s\S]*?<\/Gather>)(<Redirect method="POST">([^<]+)<\/Redirect><\/Response>)$/, (_m, a: string, b: string, red: string, u: string) => `${a}&amp;nk=${encodeURIComponent(u.replace(/&amp;/g, "&"))}${b}${red}`);
}

export async function handleVoice(input: Omit<Ctx, "session" | "prompts"> & { editorOverride?: Editor }): Promise<string> {
  // Ideas #1 and #2 read the settings once here; a failed load is kept and thrown inside the step's own try below, so
  // it still ends with the tech_error line and a hang-up (Hark's B11), never a normal step with every option off
  let settingsError: unknown = null;
  const st = (await getSettings().catch((e) => {
    settingsError = e;
    return {};
  })) as Record<string, unknown>;
  // Idea #2 (Admin "phoneRepeatKey", off): the repeat key on a screen that does not use it plays the screen again
  let rpt: { key: string; count: number } | null = null;
  if (!settingsError && (input.query.has("rp") || input.query.has("rn"))) {
    const query = new URLSearchParams(input.query);
    const t = repeatTarget({ action: input.action, query, digits: input.body.Digits ?? "" }, st, config.baseUrl());
    input = { ...input, query };
    if (t) {
      await track(input.callSid, "step", "Repeat key: screen played again", { n: t.count }, input.action).catch(() => undefined);
      const out = new twilio.twiml.VoiceResponse();
      out.redirect({ method: "POST" }, t.url);
      return out.toString();
    }
  }
  let speak: "off" | "main_menu" | "every_menu" = "off";
  {
    const k = repeatKey(st);
    if (k) rpt = { key: k, count: Number(input.query.get("rn") ?? 0) || 0 };
    speak = speakMode(st);
  }
  // Idea #1 (Admin "phoneSpeakKeys", off): a key said on a one-key menu counts as that key; anything else as no key
  if (input.query.get("sk") === "1") {
    const query = new URLSearchParams(input.query);
    query.delete("sk");
    const said = !input.body.Digits && input.body.SpeechResult ? saidKey(input.body.SpeechResult) : null;
    if (said) await track(input.callSid, "step", `Key said: ${said}`, { heard: input.body.SpeechResult ?? "" }, input.action).catch(() => undefined);
    const { SpeechResult: _heard, ...rest } = input.body;
    input = { ...input, query, body: said ? { ...rest, Digits: said } : rest };
  }
  const keyed = starKeys(input);
  if (typeof keyed === "string") return keyed;
  const raw = { ...input, ...keyed };
  const began = Date.now();
  // deep check Dec 2 item 28: slow steps and caught errors are kept for System status (both off by default)
  const note = (error?: unknown) => import("@/lib/phone-health").then((m) => m.noteStep({ callSid: raw.callSid, action: raw.action, ms: Date.now() - began, ...(error ? { error: (error as Error)?.message ?? String(error) } : {}) })).catch(() => false);
  try {
    if (settingsError) throw settingsError;
    const opts: CallOpts = { dateYear: "never" }; // P14: filled from the step's own settings load (a failed load stays the tech_error ending)
    let xml = starFallthrough(await CALL_OPTS.run(opts, () => handleVoiceInner(raw)));
    if (speak !== "off") xml = addSpeech(xml, speak);
    if (rpt) xml = addRepeat(xml, { base: config.baseUrl(), action: raw.action, query: raw.query, key: rpt.key, count: rpt.count, noRepeat: NO_REPEAT(raw.action) });
    // Google speech: the streams this reply opened, kept on the call so the next step stops any that got no answer
    const opened = OPEN_STREAMS.get(raw);
    if (opened && raw.callSid !== "unknown") await updateSession(raw.callSid, { data: { sttOpen: opened } }).catch(() => undefined);
    await note();
    return xml;
  } catch (e) {
    console.error("IVR set-up error", raw.action, e);
    await note(e);
    const err = new twilio.twiml.VoiceResponse();
    // Deep check Nov 30 W (decision 45 rest): the recordings are used when they can still be read (they played in the
    // computer voice, the shared "Bye for now!" too); nothing read = the computer voice, as before
    const prompts = await loadPromptOverrides().catch(() => ({}) as PromptOverrides);
    await errorEnding(err, { ...raw, prompts });
    return err.toString();
  }
}

/**
 * Phone audit (Dec 3, 2026): a date value that is not a real day (a tampered or cut-off link) is dropped before the
 * step runs, so the step takes its usual "nothing there" path instead of the technical-error goodbye. ("p" and "c" also
 * carry words on some steps, so an item or category number that is not one is caught where it is looked up.)
 */
/** A category number from a step's link; one that is not a number = 0 (no such category, never a database error). */
function catNum(v: string | null): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0;
}
/** The value when it is a real calendar day (YYYY-MM-DD), else null. */
function isoDay(v: string | null | undefined): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v ? v : null;
}
let SPEECH_ENGINE: typeof import("@/lib/speech-engine") | null = null;
/** Google speech: the stream names one reply opened (keyed by the request), and whether the call had any open. */
const OPEN_STREAMS = new WeakMap<object, string[]>();

function cleanQuery(q: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(q);
  const d = out.get("d");
  if (d && !isoDay(d)) out.delete("d");
  return out;
}

async function handleVoiceInner(raw: Omit<Ctx, "session" | "prompts"> & { editorOverride?: Editor }): Promise<string> {
  const { editorOverride, ...input } = raw;
  const vr = new twilio.twiml.VoiceResponse();
  // Hotline Deep Check A item 59 (Dec 2026): every key wait a step makes (not only those made through keypad()) is
  // "the last key wait", so lines the Owner added at the end of a screen play there; the main menu and about 8 other
  // screens build their own key wait and never played them
  const gather0 = vr.gather.bind(vr);
  // Google speech (Abraham, Dec 3, 2026, 8:34 PM; Admin "Speech Recognition", Twilio = today): a speaking step streams
  // the caller's side to Google while its own Twilio speech gather runs as today (no new words, same tone); the answer
  // carries the stream's name (gs) so the next request can use Google's words, with Twilio's as the backup
  let speechEngine: "google" | "twilio" = "twilio";
  vr.gather = ((attrs?: Parameters<typeof gather0>[0]) => {
    if (speechEngine === "google" && attrs?.action && [attrs.input].flat().some((i) => String(i).includes("speech"))) {
      const se = SPEECH_ENGINE!;
      const name = se.streamName();
      const st = vr.start().stream({ url: process.env.STT_STREAM_URL!, track: "inbound_track", name });
      st.parameter({ name: "callSid", value: input.callSid });
      st.parameter({ name: "name", value: name });
      st.parameter({ name: "token", value: se.streamToken(input.callSid, name) });
      st.parameter({ name: "hints", value: se.streamHints(attrs.hints) });
      st.parameter({ name: "back", value: `${config.baseUrl()}/api/voice-stt-audio` });
      attrs = { ...attrs, action: se.withStreamParam(attrs.action, name) };
      OPEN_STREAMS.set(raw, [...(OPEN_STREAMS.get(raw) ?? []), name]);
    }
    const g = gather0(attrs);
    LAST_GATHER.set(vr, g);
    GATHER_OF.set(g, vr);
    return g;
  }) as typeof vr.gather;
  const allSettings = (await getSettings()) as Record<string, unknown>;
  {
    // Google speech: this request's engine (Twilio unless chosen and set up), and a speaking step's answer matched to
    // its stream: Google's words when they came in time, otherwise Twilio's (the fallback is in the history)
    const mode = String(allSettings.speechRecognition ?? "twilio");
    const gs = input.query.get("gs");
    if (mode !== "twilio" || gs) SPEECH_ENGINE = await import("@/lib/speech-engine");
    if (mode !== "twilio") speechEngine = await SPEECH_ENGINE!.engineForRequest(allSettings);
    if ((mode !== "twilio" || gs) && SPEECH_ENGINE && input.callSid !== "unknown") {
      // a stream whose step ended without its answer (a repeat, a redirect) is stopped and never typed up, so a call
      // never collects open streams (Twilio allows only a few at once) and Google is never paid for it
      const open = ((await getSession(input.callSid).catch(() => null))?.data?.sttOpen) ?? [];
      const left = open.filter((n) => n !== gs);
      if (left.length) await SPEECH_ENGINE.abandonStreams(input.callSid, left).catch(() => undefined);
      if (open.length) OPEN_STREAMS.set(raw, []);
    }
    if (gs) {
      const q = new URLSearchParams(input.query);
      q.delete("gs");
      input.query = q;
      if (/^g[a-z0-9]{3,20}$/.test(gs) && input.callSid !== "unknown") {
        const r = await SPEECH_ENGINE!.resolveStepWords(
          { callSid: input.callSid, name: gs, twilioText: input.body.SpeechResult ?? "", digits: input.body.Digits, step: input.action },
          { timeoutMs: SPEECH_ENGINE!.googleWaitMs(allSettings) },
        ).catch((e) => (console.error("[speech] google step", e), null));
        if (r?.engine === "google" && r.text) input.body = { ...input.body, SpeechResult: r.text };
      }
    }
  }
  const timing = timerValues(allSettings);
  TIMING.set(vr, timing); // Phase 3: every wait from Admin
  VM_RULES.set(vr, parseVmBoxRules(allSettings.vmBoxRules));
  VOICE_OF.set(vr, { voice: typeof allSettings.hotlineVoice === "string" && allSettings.hotlineVoice.trim() ? safeVoice(allSettings.hotlineVoice) : null, rate: voiceRate(allSettings.hotlineVoiceRate) });
  PRONOUNCE_NOW = pronunciationList(allSettings as Record<string, unknown>);
  // deep check A-25: the phone booking window from Admin, only while its switch is on (Off = three months, as today)
  {
    const on = allSettings.phoneWindowFromAdmin === true || allSettings.phoneWindowFromAdmin === "true";
    const r = on ? (await import("@/lib/phone-booking-window")).phoneWindowRule(allSettings) : null;
    setPhoneWindow(r ? { months: r.months, days: r.days } : null);
  }
  const prompts = await loadPromptOverrides();
  VOICE_MODE.set(prompts, voiceModeOf(allSettings.voiceSwitchMode)); // MN-08
  SLOT_VOICE.set(prompts, parseSlotVoices(allSettings.slotVoices)); // M4 alternative: blank = today
  MENU_PAUSE.set(prompts, parseMenuPauses(allSettings.menuPauseMs)); // M8 alternative: blank = today
  const noKey = noKeyRules(allSettings, knownSlot);
  NO_KEY.set(prompts, noKey);
  RETIRED.set(prompts, (await import("@/lib/prompt-status")).retiredSlots(allSettings));
  const callOpts = CALL_OPTS.getStore();
  if (callOpts) callOpts.dateYear = String(allSettings.spokenDateYear ?? "never"); // P14
  if (callOpts) callOpts.chanukahDay = (allSettings as Record<string, unknown>).phoneSayChanukahDay === true; // P43
  if (allSettings.ttsDraftWording === true) DRAFT_TTS.add(prompts); // TTS fallback: off unless the Owner turns it on
  ACCESS_CODE.set(prompts, vmAccessCode(allSettings));
  {
    // New plan 9A item 2: a screen's own wait and no-key end (Phone screens > the screen > Timing), on the screen itself
    // and on its no-key step
    const own = noKey.screens[raw.action === "idle" ? (raw.query.get("to") ?? "") : raw.action];
    if (own?.wait) timing.timerNoKey = own.wait;
    if (own?.end) timing.timerNoKeyEnd = own.end;
  }
  const loaded = await loadEditor();
  // Test this screen, Draft column (Hark's review item 8): only a preview call may use another set of screens
  EDITOR.set(prompts, editorOverride && isPreviewCall(input.callSid) ? { ...loaded, e: loaded.on ? editorOverride : stripPauses(editorOverride) } : loaded);
  const ctx = { ...input, query: cleanQuery(input.query), prompts };
  const handler = handlers[ctx.action];
  if (!handler) {
    // New plan 9C item 31: the line and where it goes from Phone settings > Errors (default went_wrong, the main menu)
    const e = errorSteps(allSettings);
    const unknownLine = e.unknownLine in PROMPTS ? e.unknownLine : "went_wrong";
    if (e.unknownAction === "menu" && !ctx.query.get("er")) {
      sp(vr, ctx, unknownLine as PromptKey);
      vr.redirect({ method: "POST" }, url("menu"));
    } else await errorRedirect(vr, ctx, unknownLine, ctx.query.get("er") ? "hangup" : e.unknownAction, "Unknown step");
    return vr.toString();
  }
  // The staff member's leg (press 1 to accept) is a separate call: never log it as a caller session.
  if (STAFF_LEG_ACTIONS.has(ctx.action)) {
    await handler({ ...ctx, session: null }, vr);
    return vr.toString();
  }
  // Deep check Nov 30 03:00 Z29: Twilio's background callbacks (a recording file ready, live speech words, a
  // transcription) only do their own work: never a caller step in the journey, the Shabbes cut-off, or a hold renewal
  {
    const { BACKGROUND_CALLBACKS } = await import("@/lib/call-journey");
    if (BACKGROUND_CALLBACKS.has(ctx.action)) {
      try {
        await handler({ ...ctx, session: await getSession(ctx.callSid) }, vr);
      } catch (e) {
        console.error("IVR callback error", ctx.action, e);
      }
      return vr.toString();
    }
  }
  const session = ctx.action === "incoming" ? null : await getSession(ctx.callSid);
  if (!session && ctx.action !== "incoming") await ensureSession(ctx.callSid, ctx.from);
  // Caller journey (Abraham S): this menu or question, with the key pressed or the words said
  await trackStep(ctx.callSid, ctx.action, ctx.body, ctx.query);
  // The booking cut-off before Shabbes and Yom Tov (Abraham, Nov 26, 2026, 11:51 PM): a caller in the middle of a
  // booking is stopped at the next step (the cart saved), unless something on this call is already paid
  // Deep check 06:00 M45 (Nov 27, 2026): also the step that puts the first item in the cart (a caller who started
  // browsing before the cut-off never gets a new hold over Shabbes)
  if ((session?.data?.dayOrderIds?.length || session?.orderId || CART_ADD_ACTIONS.has(ctx.action)) && !cutoffFree(ctx.action) && (await phoneCutoff()).cut.cut) {
    const ids = [...new Set([...(session?.data?.dayOrderIds ?? []), ...(session?.orderId ? [session.orderId] : [])])];
    const paid = ids.length > 0 && (await db.select({ p: orders.paidCents }).from(orders).where(inArray(orders.id, ids))).some((o) => o.p > 0);
    if (!paid) {
      const stop = await shabbesStop({ ...ctx, session }, vr, ctx.action);
      if (stop) return vr.toString();
    }
  }
  // Deep check 06:00 M66 (Abraham y, Nov 27, 2026, 10:10 AM ET): past the same-day cut-off later in the call
  if (SAME_DAY_RECHECK.has(ctx.action)) {
    const stop = await sameDayRecheck({ ...ctx, session }, vr);
    if (stop) return vr.toString();
  }
  // Audit C2: every step keeps every day of the cart held (only holds that are still active)
  if (session?.data?.dayOrderIds?.length || session?.orderId) {
    const { keepCartHeld } = await import("@/lib/orders");
    const keyPressed = Boolean(ctx.body.Digits || (ctx.body.SpeechResult || "").trim());
    await keepCartHeld([...new Set([...(session.data?.dayOrderIds ?? []), ...(session.orderId ? [session.orderId] : [])])], { keyPressed, waitingForStaff: ctx.action === "staff-hold" }).catch((e) => console.error("[keep cart held]", e));
  }
  // Abraham's idle rule inside a booking: remember when the caller last pressed a key (or said something)
  let current = session;
  if ((ctx.body.Digits || (ctx.body.SpeechResult || "").trim()) && current) {
    await updateSession(ctx.callSid, { data: { lastKeyAt: Date.now() } }, current);
    current = await getSession(ctx.callSid);
  }
  try {
    const full = { ...ctx, session: current ?? session ?? (await getSession(ctx.callSid)) };
    // New plan 3B item 1g: the facts a line's "when it plays" needs, worked out only when a live line asks (switch on)
    await loadWhenFacts(full);
    // P30: the cart hold warnings (5 minutes and 1 minute left with no key), before the step itself
    // (never breaks a call: a failed check just skips the warning)
    if (!ctx.body.Digits && !(ctx.body.SpeechResult || "").trim() && (await cartWarnStep(full, vr).catch((e) => (console.error("[cart warning]", e), false)))) return vr.toString();
    // A key the Owner set for this screen in Admin (Nov 26, 2026); star and pound always stay as built
    const screen = screenForChoice(ctx.action, ctx.query);
    const own = screen ? activeKey(editorOf(ctx).e, screen, ctx.body.Digits) : null;
    if (own && screen) {
      await track(ctx.callSid, "step", `Key ${own.key} (set in Admin on ${screen}): ${own.action.type}`);
      await ownKey(full, vr, screen, own);
    } else {
      await handler(full, vr);
      // Hotline Deep Check A item 60 (Dec 2026): a step that puts an item on hold can finish just after the caller hung
      // up, when the hang-up step has already released the call's holds: that new hold stayed until it ran out. Such a
      // step now checks whether the call has ended and releases what it held.
      if (CART_ADD_ACTIONS.has(ctx.action) && !isPreviewCall(ctx.callSid)) await releaseIfCallEnded(ctx.callSid).catch((e) => console.error("[release after hang-up]", e));
      // lines added in Admin at the end of this screen (only those turned on)
      const g = LAST_GATHER.get(vr);
      const extra = editorOf(ctx).e.extra[ctx.action];
      if (g && extra?.length) for (const l of extra) if (l.on) playRef(g, ctx, l.ref);
    }
    // New plan 3B item 1g: remember the menus with a "first time on this screen only" line that played this step
    const seenNow = SEEN_NOW.get(prompts);
    if (seenNow?.size && ctx.callSid) {
      // read the call fresh: this step may have saved its own changes, which must not be overwritten
      const fresh = await getSession(ctx.callSid).catch(() => null);
      const was = fresh?.data?.seenScreens ?? [];
      const next = [...new Set([...was, ...seenNow])];
      if (fresh && next.length !== was.length) await updateSession(ctx.callSid, { data: { seenScreens: next } }, fresh).catch(() => undefined);
    }
    // New plan 9A item 3: wrong keys in a row; at the Admin limit the chosen line and ending instead of the screen again
    if (noKey.wrongLimit > 0 && ctx.callSid && full.session) {
      const was = Number(full.session.data?.wrongKeys) || 0;
      if (WRONG_KEY.has(prompts)) {
        if (was + 1 >= noKey.wrongLimit) {
          await updateSession(ctx.callSid, { data: { wrongKeys: 0 } }).catch(() => undefined);
          const out = new twilio.twiml.VoiceResponse();
          TIMING.set(out, timing);
          VOICE_OF.set(out, VOICE_OF.get(vr) ?? { voice: null, rate: 1 }); // the same voice as the step
          if (noKey.wrongLine) sp(out, ctx, noKey.wrongLine as PromptKey);
          await endingAfter(out, full, noKey.wrongEnding, noKey.wrongEndLine, `${was + 1} wrong keys in a row`);
          return out.toString();
        }
        await updateSession(ctx.callSid, { data: { wrongKeys: was + 1 } }).catch(() => undefined);
      } else if (was && ctx.body.Digits) await updateSession(ctx.callSid, { data: { wrongKeys: 0 } }).catch(() => undefined);
    }
    const voice = VOICE_LOG.get(prompts);
    if (voice?.length) await track(ctx.callSid, "step", `Voice: ${voice.join(" | ")}`).catch(() => undefined);
    if (SOMEONE_HOME.has(prompts) && !session?.data?.someoneHomeSaid && ctx.callSid) await updateSession(ctx.callSid, { data: { someoneHomeSaid: true } }).catch(() => undefined);
  } catch (e) {
    console.error("IVR handler error", ctx.action, e);
    const err = new twilio.twiml.VoiceResponse();
    await errorEnding(err, ctx);
    return err.toString();
  }
  return vr.toString();
}

/** P30: steps where the cart warning never cuts in (the staff wait, payments, the hold check itself, the call's start). */
const P30_NO_WARN = new Set(["incoming", "record-start", "staff-hold", "staff-queue-exit", "cart-hold-key", "cart-hold-release", "cart-warn-key", "disconnect-key", "idle-key", "voicemail", "goodbye"]);

/**
 * P30 (Abraham, Dec 3, 2026, 11:30 PM ET, approved words): with 5 minutes and then 1 minute left on the cart hold and
 * no key, the warning plays once each (any key keeps the items: the key renews the hold), then the same step again.
 */
async function cartWarnStep(ctx: Ctx, vr: VR): Promise<boolean> {
  if (!ctx.session || P30_NO_WARN.has(ctx.action) || /^(phonepay|pay-|sola|stripe)/.test(ctx.action)) return false;
  const ids = callCartIds(ctx);
  if (!ids.length) return false;
  const { cartHoldP30On } = await import("@/lib/orders");
  if (!(await cartHoldP30On())) return false;
  const rows = await db.select({ e: orders.holdExpiresAt }).from(orders).where(and(inArray(orders.id, ids), eq(orders.status, "HOLD"), sql`${orders.holdExpiresAt} > now()`));
  const ends = rows.map((r) => (r.e instanceof Date ? r.e.getTime() : NaN)).filter(Number.isFinite);
  if (!ends.length) return false;
  const exp = Math.min(...ends);
  const left = exp - Date.now();
  const n = left <= 60_000 ? 1 : left <= 5 * 60_000 ? 5 : 0;
  if (!n) return false;
  const was = (ctx.session.data as { cartWarn?: { e: number; n: number[] } }).cartWarn;
  const given = was && was.e === exp ? was.n : [];
  if (given.includes(n)) return false;
  await updateSession(ctx.callSid, { data: { cartWarn: { e: exp, n: [...given, n] } } as never }, ctx.session);
  await track(ctx.callSid, "step", `Cart hold warning: ${n === 5 ? "five minutes" : "one minute"} left`, { left: Math.round(left / 1000) }, "cart-warn");
  const q = new URLSearchParams(ctx.query).toString();
  const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: T(vr, "timerMenuWait"), action: url("cart-warn-key", { to: ctx.action, q: q || undefined }), method: "POST" });
  void sp(g, ctx, n === 5 ? "cart_warn_5" : "cart_warn_1");
  vr.redirect({ method: "POST" }, url(ctx.action, Object.fromEntries(new URLSearchParams(q))));
  return true;
}

/** Item 11: an unpaid cart's holds (HOLD only) run until `minutes` from now instead of being released at hang-up. */
async function keepAfterHangup(ids: number[], minutes: number, callSid: string) {
  await updateSession(callSid, { data: { keptAfterHangup: true } }).catch(() => null);
  await db
    .update(orders)
    .set({ holdExpiresAt: new Date(Date.now() + minutes * 60_000), updatedAt: new Date() })
    .where(and(inArray(orders.id, ids), eq(orders.status, "HOLD"), eq(orders.paidCents, 0)));
}

/** Twilio call status callback: release held stock when the call ends. */
/**
 * Deep check Nov 28 S9: the caller hung up while staff were being rung. Without hold music the last step is the ring;
 * with hold music it is a "Waiting for staff" piece, or the queue exit after the caller hung up (never after a talk).
 */
function ringingLast(step: string | null | undefined, data: { callerLeftQueue?: boolean; staffTalked?: boolean; acceptedAt?: number; staffBridged?: string } | null | undefined) {
  // Deep check Nov 29 T5: the next number, the next round or customer service's wait-out ringing are logged as
  // "operator-done"; the caller hanging up there is a missed call too, unless a staff member talked with them
  // Deep check Nov 29 14:58 V22: a staff member who pressed 1 (or was joined to the held caller) talked with them, even
  // when Twilio's end-of-call notice is handled before the Dial / queue step that would log it
  if (data?.acceptedAt || data?.staffBridged) return false;
  return step === "ring" || step === "staff-hold" || (step === "staff-queue-exit" && Boolean(data?.callerLeftQueue)) || (step === "operator-done" && !data?.staffTalked);
}

/** Z27: did the message step (Twilio's Record) make a recording on this call? Null when Twilio can't be asked. */
async function messageRecordingOnCall(callSid: string): Promise<boolean> {
  try {
    const { getTwilio } = await import("@/lib/twilio-client");
    const tw = getTwilio();
    if (!tw) return false;
    const list = await tw.recordings.list({ callSid, limit: 20 });
    return list.some((r) => String(r.source) === "RecordVerb" && Number(r.duration ?? 0) !== 0);
  } catch {
    return false;
  }
}

/** Item 60: the call already ended (its hang-up step ran): release the holds this call still has (not a cart the
 *  Shabbes cut-off saved), as the hang-up step does. */
async function releaseIfCallEnded(callSid: string) {
  const s = await getSession(callSid);
  // Deep check Dec 2 item 1: "ending" is written first thing by the hang-up handling, so a step that finishes while it
  // runs (before "completed" is written at its end) still releases its new hold
  if (!s || !(s.status === "completed" || s.data?.ending) || s.data?.shabbesSaved || s.data?.closingLine) return;
  // item 11: a hung-up cart kept held by the Owner's setting is not released here either
  if (((await getSettings()) as Record<string, unknown>).cartHoldP30 !== true && timerValues((await getSettings()) as Record<string, unknown>).timerCartKeepAfterHangup > 0) {
    const ids = [...new Set([...(s.data?.dayOrderIds ?? []), ...(s.orderId ? [s.orderId] : [])])];
    if (ids.length) await keepAfterHangup(ids, timerValues((await getSettings()) as Record<string, unknown>).timerCartKeepAfterHangup, callSid);
    return;
  }
  for (const id of new Set([...(s.data?.dayOrderIds ?? []), ...(s.orderId ? [s.orderId] : [])])) await cancelHold(id);
  for (const l of s.data?.resumeLines ?? []) if (l.state === "free" && l.holdId) await cancelHold(l.holdId);
}

export async function handleCallStatus(callSid: string, status: string) {
  const ended = ["completed", "busy", "failed", "no-answer", "canceled"].includes(status);
  if (!ended) return;
  const s0 = await getSession(callSid);
  if (!s0) return;
  // Deep check Dec 2 item 1 (hang-up race): mark the call as ending before anything slow, so a cart-add step that
  // finishes meanwhile releases its own hold (releaseIfCallEnded)
  await updateSession(callSid, { data: { ending: true } }).catch(() => null);
  // Hotline deep check B item 9 (Dec 1, 2026): a card try of this call still open (the caller hung up on Sola's line) is
  // checked in Sola now, so an approved charge is recorded and its order is never released unpaid
  // Q24 (Abraham, Dec 2, 2026): the tries still unfinished when the caller hung up get their checks (5, 10 and 60 minutes)
  const unfinished = await (await import("@/lib/hangup-checks")).unfinishedTries(callSid).catch(() => [] as number[]);
  await (await import("@/lib/sola-phonepay")).checkOpenPhoneTries({ callSid }).catch(() => []);
  if (unfinished.length) await (await import("@/lib/hangup-checks")).startHangupChecks(unfinished).catch((e) => console.error("[hang-up checks]", (e as Error).message));
  // Every day's held order on this call (cancelHold only affects orders still in HOLD); read again now, so a day a step
  // added during the checks above is in the list
  const s = (await getSession(callSid)) ?? s0;
  const dayIds = [...new Set([...(s.data?.dayOrderIds ?? []), ...(s.orderId ? [s.orderId] : [])])];
  // Welcome back (Abraham, Nov 23, 2026): remember which carts this call ended with, still holding at least one item
  const left = dayIds.length
    ? (await db.selectDistinct({ id: orders.id }).from(orders).innerJoin(orderItems, eq(orderItems.orderId, orders.id)).where(and(inArray(orders.id, dayIds), eq(orders.status, "HOLD")))).map((r) => r.id)
    : [];
  await updateSession(callSid, { data: { cartLeft: left } }, s).catch(() => null);
  // The Shabbes cut-off saved this cart (Abraham, Nov 26, 2026, 11:51 PM): it stays held until its saved time
  // Hotline A item 10: each release on its own; one that fails (logged) never stops the others or the rest of the
  // hang-up handling (the missed-call alert, the call log)
  const release = (id: number) => cancelHold(id).catch((e) => console.error(`[call ended] hold release failed for order ${id}`, e));
  // The closing line / call-back line (Abraham, Dec 1, 2026): a held order stays held until the line's end time, also
  // when the caller pressed 1 and then hung up before paying
  // New plan 9A item 11: the Owner can keep a hung-up cart held for some minutes (a call back gets it); 0 = release now
  // P30: with the cart hold warnings on, a hung-up cart is released right away (no hold after hang-up)
  const keep = ((await getSettings()) as Record<string, unknown>).cartHoldP30 === true ? 0 : timerValues((await getSettings()) as Record<string, unknown>).timerCartKeepAfterHangup;
  if (!s.data?.shabbesSaved && !s.data?.closingLine) {
    if (keep > 0 && dayIds.length) await keepAfterHangup(dayIds, keep, callSid).catch((e) => console.error("[call ended] keep cart held", e));
    else for (const id of dayIds) await release(id);
  }
  // Items from the last call that were held while the caller decided (not added to the cart)
  for (const l of s.data?.resumeLines ?? []) if (l.state === "free" && l.holdId) await release(l.holdId);
  // Where the caller hung up (the last menu or question they reached) and whether a booking was finished
  const [last] = await db
    .select({ step: schema.callEvents.step, label: schema.callEvents.label })
    .from(schema.callEvents)
    // the voice notes ("Voice: ...", Nov 26, 2026) and skipped-offer notes are not places a caller can hang up
    .where(and(eq(schema.callEvents.callSid, callSid), eq(schema.callEvents.kind, "step"), notLike(schema.callEvents.label, "Voice: %"), notLike(schema.callEvents.label, "Laser key 9 offer not played%")))
    .orderBy(desc(schema.callEvents.id))
    .limit(1)
    .catch(() => []); // journey logging must never break the hang-up handling
  const booked = s.outcome === "checked_out";
  // New plan F7 (RS #49): one order text with the Owner's own approved template (Admin "phoneCartLeftTemplate", empty = off)
  if (left.length && !booked && !s.data?.testCall) await (await import("@/lib/cart-left-text")).sendCartLeftText({ callSid, from: s.fromNumber, cartLeft: left, booked }).catch((e) => console.error("[cart left text]", (e as Error).message));
  // P-D (Admin "phoneMissedCallText", off): one text after a missed call, only to a number with order-text consent
  if (!booked && !s.data?.testCall) {
    const md = await (await import("@/lib/missed-call-text")).sendMissedCallText({ callSid, from: s.fromNumber, data: s.data, booked }).catch((e) => ({ sent: false, reason: (e as Error).message }));
    if (md.reason !== "off" && md.reason !== "not a missed call") await track(callSid, "step", `Missed-call text: ${md.sent || ("held" in md && md.held) ? "sent" : `not sent (${md.reason})`}`).catch(() => undefined);
  }
  // Voicemail the caller didn't confirm is kept (with a note if they pressed # and hung up). Never lost.
  const keptMessages = await finalizeCallRecordings(callSid).catch((e) => (console.error("voicemail finalize failed", e), 0));
  // Owner alert (Abraham): missed call = reached voicemail and hung up without a message, or hung up while ringing.
  // Once per call; never when a voicemail was left (that one gets the voicemail alert).
  // Key 9 (Abraham, Nov 16, 2026): a message box only, nobody is called there, so it is never a missed call. A
  // message left on key 9 gets the usual voicemail alert; hanging up without one sends nothing.
  const feedbackBox = s.data?.vmEntry === "9" && !s.data?.missed;
  if (!feedbackBox && !s.data?.testCall && !s.data?.missedAlerted && !s.data?.leftMessage && !keptMessages) {
    // Deep check Nov 29 08:58 D11: a caller with items in the cart who reached voicemail (outcome stays "carted") too
    const how = s.outcome === "voicemail" || last?.step === "voicemail" || s.data?.vmReached ? "voicemail_no_message" : ringingLast(last?.step, s.data) ? "hung_up_ringing" : null;
    // Deep check Nov 30 03:00 Z27: a caller who hangs up while recording: Twilio's note that the call ended can arrive
    // before the recording's own callback, so no message is saved yet. Twilio is asked (a free look-up): a recording
    // made by the message step on this call means a message is coming with its own voicemail alert, so no missed-call
    // alert too. Twilio can't be asked: as before.
    if (how === "voicemail_no_message" && (await messageRecordingOnCall(callSid))) {
      await track(callSid, "step", "Hung up while leaving a message: the voicemail alert follows (no missed-call alert)").catch(() => undefined);
    } else if (how) {
      await updateSession(callSid, { data: { missedAlerted: true } }, s);
      await alertMissedCall({ callSid, from: s.fromNumber, at: new Date(), how, data: s.data }).catch((e) => console.error("missed-call alert failed", e));
    }
  }
  await track(callSid, "hung_up", booked ? "Call ended after booking" : `Hung up at: ${last ? (STEP_LABELS[last.step ?? ""] ?? last.label) : "before any menu"}`, {
    lastStep: last?.step ?? null,
    lastStepLabel: last ? (STEP_LABELS[last.step ?? ""] ?? last.label) : "Before any menu",
    booked,
    outcome: s.outcome === "carted" ? "dropped" : s.outcome,
    status,
  });
  // Idea #13 (Admin "phoneCallSummary", off): a short summary of the call to staff (text, email or both)
  if (!s.data?.testCall) {
    const missed = !booked && (!(s.data?.menuKeys?.length) || ringingLast(last?.step, s.data) || (Boolean(s.data?.vmReached) && !s.data?.leftMessage && !keptMessages));
    const r = await (await import("@/lib/call-summary"))
      .sendCallSummary({ callSid, from: s.fromNumber, startedAt: new Date(s.startedAt), endedAt: new Date(), menuKeys: s.data?.menuKeys ?? [], booked, orderId: s.orderId ?? null, endedAtLabel: booked ? "after booking" : last ? (STEP_LABELS[last.step ?? ""] ?? last.label) : "before any menu", missed })
      .catch((e) => ({ sent: 0, reason: (e as Error).message }));
    if (r.sent) await track(callSid, "step", `Call summary sent to staff (${r.sent})`).catch(() => undefined);
  }
  await updateSession(
    callSid,
    {
      status: "completed",
      endedAt: new Date(),
      outcome: s.outcome === "carted" ? "dropped" : s.outcome,
    },
    s,
  );
}


/**
 * Deep check Nov 27 (item 5): the closed-day offer's "day before" is never today after the same-day cut-off (3:30 PM,
 * chatzos on Friday and Erev Yom Tov), the same as picking today on the date step.
 */
function closedForOffer(cal: Awaited<ReturnType<typeof getSettings>>) {
  return (iso: string) => dayInfo(iso, cal).closed || (iso === todayISO() && !sameDayOpen(iso, calendarNow(), cal as never));
}

/** A maze role (Catalog > Item types). */
function isMazeRoleName(r: string) {
  return r === "maze_six" || r === "maze_four" || r === "maze";
}

/** A guns-only laser set, no maze (Phase 4: the Owner's role when set; else the name, "6 laser guns", as before). */
async function isGunsOnly(p: { id: number; name: string; categoryId: number }) {
  const r = await setRole(p.id);
  if (r) return (r === "six_guns" || r === "four_guns") && (await isLaserBase(p.categoryId));
  return (await isLaserBase(p.categoryId)) && !/maze/i.test(p.name) && /\d+\s+laser guns/i.test(p.name);
}

/**
 * PA-05 (Dec 2, 2026), phonePaySameAmountRoute: "today" (the default): songs set = the music path, as today.
 * "musicOnce": one music-path try per amount on a call; a later try of the same amount on the same call goes
 * the direct way. "directOpen": the direct way while another caller's try of the same amount is open (last 15
 * minutes, not ended), so Sola sees this caller's own number.
 */
export async function sameAmountGoesDirect(mode: unknown, t: { callSid: string; attemptId: number; amountCents: number; earlierAmounts: (number | null)[] }): Promise<boolean> {
  if (mode === "musicOnce") return t.earlierAmounts.some((a) => a === t.amountCents);
  if (mode !== "directOpen") return false;
  const since = new Date(Date.now() - 15 * 60_000);
  const open = await db
    .select({ id: schema.phonepayAttempts.id, callSid: schema.phonepayAttempts.callSid, amountCents: schema.phonepayAttempts.amountCents, endedAt: schema.phonepayAttempts.endedAt })
    .from(schema.phonepayAttempts)
    .where(gte(schema.phonepayAttempts.startedAt, since));
  return open.some((o) => o.id !== t.attemptId && o.callSid !== t.callSid && o.amountCents === t.amountCents && !o.endedAt);
}

