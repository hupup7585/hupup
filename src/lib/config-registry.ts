import { SETTING_DEFAULTS } from "@/lib/settings";
import { checkCountiesSetting, checkMapUrlSetting, checkZoneListSetting } from "@/lib/delivery-zone-list";
import { CONFIG_USAGE } from "@/lib/config-usage.generated";
import { CONFIG_EXPLANATIONS, type Explanation } from "@/lib/config-explanations";
import { PHONE_TIMERS } from "@/lib/ivr/timers";
import { rules, type Rule } from "@/lib/setting-rules";
import { SITE_WORD_KEYS, checkSiteWords, type SiteWordKey } from "@/lib/site-words";
import { checkHomeSections } from "@/lib/home-sections";
import { checkSitePages } from "@/lib/site-pages";
import { checkColors, checkLogoUrl } from "@/lib/site-colors";
import { checkLegalDate, checkLegalText } from "@/lib/legal-pages";
import { SEO_KEYS, SEO_PAGES, checkSeo, seoPageOf } from "@/lib/site-seo";
import { WORD_SECTIONS, checkWords, isWordKey, wordDef } from "@/lib/customer-words";
import { checkTemplatesSetting } from "@/lib/message-templates";
import { checkTriggersSetting } from "@/lib/message-triggers";
import { checkAlertsSetting } from "@/lib/owner-alert-routes";
import { checkMessageDatesSetting } from "@/lib/message-dates";
import { checkEmailLookSetting } from "@/lib/email-look";
import { checkExtraWords, checkHelpText } from "@/lib/text-rules";
import { checkTrustedList } from "@/lib/email-auto-reply-trust";
import { HELP_EMAIL } from "@/lib/help-email";
import { PROMPTS } from "@/lib/ivr/prompts";
import { END_ACTIONS, END_BOXES, KEYPAD_ONLY_FIELDS, MENU_END_ACTIONS, parseScreenTiming } from "@/lib/ivr/no-key";

/** A phone line setting: a recording slot name from Hotline prompts, or none (new plan 9A, Dec 2, 2026). */
const slotOrNone: Rule = (v) => (v.trim() === "none" || v.trim() in PROMPTS ? null : "Enter a recording slot name from Hotline prompts (for example no_choice), or none.");

/**
 * Admin handoff Phase 2 (Abraham, Nov 26, 2026), tightened after Hark's Phase 1-2 review (H1, H4, H5, H6, M1, M2, M7,
 * M8): one explicit entry for EVERY setting. A setting is edited on All settings only when this file can check the
 * value completely, with the same limits the code uses. Settings whose checks live on their own Admin page are shown
 * read-only with a link (that page checks them). Protected, paid, unused and system-filled settings are locked with
 * the reason. Nothing is guessed from the default value.
 */
export type ConfigType = "bool" | "int" | "number" | "text" | "list" | "choice" | "json";
export type ConfigMode = "edit" | "page" | "locked";
export type ConfigDef = {
  key: string;
  label: string;
  help: string;
  group: string;
  type: ConfigType;
  default: unknown;
  min?: number;
  max?: number;
  choices?: string[];
  /** Customer-facing words: publishing needs the Owner's explicit approval of the exact text. */
  wording: boolean;
  mode: ConfigMode;
  /** mode page: the Admin page that edits and checks it. */
  page?: string;
  /** mode locked: why it cannot be changed here. */
  locked?: string;
  /** mode edit: the check for a typed value (with type and limits). */
  rule?: Rule;
  usedBy: string[];
  /** Plain-English explanation: what it does, where customers meet it, what happens if changed (Nov 26, 2026). */
  explain: Explanation | null;
};

type Spec = Partial<Omit<ConfigDef, "key" | "default" | "usedBy" | "explain" | "help">> & { mode: ConfigMode; group: string };

const PROTECTED = "Shabbos and Yom Tov closures are protected and cannot be switched off from Admin.";
const NOT_IN_USE = "Not in use: nothing reads this setting now (Needs Claude to connect before it can be changed).";
export const CONFIG_LOCK_NOT_IN_USE = NOT_IN_USE;
const SYSTEM = "Filled in by the system; nothing to change by hand.";

const page = (path: string, group: string, extra: Partial<Spec> = {}): Spec => ({ mode: "page", page: path, group, ...extra });
const lock = (why: string, group: string, extra: Partial<Spec> = {}): Spec => ({ mode: "locked", locked: why, group, ...extra });

