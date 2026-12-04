import { codeSwitch } from "@/lib/code-switches";
import { PHONE_PROMO_MODE } from "@/lib/phone-promo";
import { JOIN_INVITE_ON } from "@/lib/join-invite";
import { stripePhonePayMode } from "@/lib/phone-pay";
import { CALL_OUT_LIVE_APPROVED, VM_ACCESS_LIVE_APPROVED } from "@/lib/vm-access";
import { MESSAGE_DUAL_DATES } from "@/lib/dual-date";
import { anyHebrew } from "@/lib/message-dates";
import { PAY_DATES_LIVE } from "@/lib/ivr/flow";
import { STT_LIVE_APPROVED } from "@/lib/speech-to-text";
import { RECEIPT_APPROVED } from "@/lib/phone-receipt";
import { LATE_EMAIL_APPROVED, LINK_WORDING_APPROVED, OPTIONS_WORDING_APPROVED } from "@/lib/late-payment";
import { SMS_CATALOG_REPLY_ON } from "@/lib/catalog-send";
import { WEBSITE_CATALOG_FORM_LIVE_APPROVED } from "@/lib/catalog-request";
import { NEW_EMAIL_LIVE } from "@/lib/config";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { PHONE_WINDOW_CONNECTED } from "@/lib/phone-booking-window";
import { RENTAL_RULES_CONNECTED } from "@/lib/rental-days";
import { ORDER_PREFIX_CONNECTED } from "@/lib/order-number-settings";
import { DEPOSIT_CONNECTED, depositActive } from "@/lib/deposit-rules";
import { PRONUNCIATION_CONNECTED } from "@/lib/pronunciation";
import { PAID_SWITCHES, parseApprovals } from "@/lib/feature-approvals";

/**
 * Feature switch registry (Admin handoff item 74, Nov 26, 2026; completed after Hark's review M10): every held,
 * preview, on or off feature, its real state now (read from the same place the feature reads it), in plain words, and
 * what it waits for. Ones set in code say "Needs Claude to connect"; ones that are Admin settings link to them. None is
 * switched on by being listed.
 */
export type FeatureSwitch = { id: string; label: string; state: string; waitsFor: string; settingKey?: string; /** O-20: switched in the "Switches that were in the code" box */ codeSwitchId?: string };
/** New plan WF-12-5: the extra columns (stage, depends on, cost, approval date). */
export type FeatureRow = FeatureSwitch & { stage: "Off" | "Beta" | "On"; dependsOn: string[]; cost: string; approvedOn: string };
const DEPENDS: Record<string, string[]> = { sola_listen: ["sola_phonepay"], draft_words: ["deposit", "order_prefix"], required_addons_web_phone: ["item_type_extras"] };
/** The stage from the state words: preview and test-only states are Beta. */
export function stageOf(state: string): FeatureRow["stage"] {
  if (/^on\b/i.test(state)) return "On";
  if (/preview|test|saved, not used/i.test(state)) return "Beta";
  return "Off";
}
export function featureRows(settings: Record<string, unknown> = SETTING_DEFAULTS as Record<string, unknown>): FeatureRow[] {
  const dates = parseApprovals(settings.featureApprovals).dates;
  const list = featureSwitches(settings);
  const label = new Map(list.map((f) => [f.id, f.label]));
  return list.map((f) => {
    const key = f.id === "stripe_phone_pay" ? "stripeProvider" : (f.settingKey ?? "");
    const paid = Object.hasOwn(PAID_SWITCHES, key);
    return { ...f, stage: stageOf(f.state), dependsOn: (DEPENDS[f.id] ?? []).map((d) => label.get(d) ?? d), cost: paid ? "Costs money" : "Free", approvedOn: paid ? (dates.get(key) ?? "Not approved") : "" };
  });
}
const onOff = (b: boolean) => (b ? "On" : "Off");
/** Plain words for the modes kept in code (no code words on the page). */
export const MODE_WORDS: Record<string, string> = { off: "Off", owner_preview: "Owner preview only", owner_test: "Owner test numbers only", preview: "Preview only", live: "On", on: "On" };
const mode = (m: string) => MODE_WORDS[m] ?? m;