/** Exact settings first; families (by pattern) after. Every key in SETTING_DEFAULTS must match one (tested). */
const EXACT: Record<string, Spec> = {
  // Editable here (fully checked, same limits as the code)
  latePaymentClaimMinutes: { mode: "edit", label: "Late payment: hold while its items are checked (minutes)", group: "Payments", type: "int", min: 1, max: 30 }, // deep check A-14
  deliveryBalanceDueOk: { mode: "edit", label: "Deliveries: drivers may mark Delivered while a balance is due", group: "Bookings", type: "choice", choices: ["yes", "no"] }, // deep check A-16
  deliveryMarkDaysAhead: { mode: "edit", label: "Deliveries: a stop can be marked done this many days before it (0 = that day only, 999 = any time)", group: "Bookings", type: "int", min: 0, max: 999 }, // AD-08
  setupTempPrice: { mode: "edit", label: "Setup: price for everyone for now, in dollars (empty = the Services price)", group: "Payments", type: "text", rule: (v) => (!v.trim() || /^\$?\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "A dollar amount, for example 150, or empty.") }, // AD-01
  setupTempUntil: { mode: "edit", label: "Setup: that price until (Eastern, e.g. 2026-12-10 or 2026-12-10T18:00; empty = until changed back)", group: "Payments", type: "text", rule: (v) => (!v.trim() || /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?$/.test(v.trim()) ? null : "A date like 2026-12-10, or a date and time like 2026-12-10T18:00, or empty.") }, // AD-01
  setupPriceMode: { mode: "edit", label: "Setup: tiered (first item + each additional) or flat (one price whatever the item count)", group: "Payments", type: "choice", choices: ["tiered", "flat"] }, // AD-01
  mergeConsentRecords: { mode: "edit", label: "Merging customers: records with consent or Terms (keep = stay where written, show = also a read-only copy on the kept record, refuse = not merged)", group: "Customers", type: "choice", choices: ["keep", "show", "refuse"] }, // AD-06
  staffPageVersion: { mode: "edit", label: "Staff page: full (today), simple (the simpler page with Lift Sign-In Lock and Can Refund) or per_person", group: "Bookings", type: "choice", choices: ["full", "simple", "per_person"] }, // AD-10
  staffPageSimpleFor: { mode: "edit", label: "Staff page: who gets the simpler page when per_person (names, staff ids or owner, comma separated)", group: "Bookings", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // AD-10
  itemTypesLocked: { mode: "edit", label: "Catalog > Item types: locked (no changes until the phone line and prices read them)", group: "Bookings", type: "bool" }, // AD-11
  careRemindersOn: { mode: "edit", label: "Equipment Units: care reminders (last cleaned, inspected, inspection due)", group: "Delivery", type: "bool" }, // A-17
  careInspectEveryRentals: { mode: "edit", label: "Equipment Units: inspection due after this many rentals (0 = off)", group: "Delivery", type: "int", min: 0, max: 1000 }, // A-17
  careInspectEveryDays: { mode: "edit", label: "Equipment Units: inspection due every this many days (0 = off)", group: "Delivery", type: "int", min: 0, max: 3650 }, // A-17
  careBlockOverdue: { mode: "edit", label: "Equipment Units: block booking a unit when its inspection is overdue", group: "Delivery", type: "bool" }, // A-17
  weatherToolsOn: { mode: "edit", label: "Calendar: Weather Day tools (move a day's bookings, credit for later, refund link)", group: "Bookings", type: "bool" }, // A-18
  storeCreditOn: { mode: "edit", label: "Store credit (Owner gives it on a weather day; shown on the customer until marked used)", group: "Bookings", type: "bool" }, // A-18
  weatherWordsDraft: { mode: "edit", label: "Weather day message to customers (draft words)", group: "Customer words", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // A-18
  weatherWordsApproved: { mode: "edit", label: "Weather day message: words approved (only then can it be sent)", group: "Customer words", type: "bool" }, // A-18
  signatureAtDelivery: { mode: "edit", label: "Deliveries: customer signature on the driver's phone (off, optional, required before Delivered)", group: "Delivery", type: "choice", choices: ["off", "optional", "required"] }, // A-19
  signatureWordsDraft: { mode: "edit", label: "Deliveries: the words the customer signs under (draft)", group: "Customer words", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // A-19
  signatureWordsApproved: { mode: "edit", label: "Deliveries: signature words approved (only then is the signature box shown)", group: "Customer words", type: "bool" }, // A-19
  reviewAskOn: { mode: "edit", label: "Messages and Triggers: ask for a review after pickup", group: "Texts and emails", type: "bool" }, // A-20
  reviewLink: { mode: "edit", label: "Review request: the Google review link (put {link} in the words)", group: "Texts and emails", type: "text", rule: (v) => (!v.trim() || /^https:\/\/\S{4,300}$/.test(v.trim()) ? null : "A full link starting with https://, or empty.") }, // A-20
  reviewWordsDraft: { mode: "edit", label: "Review request: the words (draft)", group: "Customer words", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // A-20
  reviewWordsApproved: { mode: "edit", label: "Review request: words approved (only then is it sent)", group: "Customer words", type: "bool" }, // A-20
  reviewDaysAfter: { mode: "edit", label: "Review request: days after pickup", group: "Texts and emails", type: "int", min: 0, max: 30 }, // A-20
  reviewEveryMonths: { mode: "edit", label: "Review request: at most once per customer in this many months", group: "Texts and emails", type: "int", min: 1, max: 60 }, // A-20
  reviewChannel: { mode: "edit", label: "Review request: by text, email or both", group: "Texts and emails", type: "choice", choices: ["text", "email", "both"] }, // A-20
  customerAccountOn: { mode: "edit", label: "Website: customer account page (My Bookings, sign in by a texted code)", group: "Website: switches", type: "bool" }, // A-21
  customerAccountCodeWords: { mode: "edit", label: "Customer account: the sign-in code text, with {code} (draft)", group: "Customer words", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // A-21
  customerAccountWordsApproved: { mode: "edit", label: "Customer account: page and code words approved (only then does the page open)", group: "Customer words", type: "bool" }, // A-21
  privacyEraseOn: { mode: "edit", label: "Customers: Erase Personal Details button (Owner, typed confirmation)", group: "Customers", type: "bool" }, // A-33
  storagePlaces: { mode: "edit", label: "Deliveries: storage places, one per line as Name: address (two or more = Start From on Deliveries)", group: "Delivery", type: "text", rule: (v) => (v.length <= 2000 && !/[<>]/.test(v) ? null : "One place per line, for example Garage: 1 Main St, Monroe NY.") }, // A-34
  staffSchedulesOn: { mode: "edit", label: "Staff: schedules (Calendar shows who works; a note when a stop goes to someone off)", group: "Bookings", type: "bool" }, // A-31
  staffSchedules: { mode: "edit", label: "Staff: schedules, one line per person as Name: Sun, Mon, Tue | off 2026-12-10", group: "Bookings", type: "text", rule: (v) => (v.length <= 4000 && !/[<>]/.test(v) ? null : "One line per person, for example Moshe: Sun, Mon, Tue | off 2026-12-10.") }, // A-31
  officeDiscountsOn: { mode: "edit", label: "Secretary can add discounts", group: "Payments", type: "bool" }, // order discounts
  officeDiscountMax: { mode: "edit", label: "Secretary: biggest discount allowed (dollars; empty = no limit)", group: "Payments", type: "text", rule: (v) => (!v.trim() || /^\$?\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "A dollar amount, for example 50, or empty.") }, // order discounts
  optionRules: page("/admin/config/options", "Bookings", { label: "Option rules: where and when another value applies (each setting's Options screen)", type: "json" }), // deep check addendum
  settingChangeRoles: page("/admin/config/options", "Bookings", { label: "Who may change a setting besides the Owner (each setting's Options screen)", type: "json" }), // deep check addendum (6)
  closeAreasField: { mode: "edit", label: "Holidays and Calendar: the unused Close-by Areas box (show = labelled Not used now, hide)", group: "Delivery", type: "choice", choices: ["show", "hide"] }, // AD-07
  websiteHoldFrom: { mode: "edit", label: "Website orders (if a website checkout is built): hold like the phone, like New Booking, or its own minutes", group: "Payments", type: "choice", choices: ["phone", "admin", "own"] }, // AD-12
  websiteHoldMinutes: { mode: "edit", label: "Website orders: own hold minutes (when the choice above is own)", group: "Payments", type: "int", min: 2, max: 240 }, // AD-12
  deliveryPhotoDrivers: { mode: "edit", label: "Deliveries: only these people need the photo (names as on the Staff page, comma separated; empty = everyone)", group: "Bookings", type: "text", rule: (v) => (v.length <= 500 && !/[<>{}]/.test(v) ? null : "Names separated by commas, for example Moshe, Yossi.") }, // AD-09 (d)
  deliveryPhotoStops: { mode: "edit", label: "Deliveries: which stops need the photo (when photos are needed)", group: "Bookings", type: "choice", choices: ["both", "delivery", "pickup"] }, // AD-09
  confirmUnpaidNeedsReason: { mode: "edit", label: "Reason needed to confirm an unpaid order", group: "Bookings", type: "bool" }, // deep check A-11
  taxExemptRulesOn: { mode: "edit", label: "Tax exempt: needs the Mark Orders Tax-Exempt tick and a certificate number", group: "Payments", type: "bool" }, // new plan WF-6
  ordersNoDeleteOn: { mode: "edit", label: "Orders can never be deleted (the database refuses; cancel instead)", group: "Bookings", type: "bool" }, // new plan, migration 0136
  stockBlocksOn: { mode: "edit", label: "Blocked dates take units out of stock (Equipment Units, Blocked Dates)", group: "Bookings", type: "bool" }, // new plan, migration 0137
  packingListOn: { mode: "edit", label: "Deliveries: the day's packing list (going out and coming back)", group: "Delivery", type: "bool" }, // new plan WF-8-4
  stockViewOn: { mode: "edit", label: "Equipment Units: Stock by Day grid (read only)", group: "Bookings", type: "bool" }, // new plan WF-5-9
  taxConfirmOn: { mode: "edit", label: "Sales tax rate: show who confirmed it, warn until confirmed", group: "Payments", type: "bool" }, // new plan WF-6-10
  mfaRequiredOn: { mode: "edit", label: "Two-step sign-in with an authenticator app (Owner and ticked roles)", group: "System", type: "bool" }, // new plan WF-13-8
  supportAccessOn: { mode: "edit", label: "Time-limited staff access (Staff, Time-Limited Access)", group: "System", type: "bool" }, // new plan WF-13-6
  overrideReasonRequiredOn: { mode: "edit", label: "Every discount needs a reason", group: "Payments", type: "bool" }, // new plan WF-6-13
  priceHistoryOn: { mode: "edit", label: "Scheduled price changes (Catalog, Price History)", group: "Payments", type: "bool" }, // new plan WF-6-1
  inspectOnReturnOn: { mode: "edit", label: "Inspect every unit after pickup before it is booked again", group: "Bookings", type: "bool" }, // new plan WF-5-12
  stockBufferOn: { mode: "edit", label: "Keep spare units back (Equipment Units, Spare Units Kept Back)", group: "Bookings", type: "bool" }, // new plan WF-5-4
  orderEditConflictCheckOn: { mode: "edit", label: "Edit Order: refuse a save when someone else changed the order meanwhile", group: "Bookings", type: "bool" }, // new plan WF-4.4
  askBeforeMoveCustomer: { mode: "edit", label: "Edit Order: ask before moving a booking to another customer", group: "Bookings", type: "bool" }, // deep check A-10
  autoFeesOn: { mode: "edit", label: "Automatic added fees: add Every Order and Between Two Dates fees to new bookings", group: "Payments", type: "bool" }, // deep check A-22
  customServicePricesTick: { mode: "edit", label: "Custom service amounts on an order need the Change Prices tick", group: "Bookings", type: "bool" }, // deep check A-04
  deliveryPhotoRequired: { mode: "edit", label: "Deliveries: photo required before Delivered / Picked up", group: "Bookings", type: "bool" },
  posItemPhotosOn: { mode: "edit", label: "New booking: show item photos", group: "Bookings", type: "bool" },
  posAvailableSize: { mode: "edit", label: "New booking: size of the \"available\" number", group: "Bookings", type: "choice", choices: ["large", "medium", "small"] },
  directorySuggestMax: { mode: "edit", label: "New Booking: directory suggestions shown", group: "Bookings", type: "int", min: 5, max: 50 },
  staffHoldMaxDays: { mode: "edit", label: "Put on hold: longest hold staff can set (days)", group: "Bookings", type: "int", min: 1, max: 365 },
  smsRepeatDays: { mode: "edit", label: "Text auto-replies: do not send the same reply again for (days)", group: "Texts and emails", type: "int", min: 0, max: 3650 },
  // New plan item 33 (Dec 2, 2026): edited on Messages and triggers > Templates (checked there and here the same way)
  messageTemplates: { mode: "edit", label: "Messages and triggers: template list (driver texts and your own templates)", group: "Texts and emails", type: "json", wording: true, rule: (v) => checkTemplatesSetting(v) },
  messageDates: { mode: "edit", label: "Messages and triggers: dates in texts and emails (English, or English and Hebrew, per message)", group: "Texts and emails", type: "json", rule: (v) => checkMessageDatesSetting(v) },
  ownerAlertRoutes: { mode: "edit", label: "Messages and triggers: Owner alerts (on or off, email or text, who gets them, the info@ texts number)", group: "Texts and emails", type: "json", rule: (v) => checkAlertsSetting(v) },
  orderPrefixShow: { mode: "edit", label: "Order number prefix: where it shows", group: "Bookings", type: "choice", choices: ["none", "admin"] }, // deep check AD-02
  phoneWindowFromAdmin: { mode: "edit", label: "Phone booking window: the phone uses the months or days set in Admin", group: "Phone: booking", type: "bool" }, // deep check A-25
  ownTriggersSendOn: { mode: "edit", label: "Messages and triggers: your own triggers send", group: "Texts and emails", type: "bool" }, // deep check A-23
  messageTriggers: { mode: "edit", label: "Messages and triggers: your own triggers", group: "Texts and emails", type: "json", rule: (v) => checkTriggersSetting(v) },
  // New plan item 35 (Dec 2, 2026): Messages and triggers > Text rules
  orderStopGapDays: { mode: "edit", label: "Text rules: \"Reply STOP to opt out.\" again after (days without an order text)", group: "Texts and emails", type: "int", min: 1, max: 90 },
  helpReplyText: { mode: "edit", label: "Text rules: HELP reply words (empty = today's)", group: "Texts and emails", type: "text", wording: true, rule: (v) => checkHelpText(v, HELP_EMAIL) },
  extraStopWords: { mode: "edit", label: "Text rules: extra words that mean STOP", group: "Texts and emails", type: "list", rule: (v) => checkExtraWords(v) },
  extraHelpWords: { mode: "edit", label: "Text rules: extra words that mean HELP", group: "Texts and emails", type: "list", rule: (v) => checkExtraWords(v) },
  extraNopromoWords: { mode: "edit", label: "Text rules: extra words that mean NOPROMO", group: "Texts and emails", type: "list", rule: (v) => checkExtraWords(v) },
  emailAutoReplyWho: { mode: "edit", label: "Email auto-replies: who gets them (real = today; signed, customers, list or off)", group: "Texts and emails", type: "choice", choices: ["real", "signed", "customers", "list", "off"] },
  ownerCodeEmail: { mode: "edit", label: "Sign-in: email for the Owner's sign-in codes (blank = today's address)", group: "Sign-in", type: "text", rule: (v) => (!v.trim() || /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(v.trim()) ? null : "Write one email address, or leave it blank.") },
  fullJobsEveryHours: page("/admin/status", "System", { label: "Full jobs every (hours)", type: "choice", choices: ["1", "2", "3", "4", "6", "8", "12", "24"] }),
  schedulerCron: { mode: "edit", label: "Scheduler (free Cloudflare): how often it calls the site (applied at the next live build)", group: "System", type: "choice", choices: ["*/5 * * * *", "0 */3 * * *"] },
  emailAutoReplyTrustCatalog: { mode: "edit", label: "Email auto-replies: the built-in Catalog reply follows the same who-gets-them choice (off = today)", group: "Texts and emails", type: "bool", rule: (v) => (["on", "off", "true", "false", ""].includes(v) ? null : "On or off.") },
  emailAutoReplyTrusted: { mode: "edit", label: "Email auto-replies: trusted addresses and domains (one per line; used when who = list)", group: "Texts and emails", type: "list", rule: (v) => checkTrustedList(v) },
  smsCatalogRepeatDays: { mode: "edit", label: "Text auto-replies: do not send the catalog again for (days)", group: "Texts and emails", type: "int", min: 0, max: 3650 },
  phoneExtraBalloonsOn: { mode: "edit", label: "Extra balloons on the phone", group: "Phone: booking", type: "bool" },
  phoneScreensEditorOn: { mode: "edit", label: "Use the Phone screens editor (its new controls on the phone line)", group: "Phone: booking", type: "bool" },
  payLinkReopenRule: { mode: "edit", label: "Payment link after Shabbos or Yom Tov opens again (q21 = right after the closed days end, next_working_day = at business hours on the first open day)", group: "Payments", type: "choice", choices: ["q21", "next_working_day"] },
  phoneScreensEditorScope: { mode: "edit", label: "Phone screens editor switch covers (new = only the new controls, all = every Phone screens change, split = two switches)", group: "Phone: booking", type: "choice", choices: ["new", "all", "split"] },
  phoneScreensOldChangesOn: { mode: "edit", label: "Phone screens: changes made before December 2 play (used only when the editor switch covers is split)", group: "Phone: booking", type: "bool" },
  key7HoursSource: { mode: "edit", label: "Main menu key 7 says (recording = the customer service hours recording, cs_read = customer service hours read from the Hours page, office = office hours, both = customer service then office hours)", group: "Phone: booking", type: "choice", choices: ["recording", "cs_read", "office", "both"] },
  key7CsIntro: { mode: "edit", label: "Main menu key 7: words before the customer service hours when they are read (draft until Abraham approves; empty = none)", group: "Phone: booking", type: "text", wording: true, rule: (v) => spokenWords(v) },
  key7OfficeIntro: { mode: "edit", label: "Main menu key 7: words before the office hours when they are read (draft until Abraham approves; empty = none)", group: "Phone: booking", type: "text", wording: true, rule: (v) => spokenWords(v) },
  combinedUploadApproval: { mode: "edit", label: "Combined recordings: how Abraham approves uploads (each = one y per file, batch = one y for a listed batch)", group: "Phone: voice", type: "choice", choices: ["each", "batch"] },
  attractionMenuWordsMode: { mode: "edit", label: "Key 2 and key 6: a changed attraction list (as_today = once the menu words say it, none = added attractions never offered, draft_voice = suggested words in the computer voice until recorded, approved_only = only once recorded)", group: "Phone: menus", type: "choice", choices: ["as_today", "none", "draft_voice", "approved_only"] },
  takenOldSlots: { mode: "edit", label: "Item taken, key 2: the older nearest-day lines (as_today = they play, retire = never played and the newer lines play, fallback = the newer line when it has a recording)", group: "Phone: voice", type: "choice", choices: ["as_today", "retire", "fallback"] },
  screenSafetyMode: { mode: "edit", label: "Phone screens: unsafe changes at Make Live (block = refuse every problem, block_critical = refuse only loops, no way out and keys to a missing screen, warn = warn only)", group: "Phone: menus", type: "choice", choices: ["block", "block_critical", "warn"] },
  voiceSwitchMode: { mode: "edit", label: "Hotline voice for each part (puck_until_all = as today, achird_fixed_puck_live = recordings for fixed lines and Puck for changing parts, achird_everywhere = Achird everywhere, needs the paid Google voice already on)", group: "Phone: voice", type: "choice", choices: ["puck_until_all", "achird_fixed_puck_live", "achird_everywhere"] },
  payStartMinutes: { mode: "edit", label: "Payment link: minutes when the customer starts paying", group: "Payments", type: "int", min: 1, max: 60 },
  payStartEachTime: { mode: "edit", label: "Payment link: the start-paying minutes each time (off = once per link)", group: "Payments", type: "bool" },
  payAddMinutes: { mode: "edit", label: "Payment link: minutes the \"add more time\" button adds", group: "Payments", type: "int", min: 1, max: 30 },
  payAddMaxUses: { mode: "edit", label: "Payment link: how many times the button can be used", group: "Payments", type: "int", min: 0, max: 10 },
  payAddWarnMinutes: { mode: "edit", label: "Payment link: show the button when this many minutes are left", group: "Payments", type: "int", min: 1, max: 30 },
  savedCardWaitsForSola: { mode: "edit", label: "Saved card charge: wait for Sola's records (Card Approved)", group: "Payments", type: "bool" },
  cardApprovedShowPaid: { mode: "edit", label: "Card Approved: show the payment line as Paid (staff screens)", group: "Payments", type: "bool" },
  linkPayVoidPhoneCharges: { mode: "edit", label: "After a Link Payment: Void Unconfirmed Phone Charges in Sola", group: "Payments", type: "bool" },
  cardApprovedVerifyRef: { mode: "edit", label: "Card Approved: Only for a Sola Reference Sola Knows (Checked in Sola First)", group: "Payments", type: "bool" },
  cardApprovedMaxPerOrder: { mode: "edit", label: "Card Approved: Most Sola References per Booking (0 = No Limit)", group: "Payments", type: "int", min: 0, max: 20 },
  unmatchedPhoneChargeReport: { mode: "edit", label: "Unmatched Phone Charges: Email the Owner Sola PhonePay Charges Not on Any Order", group: "Payments", type: "bool" },
  voidNoInvoiceAfterDecline: { mode: "edit", label: "After a Link Payment: Also Void a No-Invoice Sale in a Declined Phone Try's Time", group: "Payments", type: "bool" },
  payLinkAmountCheck: { mode: "edit", label: "Paid Less on Sola's Card Page: Say the Amount Was Changed (Owner Email)", group: "Payments", type: "bool" },
  cardApprovedKeepMinutes: { mode: "edit", label: "Card Approved: minutes the items stay held while Sola's records are checked", group: "Payments", type: "int", min: 1, max: 240 },
  payDeclineMinutes: { mode: "edit", label: "Payment link: minutes added after a declined card", group: "Payments", type: "int", min: 0, max: 60 },
  phoneHangupCheck1Minutes: { mode: "edit", label: "Caller hung up during a phone card payment: first Sola check (minutes after the hang-up)", group: "Payments", type: "int", min: 1, max: 60 },
  phoneHangupCheck2Minutes: { mode: "edit", label: "Caller hung up during a phone card payment: second Sola check, then the hold is released if not paid (minutes)", group: "Payments", type: "int", min: 1, max: 120 },
  phoneHangupBackupMinutes: { mode: "edit", label: "Caller hung up during a phone card payment: last backup Sola check (minutes)", group: "Payments", type: "int", min: 5, max: 1440 },
  phoneCardStopMinutes: { mode: "edit", label: "Phone card payments: minutes before the Shabbos cut-off with no new card payment", group: "Payments", type: "int", min: 0, max: 60 },
  phoneClosingMinutes: { mode: "edit", label: "Shabbos closing line: minutes before shkiah the phone closes orders and payments", group: "Phone: timing", type: "int", min: 0, max: 120 },
  payYomTovIntoShabbosNotice: { mode: "edit", label: "Payment Link: Notice When Yom Tov Ends on Shabbos (yomtov or shabbos)", group: "Payments", type: "choice", choices: ["yomtov", "shabbos"] },
  closingLinkZman: { mode: "edit", label: "Shabbos closing line: the zman the payment link opens after (rabbeinu_tam or tzeis)", group: "Phone: timing", type: "choice", choices: ["rabbeinu_tam", "tzeis"] },
  phoneMenuNoKeyEnd: { mode: "edit", label: "Main menu, no key: what happens at the end", group: "Phone: timing", type: "choice", choices: [...MENU_END_ACTIONS] },
  phoneMenuNoKeyEndLine: { mode: "edit", label: "Main menu, no key: the line played first at the end (a slot name, or none)", group: "Phone: timing", type: "text", rule: slotOrNone },
  phoneNoKeyLine: { mode: "edit", label: "Every other screen, no key: the line before the screen plays again (a slot name, or none)", group: "Phone: timing", type: "text", rule: slotOrNone },
  phoneNoKeyEnd: { mode: "edit", label: "Every other screen, no key: what happens at the end", group: "Phone: timing", type: "choice", choices: [...END_ACTIONS] },
  phoneNoKeyEndLine: { mode: "edit", label: "Every other screen, no key: the line played first at the end (a slot name, or none)", group: "Phone: timing", type: "text", rule: slotOrNone },
  phoneNoKeyVoicemailBox: { mode: "edit", label: "No key or wrong keys: the voicemail box used when the ending is voicemail", group: "Phone: timing", type: "choice", choices: [...END_BOXES] },
  phoneScreenTiming: { mode: "edit", label: "No key: a screen's own values (one screen a line)", group: "Phone: timing", type: "text", rule: (v) => parseScreenTiming(v, (k) => k in PROMPTS).problem },
  phoneWrongKeyLine: { mode: "edit", label: "Wrong key: the line (a slot name, or none)", group: "Phone: timing", type: "text", rule: slotOrNone },
  phoneWrongKeyLimit: { mode: "edit", label: "Wrong key: how many in a row before the ending (0 = no limit)", group: "Phone: timing", type: "int", min: 0, max: 10 },
  phoneWrongKeyEnd: { mode: "edit", label: "Wrong key: what happens after the limit", group: "Phone: timing", type: "choice", choices: [...END_ACTIONS] },
  phoneKeypadOnly: { mode: "edit", label: "Spoken questions answered on the keypad only (name, email; empty = spoken as today)", group: "Phone: timing", type: "text", rule: (v) => (v.split(/[\s,]+/).filter(Boolean).every((f) => (KEYPAD_ONLY_FIELDS as readonly string[]).includes(f)) ? null : "List name and/or email, separated by commas, or leave it empty.") },
  phoneTermsTries: { mode: "edit", label: "Rental terms: tries (no key or a wrong key) before the call ends", group: "Phone: timing", type: "int", min: 1, max: 10 },
  phoneSmsConsentNoKey: { mode: "edit", label: "Order texts question, no key: no texts, or ask once more (never yes)", group: "Phone: timing", type: "choice", choices: ["no", "repeat"] },
  phoneCardOptionNoKey: { mode: "edit", label: "Card payment offer (box 140), no key: the card or the payment link", group: "Phone: timing", type: "choice", choices: ["card", "link"] },
  phonePayChoiceNoKey: { mode: "edit", label: "Pay by card or payment link choice, no key: the link or the card", group: "Phone: timing", type: "choice", choices: ["link", "card"] },
  phoneWaitOutLines: { mode: "edit", label: "Lines that wait out a call ended early with ringing (ring keys, comma between; 4 = customer service)", group: "Phone: timing", type: "text", rule: (v) => (v.split(/[\s,]+/).filter(Boolean).every((k) => ["2", "4", "5", "6", "8", "0"].includes(k)) ? null : "List ring keys from 2, 4, 5, 6, 8 and 0, separated by commas, or leave it empty.") },
  phoneVmAccessCode: { mode: "edit", label: "Staff voicemail by phone: the access code pressed during the general voicemail greeting", group: "Phone: timing", type: "text", rule: (v) => (/^\*[0-9]{1,4}$/.test(v.trim()) ? null : "Star and 1 to 4 digits, for example *74 (pound cannot be used: it skips the greeting).") },
  phoneWrongKeyEndLine: { mode: "edit", label: "Wrong key: the line played after the limit, before the ending (a slot name, or none)", group: "Phone: timing", type: "text", rule: slotOrNone },
  closingLinkOpenAfterMinutes: { mode: "edit", label: "Shabbos closing line: minutes after that zman the payment link opens", group: "Phone: timing", type: "int", min: 0, max: 60 },
  payReopenWindowMinutes: { mode: "edit", label: "Payment link: minutes it stays open after Shabbos or Yom Tov", group: "Payments", type: "int", min: 15, max: 240 },
  payAddButtonOn: { mode: "edit", label: "Payment link: show the \"add more time\" button", group: "Payments", type: "bool" },
  // Abraham, Dec 1, 2026, 4:51 PM ET: the lowest is 2 minutes (at 1 the phone would say "one minutes")
  phoneLinkHoldMinutes: { mode: "edit", label: "Payment link hold, phone (minutes)", group: "Payments", type: "int", min: 2, max: 240 },
  adminLinkHoldMinutes: { mode: "edit", label: "Payment link hold, Admin New booking (minutes)", group: "Payments", type: "int", min: 2, max: 240 },
  nameSpeakingRate: { mode: "edit", label: "Speaking rate for names", group: "Phone: voice", type: "number", min: 0.5, max: 2 },
  paidPromoSkipOptedIn: { mode: "edit", label: "After payment, Line 8: skip it for callers who already get promotions", group: "Phone: after payment", type: "bool" },
  closedDayOfferOn: { mode: "edit", label: "Closed day: offer keeping it from the day before to the day after", group: "Offers and discounts", type: "choice", choices: ["yes", "no"] }, // item 47
  editDeliveredOrders: { mode: "edit", label: "Edit Order on Delivered and Picked-up orders (yes = add items only, full = the Owner may also take items off and change the date and customer)", group: "Bookings", type: "choice", choices: ["yes", "no", "full", "owner"] }, // open question for Abraham, Message 82; "owner" = deep check AD-05 (c)
  closedDayHolidayTimes: { mode: "edit", label: "Closed day on Chanukah and Chol Hamoed: times each item's day price", group: "Offers and discounts", type: "number", min: 1, max: 3 }, // item 47
  closedDayPriceTimes: { mode: "edit", label: "Closed day kept from the day before to the day after: times each item's day price", group: "Offers and discounts", type: "number", min: 1, max: 3 },
  paddleBoatPriceCents: { mode: "edit", label: "Paddle boats: price of each of the first boats on an order (cents; empty = the item's catalog price)", group: "Offers and discounts", type: "int", min: 0, max: 1000000 },
  paddleBoatLaterPriceCents: { mode: "edit", label: "Paddle boats: price of each boat from the lower-price boat on (cents)", group: "Offers and discounts", type: "int", min: 0, max: 1000000 },
  paddleBoatLaterFrom: { mode: "edit", label: "Paddle boats: the lower price starts from boat number", group: "Offers and discounts", type: "int", min: 1, max: 100 },
  laserPackEvery: { mode: "edit", label: "Laser tag: every Nth gun pack is discounted (N)", group: "Offers and discounts", type: "int", min: 2, max: 20 },
  laserPackPercent: { mode: "edit", label: "Laser tag: percent off that pack", group: "Offers and discounts", type: "number", min: 1, max: 100 },
  discountCombine: page("/admin/owner-settings/discount-combine", "Offers and discounts", { label: "Which discounts may combine", type: "json" }),
  thuSunTimes: page("/admin/offers", "Offers and discounts", { label: "Thursday to Sunday: times the rental", type: "number", min: 1, max: 3 }),
  fourthSundayAfter: page("/admin/offers", "Offers and discounts", { label: "Free Sunday: after this many Sundays in a row", type: "int", min: 1, max: 10 }),
  deliveryPromoKjCents: page("/admin/settings#fees-tax", "Offers and discounts", { label: "Delivery promo price: Kiryas Joel (cents)", type: "int", min: 0, max: 1000000 }),
  deliveryPromoAreaCents: page("/admin/settings#fees-tax", "Offers and discounts", { label: "Delivery promo price: nearby towns (cents)", type: "int", min: 0, max: 1000000 }),
  deliveryPromoOutsideCents: page("/admin/settings#fees-tax", "Offers and discounts", { label: "Delivery promo price: anywhere else (cents; empty = no promo there)", type: "int", min: 0, max: 1000000 }),
  taxRatesByZone: page("/admin/settings#fees-tax", "Offers and discounts", { label: "Sales tax per delivery zone (list)", type: "json" }),
  laserAddonsMazeOnly: page("/admin/catalog#laser-addons", "Offers and discounts", { label: "Laser tag add-on packs only with a maze", type: "bool" }),
  laserAddonPriceRules: page("/admin/catalog#laser-addons", "Offers and discounts", { label: "Laser tag add-on prices with and without a maze (by item)", type: "json" }),
  payLinkOwnMethodsOn: page("/admin/settings#payment-methods", "Payments", { label: "Show your own payment methods on the payment link", type: "bool" }),
  payLinkOwnMethodsTitle: page("/admin/settings#payment-methods", "Payments", { label: "Payment link: heading above your own payment methods (draft)", type: "text" }),
  paymentMethodList: page("/admin/settings#payment-methods", "Payments", { label: "Payment methods (list)", type: "json" }),
  addedFees: page("/admin/settings#fees-tax", "Offers and discounts", { label: "Added fees (list)", type: "json" }),
  discountRules: page("/admin/discounts", "Offers and discounts", { label: "Discounts for groups and everyone (list)", type: "json" }),
  phoneSaysDiscount: page("/admin/discounts", "Offers and discounts", { label: "Say the discount on the phone (box 156)", type: "bool" }),
  offerWordsDraft: page("/admin/offers", "Offers and discounts", { label: "Draft words for the offer note and name (waits for Abraham)", type: "json" }),
  customOffers: page("/admin/offers", "Offers and discounts", { label: "The Owner's own offers (list)", type: "json" }),
  offersStacking: { mode: "edit", label: "How offers combine", group: "Offers and discounts", type: "choice", choices: ["best", "add"] },
  disconnectSilenceMinutes: { mode: "edit", label: "Disconnect check: minutes of silence with items in the cart", group: "Phone: after payment", type: "int", min: 1, max: 10 },
  // Admin handoff Phase 2 (Nov 27, 2026): switches that were set in code
  // One line of plain words, up to 200 characters (blank = the placeholder); never a link or a page tag
  paidConfirmedLine: { mode: "edit", label: "After paying: the confirmed line over the order", group: "Texts and emails", type: "text", wording: true, rule: (v) => (!v.trim() ? "The page needs words here; it cannot be empty." : v.trim().length > 200 ? "Keep the line to 200 characters or fewer." : /[<>]|https?:|\n/i.test(v) ? "Use one line of plain words (no links or < > signs)." : null) },
  payClosedReopenNotice: { mode: "edit", label: "Payment link: notice when Shabbos and Yom Tov are back to back", group: "Texts and emails", type: "text", wording: true, rule: (v) => (v.trim().length > 300 ? "Keep the notice to 300 characters or fewer." : null) },
  payClosedNotice: { mode: "edit", label: "Payment link: notice on Shabbos and Yom Tov", group: "Texts and emails", type: "text", wording: true, rule: (v) => (v.trim().length > 200 ? "Keep the notice to 200 characters or fewer." : /[<>]|https?:|\n/i.test(v) ? "Use one line of plain words (no links or < > signs)." : null) },
  payShabbesNotice: { mode: "edit", label: "Payment link: notice on Shabbos", group: "Texts and emails", type: "text", wording: true, rule: (v) => (v.trim().length > 600 ? "Keep the notice to 600 characters or fewer." : /[<>]|https?:/i.test(v) ? "Use plain words (no links or < > signs)." : !v.includes("{start}") || !v.includes("{end}") ? "Keep {start} and {end} in the words: they become the times the link opens and closes." : null) },
  seasonalJoinConfirmOn: { mode: "edit", label: "Seasonal offers: sign-up confirmation text", group: "Texts and promotions", type: "bool" },
  staffPromoMode: { mode: "edit", label: "Staff promo sign-up box: Preview mark", group: "Texts and promotions", type: "choice", choices: ["owner_preview", "live"] },
  posPayChoicesOff: page("/admin/pos", "Orders", { label: "New booking: payment choices switched off", type: "text" }),
  customersDirectoryMatchesOn: { mode: "edit", label: "Customers: show directory matches", group: "Bookings", type: "bool" },
  calendarSpansOff: page("/admin/calendar", "Orders", { label: "Calendar: week lengths switched off", type: "text" }),
  dashboardCardsOff: page("/admin/", "Orders", { label: "Dashboard: cards switched off", type: "text" }),
  stockBuffers: page("/admin/units", "Bookings", { label: "Spare units kept back per item", type: "text" }),
  taxConfirmed: page("/admin/settings", "Fees and tax", { label: "Sales tax rate: last confirmation (who, when, checked with)", type: "text" }),
  dashboardCardsOptIn: page("/admin/", "Orders", { label: "Dashboard: extra cards switched on (Inventory Problems, Money Problems)", type: "text" }),
  searchKindsOff: page("/admin/search", "Orders", { label: "Search: kinds of results switched off", type: "text" }),
  ordersCsvColumnsOff: page("/admin/orders", "Orders", { label: "Orders CSV: columns switched off", type: "text" }),
  liveRefundsOn: page("/admin/bookkeeping?tab=settings", "Payments", { label: "Live refunds (real money back to cards)", type: "bool" }),
  invoiceEmailOn: page("/admin/bookkeeping?tab=settings", "Payments", { label: "Email invoices to customers", type: "bool" }),
  itemTypes: page("/admin/catalog/types", "Catalog", { label: "Item types (what each category and laser item is)", type: "json" }),
  disconnectCheckSeconds: { mode: "edit", label: "Disconnect check: seconds to wait for a key", group: "Phone: after payment", type: "int", min: 1, max: 15 },

  // Locked
  calendarEnabled: lock(PROTECTED, "Hours and calendar", { label: "Shabbos and Yom Tov closing" }),
  googleLiveVoice: lock("Switched only on Hotline prompts, slots page, and it costs money; with the safety check on it needs a fresh code there.", "Phone: voice", { label: "Google voice for the changing parts", page: "/admin/phone/prompts/slots" }),
  promosPerYear: { mode: "edit", label: "Promo texts per customer per year (most)", group: "Offers and discounts", type: "int", min: 1, max: 12 },
  handPriceOn: page("/admin/settings", "Offers and discounts", { label: "Price on an order by hand (Owner, with a reason)", type: "bool" }),
  joinInviteOn: page("/admin/campaigns", "Texts and emails", { label: "JOIN invitation by text (on or off)", type: "bool" }),
  promoStartHour: { mode: "edit", label: "Promo texts: earliest hour (8 = 8 AM; never earlier)", group: "Texts and emails", type: "int", min: 8, max: 20 },
  promoEndHour: { mode: "edit", label: "Promo texts: stop at this hour (21 = 9 PM; never later)", group: "Texts and emails", type: "int", min: 9, max: 21 },
  recordingFlags: lock(SYSTEM, "Phone: voice", { label: "Recordings that need a new recording (automatic)" }),
  recordingValues: lock(SYSTEM, "Phone: voice", { label: "The value each recording was made with (automatic)" }),
  recordingLinks: page("/admin/phone/prompts/slots", "Phone: voice", { label: "Settings spoken inside recordings", type: "json" }),
  staffHoldMusicOn: { mode: "edit", label: "Hold music while staff are rung", group: "Phone: ringing", type: "bool" },
  addressTriesBeforeMenu: { mode: "edit", label: "Address tries before going back to the address menu", group: "Phone: menus", type: "int", min: 1, max: 20 },
  staffMutzeEveryWeek: { mode: "edit", label: "Allow Mutze Shabbos bookings by staff every week", group: "Bookings", type: "bool" },
  staffMutzeDeliveryAfterMin: { mode: "edit", label: "Mutze Shabbos delivery: minutes after Rabbeinu Tam", group: "Bookings", type: "int", min: 0, max: 360 },
  // Q62 (Abraham, Dec 1, 2026, 10:32 PM ET): locked on
  sensitiveSwitchGuard: lock("Locked on (Abraham, Dec 1, 2026): it cannot be switched off.", "Sign-in", { label: "Safety check before turning on recording, Google voice, card payments, Stripe or live refunds" }),
  callRecording: lock("Waits for the Owner's approval of the recording notice; switched only on Phone settings, never from this list.", "Phone: ringing", { label: "Call recording", page: "/admin/phone/settings" }),
  smsHelpText: lock(NOT_IN_USE, "Texts and emails", { label: "HELP reply words (not in use)", wording: true }),
  smsHelpReplyEnabled: lock(NOT_IN_USE, "Texts and emails", { label: "HELP reply switch (not in use)" }),
  supportPhone: lock(NOT_IN_USE, "Texts and emails", { label: "Support phone (not in use)" }),
  operatorAcceptText: lock(NOT_IN_USE, "Phone: ringing", { label: "Old staff accept words (not in use)" }),
  phonePayDeclinesPerDay: { mode: "edit", label: "Card by Phone: Declines per Number in the Block Window (Used Only When Enforced)", group: "Payments", type: "int", min: 1, max: 50 },
  phonePayDeclinesBlockOn: { mode: "edit", label: "Card by Phone: Enforce the Declines Limit (Block the Number, Offer the Payment Link)", group: "Payments", type: "bool" },
  catalogTextMissingAt: lock(SYSTEM, "Texts and emails", { label: "Last catalog text asked for with no pictures" }),
  deliveryAreasLoadedAt: lock(SYSTEM, "Delivery", { label: "Delivery map last loaded" }),
  glBaseCurrency: lock("Fixed: the books are kept in US dollars.", "Bookkeeping", { label: "Bookkeeping currency" }),

  // Edited on their own pages
  hoursSchedules: page("/admin/hours", "Hours and calendar", { label: "Every line's hours", type: "json" }),
  menuOrders: page("/admin/phone/menu-order", "Phone: menus", { label: "Menu order", type: "json" }),
  calendarOverrides: page("/admin/holidays", "Hours and calendar", { label: "Dates opened or closed by hand", type: "list" }),
  calendarDayExtras: page("/admin/holidays", "Hours and calendar", { label: "Your own days: names and which lines", type: "list" }), // Books item 54
  hoursWebsiteNote: page("/admin/settings", "Hours and calendar", { label: "Website note under the hours", wording: true }),
  ownerUsername: page("/admin/staff", "Sign-in", { label: "Owner sign-in username" }),
  // Abraham, Nov 29, 2026: "Keep this device signed in" per role and the new-device alert (Staff > Sign-ins and devices)
  keepSignedInOwner: page("/admin/staff", "Sign-in", { label: "Owner may keep a device signed in", type: "bool" }),
  keepSignedInOffice: page("/admin/staff", "Sign-in", { label: "Secretary may keep a device signed in", type: "bool" }),
  signInPassTries: { mode: "edit", label: "Sign-in: wrong passwords before the lock", group: "Sign-in", type: "int", min: 3, max: 20 },
  depositOn: page("/admin/owner-settings/deposit", "Bookings", { label: "Deposit confirms the order", type: "bool" }), // item 46
  depositKind: page("/admin/owner-settings/deposit", "Bookings", { label: "Deposit: percent or amount" }),
  depositValue: page("/admin/owner-settings/deposit", "Bookings", { label: "Deposit: the percent or amount" }),
  depositBalanceDaysBefore: page("/admin/owner-settings/deposit", "Bookings", { label: "Deposit: rest due days before delivery" }),
  jobsOff: page("/admin/status", "System", { label: "Jobs turned off" }), // item 70
  backupWeekday: page("/admin/status", "System", { label: "Weekly backup day" }),
  voicemailKeepDays: page("/admin/status", "System", { label: "Days deleted voicemails are kept" }),
  jobFailureEmails: page("/admin/status", "System", { label: "Who is emailed when a job fails" }),
  businessHotline: page("/admin/owner-settings/business-numbers", "Phone", { label: "Business numbers: the hotline" }), // item 65
  // item 65 + item 37 (Dec 2, 2026): the info@ texts number moved to Owner Alerts (ownerAlertRoutes); nothing reads this one
  holidayMutzeDeliveryAfterMin: lock("Retired: the Mutze Shabbos delivery time is set by \"Mutze Shabbos delivery: minutes after Rabbeinu Tam\" (Bookings). This old field is no longer used.", "Bookings", { label: "Old Mutze Shabbos delivery minutes (retired)" }),
  infoAlertPhone: lock("Moved: the info@ texts number is set on Messages and Triggers, Owner Alerts. This old field is no longer used.", "Phone", { label: "Business numbers: info@ email alerts by text (moved to Owner Alerts)" }),
  callbackCallerId: page("/admin/owner-settings/business-numbers", "Phone", { label: "Business numbers: number shown when calling a customer back" }),
  sharedNumbers: page("/admin/owner-settings/business-numbers", "Phone", { label: "Business numbers: shared numbers" }),
  orderNumberPrefix: page("/admin/owner-settings/order-number", "Bookings", { label: "Order number prefix" }), // item 45
  // Item 42 (Dec 2, 2026): Delivery settings > Rental days
  rentalDeliveryWindow: page("/admin/delivery-settings", "Bookings", { label: "Rental days: delivery window" }),
  rentalPickupBy: page("/admin/delivery-settings", "Bookings", { label: "Rental days: pickup time" }),
  rentalSameDayReuse: page("/admin/delivery-settings", "Bookings", { label: "Rental days: same-day reuse", type: "bool" }),
  rentalPickupRules: page("/admin/delivery-settings", "Bookings", { label: "Rental days: pickup rule for each weekday" }),
  rentalTypeTimes: page("/admin/delivery-settings", "Bookings", { label: "Rental days: each item type's own times" }),
  // Item 43 (Dec 2, 2026): the phone booking window, on Catalog > Item types
  phoneBookAheadMonths: page("/admin/catalog/types", "Bookings", { label: "Phone booking window: months ahead" }),
  phoneBookAheadDays: page("/admin/catalog/types", "Bookings", { label: "Phone booking window: days ahead instead of months" }),
  phoneBookEarliestDays: page("/admin/catalog/types", "Bookings", { label: "Phone booking window: earliest day (days from today)" }),
  phoneBookWindowByCategory: page("/admin/catalog/types", "Bookings", { label: "Phone booking window for each category" }),
  signInCodeTriesPerDay: { mode: "edit", label: "Sign-in: wrong codes in 24 hours before the lock", group: "Sign-in", type: "int", min: 5, max: 100 },
  customReports: page("/admin/reports", "Reports", { label: "Reports made by the Owner: columns, filter and who may download them" }),
  depositWordsDraft: page("/admin/owner-settings/deposit", "Payments", { label: "Deposit words for customers (draft)" }),
  depositWords: page("/admin/owner-settings/deposit", "Payments", { label: "Deposit words for customers (approved)" }),
  orderPrefixWordsDraft: page("/admin/owner-settings/order-number", "Bookings", { label: "How customers see the order number (draft)" }),
  orderPrefixWords: page("/admin/owner-settings/order-number", "Bookings", { label: "How customers see the order number (approved)" }),
  customBookReports: page("/admin/bookkeeping?tab=reports", "Bookkeeping", { label: "Bookkeeping reports made by the Owner: columns and their order" }),
  booksAgingDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: aging days (where each days-late group ends)" }),
  booksCountyTowns: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: towns added to the sales tax county list" }),
  booksQuickbooksAccounts: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: QuickBooks account names" }),
  booksSolaMatchTolerance: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: Sola deposit match tolerance" }),
  booksSolaBatchDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days a Sola batch can cover" }),
  booksSolaFees: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: Sola fees in the books" }),
  booksReuseExemptCert: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: reuse a customer's exempt certificate" }),
  booksFilesBackup: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: back up the Books files" }),
  salesTaxByCounty: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Sales tax by the delivery county (on or off)" }),
  salesTaxCountyRates: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Sales tax rate of each county" }),
  booksOptionsAccountantOk: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: Books options the accountant said OK for" }),
  booksCancelFeeTax: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: sales tax on a kept cancellation fee" }),
  booksEstimatedTax: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: estimated tax reminders" }),
  booksMoveDueDates: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: move due dates off weekends and holidays" }),
  booksGovHolidays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: government holidays for due dates" }),
  booksCountyTownsAll: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: towns and their counties (the whole list)" }),
  booksBankMatchDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank match days", type: "int" }),
  books1099Cents: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: 1099 amount (cents; empty = the law's)" }),
  books1099AccountantOk: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: the accountant said OK to the 1099 amount" }),
  booksSalesTaxFrequency: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: how often sales tax is filed" }),
  booksTaxAccountantOk: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: the accountant said OK to the sales tax filing" }),
  pronunciations: page("/admin/phone/pronunciation", "Phone", { label: "Pronunciation: how the live voice says a word" }),
  statusLists: page("/admin/owner-settings/statuses", "Bookings", { label: "Statuses, stages and unit conditions: order, on or off, added entries" }),
  // Item 64 (Dec 2, 2026): sign-in numbers and ways, on the Staff page
  signInLockMinutes: page("/admin/staff", "Sign-in", { label: "Sign-in: minutes locked after too many wrong passwords", type: "int" }),
  signInCodeMinutes: page("/admin/staff", "Sign-in", { label: "Sign-in: minutes a code works", type: "int" }),
  signInCodeTries: page("/admin/staff", "Sign-in", { label: "Sign-in: wrong tries for one code", type: "int" }),
  keysUnlockMinutes: { mode: "edit", label: "API Keys page: minutes it stays open with no activity", group: "Sign-in", type: "int", min: 5, max: 30 }, // deep check A-29
  keysTries: { mode: "edit", label: "API Keys page: wrong passwords or codes before it locks", group: "Sign-in", type: "int", min: 3, max: 10 }, // deep check A-29
  keysLockMinutes: { mode: "edit", label: "API Keys page: minutes it stays locked", group: "Sign-in", type: "int", min: 15, max: 240 }, // deep check A-29
  signInMinChars: page("/admin/staff", "Sign-in", { label: "Sign-in: shortest password (characters)", type: "int" }),
  signInSessionHours: page("/admin/staff", "Sign-in", { label: "Sign-in: hours a normal sign-in lasts", type: "int" }),
  signInCodeSends: page("/admin/staff", "Sign-in", { label: "Sign-in: codes one person can ask for in 10 minutes", type: "int" }),
  signInWays: page("/admin/staff", "Sign-in", { label: "Sign-in: the ways each role may sign in" }),
  keepSignedInDriver: page("/admin/staff", "Sign-in", { label: "Delivery drivers may keep a device signed in", type: "bool" }),
  keepSignedInRoles: page("/admin/staff", "Sign-in", { label: "Keep a device signed in: own choice per role made in Staff > Roles" }),
  newDeviceAlertOn: page("/admin/staff", "Sign-in", { label: "Alert when a new device signs in", type: "bool" }),
  stockAddress: page("/admin/settings", "Delivery", { label: "Warehouse address (delivery routes)" }),
  salesTaxPercent: page("/admin/settings", "Fees and tax", { label: "Sales tax (percent)", type: "number" }),
  zoneKjPlaces: page("/admin/settings", "Delivery", { label: "Kiryas Joel place names", type: "list" }),
  zoneAreaPlaces: page("/admin/settings", "Delivery", { label: "Nearby town names", type: "list" }),
  zoneCountyPlaces: page("/admin/delivery-settings", "Delivery", { label: "Rest of Orange County town names", type: "list" }),
  geoBackupCensusOn: page("/admin/delivery-settings", "Delivery", { label: "Address check backup 1: US Census Bureau", type: "bool" }),
  geoBackupOsmOn: page("/admin/delivery-settings", "Delivery", { label: "Address check backup 2: OpenStreetMap", type: "bool" }),
  addressRecheckEarlyMinutes: page("/admin/delivery-settings", "Delivery", { label: "Address re-check every (minutes) at first", type: "number" }),
  addressRecheckEarlyForMinutes: page("/admin/delivery-settings", "Delivery", { label: "Address re-check: first period (minutes)", type: "number" }),
  addressRecheckLaterMinutes: page("/admin/delivery-settings", "Delivery", { label: "Address re-check every (minutes) after that", type: "number" }),
  emailLook: { mode: "edit", label: "Email look (colors, logo and text size of every email)", group: "Texts and emails", type: "json", rule: (v) => checkEmailLookSetting(v) },
  emailSignature: page("/admin/settings", "Texts and emails", { label: "Email signature", wording: true }),
  emailMailingAddress: page("/admin/settings", "Texts and emails", { label: "Mailing address in promotional emails", wording: true }),
  catalogName: page("/admin/catalog-send", "Texts and emails", { label: "Catalog name (in the email subject)", wording: true }),
  catalogEmailSubjectText: page("/admin/catalog-send", "Texts and emails", { label: "Catalog email subject", wording: true }),
  catalogEmailBodyText: page("/admin/catalog-send", "Texts and emails", { label: "Catalog email words", wording: true }),
  catalogTextItems: page("/admin/catalog-send", "Texts and emails", { label: "Catalog pictures for texts", type: "json" }),
  catalogAutoAttach: page("/admin/catalog-send", "Texts and emails", { label: "Attach the catalog file to the catalog email", type: "bool" }),
  catalogTextPicture1: page("/admin/catalog", "Texts and emails", { label: "Catalog text picture 1" }),
  catalogTextPicture2: page("/admin/catalog", "Texts and emails", { label: "Catalog text picture 2" }),
  achirdWholeLine: page("/admin/phone/prompts/slots", "Phone: voice", { label: "Whole lines from recorded pieces", type: "bool" }),
  offersIntro: page("/admin/offers", "Offers and discounts", { label: "Offers page: line at the top" }),
  phoneMenuNames: page("/admin/phone/menu-names", "Phone", { label: "Phone menu names in the call log" }),
  joinInviteText: page("/admin/campaigns", "Texts", { label: "JOIN invite text" }),
  mutzeNightCutoff: page("/admin/offers", "Offers and discounts", { label: "Mutze Shabbos after midnight: belongs to Saturday until" }),
  mutzePriceChanukah: page("/admin/offers", "Offers and discounts", { label: "Mutze Shabbos price: Chanukah" }),
  mutzePriceCholHamoed: page("/admin/offers", "Offers and discounts", { label: "Mutze Shabbos price: Chol Hamoed" }),
  mutzePriceRegular: page("/admin/offers", "Offers and discounts", { label: "Mutze Shabbos price: regular weeks" }),
  invoiceTermsDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Payment terms new invoices start with (days)" }), // Books audit
  invoiceCancelledBooking: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "A cancelled booking's invoice (draft)" }), // Books audit
  mutzeAloneDaysUse: page("/admin/offers", "Offers and discounts", { label: "Mutze Shabbos alone: how the days charged are used (draft)" }), // Books bug 2
  phoneMutzeRegularWeeks: lock("Waits for Abraham's approval of the phone lines for regular weeks; switched only on the Offers page.", "Offers and discounts", { label: "Phone offers Mutze Shabbos on regular weeks", page: "/admin/offers" }),
  deliveryZoneList: { mode: "edit", label: "Delivery zones: on or off, order and which prices each zone uses", group: "Delivery", type: "json", rule: (v) => checkZoneListSetting(v) },
  deliveryMapUrl: { mode: "edit", label: "Delivery map link (Google My Maps; empty = today's map)", group: "Delivery", type: "text", rule: (v) => checkMapUrlSetting(v) },
  zoneLineMeters: { mode: "edit", label: "A house this close to a zone line counts as on it (meters)", group: "Delivery", type: "int", min: 0, max: 50 },
  deliveryCounties: { mode: "edit", label: "Counties we deliver to outside every zone", group: "Delivery", type: "text", rule: (v) => checkCountiesSetting(v) },
  deliveryAreas: page("/admin/delivery-settings", "Delivery", { label: "Delivery map areas", type: "json" }),
  localStreets: page("/admin/delivery-settings", "Delivery", { label: "Kiryas Joel $10 streets", type: "list" }),
  phoneStreetMatchesMax: page("/admin/phone/settings", "Phone: address steps", { label: "Street search: most matches read", type: "number" }),
  phoneAttractionLines: page("/admin/phone/settings", "Phone: menus", { label: "Key 2 and key 6: recordings per attraction", type: "json" }),
  phoneWelcomeBackOn: page("/admin/phone/settings", "Phone: bookings", { label: "Welcome back (unfinished cart) on", type: "bool" }),
  phoneWelcomeBackCalls: page("/admin/phone/settings", "Phone: bookings", { label: "Welcome back: earlier calls counted", type: "number" }),
  phoneWelcomeBackDays: page("/admin/phone/settings", "Phone: bookings", { label: "Welcome back: days back (0 = no limit)", type: "number" }),
  phoneCheckoutDirectionsOn: page("/admin/phone/settings", "Phone: checkout", { label: "Checkout: delivery instructions question (box 34)", type: "bool" }),
  phoneCheckoutBreakdownOn: page("/admin/phone/settings", "Phone: checkout", { label: "Checkout: what the total includes (box 56)", type: "bool" }),
  phoneAddressLookupOn: page("/admin/phone/settings", "Phone: checkout", { label: "Checkout: address lookup by phone number", type: "bool" }),
  phoneUnitRequiredOn: page("/admin/phone/settings", "Phone: checkout", { label: "Unit required when the directory lists units", type: "bool" }),
  phoneCheckoutSmsFirst: page("/admin/phone/settings", "Phone: checkout", { label: "Order texts question before the delivery instructions", type: "bool" }),
  phoneErrorLine: page("/admin/phone/settings", "Phone: errors", { label: "Line on a system error", type: "text" }),
  phoneErrorAction: page("/admin/phone/settings", "Phone: errors", { label: "After a system error", type: "text" }),
  phoneUnknownStepLine: page("/admin/phone/settings", "Phone: errors", { label: "Line on an unknown step", type: "text" }),
  phoneUnknownStepAction: page("/admin/phone/settings", "Phone: errors", { label: "After an unknown step", type: "text" }),
  hotlineVoiceRate: page("/admin/phone/settings", "Phone: voice", { label: "Hotline voice speed", type: "text" }),
  hotlineVoice: page("/admin/phone/settings", "Phone: voice", { label: "Hotline voice (lines with no recording)", type: "text" }),
  phoneBalloonList: page("/admin/phone/settings", "Phone: bookings", { label: "Jumping balloons on the phone (order and on/off)", type: "json" }),
  ringExtraLines: page("/admin/phone/settings", "Phone: ringing", { label: "Added extensions", type: "list" }),
  ringExtraRoutes: page("/admin/phone/settings", "Phone: ringing", { label: "Added extensions: which phones they ring", type: "json" }),
  phoneStarNowHouseUnit: page("/admin/phone/settings", "Phone: address", { label: "Star at once on house number and unit", type: "bool" }),
  phoneStreetLetters: page("/admin/phone/settings", "Phone: address", { label: "Letters compared in the keypad street search", type: "text" }),
  phoneAttractionTypes: page("/admin/phone/settings", "Phone: bookings", { label: "Attractions on keys 2 and 6", type: "list" }),
  phoneCatsMore: page("/admin/phone/settings", "Phone: bookings", { label: "More categories on key 9", type: "bool" }),
  phoneQtyAsk: page("/admin/phone/settings", "Phone: bookings", { label: "Categories that ask the quantity", type: "json" }),
  phoneZipMenu: page("/admin/phone/settings", "Phone: address", { label: "Zip menu towns on the phone", type: "list" }),
  phoneEmailEndings: page("/admin/phone/settings", "Phone: catalog", { label: "Email endings on the keypad", type: "list" }),
  phoneWithheldList: page("/admin/phone/settings", "Phone: ringing", { label: "Withheld caller IDs", type: "list" }),
  phoneBlockedAction: page("/admin/phone/settings", "Phone: ringing", { label: "What blocked callers get", type: "text" }),
  phoneBlockedLine: page("/admin/phone/settings", "Phone: ringing", { label: "Line for blocked callers", type: "text" }),
  blockedCallers: page("/admin/phone/settings", "Phone: ringing", { label: "Blocked callers", type: "list" }),
  smsTestOnly: page("/admin/phone/settings", "Texts and emails", { label: "Customer texts to test numbers only", type: "bool" }),
  smsTestNumbers: page("/admin/phone/settings", "Texts and emails", { label: "Texting test numbers", type: "list" }),
  smsForwardEnabled: page("/admin/phone/settings", "Texts and emails", { label: "Copy incoming texts to the Owner", type: "bool" }),
  smsForwardPhone: page("/admin/phone/settings", "Texts and emails", { label: "Phone for copies of incoming texts" }),
  vmBoxRules: page("/admin/phone/settings/voicemail-boxes", "Phone: voicemail", { label: "Voicemail box choices (keys, greetings, silence, MP3)", type: "json" }),
  voicemailMms: page("/admin/voicemail", "Texts and emails", { label: "Voicemail sound file in the alert text", type: "bool" }),
  missedCallAlerts: page("/admin/voicemail", "Texts and emails", { label: "Missed-call alerts", type: "bool" }),
  incomingTextEmail: page("/admin/voicemail", "Texts and emails", { label: "Email copy of incoming texts", type: "bool" }),
  paymentTestNumbers: page("/admin/phone/phonepay", "Payments", { label: "Card payment test numbers", type: "list" }),
  phoneCardProvider: page("/admin/phone/phonepay", "Payments", { label: "Card payment service on the phone", type: "choice", choices: ["sola", "stripe"] }),
  solaListenOn: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper", type: "bool" }),
};

/** Website words (website Phase W2, Nov 27, 2026): edited here as customer words, checked by the website's own rules. */
const SITE_WORD_LABELS: Record<SiteWordKey, string> = {
  siteSlogan: "Home page: big heading (slogan)",
  siteIntro: "Home page: line under the slogan",
  siteWhyList: "Home page: Why Choose list (one item per line)",
  siteStep1Word: "How It Works: step 1 word",
  siteStep1Text: "How It Works: step 1 sentence",
  siteStep2Word: "How It Works: step 2 word",
  siteStep2Text: "How It Works: step 2 sentence",
  siteStep3Word: "How It Works: step 3 word",
  siteStep3Text: "How It Works: step 3 sentence",
  siteHowItWorksDelivery: "How It Works: delivery sentence under the steps",
  siteHeroDelivery: "Home page: delivery line in the Call to book card",
  siteServiceAreaDeliveryNote: "Service Area: delivery note in the Kiryas Joel box",
  siteFinalCtaTitle: "Home page: yellow call band heading",
  siteFinalCtaText: "Home page: yellow call band sentence",
  siteHoursNote: "Our Hours: the box beside the hours",
  siteSignupDoneTitle: "Text updates page: first line after signing up",
  siteSignupDoneLine: "Text updates page: second line after signing up",
  siteSignupJoinedLine: "Text sign-up: line after the right code (promotions joined)",
  siteTextUpdatesHeading: "Text updates page: heading",
  siteTextUpdatesIntro: "Text updates page: line under the heading",
  siteStayKicker: "Stay Informed (home page): small label above the title",
  siteStayTitle: "Stay Informed (home page): title",
  siteStayIntro: "Stay Informed (home page): line under the title",
  siteHeroSticker: "Hero: yellow sticker above the slogan",
  siteRentalsKicker: "Our Rentals: small label above the title",
  siteRentalsTitle: "Our Rentals: title",
  siteWhyTitle: "Why Choose: title",
  siteHowKicker: "How It Works: small label above the title",
  siteHowTitle: "How It Works: title",
  siteAreaKicker: "Service Area: small label above the title",
  siteAreaTitle: "Service Area: title",
  siteHoursKicker: "Our Hours: small label above the title",
  siteHoursTitle: "Our Hours: title",
  siteContactKicker: "Contact Us: small label above the title",
  siteContactTitle: "Contact Us: title",
  siteCatalogEmailButton: "Catalog card: email button",
  siteCatalogTextButton: "Catalog card: text button",
  siteCatalogEmailHint: "Catalog card: light grey hint in the email box",
  siteCatalogPhoneHint: "Catalog card: light grey hint in the phone box",
  siteCatalogSent: "Catalog card: message after the catalog is emailed",
  siteCatalogTextSent: "Catalog card: message after the catalog is texted",
  siteCatalogAgain: "Catalog card: message when that email already got it today",
  siteCatalogTextAgain: "Catalog card: message when that number already got it today",
  siteCatalogBadEmail: "Catalog card: message for an email address that is not valid",
  siteCatalogBadPhone: "Catalog card: message for a phone number that is not valid",
  siteCatalogFailed: "Catalog card: message when it could not be sent",
  siteCallCardLabel: "Hero card: small label above the phone number",
  siteCustomerServiceLabel: "Our Hours: label above customer service's hours",
  siteContactBusinessLabel: "Contact Us: label above the business name",
  siteContactPhoneLabel: "Contact Us: label above the phone number",
  siteContactEmailLabel: "Contact Us: label above the email address",
  siteContactAreaLabel: "Contact Us: label above the service area",
  siteContactHoursLabel: "Contact Us: label above the hours",
  siteFooterExplore: "Footer: first column heading",
  siteFooterRentals: "Footer: second column heading",
  siteFooterContact: "Footer: third column heading",
  siteAreaMainLabel: "Service Area: small label in the first card",
  siteAreaMain: "Service Area: main area (big name in the first card)",
  siteAreaMainSub: "Service Area: line under the main area",
  siteAreaAlsoTitle: "Service Area: small label in the second card",
  siteAreaTowns: "Service Area: nearby towns (one per line)",
  siteAreaRegion: "Service Area: the county line under the towns",
  siteFooterBlurb: "Footer: short description under the name",
  siteNavLinks: "Menu links: name | address, one per line (top of every page and the footer)",
  siteBusinessPhone: "Business details: the phone number the website shows",
  siteBusinessEmail: "Business details: the email address the website shows",
  siteBusinessAddress: "Business details: the address the website shows (empty = none)",
  siteContactAddressLabel: "Contact Us: label above the address",
  siteHeroCallButton: "Home page: the Call button at the top",
  siteHeroExploreButton: "Home page: the button to Our Rentals at the top",
  siteCallBandButton: "Yellow call band: the Call button",
  sitePayReviewTitle: "Pay page: line under the heading ({number} = order number)",
  sitePayButton: "Pay page: the button to the secure card page",
  sitePayButtonPending: "Pay page: the button while it opens the card page",
  sitePaySecureLine: "Pay page: line under the button",
  sitePayNotWaiting: "Pay page: when the order is not waiting for payment",
  sitePaidThanks: "After paying: heading while the payment is confirmed",
  sitePaidBeingConfirmed: "After paying: line while the payment is confirmed ({order})",
  sitePaidFailedTitle: "After paying: heading when the card did not go through",
  sitePaidFailedLine: "After paying: line when the card did not go through ({phone})",
};
for (const k of SITE_WORD_KEYS)
  EXACT[k] = { mode: "edit", label: SITE_WORD_LABELS[k], group: k.startsWith("siteSignup") || k.startsWith("siteTextUpdates") ? "Website: text updates page" : k.startsWith("siteCatalog") ? "Website: catalog card" : k.startsWith("siteFooter") ? "Website: footer" : k.startsWith("sitePay") || k.startsWith("sitePaid") ? "Website: pay page" : k === "siteNavLinks" ? "Website: menu links" : k.startsWith("siteBusiness") ? "Website: business details" : "Website: home page", type: k === "siteWhyList" || k === "siteAreaTowns" || k === "siteNavLinks" ? "list" : "text", wording: true, rule: (v) => checkSiteWords(k, v) };

/** Website switches (website Phase W4) */
EXACT.siteCatalogCardOn = { mode: "edit", label: "Home page: catalog card (Email me / Text me the catalog)", group: "Website: switches", type: "bool" };
EXACT.siteCatalogSendsPerAddressPerDay = { mode: "edit", label: "Catalog card: most sends from one internet address in 24 hours", group: "Website: switches", type: "int", min: 1, max: 100 };

/** Website plan item 67 (Abraham, Dec 2, 2026): the home page sections, order and on/off (Owner; not words) */
EXACT.siteHomeSections = { mode: "edit", label: "Home page: the sections, in order (add off to hide one)", group: "Website: switches", type: "list", rule: (v) => checkHomeSections(v) };

/** Website plan item 69 (Abraham, Dec 2, 2026): the legal pages' text and effective date (customer words), Terms on/off */
for (const [k, label] of [["Privacy", "Privacy Policy"], ["Terms", "Terms and Conditions"], ["SmsTerms", "text message terms"]] as const) {
  EXACT[`legal${k}Text`] = { mode: "edit", label: `Legal pages: the ${label} page's text (empty = today's)`, group: "Website: legal pages", type: "list", wording: true, rule: (v) => checkLegalText(v, k === "Privacy" ? "privacy" : k === "Terms" ? "terms" : "smsTerms") };
  EXACT[`legal${k}Date`] = { mode: "edit", label: `Legal pages: the ${label} page's effective date (empty = today's)`, group: "Website: legal pages", type: "text", wording: true, rule: (v) => checkLegalDate(v) };
}
EXACT.termsLiveOn = { mode: "edit", label: "Legal pages: Terms and Conditions on the live website", group: "Website: legal pages", type: "bool" };

/** Website plan item 68 (Abraham, Dec 2, 2026): the logo and the brand colors (Owner; previewed first; not words) */
EXACT.siteLogoUrl = { mode: "edit", label: "Business details: the logo (a secure link to a picture; empty = today's logo)", group: "Website: business details", type: "text", rule: (v) => checkLogoUrl(v) };
EXACT.siteColors = { mode: "edit", label: "Business details: the brand colors (name and code, one per line)", group: "Website: business details", type: "list", rule: (v) => checkColors(v) };

/** Website plan item 67 (Abraham, Dec 2, 2026): the Owner's own pages (customer words) */
EXACT.sitePages = { mode: "edit", label: "Your own pages (name | Title | on or off | menu or no menu, then the text; --- between pages)", group: "Website: pages", type: "list", wording: true, rule: (v) => checkSitePages(v) };

/** Search listing (website Phase W3): each public page's title and description, customer words. */
for (const k of SEO_KEYS) {
  const p = SEO_PAGES[seoPageOf(k)!];
  EXACT[k] = { mode: "edit", label: `${p.name}: ${k.endsWith("Title") ? "title in Google and the browser tab" : "description in Google"}`, group: "Website: search listing", type: "text", wording: true, rule: (v) => checkSeo(k, v) };
}

const FAMILIES: [RegExp, Spec][] = [
  [/^timer[A-Z]/, { mode: "edit", group: "Phone: timing", type: "int" }], // limits filled in from timers.ts below
  [/^(ring[A-Z][A-Za-z]*\d|operator(Targets|Mode|AcceptPrompt))$/, page("/admin/phone/settings", "Phone: ringing")],
  [/^phoneOffer/, page("/admin/phone/offers", "Phone: offers")],
  [/^(solaPhonePay|phonePay)/, page("/admin/phone/phonepay", "Payments")],
  [/^music[A-Z]/, page("/admin/phone/music", "Phone: music")],
  [/^(deliveryFee|deliveryPromo|deliveryExtraItem|deliveryExtraBoat|deliveryBounce|deliveryLaser|deliveryPaddle)/, page("/admin/delivery-settings", "Fees and tax")],
  [/^(solaFee|book[A-Z]|gl[A-Z])/, page("/admin/bookkeeping", "Bookkeeping")],
  [/^(laserThirdSetHalfOn|offer[A-Z]|holiday[A-Z])/, page("/admin/offers", "Offers and discounts")],
  [/^(erev|candle|reopen|phoneCutoff|shabbesSave|sameDayCutoff|sameDayHours|sameDayCloseAreas|close[A-Z]|calendar(Latitude|Longitude)|hours[A-Z])/, page("/admin/settings", "Hours and calendar")],
];

const TIMER = new Map(PHONE_TIMERS.map((t) => [t.key, t]));

export function specFor(key: string): Spec | null {
  const t = TIMER.get(key as never);
  if (t) return { mode: "edit", group: "Phone: timing", type: "int", min: t.min, max: t.max, label: t.label };
  return EXACT[key] ?? FAMILIES.find(([re]) => re.test(key))?.[1] ?? null;
}

const SECRET = /(apikey|api_key|secret|token|password|pin$|webhook)/i;

function humanize(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}
const displayType = (v: unknown): ConfigType => (typeof v === "boolean" ? "bool" : "text");

/** MN-03: spoken opening words: at most 300 characters, no contractions (the phone rule), never code. */
function spokenWords(v: string): string | null {
  return (v.length > 300 ? "At most 300 characters." : /n't\b|'(re|ll|ve|d|m)\b|\b(it|that|there|what|let)'s\b/i.test(v) ? "Spoken words have no contractions (say 'do not', not 'don't')." : null);
}

function ruleFor(type: ConfigType, min?: number, max?: number, choices?: string[]): Rule | undefined {
  if (type === "int" && min !== undefined && max !== undefined) return rules.wholeBetween(min, max);
  if (type === "number" && min !== undefined && max !== undefined) return rules.numberBetween(min, max);
  if (type === "choice" && choices) return rules.oneOf(choices);
  if (type === "bool") return (v) => (["on", "off", "true", "false", ""].includes(v.trim()) ? null : "Choose on or off.");
  return undefined;
}

/** Every Admin setting with its explicit entry (secrets are never listed). */
export function configDefs(): ConfigDef[] {
  return Object.entries(SETTING_DEFAULTS as Record<string, unknown>)
    .filter(([k]) => !SECRET.test(k))
    .map(([key, def]) => {
      const s = specFor(key) ?? lock("No entry in the settings list yet (Needs Claude to connect).", "Other settings");
      const type = s.type ?? displayType(def);
      const explain = CONFIG_EXPLANATIONS[key] ?? null;
      return {
        key,
        label: s.label ?? humanize(key),
        help: explain?.what ?? "",
        group: s.group,
        type,
        default: def,
        min: s.min,
        max: s.max,
        choices: s.choices,
        wording: s.wording ?? false,
        mode: s.mode,
        page: s.page,
        locked: s.locked,
        rule: s.mode === "edit" ? (s.rule ?? ruleFor(type, s.min, s.max, s.choices)) : undefined,
        usedBy: CONFIG_USAGE[key] ?? [],
        explain,
      } satisfies ConfigDef;
    });
}

export function configDef(key: string): ConfigDef | null {
  // Customer words (Abraham, Nov 28, 2026, 11:40 PM): "words.<id>", edited in Settings > Wording, with the blank guard
  if (isWordKey(key)) {
    const w = wordDef(key)!;
    return { key, label: w.label, help: w.explain, group: "Customer words", type: "text", default: w.text, wording: true, mode: "edit", rule: (v) => checkWords(w.id, v), usedBy: [], explain: { what: w.explain, where: WORD_SECTIONS[w.section]?.help ?? "", ifChanged: `Customers see the new words from the next page or message. Example: ${w.example}` } };
  }
  return configDefs().find((d) => d.key === key) ?? null;
}

/** Check a typed value against its setting; returns the value to store, or a plain-English reason. */
export function validateConfig(def: ConfigDef, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (def.mode === "locked") return { ok: false, error: def.locked ?? "This setting is locked." };
  if (def.mode === "page") return { ok: false, error: `This is edited and checked on its own page: ${def.page}` };
  if (!def.rule) return { ok: false, error: "This setting has no check yet, so it cannot be changed here." };
  const t = raw.replace(/\r/g, "").trim();
  const reason = def.rule(t);
  if (reason) return { ok: false, error: reason };
  if (def.type === "bool") return { ok: true, value: t === "on" || t === "true" };
  if (def.type === "int" || def.type === "number") return { ok: true, value: String(Number(t)) };
  return { ok: true, value: t };
}