export function featureSwitches(settings: Record<string, unknown> = SETTING_DEFAULTS as Record<string, unknown>): FeatureSwitch[] {
  // audit Dec 2, 2026: On only for true or "true", as the features read them (a saved "false" used to show On)
  const yes = (k: string) => onOff(settings[k] === true || settings[k] === "true");
  const on = (v: unknown) => onOff(v !== false && v !== "false"); // a setting that is on unless turned off
  return [
    { id: "join_invite", label: "JOIN by text invitation", state: onOff(JOIN_INVITE_ON || settings.joinInviteOn === true), waitsFor: "The Owner's switch on Campaigns", settingKey: "joinInviteOn" },
    { id: "phone_promo_old", label: "Old three-step promo sign-up on the phone", state: mode(codeSwitch("phone_promo", PHONE_PROMO_MODE)), waitsFor: "Replaced by the paid-order question", codeSwitchId: "phone_promo" },
    { id: "stripe_phone_pay", label: "Stripe card payment on the phone", state: mode(stripePhonePayMode(process.env, { phoneCardProvider: String(settings.phoneCardProvider ?? "sola") })), waitsFor: "Provider setup, a real test call and Abraham's OK for live" },
    { id: "live_refunds", label: "Live refunds", state: yes("liveRefundsOn"), waitsFor: "Provider setup, test results and Abraham's OK", settingKey: "liveRefundsOn" },
    { id: "vm_call_out", label: "Calling a customer back from the voicemail menu", state: onOff(codeSwitch("vm_call_out", CALL_OUT_LIVE_APPROVED)), waitsFor: "Abraham's OK on the price", codeSwitchId: "vm_call_out" },
    { id: "vm_access", label: "Staff voicemail by phone", state: onOff(codeSwitch("vm_access", VM_ACCESS_LIVE_APPROVED)), waitsFor: "Approved", codeSwitchId: "vm_access" },
    { id: "hebrew_dates", label: "Hebrew dates in messages", state: onOff(MESSAGE_DUAL_DATES || anyHebrew(settings.messageDates)), waitsFor: "The Owner's choice per message on Messages and triggers > Dates", settingKey: "messageDates" },
    { id: "staff_promo", label: "Staff promo sign-up box", state: mode(String(settings.staffPromoMode ?? "owner_preview")), waitsFor: "Abraham's OK", settingKey: "staffPromoMode" },
    { id: "seasonal_join_confirm", label: "Seasonal offers: sign-up confirmation text", state: on(settings.seasonalJoinConfirmOn), waitsFor: "Approved Nov 27, 2026", settingKey: "seasonalJoinConfirmOn" },
    { id: "pay_dates", label: "After payment: the delivery and pickup dates line", state: onOff(codeSwitch("pay_dates", PAY_DATES_LIVE)), waitsFor: "Approved Nov 26, 2026", codeSwitchId: "pay_dates" },
    { id: "directory_lookup", label: "Caller lookup in the directory", state: "Preview only", waitsFor: "Abraham's OK on its lines" },
    { id: "speech_to_text", label: "Speech to text for spoken answers", state: onOff(codeSwitch("speech_to_text", STT_LIVE_APPROVED)), waitsFor: "Approved Nov 17, 2026", codeSwitchId: "speech_to_text" },
    { id: "phone_receipt", label: "Receipt email after a phone payment", state: onOff(codeSwitch("phone_receipt", RECEIPT_APPROVED)), waitsFor: "Approved Nov 13, 2026", codeSwitchId: "phone_receipt" },
    { id: "invoice_email", label: "Invoice by email", state: yes("invoiceEmailOn"), waitsFor: "Approved", settingKey: "invoiceEmailOn" },
    { id: "link_wording", label: "Payment link page wording", state: onOff(codeSwitch("link_wording", LINK_WORDING_APPROVED)), waitsFor: "Approved Nov 13, 2026", codeSwitchId: "link_wording" },
    { id: "options_wording", label: "Payment link: nearest options list", state: onOff(codeSwitch("options_wording", OPTIONS_WORDING_APPROVED)), waitsFor: "Approved", codeSwitchId: "options_wording" },
    { id: "late_email", label: "Late payment email", state: onOff(codeSwitch("late_email", LATE_EMAIL_APPROVED)), waitsFor: "Approved Nov 13, 2026", codeSwitchId: "late_email" },
    { id: "sms_catalog_reply", label: "Catalog reply to a CATALOG text", state: onOff(codeSwitch("sms_catalog_reply", SMS_CATALOG_REPLY_ON)), waitsFor: "On since Nov 16, 2026", codeSwitchId: "sms_catalog_reply" },
    { id: "website_catalog_form", label: "Website catalog request card", state: onOff(WEBSITE_CATALOG_FORM_LIVE_APPROVED && settings.siteCatalogCardOn !== false), waitsFor: "Approved Nov 19, 2026", settingKey: "siteCatalogCardOn" },
    { id: "new_email", label: "Public email is info@hupupattractions.com", state: onOff(NEW_EMAIL_LIVE), waitsFor: "Approved Nov 10, 2026" },
    // Admin settings (links to their page through All settings)
    { id: "call_recording", label: "Call recording", state: yes("callRecording"), waitsFor: "Abraham's OK on the recording notice", settingKey: "callRecording" },
    { id: "google_voice", label: "Google voice for the changing parts (paid)", state: yes("googleLiveVoice"), waitsFor: "Costs money: stays off", settingKey: "googleLiveVoice" },
    { id: "sola_phonepay", label: "Card payment by phone (Sola)", state: yes("solaPhonePayOn"), waitsFor: "", settingKey: "solaPhonePayOn" },
    { id: "sola_listen", label: "Sola listening helper", state: yes("solaListenOn"), waitsFor: process.env.SOLA_LISTEN_KEY && process.env.SOLA_LISTEN_KEY.length >= 24 ? "A passed test call" : "The helper key (SOLA_LISTEN_KEY in Vercel, LISTEN_KEY on Cloudflare), then a passed test call", settingKey: "solaListenOn" },
    { id: "sola_words", label: "Sola word listener", state: yes("solaWordsOn"), waitsFor: process.env.SOLA_LISTEN_KEY && process.env.SOLA_LISTEN_KEY.length >= 24 ? "The Owner's yes to the speech cost, the helper redeployed, then a passed test call" : "The helper key (Abraham's open item P1), the Owner's yes to the speech cost, the helper redeployed, then a passed test call", settingKey: "solaWordsOn" },
    { id: "delivery_promo", label: "Free delivery offer", state: yes("deliveryPromoOn"), waitsFor: "", settingKey: "deliveryPromoOn" },
    { id: "achird_whole_line", label: "Whole lines from recorded pieces", state: yes("achirdWholeLine"), waitsFor: "", settingKey: "achirdWholeLine" },
    { id: "laser_half", label: "Laser tag: every third set half price", state: yes("laserThirdSetHalfOn"), waitsFor: "", settingKey: "laserThirdSetHalfOn" },
    { id: "offer_thu_sun", label: "Offer: Thursday to Sunday", state: yes("offerThuSunOn"), waitsFor: "", settingKey: "offerThuSunOn" },
    { id: "offer_4th_sunday", label: "Offer: 4th Sunday free", state: yes("offerFourthSundayOn"), waitsFor: "", settingKey: "offerFourthSundayOn" },
    { id: "switch_guard", label: "Safety check (code + typed words) before turning on recording, Google voice, PhonePay or Stripe", state: yes("sensitiveSwitchGuard"), waitsFor: "", settingKey: "sensitiveSwitchGuard" }, // Q62: locked on
    // New plan items 40-46 (Dec 2, 2026): kept in Admin now, used once Claude connects them
    { id: "item_type_extras", label: "Item types: spoken names, Box 56 clip and offers cover", state: "Saved, not used yet", waitsFor: "Needs Claude to connect (Phone Line and Payments)" },
    { id: "phone_booking_window", label: "Phone booking window from Admin", state: onOff(PHONE_WINDOW_CONNECTED || settings.phoneWindowFromAdmin === true), waitsFor: "The last date is connected behind its switch (deep check A-25); the earliest day and per-category numbers: Needs Claude to connect (Phone Line)", settingKey: "phoneWindowFromAdmin" },
    { id: "rental_rules", label: "Rental days: same-day reuse, weekday pickup rules and item type times", state: onOff(RENTAL_RULES_CONNECTED), waitsFor: "Needs Claude to connect", settingKey: "rentalSameDayReuse" },
    { id: "order_prefix", label: "Order number prefix", state: onOff(ORDER_PREFIX_CONNECTED && Boolean(settings.orderNumberPrefix)), waitsFor: "Needs Claude to connect and Abraham's OK on how customers see it", settingKey: "orderNumberPrefix" },
    // Books request B-20 (Dec 3, 2026): connected; on only with the Owner's switch and approved deposit words
    { id: "deposit", label: "A deposit confirms the order", state: onOff(depositActive(settings)), waitsFor: "Abraham's OK on the deposit words for customers, then the Owner's switch on Settings > Deposit (off = paid as today)", settingKey: "depositOn" },
    // items 41, 45, 46 and 73 (Dec 2, 2026): parts added later, listed so nothing waits unseen
    { id: "pronunciation", label: "Phone pronunciation list", state: onOff(PRONUNCIATION_CONNECTED), waitsFor: "Connected: the phone reads it on every call (deep check A-25)", settingKey: "pronunciations" },
    { id: "required_addons_web_phone", label: "Required add-ons checked on the website and the phone (New Booking already reminds staff)", state: "Off", waitsFor: "Needs Claude to connect (Phone Line and website)", settingKey: "itemTypes" },
    { id: "draft_words", label: "Deposit and order number words for customers", state: onOff((DEPOSIT_CONNECTED && Boolean(settings.depositWords)) || (ORDER_PREFIX_CONNECTED && Boolean(settings.orderPrefixWords))), waitsFor: "Abraham's OK on the draft words (the deposit words are used once approved; the order number words also Needs Claude to connect)", settingKey: "depositWordsDraft" },
    { id: "sms_test_only", label: "Texts to test numbers only", state: yes("smsTestOnly"), waitsFor: "", settingKey: "smsTestOnly" },
  ];
}

/** The list with the default settings (kept for older code and tests); the page reads featureSwitches(live settings). */
export const FEATURE_SWITCHES: FeatureSwitch[] = featureSwitches();
