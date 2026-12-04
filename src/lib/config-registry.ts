import { checkMenuText } from "@/lib/nav-arrange";
import { checkShiftLines } from "@/lib/shift-lines";
import { checkAssignedList } from "@/lib/assigned-list";
/** P22: the ringing lines (RING_KEYS in ivr/routing.ts; a test keeps them equal). */
export const SILENT_LINE_KEYS: readonly string[] = ["2", "4", "5", "6", "8", "0"];
import { placeholderPageOn } from "@/lib/page-templates";
import { checkTakenPerCategory } from "@/lib/phone-offers";
import { checkCheckoutStepOrder } from "@/lib/checkout-steps";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { checkIpList } from "@/lib/ip-allow";
import { PA_CHOICES } from "@/lib/pa-options";
import { taxCategoryListProblem } from "@/lib/tax-categories";
import { deliveryRulesProblem } from "@/lib/delivery-rules";
import { Y_CHOICES, centsMapProblem, datesProblem, isRealDate, paddleTiersProblem, phoneCentsProblem, timesMapProblem, untaxedProblem } from "@/lib/y-options";
import { checkOwnCodeWords } from "@/lib/signup-code-mode";
import { checkSitePhotos } from "@/lib/logo-upload";
import { checkYesAsk } from "@/lib/signup-yes";
import { checkA11yStatement } from "@/lib/a11y-statement";
import { checkZips } from "@/lib/decided-alternatives";
import { checkPageSchedule } from "@/lib/page-schedule";
import { checkCategorySeo } from "@/lib/category-pages";
import { checkMediaDetails } from "@/lib/media-library";
import { checkPageMoves, checkPageSeo } from "@/lib/page-seo";
import { checkItemDetailLabels, checkItemDetails } from "@/lib/item-details";
import { checkFaq, checkFaqWords } from "@/lib/faq";
import { checkBadges, checkToolWords } from "@/lib/catalog-tools";
import { checkWidgetWords } from "@/lib/site-widgets";
import { checkAds, checkCookieWords, checkGa4, checkPixel } from "@/lib/site-analytics";
import { checkBlogPosts, checkBlogWords } from "@/lib/site-blog";
import { checkExtraWords as checkInquiryExtraWords } from "@/lib/inquiry-extra";
import { checkAvailWords } from "@/lib/availability-info";
import { checkPartners } from "@/lib/partner-api";
import { checkPhotoWords } from "@/lib/inquiry-photos";
import { checkWeglotCode } from "@/lib/site-translate";
import { checkCouponWords } from "@/lib/web-ideas-4";
import { checkMessageWords, checkReferWords, checkLoyalWords, checkWaitlistWords } from "@/lib/web-ideas-4";
import { checkPackageWords, checkBundleRules, checkQuoteWords, checkLookupWords } from "@/lib/web-ideas-3";
import { checkZoneWords, checkTownFees, checkGoogleWords, checkProfileUrl, checkHolyBanner } from "@/lib/web-ideas-2";
import { checkCalendarWords, checkCompareWords, checkSpaceWords, checkItemSpace, checkGallery } from "@/lib/web-ideas";
import { checkAmounts, checkCodeWords as checkGiftCodeWords, checkExpiryYears, checkGiftWords } from "@/lib/gift-card-sale";
import { checkSafetyWords, checkSignWords } from "@/lib/safety-rules";
import { checkRainWords } from "@/lib/rain-alert";
import { checkTrackWords } from "@/lib/delivery-track";
import { checkChoicesLabel } from "@/lib/site-analytics";
import { checkAnalyticsPrivacyLine } from "@/lib/site-analytics";
import { checkClarity } from "@/lib/site-analytics";
import { checkPrivacyLine } from "@/lib/lead-pages";
import { checkItemFilters, checkShortLabel, checkSoldOutItems } from "@/lib/site-browse";
import { checkQuantityLabel } from "@/lib/item-quantity";
import { checkCityWords } from "@/lib/site-visitor-city";
import { checkPortfolio, checkPortfolioWords } from "@/lib/site-portfolio";
import { checkHiddenItems } from "@/lib/website-hidden-items";
import { checkCollections, checkSubCategories } from "@/lib/site-groups";
import { checkItemVideos } from "@/lib/site-videos";
import { checkAnnouncements } from "@/lib/announcements";
import { checkInquiryWords } from "@/lib/inquiry-copy";
import { checkLayers, layerAllowed } from "@/lib/option-layers";
import { checkAreaLine } from "@/lib/area-line";
import { checkPageDescription } from "@/lib/page-meta";
import { checkReviews } from "@/lib/site-reviews";
import { checkLandingTemplate } from "@/lib/seo-landing";
import { checkHoldKinds } from "@/lib/held-email-kinds";
import { checkCountiesSetting, checkMapUrlSetting, checkZoneListSetting } from "@/lib/delivery-zone-list";
import { CONFIG_USAGE } from "@/lib/config-usage.generated";
import { accessoryNeedsRule } from "@/lib/accessory-needs";
import { surfaceRulesRule } from "@/lib/surface-rules";
import { loadTargetsRule } from "@/lib/load-test";
import { rentalBufferDaysRule } from "@/lib/rental-buffer-days";
import { overbookItemsRule } from "@/lib/overbooking";
import { packageContentsRule } from "@/lib/package-contents";
import { stopOrderRule } from "@/lib/stop-order";
import { detailFieldsRule } from "@/lib/equipment-details";
import { CONFIG_EXPLANATIONS, type Explanation } from "@/lib/config-explanations";
import { PHONE_TIMERS } from "@/lib/ivr/timers";
import { rules, type Rule } from "@/lib/setting-rules";
import { holidayOverridesRule, prefillSkipRule } from "@/lib/pay-alternatives";
import { SITE_WORD_KEYS, checkSiteWords, type SiteWordKey } from "@/lib/site-words";
import { checkHomeSections } from "@/lib/home-sections";
import { checkSitePages } from "@/lib/site-pages";
import { checkColors, checkLogoUrl } from "@/lib/site-colors";
import { checkLegalDate, checkLegalText } from "@/lib/legal-pages";
import { checkWebPromoConsent } from "@/lib/website-promo-consent";
import { checkPriceRange, checkProfileLinks, checkSchemaDescription, checkSchemaTown } from "@/lib/site-schema";
import { SEO_KEYS, SEO_PAGES, checkSeo, seoPageOf } from "@/lib/site-seo";
import { WORD_SECTIONS, checkWords, isWordKey, wordDef } from "@/lib/customer-words";
import { checkTemplatesSetting } from "@/lib/message-templates";
import { checkTriggersSetting } from "@/lib/message-triggers";
import { checkAlertsSetting } from "@/lib/owner-alert-routes";
import { checkMessageDatesSetting } from "@/lib/message-dates";
import { checkEmailLookSetting } from "@/lib/email-look";
import { checkExtraWords, checkHelpText } from "@/lib/text-rules";
/** Deep check Dec 2 item 24 / 20: a US phone number with 10 digits (for example (845) 777-7585). */
const usPhoneRule = (v: string) => (/^\+?1?\D*\d{3}\D*\d{3}\D*\d{4}\D*$/.test(v.trim()) && v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length === 10 ? null : "Type a US phone number with 10 digits, for example (845) 777-7585.");
import { checkTrustedList } from "@/lib/email-auto-reply-trust";
import { checkIdleDays } from "@/lib/kept-idle";
import { checkQuietDays } from "@/lib/inbound-quiet";
import { checkKeepWeeks } from "@/lib/backup-store";
import { checkOverrides } from "@/lib/code-switches";
import { checkCodeWords } from "@/lib/sign-in-code-words";
import { HELP_EMAIL } from "@/lib/help-email";
import { RETIRABLE_SLOTS } from "@/lib/prompt-status";
import { PROMPTS } from "@/lib/ivr/prompts";
import { checkSlotVoices } from "@/lib/slot-voices";
import { checkMenuPauses } from "@/lib/ivr/menu-pauses";
import { reminderDaysProblem } from "@/lib/payment-reminder-rules";
import { END_ACTIONS, END_BOXES, KEYPAD_ONLY_FIELDS, MENU_END_ACTIONS, parseScreenTiming } from "@/lib/ivr/no-key";
import { checkScopes } from "@/lib/setting-scope";
import { checkJobEveryHours } from "@/lib/job-settings";
import { checkSectionBreaks } from "@/lib/section-breaks";
import { checkCoupons } from "@/lib/coupons";
import { methodRulesRule } from "@/lib/delivery-method-rules";
import { checkLateMinutes } from "@/lib/running-late-rules";
import { checkVehicleList } from "@/lib/driver-mileage-rules";
import { checkCustomerPrices, checkDurationRules } from "@/lib/rule-types/line-prices";
import { checkWaiverPercent } from "@/lib/rule-types/damage-waiver";
import { checkRateRules } from "@/lib/rule-types/rate-rules";
import { checkFeeRules } from "@/lib/rule-types/fee-rules";
import { checkExtraCategories } from "@/lib/extra-categories";
import { checkMinOrderAreas } from "@/lib/order-thresholds";
import { checkExemptReasons } from "@/lib/tax-exempt-reasons";
import { nestedPackageContentsRule } from "@/lib/package-contents";
import { checkPackageChoices, checkPackageExtras } from "@/lib/package-options";
import { checkVariations } from "@/lib/item-variations";
import { warehouseSpot } from "@/lib/delivery-miles";
import { checkApprovals } from "@/lib/feature-approvals";

/** PH-09: slot names from the retirable list, separated by commas or spaces. */
function checkRetiredSlots(v: string): string | null {
  const bad = v.split(/[\s,]+/).filter(Boolean).filter((k) => !(RETIRABLE_SLOTS as readonly string[]).includes(k));
  return bad.length ? `Not a line that can be retired here: ${bad.join(", ")}. Use: ${RETIRABLE_SLOTS.join(", ")}.` : null;
}

/** PH-25: "all", or ring line keys (2, 4, 5, 6, 8, 0) separated by commas. */
function checkRingLines(v: string): string | null {
  const t = v.trim().toLowerCase();
  if (t === "all") return null;
  const keys = t.split(/[\s,]+/).filter(Boolean);
  if (!keys.length) return "Type all, or the line keys separated by commas (for example 4, 0).";
  const bad = keys.filter((k) => !["2", "4", "5", "6", "8", "0"].includes(k));
  return bad.length ? `${bad.join(", ")} is not a ring line. The lines are 2, 4, 5, 6, 8 and 0.` : null;
}

/** PH-15: a main menu key no other choice uses (keys 0 to 9 and star all have a job today). */
function checkExtMainKey(v: string): string | null {
  const k = v.trim();
  if (k === "#") return null;
  if (/^[0-9*]$/.test(k)) return `Key ${k === "*" ? "star" : k} is already used by the main menu. Pound is the free key.`;
  return "Use pound (#), the main menu key no other choice uses.";
}

/** PH-05: {"12": "key9", "15": "none"}: item numbers with key9, another or none. */
function checkLaserOfferPerItem(v: string): string | null {
  try {
    const m = JSON.parse(v.trim() || "{}") as unknown;
    if (!m || typeof m !== "object" || Array.isArray(m)) return "Use {\"item number\": \"key9\"}, with key9, another or none.";
    for (const [k, x] of Object.entries(m)) if (!/^\d+$/.test(k) || !["key9", "another", "none"].includes(String(x))) return `Item ${k}: use key9, another or none.`;
    return null;
  } catch {
    return "This is not a valid list. Use {\"item number\": \"key9\"}.";
  }
}

/** Payments decisions Y1-Y20: blank, or a real date (YYYY-MM-DD). */
const dateOrBlank: Rule = (v) => (v.trim() === "" || isRealDate(v.trim()) ? null : "Blank, or a date like 2027-01-22.");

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
  duplicatesSuggestOnly: { mode: "edit", label: "Duplicate Customers: Suggest Only (No Merge Buttons)", group: "Customers", type: "bool" }, // decided item A22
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
  privacyEraseOn: { mode: "edit", label: "Customers: Erase Personal Details button (Owner, typed confirmation)", group: "Customers", type: "bool" }, // A-33
  customerImportOn: { mode: "edit", label: "Customers: Import From a Spreadsheet", group: "Customers", type: "bool", }, // new plan A484
  customerLinksOn: { mode: "edit", label: "Customers: Link Related Customers", group: "Customers", type: "bool", }, // new plan A480
  bookingsRangeOn: { mode: "edit", label: "Bookings by Date: Date Range, Print and Download CSV", group: "Bookings", type: "bool" }, // decided item A15
  routeStartTime: { mode: "edit", label: "Deliveries: Route Start Time (HH:MM, 24-hour; empty = not shown)", group: "Delivery", type: "text", rule: (v) => (v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : "A time as HH:MM, 24-hour, for example 09:00, or leave it empty.") }, // decided item A43
  storagePlaces: { mode: "edit", label: "Deliveries: storage places, one per line as Name: address (two or more = Start From on Deliveries)", group: "Delivery", type: "text", rule: (v) => (v.length <= 2000 && !/[<>]/.test(v) ? null : "One place per line, for example Garage: 1 Main St, Monroe NY.") }, // A-34
  staffSchedulesOn: { mode: "edit", label: "Staff: schedules (Calendar shows who works; a note when a stop goes to someone off)", group: "Bookings", type: "bool" }, // A-31
  staffSchedules: { mode: "edit", label: "Staff: schedules, one line per person as Name: Sun, Mon, Tue | off 2026-12-10", group: "Bookings", type: "text", rule: (v) => (v.length <= 4000 && !/[<>]/.test(v) ? null : "One line per person, for example Moshe: Sun, Mon, Tue | off 2026-12-10.") }, // A-31
  officeDiscountsOn: { mode: "edit", label: "Secretary can add discounts", group: "Payments", type: "bool" }, // order discounts
  officeDiscountMax: { mode: "edit", label: "Secretary: biggest discount allowed (dollars; empty = no limit)", group: "Payments", type: "text", rule: (v) => (!v.trim() || /^\$?\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "A dollar amount, for example 50, or empty.") }, // order discounts
  optionRules: page("/admin/config/options", "Bookings", { label: "Option rules: where and when another value applies (each setting's Options screen)", type: "json" }), // deep check addendum
  settingChangeRoles: page("/admin/config/options", "Bookings", { label: "Who may change a setting besides the Owner (each setting's Options screen)", type: "json" }), // deep check addendum (6)
  closeAreasField: { mode: "edit", label: "Holidays and Calendar: the unused Close-by Areas box (show = labelled Not used now, hide)", group: "Delivery", type: "choice", choices: ["show", "hide"] }, // AD-07
  deliveryPhotoDrivers: { mode: "edit", label: "Deliveries: only these people need the photo (names as on the Staff page, comma separated; empty = everyone)", group: "Bookings", type: "text", rule: (v) => (v.length <= 500 && !/[<>{}]/.test(v) ? null : "Names separated by commas, for example Moshe, Yossi.") }, // AD-09 (d)
  deliveryPhotoStops: { mode: "edit", label: "Deliveries: which stops need the photo (when photos are needed)", group: "Bookings", type: "choice", choices: ["both", "delivery", "pickup"] }, // AD-09
  confirmUnpaidNeedsReason: { mode: "edit", label: "Reason needed to confirm an unpaid order", group: "Bookings", type: "bool" }, // deep check A-11
  taxOverrideOn: { mode: "edit", label: "Sales Tax by Hand on an Order (Reason Required)", group: "Payments", type: "bool" }, // new plan WF-37
  taxExemptRulesOn: { mode: "edit", label: "Tax exempt: needs the Mark Orders Tax-Exempt tick and a certificate number", group: "Payments", type: "bool" }, // new plan WF-6
  ordersNoDeleteOn: { mode: "edit", label: "Orders can never be deleted (the database refuses; cancel instead)", group: "Bookings", type: "bool" }, // new plan, migration 0136
  stockBlocksOn: { mode: "edit", label: "Blocked dates take units out of stock (Equipment Units, Blocked Dates)", group: "Bookings", type: "bool" }, // new plan, migration 0137
  posQuotesOn: { mode: "edit", label: "New Booking: Save as Quote, with a version for each save", group: "Bookings", type: "bool" }, // new plan WF-4.4-7 / WF-4.4-8
  dashboardFiltersOn: { mode: "edit", label: "Dashboard: filters for item category, placed by, how it came in, status and area", group: "Orders", type: "bool" }, // new plan WF-4.1-7
  catalogHistoryOn: { mode: "edit", label: "Catalog: change history with Put Back", group: "Catalog", type: "bool" }, // new plan WF-3.3-4
  catalogDraftsOn: { mode: "edit", label: "Catalog: Save as Draft and Publish Draft for items", group: "Catalog", type: "bool" }, // new plan WF-3.3-2
  editPresenceOn: { mode: "edit", label: "Edit Order: warn when someone else opened the same order in the last 15 minutes", group: "Orders", type: "bool" }, // new plan WF-4.4-11
  stopOrderOn: { mode: "edit", label: "Deliveries: set the stop order by hand (Up and Down)", group: "Delivery", type: "bool" }, // new plan WF-8-5
  deliveryStopOrder: { mode: "edit", label: "Deliveries: the stop order set by hand, per day (set on Deliveries)", group: "Delivery", type: "text", rule: (v) => stopOrderRule(v) }, // new plan WF-8-5
  equipmentDetailsOn: { mode: "edit", label: "Catalog: equipment details on items (shown to staff and on the driver's stop)", group: "Catalog", type: "bool" }, // new plan WF-5-13..16 / WF-12-2
  equipmentDetailFields: { mode: "edit", label: "Catalog: equipment detail names per category (Category: Field, Field)", group: "Catalog", type: "text", rule: (v) => detailFieldsRule(v) }, // new plan WF-5-13..16
  eventDetailsOn: { mode: "edit", label: "Orders: event details box (venue, on-site contact and phone, event type, surface, power, guests)", group: "Orders", type: "bool" }, // new plan WF-4.4-3
  customerNoteOn: { mode: "edit", label: "Orders: Note for the Customer (shown on the pay page as typed)", group: "Orders", type: "bool" }, // new plan CR-A-315
  messagePauseOn: { mode: "edit", label: "Orders: Pause Automatic Messages Button", group: "Texts and emails", type: "bool" }, // new plan CR-20-2
  customerTimelineOn: { mode: "edit", label: "Customers: one timeline with orders, invoices and quotes, emails and website inquiries", group: "Customers", type: "bool" }, // new plan WF-4.2-5
  customerContactsOn: { mode: "edit", label: "Customers: more phones, emails, addresses and people, and a customer type", group: "Customers", type: "bool" }, // new plan WF-4.2-3 / WF-4.2-4
  customerTagsOn: { mode: "edit", label: "Customers: Tags on Each Customer (Filter by Tag)", group: "Customers", type: "bool", }, // new plan A468
  customerFieldsOn: { mode: "edit", label: "Customers: Your Own Fields on Each Customer", group: "Customers", type: "bool", }, // new plan A469
  customerFieldList: { mode: "edit", label: "Customers: Own Field Names, One a Line", group: "Customers", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A469
  customerReferralOn: { mode: "edit", label: "Customers: Referred By", group: "Customers", type: "bool", }, // new plan A474
  customerSurveyOn: { mode: "edit", label: "Customers: Satisfaction Survey by Phone", group: "Customers", type: "bool", }, // new plan A533
  referralRewardsOn: { mode: "edit", label: "Customers: Referral Rewards", group: "Customers", type: "bool", }, // new plan A538
  referralRewardDollars: { mode: "edit", label: "Referral Rewards: Reward in Dollars", group: "Customers", type: "int", min: 0, max: 500, }, // new plan A538
  customerBlockOn: { mode: "edit", label: "Customers: Block a Customer with a Reason (Owner Only)", group: "Customers", type: "bool", }, // new plan A478
  customerIdNoteOn: { mode: "edit", label: "Customers: Note That ID Was Checked (Never a Picture)", group: "Customers", type: "bool", }, // new plan A475
  customerChecklistOn: { mode: "edit", label: "Customers: Checklist of Tick Boxes on Each Customer", group: "Customers", type: "bool", }, // new plan A483
  customerChecklistItems: { mode: "edit", label: "Customers: Checklist Items, One a Line", group: "Customers", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A483
  customerLastContactOn: { mode: "edit", label: "Customers: Last Contact and Last Customer Action Dates", group: "Customers", type: "bool", }, // new plan A467
  savedVenuesOn: { mode: "edit", label: "Orders: link an order to one of its customer's saved venues", group: "Customers", type: "bool" }, // Main's plan CR-3
  customerTypes: { mode: "edit", label: "Customer types staff choose from, one a line", group: "Customers", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 40 || /[<>]/.test(t)) ? "One type a line, up to 40 letters each, without < or >." : null) }, // new plan WF-4.2-4
  vehiclesOn: { mode: "edit", label: "Vehicles and helpers on deliveries and pickups", group: "Delivery", type: "bool" }, // new plan WF-8-2 / WF-8-6
  amendmentPdfOn: { mode: "edit", label: "Order page: Changes After Booking with a PDF of every Edit Order change", group: "Payments", type: "bool" }, // new plan WF-10-4
  signedCopyPdfOn: { mode: "edit", label: "Order page: Signed Terms with a PDF copy of each acceptance", group: "Payments", type: "bool" }, // new plan WF-10-3
  paidNeedsApprovalOn: { mode: "edit", label: "Paid features need an approval date before they are turned on", group: "Sign-in", type: "bool" }, // new plan WF-12-7
  featureApprovals: { mode: "edit", label: "Paid features: approval dates, one a line (googleLiveVoice = 2026-12-10)", group: "Sign-in", type: "list", rule: (v) => checkApprovals(v) }, // new plan WF-12-5
  couponsOn: { mode: "edit", label: "Coupon codes on Add Discount", group: "Payments", type: "bool" }, // new plan WF-6-8
  couponCodes: { mode: "edit", label: "Coupon codes, one a line (SUMMER10 = 10%, WELCOME = $25 until 2027-08-31)", group: "Payments", type: "list", rule: (v) => checkCoupons(v) }, // new plan WF-6-8
  freeDeliveryOverOn: { mode: "edit", label: "Free delivery when the rentals come to at least the amount below", group: "Delivery", type: "bool" }, // new plan WF-6-8
  freeDeliveryOverDollars: { mode: "edit", label: "Free delivery: the rentals amount, in dollars (empty = not used)", group: "Delivery", type: "text", rule: (v) => (!v.trim() || /^\$?\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "A dollar amount, for example 150, or empty.") }, // new plan WF-6-8
  minOrderOn: { mode: "edit", label: "New Booking: a minimum order (the amount below)", group: "Payments", type: "bool" }, // new plan WF-6-8
  minOrderDollars: { mode: "edit", label: "Minimum order: the rentals amount, in dollars (empty = not used)", group: "Payments", type: "text", rule: (v) => (!v.trim() || /^\$?\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "A dollar amount, for example 150, or empty.") }, // new plan WF-6-8
  // Main plan row 24 (WF-28, WF-29, WF-33, CR-14): rule types, each Off; Payments group = the Owner's alone
  durationPricingOn: { mode: "edit", label: "Day and Season Prices on Items", group: "Payments", type: "bool" },
  durationPriceRules: { mode: "edit", label: "Day and Season Prices, One a Line (Sunday = 110%, Chol Hamoed = 120%, 2026-12-20 to 2027-01-05 = 90%)", group: "Payments", type: "list", rule: (v) => checkDurationRules(v) },
  customerPriceListsOn: { mode: "edit", label: "Customer Price Lists", group: "Payments", type: "bool" },
  customerPriceList: { mode: "edit", label: "Customer Prices, One a Line ((845) 555-1234: Castle Bounce House = $150)", group: "Payments", type: "list", rule: (v) => checkCustomerPrices(v) },
  damageWaiverOn: { mode: "edit", label: "Damage Waiver on New Booking Orders (Charges the Customer; Keep Off Until Abraham Approves)", group: "Payments", type: "bool" },
  damageWaiverPercent: { mode: "edit", label: "Damage Waiver: Percent of the Item Prices (Empty = None)", group: "Payments", type: "text", rule: (v) => checkWaiverPercent(v) },
  damageWaiverLineName: { mode: "edit", label: "Damage Waiver: Line Name Customers See (Draft Until Approved; Empty = No Line)", group: "Payments", type: "text", wording: true, rule: (v) => (v.length <= 80 && !/[<>]/.test(v) ? null : "Up to 80 characters, without < or >.") },
  damageWaiverTaxed: { mode: "edit", label: "Damage Waiver: Taxed", group: "Payments", type: "bool" },
  // Main proof 3 (Dec 3, 2026): checklist rows built behind switches, each Off (or at today's choice)
  rateRulesOn: { mode: "edit", label: "More Item Price Rules (Hourly, Weekly, Fixed, Area, Customer Type, Package)", group: "Payments", type: "bool" },
  rateRules: { mode: "edit", label: "More Item Price Rules, One a Line (Castle Bounce House: hour = $40)", group: "Payments", type: "list", rule: (v) => checkRateRules(v) },
  extraCategoriesOn: { mode: "edit", label: "Items in More Than One Category", group: "Bookings", type: "bool" },
  extraCategories: { mode: "edit", label: "Other Categories of an Item, One Item a Line (Castle Bounce House: Water Rides)", group: "Bookings", type: "list", rule: (v) => checkExtraCategories(v) },
  feeRulesOn: { mode: "edit", label: "Automatic Surface, Sandbag, Guest, Item and Category Fees (Charges the Customer)", group: "Payments", type: "bool" },
  feeRules: { mode: "edit", label: "Automatic Fees, One a Line (Draft Until Approved; surface concrete: Hard Surface Fee = $25)", group: "Payments", type: "list", wording: true, rule: (v) => checkFeeRules(v) },
  couponRulesOn: { mode: "edit", label: "Coupon Conditions (Start Date, Minimum, Uses, Items, Weekdays, Customers, per Unit)", group: "Payments", type: "bool" }, // A170-A174 / CR-B60 (Main proof 2 and 3, one module)
  discountAfterTaxOn: { mode: "edit", label: "Discounts Come Off After the Sales Tax", group: "Payments", type: "bool" },
  damageWaiverOptional: { mode: "edit", label: "Damage Waiver: the Customer Chooses (Staff Add It on a Yes)", group: "Payments", type: "bool" },
  damageWaiverExcludedItems: { mode: "edit", label: "Damage Waiver: Items Left Out, One a Line", group: "Payments", type: "list", rule: (v) => (v.length <= 2000 && !/[<>]/.test(v) ? null : "Item names or # and the item number, one a line, without < or >.") },
  minOrderByArea: { mode: "edit", label: "Minimum Order by ZIP or Town, One a Line (ZIP 10950: $300)", group: "Payments", type: "list", rule: (v) => checkMinOrderAreas(v) },
  minOrderMeasure: { mode: "edit", label: "Minimum Order Is Measured on the rentals or total", group: "Payments", type: "choice", choices: ["rentals", "total"] },
  deliveryMilesOn: { mode: "edit", label: "Delivery Rules by Miles From the Warehouse (Straight Line, Free Map Services)", group: "Delivery", type: "bool" },
  warehouseLatLng: { mode: "edit", label: "Warehouse Spot for Distance Rules (41.34, -74.17)", group: "Delivery", type: "text", rule: (v) => (!v.trim() || warehouseSpot(v) ? null : "Two numbers with a comma, for example 41.34, -74.17, or empty.") },
  deliveryRuleOrder: { mode: "edit", label: "Delivery Rule Order: written or zip-distance-state-mile", group: "Delivery", type: "choice", choices: ["written", "zip-distance-state-mile"] },
  taxBasis: { mode: "edit", label: "Sales Tax Rate by the destination or origin", group: "Payments", type: "choice", choices: ["destination", "origin"] },
  taxPerLineOn: { mode: "edit", label: "Why This Price Shows the Sales Tax on Each Line", group: "Payments", type: "bool" },
  priceTaxDisplay: { mode: "edit", label: "Staff Price Checks Show Prices with Tax added or included", group: "Payments", type: "choice", choices: ["added", "included"] },
  taxExemptReasonsOn: { mode: "edit", label: "Tax Exempt Reasons (Resale, Exempt Organization)", group: "Payments", type: "bool" },
  taxExemptReasons: { mode: "edit", label: "Tax Exempt Reasons, One a Line", group: "Payments", type: "list", rule: (v) => checkExemptReasons(v) },
  nestedAccessoriesOn: { mode: "edit", label: "Accessories Can Have Their Own Accessories", group: "Bookings", type: "bool" },
  nestedPackagesOn: { mode: "edit", label: "Packages Can Contain Other Packages", group: "Bookings", type: "bool" },
  nestedPackageContents: { mode: "edit", label: "Packages That Contain Other Packages (Package Item Number: Item Numbers and How Many)", group: "Bookings", type: "text", rule: (v) => nestedPackageContentsRule(v) },
  packageExtrasOn: { mode: "edit", label: "New Booking Reminds Staff of a Package's Add-Ons and Service", group: "Bookings", type: "bool" },
  packageExtras: { mode: "edit", label: "Package Add-Ons and Services, One a Line (Party Pack: offer Ball Pit; remind Setup)", group: "Bookings", type: "list", rule: (v) => checkPackageExtras(v) },
  packageUnpackOn: { mode: "edit", label: "Change a Package on One Order Only", group: "Bookings", type: "bool" },
  packageChoices: { mode: "edit", label: "Package Choices, One a Line (Party Pack: Castle Bounce House | Princess Bounce House)", group: "Bookings", type: "list", rule: (v) => checkPackageChoices(v) },
  packingListPartsOn: { mode: "edit", label: "Packing List Shows Accessories and Package Contents", group: "Delivery", type: "bool" },
  packageContentsOrder: { mode: "edit", label: "Order of Each Package's Items on the Packing List, One a Line (Party Pack: Maze, Slide)", group: "Delivery", type: "list", rule: (v) => (v.length <= 4000 && !/[<>]/.test(v) && v.split("\n").every((l) => !l.trim() || /^.+?:\s*.+$/.test(l.trim())) ? null : "One package a line: its name, a colon and its items with commas, without < or >.") },
  variationsOn: { mode: "edit", label: "Versions of One Product (Sizes and Models)", group: "Bookings", type: "bool" },
  itemVariations: { mode: "edit", label: "Product Versions, One Product a Line (Castle Bounce House: Small = #12, Large = #13)", group: "Bookings", type: "list", rule: (v) => checkVariations(v) },
  priceFormulaOn: { mode: "edit", label: "Price by Hand Box Works Out a Short Sum (3 * 85 - 10%)", group: "Payments", type: "bool" },
  textSecondNumberOn: { mode: "edit", label: "Order and Payment Texts Also Go to a Customer's Other Phones", group: "Texts and emails", type: "bool" },
  identityCheckOn: { mode: "edit", label: "Calls: an order opened from a call shows nothing private until staff tick Identity Confirmed", group: "Bookings", type: "bool" }, // new plan WF-4.2-8
  moreDriverStagesOn: { mode: "edit", label: "Deliveries: more driver steps (accepted, loaded, arrived, back at the warehouse, checked)", group: "Delivery", type: "bool" }, // new plan WF-8-7
  posAlternativesOn: { mode: "edit", label: "New Booking: show the nearest other sizes and days when an item has none free", group: "Bookings", type: "bool" }, // new plan WF-4.4-5
  posReadBackOn: { mode: "edit", label: "New Booking: read the order back to the customer and tick Confirmed before booking", group: "Bookings", type: "bool" }, // new plan WF-4.4-9
  packingListOn: { mode: "edit", label: "Deliveries: the day's packing list (going out and coming back)", group: "Delivery", type: "bool" }, // new plan WF-8-4
  stockViewOn: { mode: "edit", label: "Equipment Units: Stock by Day grid (read only)", group: "Bookings", type: "bool" }, // new plan WF-5-9
  outageImportOn: { mode: "edit", label: "Paper Order Import After an Outage", group: "Bookings", type: "bool" }, // CR-17
  taxConfirmOn: { mode: "edit", label: "Sales tax rate: show who confirmed it, warn until confirmed", group: "Payments", type: "bool" }, // new plan WF-6-10
  mfaRequiredOn: { mode: "edit", label: "Two-step sign-in with an authenticator app (Owner and ticked roles)", group: "System", type: "bool" }, // new plan WF-13-8
  supportAccessOn: { mode: "edit", label: "Time-limited staff access (Staff, Time-Limited Access)", group: "System", type: "bool" }, // new plan WF-13-6
  apiV1On: { mode: "edit", label: "Staff App Connection (Staff Keys Only; Read Only Plus Delivery Stop Steps)", group: "System", type: "bool" }, // new plan WF-8 / CA-1 / ED-1
  overrideReasonRequiredOn: { mode: "edit", label: "Every discount needs a reason", group: "Payments", type: "bool" }, // new plan WF-6-13
  priceHistoryOn: { mode: "edit", label: "Scheduled price changes (Catalog, Price History)", group: "Payments", type: "bool" }, // new plan WF-6-1
  inspectOnReturnOn: { mode: "edit", label: "Inspect every unit after pickup before it is booked again (waiting for Abraham's choice; keep Off)", group: "Bookings", type: "bool" }, // new plan WF-5-12
  stockBufferOn: { mode: "edit", label: "Keep spare units back (Equipment Units, Spare Units Kept Back)", group: "Bookings", type: "bool" }, // new plan WF-5-4
  orderEditConflictCheckOn: { mode: "edit", label: "Edit Order: refuse a save when someone else changed the order meanwhile", group: "Bookings", type: "bool" }, // new plan WF-4.4
  // Main proof part 1 (Dec 3, 2026)
  extraUnitStatusesOn: { mode: "edit", label: "Equipment Units: Cleaning and Retired Statuses", group: "Bookings", type: "bool" }, // WF-109
  customerProfileExtrasOn: { mode: "edit", label: "Customers: Billing Address", group: "Customers", type: "bool" }, // CR-B25
  orgBillingDetailsOn: { mode: "edit", label: "Customers: Purchase Order Details and Consolidated Billing", group: "Customers", type: "bool" }, // CR-B26
  venueDetailsOn: { mode: "edit", label: "Customers: Venue Access, Map Pin, Permit, Surface and Power", group: "Customers", type: "bool" }, // CR-B27
  lineTaxSnapshotOn: { mode: "edit", label: "Each Order Line Keeps Its Tax Category, Rate and Taxable Amount", group: "Payments", type: "bool" }, // CR-B31
  askBeforeMoveCustomer: { mode: "edit", label: "Edit Order: ask before moving a booking to another customer", group: "Bookings", type: "bool" }, // deep check A-10
  editAddKeepDeliveryOn: { mode: "edit", label: "Edit Order: Items Added to a Paid Order Keep Its Delivery Charge", group: "Payments", type: "bool" }, // open question Q3 (Dec 3, 2026)
  autoFeesOn: { mode: "edit", label: "Automatic added fees: add Every Order and Between Two Dates fees to new bookings", group: "Payments", type: "bool" }, // deep check A-22
  customServicePricesTick: { mode: "edit", label: "Custom service amounts on an order need the Change Prices tick", group: "Bookings", type: "bool" }, // deep check A-04
  deliveryPhotoRequired: { mode: "edit", label: "Deliveries: photo required before Delivered / Picked up", group: "Bookings", type: "bool" },
  configSecretaryReadOnly: { mode: "edit", label: "All Settings: Secretary Can Look (View Only)", group: "System", type: "bool" }, // decided item A3
  configCompareOn: { mode: "edit", label: "All Settings: Compare an Older Version With Now", group: "System", type: "bool" }, // decided item A2
  guardConfirmMode: { mode: "edit", label: "Safety Check on Sensitive Switches: What It Asks For", group: "System", type: "choice", choices: ["both", "code", "typed"] }, // decided item A10
  configDetailedView: { mode: "edit", label: "All Settings: Detailed View (Setting Names and Where Each Is Read)", group: "System", type: "bool" }, // decided item A6
  posPickerStyle: { mode: "edit", label: "New Booking: Item List Style", group: "Bookings", type: "choice", choices: ["full", "nameOnly", "list"] }, // decided item A18
  posItemPhotosOn: { mode: "edit", label: "New booking: show item photos", group: "Bookings", type: "bool" },
  posAvailableSize: { mode: "edit", label: "New booking: size of the \"available\" number", group: "Bookings", type: "choice", choices: ["large", "medium", "small"] },
  directoryFuzzyOn: { mode: "edit", label: "New Booking: Directory Search Also Finds Names Spelled a Little Differently", group: "Bookings", type: "bool" }, // decided item A20
  directorySuggestMax: { mode: "edit", label: "New Booking: directory suggestions shown", group: "Bookings", type: "int", min: 5, max: 50 },
  askBeforeRevive: { mode: "edit", label: "Ask Before Reviving a Cancelled Order Paid in Cash", group: "Payments", type: "bool" },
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
  zoneSameChargeEmail: { mode: "edit", label: "Address re-check: email the Owner about another zone when the delivery charge is the same (send = today, skip)", group: "Delivery", type: "choice", choices: ["send", "skip"] },
  payBreakdownPickupLine: { mode: "edit", label: "Payment link email and receipt: the pickup date after each day (kept = today, removed, custom = your words below)", group: "Texts and emails", type: "choice", choices: ["kept", "removed", "custom"] },
  catalogTextMode: { mode: "edit", label: "Catalog by text: how it is sent (series = today, one_message, first_two, first_text_only, pictures_only, link)", group: "Texts and emails", type: "choice", choices: ["series", "one_message", "first_two", "first_text_only", "pictures_only", "link"] },
  catalogJoinInvite: { mode: "edit", label: "Catalog by text: the JOIN invite (none = today, appended, separate, appended_and_order, separate_and_order, after_order)", group: "Texts and emails", type: "choice", choices: ["none", "appended", "separate", "appended_and_order", "separate_and_order", "after_order"] },
  catalogTextMaxPictures: { mode: "edit", label: "Catalog by text: the most pictures sent (blank = all, as today; 1 to 10)", group: "Texts and emails", type: "text", rule: (v) => (!v.trim() || (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 10) ? null : "Write a whole number from 1 to 10, or leave it blank.") },
  catalogJoinInviteWords: { mode: "edit", label: "Catalog by text: the JOIN invite words (blank = the approved invite)", group: "Texts and emails", type: "text", wording: true, rule: (v) => (!v.trim() ? null : v.length > 320 ? "Keep the invite to 320 characters or fewer." : !/\bJOIN\b/.test(v) ? "The invite must say JOIN." : null) },
  payBreakdownPickupWords: { mode: "edit", label: "Payment list: your words for the pickup date (used with custom; must have {date})", group: "Texts and emails", type: "text", wording: true, rule: (v) => (!v.trim() ? null : !v.includes("{date}") ? "Keep {date} in the words." : /\{(?!date\})[^}]*\}/.test(v) ? "Only {date} can be filled in." : v.length > 80 ? "Keep it to 80 characters or fewer." : null) },
  storageOldPhotoDays: { mode: "edit", label: "Storage list: catalog photos replaced more than this many days ago", group: "System", type: "text", rule: (v) => (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 3650 ? null : "Write a whole number of days from 1 to 3650.") },
  storageRawCopyDays: { mode: "edit", label: "Storage list: raw info@ copies older than this many days", group: "System", type: "text", rule: (v) => (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 3650 ? null : "Write a whole number of days from 1 to 3650.") },
  settingScopes: { mode: "edit", group: "System", label: "Older where, when and who list (new rules go in Option Rules; clear this once moved)", type: "json", rule: (v) => checkScopes(v) },
  promoSecondNumber: { mode: "edit", label: "Promotions: a second Twilio number (used only when its Owner switch is on; costs money)", group: "Texts and emails", type: "text", rule: (v) => (!v.trim() || /^\+?1?\D*\d{3}\D*\d{3}\D*\d{4}$/.test(v.trim()) ? null : "Write a US phone number, or leave it blank.") },
  startJoinMode: { mode: "edit", label: "START and JOIN texts: sign up right away (instant = today) or ask YES first (yes_confirm)", group: "Texts and emails", type: "choice", choices: ["instant", "yes_confirm"] },
  joinConfirmWhen: { mode: "edit", label: "Sign-up confirmation text: the first time ever only (first_time = today) or on each new join (every_join)", group: "Texts and emails", type: "choice", choices: ["first_time", "every_join"] },
  restTextHold: { mode: "edit", label: "Shabbos and Yom Tov: hold promotions only (promos_only = today) or every text except codes (all)", group: "Texts and emails", type: "choice", choices: ["promos_only", "all"] },
  stopFooterEvery: { mode: "edit", label: "STOP and HELP line: on the first text to a number (first_text = today) or on every catalog, order and payment link text (every_text)", group: "Texts and emails", type: "choice", choices: ["first_text", "every_text"] },
  emailTagline: { mode: "edit", label: "Email signature tagline (when you have not written your own signature): slogan = today, invoice, none", group: "Texts and emails", type: "choice", choices: ["slogan", "invoice", "none"] },
  geoOrder: { mode: "edit", label: "Address checks: the order the map services are asked (google_census_osm = today)", group: "Delivery", type: "choice", choices: ["google_census_osm", "google_osm_census", "census_osm_google", "osm_census_google"] },
  jobEveryHours: { mode: "edit", label: "Jobs that run less often: {\"job name\": hours} (blank = every run, as today)", group: "System", type: "json", rule: (v) => checkJobEveryHours(v) },
  autoReplyTestWindow: { mode: "edit", label: "Text auto-replies while texts go to test numbers only: test numbers only (today) or send to everyone who asked", group: "Texts and emails", type: "choice", choices: ["test", "send"] },
  geoGoogleOn: { mode: "edit", label: "Addresses: ask Google Maps first (needs GOOGLE_MAPS_API_KEY; can cost money)", group: "Delivery", type: "bool" },
  codeSwitchOverrides: page("/admin/config", "System", { label: "Switches that were in the code (Features page)", rule: (v) => checkOverrides(v) }),
  backupKeepWeeks: { mode: "edit", label: "Backups: keep the weekly backup in storage for this many weeks (blank = email only)", group: "Backups", type: "text", rule: (v) => checkKeepWeeks(v) },
  backupFilesOn: { mode: "edit", label: "Backups: back up the files too (receipts, certificates, catalog files, pictures, inbox attachments; kept in storage)", group: "Backups", type: "bool" },
  backupLockOn: { mode: "edit", label: "Backups: lock backups with a password (BACKUP_PASSWORD on the API Keys page)", group: "Backups", type: "bool" },
  bugReportOn: { mode: "edit", label: "Report a Problem: staff can send a problem report from Admin", group: "System", type: "bool" },
  inboxHideOn: { mode: "edit", label: "Inbox: the Owner can hide one email from other staff", group: "Texts and emails", type: "bool" },
  contractEmailOn: { mode: "edit", label: "Rental agreement email: button on the order page", group: "Texts and emails", type: "bool" }, // WF-166 / CR-B94
  contractEmailSubjectDraft: { mode: "edit", label: "Rental agreement email: subject (draft)", group: "Customer words", type: "text", rule: (v) => (v.length <= 150 && !/[<>]/.test(v) ? null : "Up to 150 characters, without < or >.") }, // WF-166
  contractEmailWordsDraft: { mode: "edit", label: "Rental agreement email: the words (draft, must include {link})", group: "Customer words", type: "text", rule: (v) => (!v.trim() || (v.length <= 2000 && !/[<>]/.test(v) && v.includes("{link}")) ? null : "Up to 2000 characters, without < or >, with {link} where the agreement link goes.") }, // WF-166
  contractEmailWordsApproved: { mode: "edit", label: "Rental agreement email: words approved (only then can it be sent)", group: "Customer words", type: "bool" }, // WF-166
  translationsOn: { mode: "edit", label: "Translations of the customer words: page on", group: "Customer words", type: "bool" }, // A838
  translationLanguage: { mode: "edit", label: "Translations: the language (for example Yiddish)", group: "Customer words", type: "text", rule: (v) => (v.length <= 40 && !/[<>{}]/.test(v) ? null : "Up to 40 characters, without < > { or }.") }, // A838
  translationsApproved: { mode: "edit", label: "Translations: approved (only then can they be used)", group: "Customer words", type: "bool" }, // A838
  damageWaiverCoverDollars: { mode: "edit", label: "Damage waiver: damage covered up to (dollars)", group: "Payments", type: "text", rule: (v) => (!v.trim() || (/^\$?\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v.trim().replace(/^\$/, "")) >= 1) ? null : "Write a dollar amount such as 500, or leave it blank.") }, // A848
  damageWaiverWordsDraft: { mode: "edit", label: "Damage waiver: the words (draft)", group: "Customer words", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // A848
  damageWaiverWordsApproved: { mode: "edit", label: "Damage waiver: words approved", group: "Customer words", type: "bool" }, // A848
  calendarSyncOn: { mode: "edit", label: "Google Calendar sync: on (deliveries and pickups on the company calendar)", group: "System", type: "bool" }, // A786
  calendarCompanyId: { mode: "edit", label: "Google Calendar sync: the company calendar id", group: "System", type: "text", rule: (v) => (!v.trim() || /^[\w.+-]+@[\w.-]+$/.test(v.trim()) ? null : "Paste the calendar id from Google Calendar settings (it looks like an email address), or leave it blank.") }, // A786
  calendarDaysAhead: { mode: "edit", label: "Google Calendar sync: days ahead", group: "System", type: "int", min: 7, max: 365 },
  calendarStaffOn: { mode: "edit", label: "Google Calendar sync: also each driver's own calendar", group: "System", type: "bool" }, // A787
  pausesOn: { mode: "edit", label: "Pauses: pause automatic messages for one order or one customer", group: "System", type: "bool" }, // CR-B151
  pauseTexts: { mode: "edit", label: "Pause: all texts (Twilio); sign-in codes still go", group: "System", type: "bool" }, // CR-B19
  pauseEmails: { mode: "edit", label: "Pause: all emails (Resend); sign-in codes still go", group: "System", type: "bool" }, // CR-B19
  pauseCalendarSync: { mode: "edit", label: "Pause: Google Calendar sync", group: "System", type: "bool" }, // CR-B19
  pauseWeather: { mode: "edit", label: "Pause: weather and wind alerts", group: "System", type: "bool" }, // CR-B19
  deadLetterListOn: { mode: "edit", label: "System Status: list of messages and jobs that gave up (Try Again)", group: "System", type: "bool" }, // WF-34 / CR-B143
  slowQueryWatchOn: { mode: "edit", label: "System Status: slow database queries", group: "System", type: "bool" }, // CR-B144
  slowQueryMs: { mode: "edit", label: "Slow database queries: from how many milliseconds on average", group: "System", type: "text", rule: rules.wholeBetween(10, 60000, "a number of milliseconds") }, // CR-B144
  bulkOrderTextsOn: { mode: "edit", label: "Messages: one text to a group of orders (for example all weekend events; costs texts)", group: "Texts and emails", type: "bool" }, // A38 / CR-B90
  bulkOrderTextsMax: { mode: "edit", label: "Messages: group text, the most phone numbers at a time", group: "Texts and emails", type: "int", min: 1, max: 1000 },
  uploadScreenOn: { mode: "edit", label: "Uploads: refuse programs, scripts, PDFs that run code and macro files", group: "System", type: "bool" }, // WF-75
  emailCardCheckOn: { mode: "edit", label: "Emails: do not send one that looks like it holds a card number", group: "System", type: "bool" }, // CR-B97
  emailBlastOn: { mode: "edit", label: "Campaigns: email newsletters", group: "Texts and emails", type: "bool" }, // A527
  emailBlastAudience: { mode: "edit", label: "Email newsletters go to: promo_consent (said yes to promotions) or all_with_email", group: "Texts and emails", type: "text", rule: rules.oneOf(["promo_consent", "all_with_email"]) }, // A527
  emailBlastPerDay: { mode: "edit", label: "Email newsletters: at most this many a day", group: "Texts and emails", type: "text", rule: rules.wholeBetween(1, 3000, "a number of emails") }, // A527
  automationListOn: { mode: "edit", label: "Automations list (every job: schedule, on or off, last run, failures)", group: "System", type: "bool" }, // CR-B33 / CR-B148
  adminAutosaveOn: { mode: "edit", label: "Admin: keep what is typed in long forms if the page reloads (autosave)", group: "System", type: "bool" }, // A610
  customerFromTextOn: { mode: "edit", label: "Messages: Save as Customer on a conversation with no customer name", group: "Texts and emails", type: "bool" },
  inboundQuietDays: { mode: "edit", label: "Owner alerts: days without an info@ email before the \"No email received\" alert", group: "Texts and emails", type: "text", rule: (v) => checkQuietDays(v) },
  helpReplyByApp: { mode: "edit", label: "Text rules: the app answers HELP with the words above (turn off Twilio's own HELP reply first)", group: "Texts and emails", type: "bool" },
  helpReplyText: { mode: "edit", label: "Text rules: HELP reply words (empty = today's)", group: "Texts and emails", type: "text", wording: true, rule: (v) => checkHelpText(v, HELP_EMAIL) },
  extraStopWords: { mode: "edit", label: "Text rules: extra words that mean STOP", group: "Texts and emails", type: "list", rule: (v) => checkExtraWords(v) },
  extraHelpWords: { mode: "edit", label: "Text rules: extra words that mean HELP", group: "Texts and emails", type: "list", rule: (v) => checkExtraWords(v) },
  extraNopromoWords: { mode: "edit", label: "Text rules: extra words that mean NOPROMO", group: "Texts and emails", type: "list", rule: (v) => checkExtraWords(v) },
  emailAutoReplyWho: { mode: "edit", label: "Email auto-replies: who gets them (real = today; signed, customers, list or off)", group: "Texts and emails", type: "choice", choices: ["real", "signed", "customers", "list", "off"] },
  signInCodeTextWords: { mode: "edit", label: "Sign-in: words of the texted code (blank = today's; keep {code} and {minutes})", group: "Sign-in", type: "text", rule: (v) => checkCodeWords("signInCodeTextWords", v) },
  signInCodeEmailSubject: { mode: "edit", label: "Sign-in: subject of the emailed code (blank = today's; keep {code})", group: "Sign-in", type: "text", rule: (v) => checkCodeWords("signInCodeEmailSubject", v) },
  signInCodeEmailWords: { mode: "edit", label: "Sign-in: words of the emailed code (blank = today's; keep {code} and {minutes})", group: "Sign-in", type: "text", rule: (v) => checkCodeWords("signInCodeEmailWords", v) },
  keptDeviceIdleDays: { mode: "edit", label: "Sign-in: sign out a kept device after this many days unused (blank = never)", group: "Sign-in", type: "text", rule: (v) => checkIdleDays(v) },
  ownerCodeEmail: { mode: "edit", label: "Sign-in: email for the Owner's sign-in codes (blank = today's address)", group: "Sign-in", type: "text", rule: (v) => (!v.trim() || /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(v.trim()) ? null : "Write one email address, or leave it blank.") },
  fullJobsEveryHours: page("/admin/status", "System", { label: "Full jobs every (hours)", type: "choice", choices: ["1", "2", "3", "4", "6", "8", "12", "24"] }),
  staffLastActiveOn: { mode: "edit", label: "Staff page: show when each person last used Admin", group: "System", type: "bool" },
  newDeviceEmailToStaff: { mode: "edit", label: "Sign-in: also email staff when their account signs in on a new device", group: "System", type: "bool" },
  backupCheckOn: { mode: "edit", label: "Backups: check each backup right after it is made", group: "System", type: "bool" },
  backupHowOften: { mode: "edit", label: "Backups: how often (weekly = today, daily)", group: "System", type: "choice", choices: ["weekly", "daily"] },
  emailReadReceiptsOn: { mode: "edit", label: "Emails: keep a note when an email is opened or a link in it is clicked", group: "Texts and emails", type: "bool" },
  emailSkipBadAddresses: { mode: "edit", label: "Emails: skip addresses that bounced or marked us as spam", group: "Texts and emails", type: "bool" },
  emailCcOn: { mode: "edit", label: "Inbox: Copy Others on Staff Emails", group: "Texts and emails", type: "bool", }, // new plan A508
  orderEmailHistoryOn: { mode: "edit", label: "Orders: Email History on the Order Page", group: "Texts and emails", type: "bool", }, // new plan A511
  shortLinksOn: { mode: "edit", label: "Promotions: Our Own Short Links", group: "Texts and promotions", type: "bool", }, // new plan A513
  shortLinkHosts: { mode: "edit", label: "Short Links: Other Approved Websites", group: "Texts and promotions", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A513
  mailchimpExportOn: { mode: "edit", label: "Promotions: Download for Mailchimp", group: "Texts and promotions", type: "bool", }, // new plan A540
  trackingLinksOn: { mode: "edit", label: "Promotions: Tracking Links and Square Barcodes", group: "Texts and promotions", type: "bool", }, // new plan A539
  campaignFiltersOn: { mode: "edit", label: "Promotions: Choose Customers by Filters", group: "Texts and promotions", type: "bool", }, // new plan A528
  upsellAfterBookingOn: { mode: "edit", label: "Promotions: Add-on Offer After Booking (Draft)", group: "Texts and promotions", type: "bool", }, // new plan A530
  upsellAtCheckoutOn: { mode: "edit", label: "Promotions: Add-on Offer Before Checkout (Draft)", group: "Texts and promotions", type: "bool", }, // new plan A531
  upsellRules: { mode: "edit", label: "Promotions: Add-on Offer Rules", group: "Texts and promotions", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A530
  uptimeAlertsOn: { mode: "edit", label: "Email me when the website stops answering (and when it is back)", group: "System", type: "bool" },
  duplicateGuardMinutes: { mode: "edit", label: "Texts and emails: do not send the same message to the same person again within (minutes; 0 = today)", group: "Texts and emails", type: "int", min: 0, max: 1440 },
  weatherAlertsOn: { mode: "edit", label: "Email me a serious weather alert that covers a booked day", group: "System", type: "bool" },
  pageLoadTargetSeconds: { mode: "edit", label: "Website speed: target seconds for a page to load on a phone (blank = no target)", group: "System", type: "text", rule: (v) => (!v.trim() || /^(?:[1-9]|10)$/.test(v.trim()) ? null : "Write a whole number of seconds from 1 to 10, or leave it blank (no target).") },
  loadTestTargets: { mode: "edit", label: "Load Test: Targets (Blank = the Proposed Defaults)", group: "System", type: "text", rule: (v) => loadTargetsRule(v) }, // CR-B141
  incidentBackupContact: { mode: "edit", label: "Emergencies: who to call after Abraham (name and phone; blank = Abraham only)", group: "System", type: "text", rule: (v) => (v.length <= 120 && !/[\r\n]/.test(v) ? null : "Write one line of up to 120 characters (a name and phone), or leave it blank.") },
  budgetAlertsOn: { mode: "edit", label: "Email me at 50%, 75% and 90% of the free database and email limits (and the text budget)", group: "System", type: "bool" },
  textBudgetDollars: { mode: "edit", label: "Text budget per month in dollars, for the 50/75/90% emails (blank = none)", group: "System", type: "text", rule: (v) => (!v.trim() || (/^\$?\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v.trim().replace(/^\$/, "")) > 0) ? null : "Write a dollar amount such as 25 or 25.50, or leave it blank (no text budget).") },
  weatherWindMph: { mode: "edit", label: "Weather alerts: wind or gusts (mph) on a booked day that email me (blank = no wind alert)", group: "System", type: "text", rule: (v) => (!v.trim() || (/^\d+$/.test(v.trim()) && Number(v) >= 5 && Number(v) <= 80) ? null : "Write a whole number of miles per hour from 5 to 80, or leave it blank (no wind alert).") },
  weatherAlertDays: { mode: "edit", label: "Weather alerts: how many days ahead to look for booked days", group: "System", type: "int", min: 1, max: 7 },
  adminIpAllowList: { mode: "edit", label: "Admin: the Secretary may use Admin only from these internet addresses (one per line; blank = anywhere)", group: "System", type: "list", rule: (v) => checkIpList(v) },
  consentEvidenceExport: { mode: "edit", label: "Texting consent: the Owner can download one number's consent records as a file", group: "Texts and emails", type: "bool" },
  connectionsPanelOn: { mode: "edit", label: "System Status: show which outside services are connected", group: "System", type: "bool" },
  usageDisplayOn: { mode: "edit", label: "System Status: show the database size and the largest tables", group: "System", type: "bool" },
  requestRefOn: { mode: "edit", label: "Problems: add the request reference so it can be found in Vercel's logs", group: "System", type: "bool" },
  privacyRequestLogOn: { mode: "edit", label: "Privacy requests: keep a log of requests (Owner only)", group: "System", type: "bool" },
  privacyRequestDueDays: { mode: "edit", label: "Privacy requests: days to answer a request", group: "System", type: "int", min: 1, max: 90 },
  retentionReviewYears: { mode: "edit", label: "System Status: count texts, calls and voicemails older than (years; 0 = off)", group: "System", type: "int", min: 0, max: 20 },
  emailDnsCheckOn: { mode: "edit", label: "System Status: check the email domain (SPF, DKIM and DMARC)", group: "System", type: "bool" },
  jobRerunButtons: { mode: "edit", label: "System Status: a Run Again button on a failed timed job", group: "System", type: "bool" },
  emergencyPauseSends: { mode: "edit", label: "Emergency pause: stop all texts and emails now (sign-in codes still go)", group: "Texts and emails", type: "bool" },
  emailTestOnlyTo: { mode: "edit", label: "Emails: send every email only to this test address (blank = today)", group: "Texts and emails", type: "text", rule: (v) => (!v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : "An email address, or blank.") },
  previewNoRealSends: { mode: "edit", label: "Preview site: never send real texts or emails", group: "System", type: "bool" },
  dashboardJobHealth: { mode: "edit", label: "Dashboard: show the Scheduled Jobs card (each job's last run, failures first)", group: "System", type: "bool" },
  schedulerCron: { mode: "edit", label: "Scheduler (free Cloudflare): how often it calls the site (applied at the next live build)", group: "System", type: "choice", choices: ["*/5 * * * *", "0 */3 * * *"] },
  emailAutoReplyTrustCatalog: { mode: "edit", label: "Email auto-replies: the built-in Catalog reply follows the same who-gets-them choice (off = today)", group: "Texts and emails", type: "bool", rule: (v) => (["on", "off", "true", "false", ""].includes(v) ? null : "On or off.") },
  emailAutoReplyTrusted: { mode: "edit", label: "Email auto-replies: trusted addresses and domains (one per line; used when who = list)", group: "Texts and emails", type: "list", rule: (v) => checkTrustedList(v) },
  smsCatalogRepeatDays: { mode: "edit", label: "Text auto-replies: do not send the catalog again for (days)", group: "Texts and emails", type: "int", min: 0, max: 3650 },
  phoneExtraBalloonsOn: { mode: "edit", label: "Extra balloons on the phone", group: "Phone: booking", type: "bool" },
  phoneScreensEditorOn: { mode: "edit", label: "Use the Phone screens editor (its new controls on the phone line)", group: "Phone: booking", type: "bool" },
  payLinkReopenRule: { mode: "edit", label: "Payment link after Shabbos or Yom Tov opens again (q21 = right after the closed days end, next_working_day = at business hours on the first open day)", group: "Payments", type: "choice", choices: ["q21", "next_working_day"] },
  phoneScreensEditorScope: { mode: "edit", label: "Phone screens editor switch covers (new = only the new controls, all = every Phone screens change, split = two switches)", group: "Phone: booking", type: "choice", choices: ["new", "all", "split"] },
  phoneScreensOldChangesOn: { mode: "edit", label: "Phone screens: changes made before December 2 play (used only when the editor switch covers is split)", group: "Phone: booking", type: "bool" },
  lockLinePricesWhenConfirmed: { mode: "edit", label: "Confirmed or Paid Orders Keep Their Prices When Prices Change Later", group: "Payments", type: "bool" },
  accessoryStockCheck: { mode: "edit", label: "Accessories Are Limited Stock (a Booking Needs Its Accessories Free)", group: "Bookings", type: "bool" }, // WF-16
  accessoryNeeds: { mode: "edit", label: "Accessories Each Item Needs (Item Number: Accessory Item Number and How Many per Unit)", group: "Bookings", type: "text", rule: (v) => accessoryNeedsRule(v) }, // WF-16
  rentalBuffersOn: { mode: "edit", label: "Cleaning Days After Pickup Hold the Unit", group: "Bookings", type: "bool" }, // CR-7
  rentalBufferDays: { mode: "edit", label: "Cleaning Days After Pickup (Item Number, or c: and a Category Number, Then the Days)", group: "Bookings", type: "text", rule: (v) => rentalBufferDaysRule(v) }, // CR-7
  packagesOn: { mode: "edit", label: "Packages Count the Items in Them (a Package Needs Every Item in It Free)", group: "Bookings", type: "bool" }, // CR-2
  packageLinkOn: { mode: "edit", label: "Packages: New Booking Link for Each Package", group: "Catalog", type: "bool", }, // new plan A250
  packageContents: { mode: "edit", label: "What Each Package Contains (Package Item Number: Item Numbers and How Many)", group: "Bookings", type: "text", rule: (v) => packageContentsRule(v) }, // CR-2
  blockPickupDay: { mode: "edit", label: "Pickup Day Counts as Booked", group: "Bookings", type: "bool" }, // WF-19 (On reverses the Nov 24 rule)
  orderFieldHistoryOn: { mode: "edit", label: "Keep a Change History for Every Order Field", group: "Bookings", type: "bool" }, // WF-12
  priceTraceOn: { mode: "edit", label: "Show Why This Price on the Order Page", group: "Bookings", type: "bool" }, // WF-36
  pricingOrderSpec71: { mode: "edit", label: "Work Out Totals in the Documents' Order (Discounts After Delivery and Fees, One Sales Tax)", group: "Payments", type: "bool" }, // CR-12
  priceRuleVersionsOn: { mode: "edit", label: "Each Order Line Keeps the Price Rule and Version That Priced It", group: "Bookings", type: "bool" }, // WF-27
  uniformTenMinutePaymentHold: { mode: "edit", label: "Every Payment Hold Lasts Exactly 10 Minutes", group: "Payments", type: "bool" }, // WF-21
  orderStatusRulesOn: { mode: "edit", label: "Refuse Order Status Changes That Skip a Step", group: "Bookings", type: "bool" }, // WF-17
  orderArchiveOn: { mode: "edit", label: "Owner Can Archive Finished Orders (Hidden from Lists, Everything Kept)", group: "Orders", type: "bool" }, // CR-4, migration 0174
  fractionalSpanOn: { mode: "edit", label: "Save Closed-Day Spans as Exact Numbers (Exact to the Cent)", group: "Offers and discounts", type: "bool" }, // CR-5, migration 0175
  equipmentDetailsPublicOn: { mode: "edit", label: "Catalog: Equipment Details Marked Public Show on the Website", group: "Catalog", type: "bool" }, // WF-26, migration 0176
  featureRegisterPageOn: { mode: "edit", label: "Feature Register Page (Owner Only, Read Only)", group: "System", type: "bool" }, // WF-215 / CR-B112 / CR-B157
  surfaceAccessoriesOn: { mode: "edit", label: "Setup Surface Adds Free Stakes, Sandbags and Other Accessories (Staff Pick the Surface)", group: "Bookings", type: "bool" }, // A458
  salesItemsOn: { mode: "edit", label: "Sales Items Take From Supplies Stock", group: "Bookings", type: "bool" }, // A212
  salesItemSupplies: { mode: "edit", label: "Sales Items and Their Supply (One per Line)", group: "Bookings", type: "text", rule: (v) => (v.split(/\r?\n/).every((l) => !l.trim() || /^[^:]{1,80}:\s*[^:]{1,120}$/.test(l.trim())) ? null : "One per line: the service name, a colon, then the supply name, like Popcorn Kit: Popcorn Packs.") }, // A212
  readOnlyUsersOn: { mode: "edit", label: "Look-Only Sign-Ins (Read-Only Staff)", group: "System", type: "bool" }, // A599
  surfaceAccessoryRules: { mode: "edit", label: "Accessories for Each Setup Surface (One Rule per Line)", group: "Bookings", type: "text", rule: (v) => surfaceRulesRule(v) }, // A458
  surfaceQuestionWordsDraft: page("/admin/owner-settings/surface-accessories", "Bookings", { label: "Setup Surface Question for Customers (Draft)" }), // A458
  surfaceQuestionWords: page("/admin/owner-settings/surface-accessories", "Bookings", { label: "Setup Surface Question for Customers (Approved)" }), // A458
  rentalLifecycleOn: { mode: "edit", label: "Show Each Order's Step on the Rental Lifecycle", group: "Orders", type: "bool" }, // Main proof CR-B46
  orderLostReopenOn: { mode: "edit", label: "Staff Can Mark an Order Lost or Declined, and Reopen It, with a Reason", group: "Orders", type: "bool" }, // Main proof CR-B53
  quoteHoldMode: { mode: "edit", label: "Quote Holds: Who May Put a Quote's Items on Hold", group: "Bookings", type: "choice", choices: ["never", "staff_explicit", "owner_only"] }, // Main proof CR-B47 / D-1
  itemSearchOn: { mode: "edit", label: "Staff Item Search with Free, Price, Accessories, Alternatives and Conflicts", group: "Bookings", type: "bool" }, // Main proof CR-B49
  optionalQuoteLinesOn: { mode: "edit", label: "Optional Lines on Saved Quotes (Not in the Total)", group: "Bookings", type: "bool" }, // Main proof CR-B51
  deliveryMethodsOn: { mode: "edit", label: "Delivery Methods: Customer Pickup and Staffed Service with Their Own Fees", group: "Delivery", type: "bool" }, // Main proof CR-B59
  deliveryMethodRules: { mode: "edit", label: "Delivery Methods, One a Line (pickup: $0, staffed: $75 Items 12, 13)", group: "Delivery", type: "list", rule: (v) => methodRulesRule(v) }, // Main proof CR-B59
  apiOfflineSyncOn: { mode: "edit", label: "Staff App: a Resent Change Counts Once and Never Overwrites a Later Office Change", group: "System", type: "bool" }, // Main proof ED-25, migration 0192
  eventFeedOn: { mode: "edit", label: "Staff App: Event List of Order, Delivery, Lead and Consent Changes (Read Only)", group: "System", type: "bool" }, // Main proof CR-B138 / ED-26
  stopUndoOn: { mode: "edit", label: "Take Back a Delivered or Picked Up Marked by Mistake, with a Reason", group: "Delivery", type: "bool" }, // Main proof ED-14
  driverAppInstallOn: { mode: "edit", label: "Drivers Can Save Deliveries to the Home Screen as an App", group: "Delivery", type: "bool" }, // Main proof CR-B102 / CR-B140
  recurringOrdersOn: { mode: "edit", label: "Repeat an Order Every Week or Month (Each Repeat Held, Not Charged)", group: "Orders", type: "bool" }, // Main proof CR-B51
  stockConflictListOn: { mode: "edit", label: "Dashboard: Stock Conflicts with the Orders That Cause Them, and Close Turnarounds", group: "Bookings", type: "bool" }, // Main proof 4, A253-A255
  lateReturnsOn: { mode: "edit", label: "Dashboard: Late Returns (Still Delivered After the Pickup Day)", group: "Bookings", type: "bool" }, // Main proof 4, A335
  orderBufferDaysOn: { mode: "edit", label: "Buffer Days on One Order (Days Held Before Delivery and After Pickup)", group: "Bookings", type: "bool" }, // Main proof 4, A257
  editLockOn: { mode: "edit", label: "Edit Order Locks the Order for the First Person Who Opens It (15 Minutes or Until They Save)", group: "Bookings", type: "bool" }, // Main proof 4, A325 (D-6 lock)
  recalcTotalsOn: { mode: "edit", label: "Recalculate Totals Button on Unpaid Orders (Owner Only)", group: "Payments", type: "bool" }, // Main proof 4, A328
  pastOrderImportOn: { mode: "edit", label: "Paper Order Import Also Records Past Orders from Before the System", group: "Bookings", type: "bool" }, // Main proof 4, A333
  overbookingMode: { mode: "edit", label: "Booking Beyond Stock to Sub-Rent", group: "Bookings", type: "choice", choices: ["never", "owner", "staff"] }, // Main proof 4, A259 (Q-3)
  overbookItems: { mode: "edit", label: "Items That May Be Booked Beyond Stock (Item Number: Extra Units, One per Line)", group: "Bookings", type: "text", rule: (v) => overbookItemsRule(v) }, // Main proof 4, A259
  quoteAcceptHeadingWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: Heading (Draft)" }),
  quoteAcceptHeadingWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: Heading (Approved)" }),
  quoteAcceptBodyWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: Words Above the Name Box (Draft)" }),
  quoteAcceptBodyWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: Words Above the Name Box (Approved)" }),
  quoteAcceptButtonWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: Button (Draft)" }),
  quoteAcceptButtonWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: Button (Approved)" }),
  quoteAcceptDoneWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: After Accepting (Draft)" }),
  quoteAcceptDoneWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Accept Online: After Accepting (Approved)" }),
  eventPlanHeadingWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: Heading (Draft)" }),
  eventPlanHeadingWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: Heading (Approved)" }),
  eventPlanBodyWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: Words Above the Form (Draft)" }),
  eventPlanBodyWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: Words Above the Form (Approved)" }),
  eventPlanButtonWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: Button (Draft)" }),
  eventPlanButtonWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: Button (Approved)" }),
  eventPlanDoneWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: After Sending (Draft)" }),
  eventPlanDoneWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: After Sending (Approved)" }),
  eventPlanErrorWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: When Something Is Wrong (Draft)" }),
  eventPlanErrorWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quote: Event Planning Form: When Something Is Wrong (Approved)" }),
  pickupSheetTitleWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Title (Draft)" }),
  pickupSheetTitleWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Title (Approved)" }),
  pickupSheetIntroWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Opening Words (Draft)" }),
  pickupSheetIntroWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Opening Words (Approved)" }),
  pickupSheetAgreeWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Agreement Line (Draft)" }),
  pickupSheetAgreeWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Agreement Line (Approved)" }),
  pickupSheetSignatureWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Signature Line (Draft)" }),
  pickupSheetSignatureWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Signature Line (Approved)" }),
  pickupSheetPrintedNameWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Printed Name Line (Draft)" }),
  pickupSheetPrintedNameWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Printed Name Line (Approved)" }),
  pickupSheetDateWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Date Line (Draft)" }),
  pickupSheetDateWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Customer Pickup Sheet: Date Line (Approved)" }),
  docViewGuestsWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Extra Lines: Guest Count Label (Draft)" }),
  docViewGuestsWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Extra Lines: Guest Count Label (Approved)" }),
  docViewEventTypeWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Extra Lines: Event Type Label (Draft)" }),
  docViewEventTypeWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Extra Lines: Event Type Label (Approved)" }),
  docViewSenderWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Extra Lines: Sender Label (Draft)" }),
  docViewSenderWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Extra Lines: Sender Label (Approved)" }),
  surveyServiceWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Satisfaction Survey by Phone: Service Question (Draft)" }),
  surveyServiceWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Satisfaction Survey by Phone: Service Question (Approved)" }),
  surveyExperienceWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Satisfaction Survey by Phone: Event Question (Draft)" }),
  surveyExperienceWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Satisfaction Survey by Phone: Event Question (Approved)" }),
  surveyItemWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Satisfaction Survey by Phone: Item Question (Draft)" }),
  surveyItemWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Satisfaction Survey by Phone: Item Question (Approved)" }),
  afterSaleSurveyOn: { mode: "edit", label: "After-Sale Messages: Send the Survey Message", group: "Texts and emails", type: "bool" },
  afterSaleSurveyDaysAfter: { mode: "edit", label: "After-Sale Messages: Survey Message: Days After Pickup", group: "Texts and emails", type: "int", min: 0, max: 60 },
  afterSaleSurveyChannel: { mode: "edit", label: "After-Sale Messages: Survey Message: by Email, Text or Both", group: "Texts and emails", type: "choice", choices: ["email", "text", "both"] },
  afterSaleSurveySubjectWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Survey Message: Email Subject (Draft)" }),
  afterSaleSurveySubjectWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Survey Message: Email Subject (Approved)" }),
  afterSaleSurveyMessageWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Survey Message: Words (Draft)" }),
  afterSaleSurveyMessageWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Survey Message: Words (Approved)" }),
  afterSaleUpsellOn: { mode: "edit", label: "After-Sale Messages: Send the Add-On Suggestion", group: "Texts and emails", type: "bool" },
  afterSaleUpsellDaysAfter: { mode: "edit", label: "After-Sale Messages: Add-On Suggestion: Days After the Booking", group: "Texts and emails", type: "int", min: 0, max: 60 },
  afterSaleUpsellChannel: { mode: "edit", label: "After-Sale Messages: Add-On Suggestion: by Email, Text or Both", group: "Texts and emails", type: "choice", choices: ["email", "text", "both"] },
  afterSaleUpsellSubjectWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Add-On Suggestion: Email Subject (Draft)" }),
  afterSaleUpsellSubjectWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Add-On Suggestion: Email Subject (Approved)" }),
  afterSaleUpsellMessageWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Add-On Suggestion: Words (Draft)" }),
  afterSaleUpsellMessageWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Add-On Suggestion: Words (Approved)" }),
  afterSaleReferralOn: { mode: "edit", label: "After-Sale Messages: Send the Referral Invitation", group: "Texts and emails", type: "bool" },
  afterSaleReferralDaysAfter: { mode: "edit", label: "After-Sale Messages: Referral Invitation: Days After Pickup", group: "Texts and emails", type: "int", min: 0, max: 60 },
  afterSaleReferralChannel: { mode: "edit", label: "After-Sale Messages: Referral Invitation: by Email, Text or Both", group: "Texts and emails", type: "choice", choices: ["email", "text", "both"] },
  afterSaleReferralSubjectWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Referral Invitation: Email Subject (Draft)" }),
  afterSaleReferralSubjectWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Referral Invitation: Email Subject (Approved)" }),
  afterSaleReferralMessageWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Referral Invitation: Words (Draft)" }),
  afterSaleReferralMessageWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "After-Sale Referral Invitation: Words (Approved)" }),
  afterSaleSurveyLink: { mode: "edit", label: "After-Sale Messages: Survey Link (Put {link} in the Words)", group: "Texts and emails", type: "text", rule: (v) => (!v.trim() || /^https:\/\/\S{4,300}$/.test(v.trim()) ? null : "A full link starting with https://, or empty.") },
  upsellCheckoutLineWordsDraft: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Add-On Line Before Checkout (Draft)" }),
  upsellCheckoutLineWords: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Add-On Line Before Checkout (Approved)" }),
  docLanguageSpanishApproved: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: Spanish Headings Approved for Customers", type: "bool" }),
  docLanguageFrenchApproved: page("/admin/owner-settings/new-plan-words", "Customer words", { label: "Quotes and Invoices: French Headings Approved for Customers", type: "bool" }),
  key7HoursSource: { mode: "edit", label: "Main menu key 7 says (recording = the customer service hours recording, cs_read = customer service hours read from the Hours page, office = office hours, both = customer service then office hours)", group: "Phone: booking", type: "choice", choices: ["recording", "cs_read", "office", "both"] },
  key7CsIntro: { mode: "edit", label: "Main menu key 7: words before the customer service hours when they are read (draft until Abraham approves; empty = none)", group: "Phone: booking", type: "text", wording: true, rule: (v) => spokenWords(v) },
  key7OfficeIntro: { mode: "edit", label: "Main menu key 7: words before the office hours when they are read (draft until Abraham approves; empty = none)", group: "Phone: booking", type: "text", wording: true, rule: (v) => spokenWords(v) },
  combinedUploadApproval: { mode: "edit", label: "Combined recordings: how Abraham approves uploads (each = one y per file, batch = one y for a listed batch)", group: "Phone: voice", type: "choice", choices: ["each", "batch"] },
  attractionMenuWordsMode: { mode: "edit", label: "Key 2 and key 6: a changed attraction list (as_today = once the menu words say it, none = added attractions never offered, draft_voice = suggested words in the computer voice until recorded, approved_only = only once recorded)", group: "Phone: menus", type: "choice", choices: ["as_today", "none", "draft_voice", "approved_only"] },
  takenOldSlots: { mode: "edit", label: "Item taken, key 2: the older nearest-day lines (as_today = they play, retire = never played and the newer lines play, fallback = the newer line when it has a recording)", group: "Phone: voice", type: "choice", choices: ["as_today", "retire", "fallback"] },
  screenSafetyMode: { mode: "edit", label: "Phone screens: unsafe changes at Make Live (block = refuse every problem, block_critical = refuse only loops, no way out and keys to a missing screen, warn = warn only)", group: "Phone: menus", type: "choice", choices: ["block", "block_critical", "warn"] },
  voiceSwitchMode: { mode: "edit", label: "Hotline voice for each part (puck_until_all = as today, achird_fixed_puck_live = recordings for fixed lines and Puck for changing parts, achird_everywhere = Achird everywhere, needs the paid Google voice already on)", group: "Phone: voice", type: "choice", choices: ["puck_until_all", "achird_fixed_puck_live", "achird_everywhere"] },
  officeDraftPrompts: { mode: "edit", label: "Hotline prompts: Secretary may draft prompt wording (not publish)", group: "Phone: voice", type: "bool" },
  recordingAlertEmailOn: { mode: "edit", label: "Email the Owner When a Recording Needs Changing", group: "Phone: voice", type: "bool" }, // decided item A11
  makeRecordingOn: page("/admin/phone/prompts/slots", "Phone: voice", { label: "Make Recording button (paid Google voice; switched only on the Recording text list with the safety check)", type: "bool" }),
  slotVoices: { mode: "edit", label: "Voice per slot for a line with no recording (default = as today, puck, achird = needs the paid Google voice already on); also on the Recording text list", group: "Phone: voice", type: "json", rule: (v) => checkSlotVoices(v) },
  checkUploadsOn: { mode: "edit", label: "Check each upload automatically (the file loads and has a sensible length; a warning on its slot if not)", group: "Phone: voice", type: "bool" },
  missingClipMode: { mode: "edit", label: "A missing number, letter or street clip (computer_word = that word in the computer voice, as today, skip_word = leave the word out, whole_line = the whole line in the computer voice)", group: "Phone: voice", type: "choice", choices: ["computer_word", "skip_word", "whole_line"] },
  menuPauseMs: { mode: "edit", label: "Pause length per menu, in milliseconds (empty = half a second, as today; a pause after one line is on Phone screens, the half pause for every menu on Phone timing)", group: "Phone: menus", type: "json", rule: (v) => checkMenuPauses(v) },
  ttsCharsUsed: { mode: "edit", label: "Google voice characters used (the tally; the limit is 999,000)", group: "Phone: voice", type: "int", min: 0, max: 100000000 },
  ttsAlertOn: { mode: "edit", label: "Email me when the Google voice tally passes the alert percent", group: "Phone: voice", type: "bool" },
  ttsAlertPercent: { mode: "edit", label: "Google voice alert at this percent of 999,000", group: "Phone: voice", type: "int", min: 1, max: 100 },
  payStartMinutes: { mode: "edit", label: "Payment link: minutes when the customer starts paying", group: "Payments", type: "int", min: 1, max: 60 },
  payStartEachTime: { mode: "edit", label: "Payment link: the start-paying minutes each time (off = once per link)", group: "Payments", type: "bool" },
  payAddMinutes: { mode: "edit", label: "Payment link: minutes the \"add more time\" button adds", group: "Payments", type: "int", min: 1, max: 30 },
  payAddMaxUses: { mode: "edit", label: "Payment link: how many times the button can be used", group: "Payments", type: "int", min: 0, max: 10 },
  payAddWarnMinutes: { mode: "edit", label: "Payment link: show the button when this many minutes are left", group: "Payments", type: "int", min: 1, max: 30 },
  savedCardWaitsForSola: { mode: "edit", label: "Saved Card Charge: Wait for Sola's Records (Card Approved)", group: "Payments", type: "bool" },
  cardApprovedShowPaid: { mode: "edit", label: "Card Approved: Show the Payment Line as Paid (Staff Screens)", group: "Payments", type: "bool" },
  linkPayVoidPhoneCharges: { mode: "edit", label: "After a Link Payment: Void Unconfirmed Phone Charges in Sola", group: "Payments", type: "bool" },
  cardApprovedVerifyRef: { mode: "edit", label: "Card Approved: Only for a Sola Reference Sola Knows (Checked in Sola First)", group: "Payments", type: "bool" },
  cardApprovedMaxPerOrder: { mode: "edit", label: "Card Approved: Most Sola References per Booking (0 = No Limit)", group: "Payments", type: "int", min: 0, max: 20 },
  unmatchedPhoneChargeReport: { mode: "edit", label: "Unmatched Phone Charges: Email the Owner Sola PhonePay Charges Not on Any Order", group: "Payments", type: "bool" },
  voidNoInvoiceAfterDecline: { mode: "edit", label: "After a Link Payment: Also Void a No-Invoice Sale in a Declined Phone Try's Time", group: "Payments", type: "bool" },
  payLinkAmountCheck: { mode: "edit", label: "Paid Less on Sola's Card Page: Say the Amount Was Changed (Owner Email)", group: "Payments", type: "bool" },
  taxRounding: { mode: "edit", label: "Sales Tax on a Booking of Several Days: Rounded perDay or perBooking", group: "Payments", type: "choice", choices: ["perDay", "perBooking"] },
  cardRetryNoKey: { mode: "edit", label: "No Key Twice After the Card Retry Line", group: "Payments", type: "choice", choices: ["end", "paylink", "operator"] },
  afterLastTry: { mode: "edit", label: "After the Last Card Try on the Phone", group: "Payments", type: "choice", choices: ["end", "paylink"] },
  payCheckBudgetMs: { mode: "edit", label: "Card Try Check: Time Budget (ms)", group: "Payments", type: "int", min: 3000, max: 14000 },
  payAnswerBudgetMs: { mode: "edit", label: "Card Try Answer: Time Budget (ms)", group: "Payments", type: "int", min: 5000, max: 14500 },
  payVoidTimeoutMs: { mode: "edit", label: "Sola Void: Wait for Answer (ms)", group: "Payments", type: "int", min: 1000, max: 10000 },
  payEndLegWaitMs: { mode: "edit", label: "End the Payment Call Leg: Wait (ms)", group: "Payments", type: "int", min: 0, max: 10000 },
  payDialTimeoutSeconds: { mode: "edit", label: "Sola Phone Line: Ring Time (seconds)", group: "Payments", type: "int", min: 10, max: 60 },
  payDialTimeLimitSeconds: { mode: "edit", label: "Sola Phone Line: Longest Call (seconds)", group: "Payments", type: "int", min: 300, max: 3600 },
  payWatchStopMinutes: { mode: "edit", label: "Card Try Watch: Stop After (minutes)", group: "Payments", type: "int", min: 5, max: 60 },
  payPreviousTrySlackSeconds: { mode: "edit", label: "Card Try: Gap Before the Previous Try (seconds)", group: "Payments", type: "int", min: 0, max: 30 },
  payTryLookbackHours: { mode: "edit", label: "Card Tries: Look Back (hours)", group: "Payments", type: "int", min: 12, max: 168 },
  payCheckFailedWindowMinutes: { mode: "edit", label: "Sola Could Not Be Checked: Window (minutes)", group: "Payments", type: "int", min: 10, max: 240 },
  stripePayMaxTries: { mode: "edit", label: "Stripe Backup: Card Tries per Hand-off", group: "Payments", type: "int", min: 1, max: 3 },
  stripePayCardWaitSeconds: { mode: "edit", label: "Stripe Backup: Wait for Card Keys (seconds)", group: "Payments", type: "int", min: 5, max: 30 },
  stripePayRetryWaitSeconds: { mode: "edit", label: "Stripe Backup: Wait for Try Again Key (seconds)", group: "Payments", type: "int", min: 3, max: 20 },
  paySolaNoticeAlertMinutes: { mode: "edit", label: "Refused Sola Notice: Email at Most Every (minutes)", group: "Payments", type: "int", min: 10, max: 1440 },
  phonePayPinOneTimeUrl: { mode: "edit", label: "Sola PIN Key Tones From a One-Time Link", group: "Payments", type: "bool" },
  pciReminderMonth: { mode: "edit", label: "Yearly Card Security Self-Check: Reminder Month", group: "Payments", type: "choice", choices: ["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] },
  pciSaqNote: { mode: "edit", label: "Card Security Self-Check: Note (Date and Who)", group: "Payments", type: "text", rule: (v) => (v.length <= 500 ? null : "Up to 500 characters.") },
  solaHealthCheck: { mode: "edit", label: "Sola Health Check", group: "Payments", type: "bool" },
  stripeBackupAlertMinutes: { mode: "edit", label: "Sola Failed Email: Minutes Between Emails", group: "Payments", type: "int", min: 5, max: 240 },
  solaHealthFromHour: { mode: "edit", label: "Sola Health Check: First Hour (Eastern)", group: "Payments", type: "int", min: 0, max: 23 },
  solaHealthToHour: { mode: "edit", label: "Sola Health Check: End Hour (Eastern)", group: "Payments", type: "int", min: 1, max: 24 },
  solaHealthEveryMinutes: { mode: "edit", label: "Sola Health Check: Every How Many Minutes", group: "Payments", type: "int", min: 5, max: 120 },
  solaDownAutoLinkOnly: { mode: "edit", label: "Sola Down: Payment Link Only", group: "Payments", type: "bool" },
  solaHealthDown: lock(SYSTEM, "Payments"),
  dailySolaReconcile: { mode: "edit", label: "Daily Money Check Email", group: "Payments", type: "bool" },
  dailySolaReconcileTime: { mode: "edit", label: "Daily Money Check: Send Time (Eastern, HH:MM)", group: "Payments", type: "text", rule: (v) => (/^([01]?\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? null : "A time like 08:00 (24-hour, Eastern).") },
  dailyPaymentsExport: { mode: "edit", label: "Daily Export of Payment Records", group: "Payments", type: "bool" },
  payLinkTextFailEmail: { mode: "edit", label: "Payment Link Text Failed: Send to the Email on File", group: "Payments", type: "bool" },
  phonePayMatchByOrder: { mode: "edit", label: "Phone Card Payment: Match by Order Number", group: "Payments", type: "bool" },
  payLinkCutoffMode: { mode: "edit", label: "Payment Link Closes Before the Shabbos Cut-Off", group: "Payments", type: "choice", choices: ["atCutoff", "phoneMinutes", "ownMinutes"] },
  payLinkCloseBeforeCutoffMinutes: { mode: "edit", label: "Payment Link Closes Before the Cut-Off (Minutes)", group: "Payments", type: "int", min: 0, max: 60 },
  paymentReceivedTextOnShabbos: { mode: "edit", label: "Payment Received Text on Shabbos or Yom Tov", group: "Payments", type: "choice", choices: ["send", "afterShabbos", "nextMorning", "none"] },
  editOrderOwnerOnly: { mode: "edit", label: "Edit Order: Owner Only", group: "Bookings", type: "bool" }, // decided item A28
  editOrderAddedCollect: { mode: "edit", label: "Edit Order: How Added Items Are Collected", group: "Payments", type: "choice", choices: ["link", "chargeNow", "savedCard", "balanceDue"] },
  phonePaySameAmountRoute: { mode: "edit", label: "Phone Card Payment: Same Amount Tries", group: "Payments", type: "choice", choices: ["today", "musicOnce", "directOpen"] },
  cardApprovedShowPaidWho: { mode: "edit", label: "Card Approved Shown as Paid: For Whom", group: "Payments", type: "choice", choices: ["everyone", "owner"] },
  declinedLineStyle: { mode: "edit", label: "Card Declined: Payment Line", group: "Payments", type: "choice", choices: ["today", "zero"] },
  chargeCardAnyAmountOn: { mode: "edit", label: "Charge Card Now: Any Amount (Owner Only)", group: "Payments", type: "bool" },
  chargeCardOwnerOnly: { mode: "edit", label: "Charge Card Now: Owner Only", group: "Payments", type: "bool" },
  payMethodChangeOn: { mode: "edit", label: "Change Payment Method After Payment", group: "Payments", type: "bool" },
  payMethodChangeOwnerOnly: { mode: "edit", label: "Change Payment Method: Owner Only", group: "Payments", type: "bool" },
  correctPaymentAskOwner: { mode: "edit", label: "Secretary May Correct a Payment with the Owner's Approval", group: "Payments", type: "bool" },
  setupAdminOn: { mode: "edit", label: "Setup Offered in Admin New Booking", group: "Payments", type: "bool" },
  setupWebsiteOn: { mode: "edit", label: "Setup Offered on the Website Pay Page", group: "Payments", type: "bool" },
  setupPhoneOn: { mode: "edit", label: "Setup Offered on the Phone", group: "Payments", type: "bool" },
  officeSendsInvoices: { mode: "edit", label: "Secretary May Send Books Invoices", group: "Payments", type: "bool" },
  invoiceAfterChangeStyle: { mode: "edit", label: "Invoice After a Change", group: "Payments", type: "choice", choices: ["today", "creditNote"] },
  invoiceCreditNoteWords: { mode: "edit", label: "Invoice After a Change: Credit Note Line Words (Draft)", group: "Payments", type: "text", wording: true, rule: (v) => (v.length <= 80 ? null : "Up to 80 characters.") },
  invoiceBadgeOn: { mode: "edit", label: "Paid or Unpaid Badge on Invoices", group: "Payments", type: "bool" },
  docItemPhotosOn: { mode: "edit", label: "Quotes: Item Photos on the Printed Quote", group: "Payments", type: "bool", }, // new plan A418
  docHidePriceQtyOn: { mode: "edit", label: "Invoices and Quotes: Hide Quantity and Price Columns", group: "Payments", type: "bool", }, // new plan A435
  docHideLineDetailOn: { mode: "edit", label: "Invoices and Quotes: Hide the Line Under Each Item", group: "Payments", type: "bool", }, // new plan A436
  docShowEventOn: { mode: "edit", label: "Invoices and Quotes: Show Guest Count and Event Type", group: "Payments", type: "bool", }, // new plan A439
  docShowSenderOn: { mode: "edit", label: "Invoices and Quotes: Show Who Prepared It", group: "Payments", type: "bool", }, // new plan A440
  docPrintDetails: { mode: "edit", label: "Invoices and Quotes: Item Details That Print (One a Line)", group: "Payments", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A442
  docAccentColor: { mode: "edit", label: "Invoices and Quotes: Accent Color", group: "Payments", type: "choice", choices: ["today", "teal", "purple", "green", "red"], }, // new plan A443
  docFontSize: { mode: "edit", label: "Invoices and Quotes: Print Size", group: "Payments", type: "choice", choices: ["normal", "large"], }, // new plan A443
  docLanguage: { mode: "edit", label: "Invoices and Quotes: Language of the Headings", group: "Payments", type: "choice", choices: ["english", "spanish", "french"], }, // new plan A444
  oldSolaSalesMode: { mode: "edit", label: "Sola Sales From Before Nov 29 Not on Their Order", group: "Payments", type: "choice", choices: ["list", "auto", "button"] },
  liveRefundsWho: { mode: "edit", label: "Live Refunds: Who May Refund", group: "Payments", type: "choice", choices: ["permitted", "owner"] },
  everyVoidWaitsForOwner: { mode: "edit", label: "Every Void Waits for the Owner", group: "Payments", type: "bool" },
  payLinkQrOn: { mode: "edit", label: "Payment Link QR Code on the Order Page", group: "Payments", type: "bool" },
  solaWaitBeforeDeclineOn: { mode: "edit", label: "Wait for Sola Before Saying Not Approved", group: "Payments", type: "bool" },
  solaWaitBeforeDeclineSeconds: { mode: "edit", label: "Wait for Sola: Most Seconds", group: "Payments", type: "int", min: 5, max: 60 },
  // Payments, Abraham's approved list of 26 (Dec 3, 2026): all Off by default
  paymentPoliciesOn: { mode: "edit", label: "Payment Policies per Customer", group: "Payments", type: "bool" },
  paymentPolicies: page("/admin/payments/more", "Payments", { label: "Payment policies list" }),
  depositPerItemOn: { mode: "edit", label: "Deposit per Item", group: "Payments", type: "bool" },
  securityDepositOn: { mode: "edit", label: "Security Deposits", group: "Payments", type: "bool" },
  securityDepositMethod: { mode: "edit", label: "Security Deposit: How Much", group: "Payments", type: "choice", choices: ["fixed", "percentOrder", "percentItemValue"] },
  securityDepositValue: { mode: "edit", label: "Security Deposit: Amount or Percent", group: "Payments", type: "text", rule: (v) => (v.trim() === "" || (/^\d{1,6}(\.\d{1,2})?$/.test(v.trim()) && Number(v.trim()) > 0) ? null : "Enter dollars (like 100) or a whole percent, or leave it empty.") },
  cardHoldOn: { mode: "edit", label: "Damage Deposit Card Hold", group: "Payments", type: "bool" },
  cardHoldRelease: { mode: "edit", label: "Card Hold: When It Is Released", group: "Payments", type: "choice", choices: ["pickup", "days", "ownerClick"] },
  cardHoldReleaseDays: { mode: "edit", label: "Card Hold: Days After the Event", group: "Payments", type: "text", rule: (v) => (/^\d{1,2}$/.test(v.trim()) && Number(v.trim()) >= 1 && Number(v.trim()) <= 30 ? null : "Enter whole days from 1 to 30.") },
  poNumberOn: { mode: "edit", label: "PO Number on Orders", group: "Payments", type: "bool" },
  invoicePoLabelDraft: page("/admin/payments/more", "Payments", { label: "Invoice PO number line (draft)" }),
  invoicePoLabel: page("/admin/payments/more", "Payments", { label: "Invoice PO number line (approved)" }),
  hideCashInstructions: { mode: "edit", label: "Hide Cash on the Payment Link Page", group: "Payments", type: "bool" },
  paymentReminderTextsOn: { mode: "edit", label: "Payment Reminder Texts", group: "Payments", type: "bool" },
  paymentReminderTextWordsDraft: page("/admin/owner-settings/payment-reminders", "Payments", { label: "Payment reminder text (draft)" }),
  paymentReminderTextWords: page("/admin/owner-settings/payment-reminders", "Payments", { label: "Payment reminder text (approved)" }),
  splitPaymentOn: { mode: "edit", label: "Split Payment", group: "Payments", type: "bool" },
  combinedBillingOn: { mode: "edit", label: "Combined Billing Statement", group: "Payments", type: "bool" },
  monthlyBillingOn: { mode: "edit", label: "Monthly Billing Statement", group: "Payments", type: "bool" },
  combinedSummaryTitleDraft: page("/admin/payments/more", "Payments", { label: "Statement title (draft)" }),
  combinedSummaryTitle: page("/admin/payments/more", "Payments", { label: "Statement title (approved)" }),
  giftCardsOn: { mode: "edit", label: "Gift Cards", group: "Payments", type: "bool" },
  loyaltyOn: { mode: "edit", label: "Loyalty Points", group: "Payments", type: "bool" },
  depositPerOrderOn: { mode: "edit", label: "Deposit for One Order", group: "Payments", type: "bool" },
  paymentPolicyPerOrderOn: { mode: "edit", label: "Payment Policy for One Order", group: "Payments", type: "bool" },
  offlineReceiptOn: { mode: "edit", label: "Receipt Email for Hand Payments", group: "Payments", type: "bool" },
  offlineReceiptSubjectDraft: page("/admin/payments/more", "Payments", { label: "Hand payment receipt subject (draft)" }),
  offlineReceiptSubject: page("/admin/payments/more", "Payments", { label: "Hand payment receipt subject (approved)" }),
  offlineReceiptWordsDraft: page("/admin/payments/more", "Payments", { label: "Hand payment receipt words (draft)" }),
  offlineReceiptWords: page("/admin/payments/more", "Payments", { label: "Hand payment receipt words (approved)" }),
  cashPerOrderOn: { mode: "edit", label: "Hide Cash on One Order", group: "Payments", type: "bool" },
  giftCardPayPageOn: { mode: "edit", label: "Gift Card Box on the Payment Page", group: "Payments", type: "bool" },
  giftCardPayPageWordsDraft: page("/admin/payments/more", "Payments", { label: "Gift card box words (draft)" }),
  giftCardPayPageWords: page("/admin/payments/more", "Payments", { label: "Gift card box words (approved)" }),
  giftCardPayPageDoneDraft: page("/admin/payments/more", "Payments", { label: "Gift card used line (draft)" }),
  giftCardPayPageDone: page("/admin/payments/more", "Payments", { label: "Gift card used line (approved)" }),
  giftCardPayPageNoDraft: page("/admin/payments/more", "Payments", { label: "Gift card not used line (draft)" }),
  giftCardPayPageNo: page("/admin/payments/more", "Payments", { label: "Gift card not used line (approved)" }),
  damageWaiverGiveBackOn: { mode: "edit", label: "Give Back the Damage Waiver", group: "Payments", type: "bool" },
  orderTipsOn: { mode: "edit", label: "Tip Line on the Order", group: "Payments", type: "bool" },
  statementEmailSubjectWordsDraft: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Statement email subject (draft)" }),
  statementEmailSubjectWords: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Statement email subject (approved)" }),
  statementEmailMessageWordsDraft: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Statement email message (draft)" }),
  statementEmailMessageWords: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Statement email message (approved)" }),
  invoiceTextMessageWordsDraft: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Invoice text message (draft)" }),
  invoiceTextMessageWords: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Invoice text message (approved)" }),
  changedTimeTextWordsDraft: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Changed delivery time message (draft)" }),
  changedTimeTextWords: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Changed delivery time message (approved)" }),
  changedTimeSubjectWordsDraft: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Changed delivery time email subject (draft)" }),
  changedTimeSubjectWords: page("/admin/owner-settings/new-plan-words", "Settings", { label: "Changed delivery time email subject (approved)" }),
  tipLineNameDraft: page("/admin/payments/more", "Payments", { label: "Tip line name (draft)" }),
  tipLineName: page("/admin/payments/more", "Payments", { label: "Tip line name (approved)" }),
  payLinkSplitOn: { mode: "edit", label: "Payment Link: Pay with More Than One Card", group: "Payments", type: "bool" },
  payLinkSplitMaxCards: { mode: "edit", label: "More Than One Card: Most Cards per Order", group: "Payments", type: "int", min: 2, max: 4 },
  payLinkSplitMinDollars: { mode: "edit", label: "More Than One Card: Smallest Amount per Card (Dollars)", group: "Payments", type: "text", rule: (v) => (/^\$?\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "Enter a dollar amount like 10.") },
  payLinkSplitHoldMinutes: { mode: "edit", label: "More Than One Card: Minutes Held for the Next Card", group: "Payments", type: "int", min: 1, max: 60 },
  payLinkSplitWordsDraft: page("/admin/payments/more", "Payments", { label: "More than one card box words (draft)" }),
  payLinkSplitWords: page("/admin/payments/more", "Payments", { label: "More than one card box words (approved)" }),
  payTipOn: { mode: "edit", label: "Payment Link: Tip at Checkout", group: "Payments", type: "bool" },
  payTipMode: { mode: "edit", label: "Tip at Checkout: Percent or Dollars", group: "Payments", type: "choice", choices: ["percent", "dollars"] },
  payTipChoices: { mode: "edit", label: "Tip at Checkout: Choices (Up to 5, Comma Separated)", group: "Payments", type: "text", rule: (v) => (/^\s*\d{1,4}(\.\d{1,2})?(\s*,\s*\d{1,4}(\.\d{1,2})?){0,4}\s*$/.test(v) ? null : "Enter up to 5 numbers, like 10,15,20.") },
  payTipBase: { mode: "edit", label: "Tip at Checkout: Percent Of", group: "Payments", type: "choice", choices: ["rentals", "total"] },
  payTipCustomOn: { mode: "edit", label: "Tip at Checkout: Customer's Own Amount", group: "Payments", type: "bool" },
  payTipMaxDollars: { mode: "edit", label: "Tip at Checkout: Largest Tip (Dollars)", group: "Payments", type: "text", rule: (v) => (/^\$?\d{1,5}(\.\d{1,2})?$/.test(v.trim()) && Number(v.trim().replace(/^\$/, "")) > 0 ? null : "Enter a dollar amount like 200.") },
  payTipGoesTo: { mode: "edit", label: "Tip at Checkout: Who Gets It", group: "Payments", type: "choice", choices: ["deliveryStaff", "bothStaff", "business"] },
  payTipHeadingDraft: page("/admin/payments/more", "Payments", { label: "Tip at checkout heading (draft)" }),
  payTipHeading: page("/admin/payments/more", "Payments", { label: "Tip at checkout heading (approved)" }),
  cardHoldWordsDraft: page("/admin/payments/more", "Payments", { label: "Card hold card page description (draft)" }),
  cardHoldWords: page("/admin/payments/more", "Payments", { label: "Card hold card page description (approved)" }),
  loyaltyPointsPerDollar: { mode: "edit", label: "Loyalty: Points per Dollar Paid", group: "Payments", type: "text", rule: (v) => (/^\d{1,4}$/.test(v.trim()) && Number(v.trim()) <= 1000 ? null : "Enter a whole number from 0 to 1000.") },
  loyaltyPointValueCents: { mode: "edit", label: "Loyalty: Value of One Point (Cents)", group: "Payments", type: "text", rule: (v) => (/^\d{1,4}$/.test(v.trim()) && Number(v.trim()) <= 1000 ? null : "Enter a whole number of cents from 0 to 1000.") },
  postEventChargesOn: { mode: "edit", label: "Charges After the Event (Owner Review)", group: "Payments", type: "bool" },
  notReadyFeeDollars: { mode: "edit", label: "Not Ready at Pickup: Suggested Fee", group: "Payments", type: "text", rule: (v) => (v.trim() === "" || /^\d{1,5}(\.\d{1,2})?$/.test(v.trim()) ? null : "Enter a dollar amount like 50, or leave it empty.") },
  refundOwnerAboveDollars: { mode: "edit", label: "Refunds Above This Amount: Owner Only", group: "Payments", type: "text", rule: (v) => (v.trim() === "" || /^\d{1,6}(\.\d{1,2})?$/.test(v.trim()) ? null : "Enter a dollar amount like 250, or leave it empty for no limit.") },
  solaSweepLookbackDays: { mode: "edit", label: "Hourly Sola Check: Days It Looks Back", group: "Payments", type: "int", min: 1, max: 120 },
  refundReasonRequired: { mode: "edit", label: "Refund Needs a Reason", group: "Payments", type: "bool" },
  paymentExceptionsOn: { mode: "edit", label: "Payment Exceptions List", group: "Payments", type: "bool" },
  paymentExceptionsDays: { mode: "edit", label: "Payment Exceptions List: Days to Look Back", group: "Payments", type: "text", rule: (v) => (/^\d{1,3}$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 365 ? null : "Enter a whole number of days from 1 to 365.") },
  paymentExceptionsStuckMinutes: { mode: "edit", label: "Payment Exceptions List: Minutes Before a Refund Counts as Stuck", group: "Payments", type: "text", rule: (v) => (/^\d{1,4}$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 1440 ? null : "Enter a whole number of minutes from 1 to 1440.") },
  bridgeVoidUnderGuard: { mode: "edit", label: "Money Guard Also Covers the Admin-Key Sola Void Tool", group: "Payments", type: "bool" },
  depositBalanceByLink: { mode: "edit", label: "Balance After a Deposit Paid by the Payment Link", group: "Payments", type: "bool" },
  depositSplitRule: { mode: "edit", label: "Set-Dollar Deposit Over Several Days: Leftover Cent", group: "Payments", type: "choice", choices: ["firstDay", "largestRemainder"] },
  receiptRefLineOn: { mode: "edit", label: "Receipt Shows the Transaction Number and Balance", group: "Payments", type: "bool" },
  phoneDepositOn: { mode: "edit", label: "Phone Card Payment Takes the Deposit", group: "Payments", type: "bool" },
  paymentPlanOn: { mode: "edit", label: "Payment Plans in Parts (Owner Only)", group: "Payments", type: "bool" },
  paymentPlanLinkPart: { mode: "edit", label: "Payment Plan: Payment Link Takes the Next Part", group: "Payments", type: "bool" },
  offlineBankTransferOn: { mode: "edit", label: "Bank Transfer as a Way to Record a Payment", group: "Payments", type: "bool" },
  offlineReferenceRequired: { mode: "edit", label: "Reference Number for Offline Payments", group: "Payments", type: "choice", choices: ["never", "checkAndBank", "allOffline"] },
  offlineAwaitingReview: { mode: "edit", label: "Offline Payments Wait for Owner Review", group: "Payments", type: "bool" },
  previewNoMoney: { mode: "edit", label: "Preview Site Never Moves Money", group: "Payments", type: "bool" },
  paymentRemindersOn: { mode: "edit", label: "Payment Reminder Emails", group: "Payments", type: "bool" },
  paymentReminderDays: { mode: "edit", label: "Payment Reminder Emails: Days Before the Due Day", group: "Payments", type: "text", rule: (v) => reminderDaysProblem(v) },
  paymentReminderMax: { mode: "edit", label: "Payment Reminder Emails: Most Sends per Order", group: "Payments", type: "text", rule: (v) => (/^[1-5]$/.test(v.trim()) ? null : "Enter a whole number from 1 to 5.") },
  paymentReminderBeforeDeposit: { mode: "edit", label: "Payment Reminder Emails: Amount Before the Deposit Is Paid", group: "Payments", type: "choice", choices: ["balance", "deposit"] },
  paymentReminderSubjectDraft: page("/admin/owner-settings/payment-reminders", "Payments", { label: "Payment reminder email subject (draft)" }),
  paymentReminderSubject: page("/admin/owner-settings/payment-reminders", "Payments", { label: "Payment reminder email subject (approved)" }),
  paymentReminderWordsDraft: page("/admin/owner-settings/payment-reminders", "Payments", { label: "Payment reminder email words (draft)" }),
  paymentReminderWords: page("/admin/owner-settings/payment-reminders", "Payments", { label: "Payment reminder email words (approved)" }),
  payWindowEndRule: { mode: "edit", label: "Payment Link After Shabbos: Extra Minutes Past the End Time", group: "Payments", type: "choice", choices: ["end", "startOnce", "addPast"] },
  websiteLinkHoldMinutes: { mode: "edit", label: "Website Payment Link: Minutes the Items Stay Held (Blank = as Today)", group: "Payments", type: "text", rule: (v) => (!v.trim() || (/^\d+$/.test(v.trim()) && Number(v) >= 2 && Number(v) <= 240) ? null : "Leave it blank (as today) or enter whole minutes from 2 to 240.") },
  payReopenHolidayOverrides: { mode: "edit", label: "Payment Link After Shabbos and Yom Tov: Per Holiday (Name = Minutes or Next Morning)", group: "Payments", type: "text", rule: (v) => holidayOverridesRule(v) },
  payRefusedShabbesOrder: { mode: "edit", label: "Friday Order Refused for Shabbos: Pay After Shabbos or Cancel", group: "Payments", type: "choice", choices: ["payAfter", "cancel"] },
  payLinkNumberAfterPayment: { mode: "edit", label: "Order Number Only After Payment (Phone Payment Link Text and Email)", group: "Payments", type: "bool" },
  payLinkNoNumberTextDraft: { mode: "edit", label: "Payment Link Text Without the Order Number: Draft Words", group: "Payments", type: "text", wording: true, rule: (v) => (/\{number\}/.test(v) ? "These words are without the order number: take out {number}." : v.length > 600 ? "Keep it to 600 characters or fewer." : v.trim() && !v.includes("{link}") ? "Keep {link} in the words (the payment link goes there)." : null) },
  payLinkNoNumberSubjectDraft: { mode: "edit", label: "Payment Link Email Subject Without the Order Number: Draft Words", group: "Payments", type: "text", wording: true, rule: (v) => (/\{number\}/.test(v) ? "These words are without the order number: take out {number}." : v.length > 120 ? "Keep it to 120 characters or fewer." : /[<>\n]/.test(v) ? "One line of plain words." : null) },
  payLinkStarMainMenu: { mode: "edit", label: "Payment Link Menu: Star Goes to the Main Menu", group: "Payments", type: "bool" },
  payLinkPrefillSkip: { mode: "edit", label: "Payment Link Card Page: Fields Left Blank (Blank = Fill In Everything)", group: "Payments", type: "text", rule: (v) => prefillSkipRule(v) },
  payLinkBillingBox: { mode: "edit", label: "Payment Link: the Billing Address Box", group: "Payments", type: "choice", choices: ["unchecked", "prechecked", "hidden"] },
  paidPendingPage: { mode: "edit", label: "After Paying: Show a Waiting Page Until Sola's Approval Is Recorded", group: "Payments", type: "bool" },
  paidPendingWordsDraft: { mode: "edit", label: "After Paying: Waiting Page Draft Words ({order} = the Order)", group: "Payments", type: "text", wording: true, rule: (v) => (v.length > 300 ? "Keep it to 300 characters or fewer." : /[<>]|https?:/i.test(v) ? "Plain words only (no links or < > signs)." : null) },
  hangupAutoVoid: { mode: "edit", label: "Hang-Up Check: Void a Charge Found on a Released Order (Money, Owner Only)", group: "Payments", type: "bool" },
  cardApprovedCountsPaid: { mode: "edit", label: "Card Approved Counts as Paid in the Balance (Owner's Screens)", group: "Payments", type: "bool" },
  solaPhonePayOwnerNumberOnly: { mode: "edit", label: "Sola PhonePay: the Owner's Number Only", group: "Payments", type: "bool" },
  // Payments decisions Y1-Y20 (section A, Dec 3, 2026; src/lib/y-options.ts): each starts at today's behavior
  deliveryPriceBase: { mode: "edit", label: "Delivery Price Base: Flat by Item or Map Zone", group: "Delivery", type: "choice", choices: [...Y_CHOICES.deliveryPriceBase] },
  deliveryChargeDays: { mode: "edit", label: "Delivery Charge on a Booking of Several Days", group: "Delivery", type: "choice", choices: [...Y_CHOICES.deliveryChargeDays] },
  deliveryFreeOverCents: { mode: "edit", label: "Free Delivery From This Rentals Amount (Cents, 0 Is Off)", group: "Delivery", type: "int", min: 0, max: 10000000 },
  deliveryCustomerCents: { mode: "edit", label: "Delivery Price for One Customer (Phone = Cents)", group: "Delivery", type: "text", rule: (v) => phoneCentsProblem(v) },
  deliveryOwnerOverrideOn: { mode: "edit", label: "Owner May Set an Order's Delivery Price With a Reason", group: "Delivery", type: "bool" },
  zoneLinePrice: { mode: "edit", label: "House on a Zone Line: Which Price", group: "Delivery", type: "choice", choices: [...Y_CHOICES.zoneLinePrice] },
  fourthSundayDeliveryTimes: { mode: "edit", label: "Free 4th Sunday: Times the Delivery Price", group: "Offers", type: "number", min: 1, max: 3 },
  fourthSundayFreeDelivery: { mode: "edit", label: "Free 4th Sunday Also Gives Free Delivery", group: "Offers", type: "bool" },
  fourthSundayReward: { mode: "edit", label: "Free 4th Sunday: Free Rental or Percent Off", group: "Offers", type: "choice", choices: [...Y_CHOICES.fourthSundayReward] },
  fourthSundayPercent: { mode: "edit", label: "Free 4th Sunday: Percent Off", group: "Offers", type: "int", min: 1, max: 100 },
  fourthSundayFrom: { mode: "edit", label: "Free 4th Sunday: From Date (Blank Is Always)", group: "Offers", type: "text", rule: dateOrBlank },
  fourthSundayTo: { mode: "edit", label: "Free 4th Sunday: Until Date (Blank Is Always)", group: "Offers", type: "text", rule: dateOrBlank },
  officeDiscountMaxPercent: { mode: "edit", label: "Secretary May Give a Discount up to (Percent, 0 Is Owner Only)", group: "Offers", type: "int", min: 0, max: 100 },
  promoCodesOn: { mode: "edit", label: "Check Coupon Codes (No Customer Box Yet)", group: "Offers", type: "bool" },
  dollarDiscountDays: { mode: "edit", label: "Dollar Customer Discount on a Booking of Several Days", group: "Offers", type: "choice", choices: [...Y_CHOICES.dollarDiscountDays] },
  laserPackCount: { mode: "edit", label: "Laser Every Nth Pack: How Packs Are Counted", group: "Offers", type: "choice", choices: [...Y_CHOICES.laserPackCount] },
  laserPackHolidayOff: { mode: "edit", label: "Laser Every Nth Pack Off in Chanukah and Chol Hamoed", group: "Offers", type: "bool" },
  paddleTierTable: { mode: "edit", label: "Paddle Boat Price Table (Blank Is the Two Prices)", group: "Offers", type: "text", rule: (v) => paddleTiersProblem(v) },
  oceanSecondDay: { mode: "edit", label: "Ocean Balls on the Second Day", group: "Offers", type: "choice", choices: [...Y_CHOICES.oceanSecondDay] },
  twoDayAddons: { mode: "edit", label: "Two Full Day Bookings: Price of Add-Ons", group: "Offers", type: "choice", choices: [...Y_CHOICES.twoDayAddons] },
  shabbosTimesByCategory: { mode: "edit", label: "Closed Day Kept From the Day Before: Times by Category", group: "Offers", type: "text", rule: (v) => timesMapProblem(v) },
  friMutzeDates: { mode: "edit", label: "Friday Plus Mutze Shabbos: Only on These Fridays", group: "Offers", type: "text", rule: (v) => datesProblem(v) },
  closedDayTimesByType: { mode: "edit", label: "Closed Day Kept From the Day Before: Times by Item Type", group: "Offers", type: "text", rule: (v) => timesMapProblem(v) },
  thuSunRepriceOn: { mode: "edit", label: "Show Reprice of Unpaid Thursday to Sunday Bookings", group: "Offers", type: "bool" },
  setupPriceByCategory: { mode: "edit", label: "Setup Price per Item by Category (Category = Cents)", group: "Payments", type: "text", rule: (v) => centsMapProblem(v) },
  salesTaxNewPercent: { mode: "edit", label: "New Sales Tax Rate (Percent, Blank Is Off)", group: "Payments", type: "text", rule: (v) => (v.trim() === "" || (/^\d{1,2}(\.\d{1,4})?$/.test(v.trim()) && Number(v) <= 20) ? null : "Blank, or a percent from 0 to 20 (for example 8.375).") },
  salesTaxNewFrom: { mode: "edit", label: "New Sales Tax Rate: From Date", group: "Payments", type: "text", rule: dateOrBlank },
  deliveryTaxFree: { mode: "edit", label: "No Sales Tax on Delivery", group: "Payments", type: "bool" },
  untaxedItems: { mode: "edit", label: "Catalog Items With No Sales Tax (Number or Exact Name per Line)", group: "Payments", type: "text", rule: (v) => untaxedProblem(v) },
  taxCategoriesOn: { mode: "edit", label: "Tax Categories on Catalog Items", group: "Payments", type: "bool" }, // new plan WF-34
  taxCategoryList: { mode: "edit", label: "Tax Categories (Name: Taxed or Not Taxed per Line)", group: "Payments", type: "text", rule: (v) => taxCategoryListProblem(v) }, // WF-34
  cardApprovedKeepMinutes: { mode: "edit", label: "Card Approved: minutes the items stay held while Sola's records are checked", group: "Payments", type: "int", min: 1, max: 240 },
  solaAutoMatchOn: { mode: "edit", label: "Sola Auto-Match: Match a Card Approved Order to Its Sola Sale Right Away", group: "Payments", type: "bool" }, // Abraham, Dec 3, 2026
  phoneDiscountSay: { mode: "edit", label: "Phone Says the Customer Discount (Box 156): When", group: "Offers", type: "choice", choices: [...PA_CHOICES.phoneDiscountSay] },
  offerWordsOnNumberChange: { mode: "edit", label: "Offer Words When an Offer Number Changes", group: "Offers", type: "choice", choices: [...PA_CHOICES.offerWordsOnNumberChange] },
  laserPackMultiDay: { mode: "edit", label: "Laser Pack Price on a Booking of Several Days", group: "Offers", type: "choice", choices: [...PA_CHOICES.laserPackMultiDay] },
  phoneSaysWhichDiscount: { mode: "edit", label: "Phone Says Which Discount Was Used (Draft Lines)", group: "Offers", type: "choice", choices: [...PA_CHOICES.phoneSaysWhichDiscount] },
  laserPackOldSwitch: { mode: "edit", label: "Laser Third Pack Switch and the Every Nth Pack Numbers", group: "Offers", type: "choice", choices: [...PA_CHOICES.laserPackOldSwitch] },
  paddleBoatPriceMode: { mode: "edit", label: "Paddle Boats: Price of the First Boats", group: "Offers", type: "choice", choices: [...PA_CHOICES.paddleBoatPriceMode] },
  paddlePriceMismatchWarn: { mode: "edit", label: "Paddle Boats: Warn When the Catalog Price Is Not the Price Charged", group: "Offers", type: "bool" },
  discountEndRule: { mode: "edit", label: "Customer Discount After Its End Date", group: "Offers", type: "choice", choices: [...PA_CHOICES.discountEndRule] },
  mutzeOverHundredScope: { mode: "edit", label: "Mutze Shabbos Price Over 100 Percent: Items It Covers", group: "Offers", type: "choice", choices: [...PA_CHOICES.mutzeOverHundredScope] },
  holidayDeliveryPromo: { mode: "edit", label: "Free Delivery Promo in Chanukah and Chol Hamoed Weeks", group: "Delivery", type: "choice", choices: [...PA_CHOICES.holidayDeliveryPromo] },
  deliveryOtherPrice: { mode: "edit", label: "Delivery Price of Other Catalog Items", group: "Delivery", type: "choice", choices: [...PA_CHOICES.deliveryOtherPrice] },
  deliveryOtherKjCents: { mode: "edit", label: "Other Catalog Items: Own Delivery Price in Kiryas Joel (Cents)", group: "Delivery", type: "int", min: 0, max: 100000 },
  deliveryOtherOutCents: { mode: "edit", label: "Other Catalog Items: Own Delivery Price Outside Kiryas Joel (Cents)", group: "Delivery", type: "int", min: 0, max: 100000 },
  deliveryLaserPackExtra: { mode: "edit", label: "Laser Tag and the Extra Item Delivery Amount", group: "Delivery", type: "choice", choices: [...PA_CHOICES.deliveryLaserPackExtra] },
  deliveryTwoZonePhoneWords: { mode: "edit", label: "Two-Zone Fee: Phone Key 7 Delivery Charges Words", group: "Delivery", type: "text", rule: (v) => (v.length <= 600 && !/[<>]/.test(v) ? null : "Up to 600 characters, without < or >.") },
  deliveryTwoZoneSiteWords: { mode: "edit", label: "Two-Zone Fee: Website Delivery Charges Words", group: "Delivery", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") },
  deliveryTwoZoneOceanFree: { mode: "edit", label: "Two-Zone Fee: Ocean Balls Only Bookings Free", group: "Delivery", type: "bool" },
  deliveryTwoZoneOnly: { mode: "edit", label: "One Two-Zone Delivery Fee for Every Booking", group: "Delivery", type: "bool" },
  deliveryRulesOn: { mode: "edit", label: "ZIP and Town Delivery Rules", group: "Delivery", type: "bool" }, // new plan WF-30
  deliveryRulesOnly: { mode: "edit", label: "ZIP and Town Delivery Rules: No Price Outside Every Rule", group: "Delivery", type: "bool" }, // WF-30
  deliveryRules: { mode: "edit", label: "ZIP and Town Delivery Rules (One per Line)", group: "Delivery", type: "text", rule: (v) => deliveryRulesProblem(v) }, // WF-30
  deliveryDistanceBandsOn: lock("Needs a paid map service (Google Maps), so it stays off: paid services are never turned on.", "Delivery", { label: "Delivery Price by Distance (Paid Map Service Needed)" }), // WF-30 placeholder
  deliveryPromoWaivesExtraItem: { mode: "edit", label: "Delivery Promo Waives the Extra Item Amount", group: "Delivery", type: "bool" },
  setupCountRule: { mode: "edit", label: "Setup Price: Items Counted", group: "Payments", type: "choice", choices: [...PA_CHOICES.setupCountRule] },
  setupDaysRule: { mode: "edit", label: "Setup Price on a Booking of Several Days", group: "Payments", type: "choice", choices: [...PA_CHOICES.setupDaysRule] },
  feeAddOncePerOrder: { mode: "edit", label: "Added Fees: Staff Add Each Fee Only Once per Order", group: "Payments", type: "bool" },
  addedFeesAutomatic: { mode: "edit", label: "Added Fees for Every Order or Between Two Dates", group: "Payments", type: "choice", choices: [...PA_CHOICES.addedFeesAutomatic] },
  secondDayLineDate: { mode: "edit", label: "Date on the Second Day Line", group: "Payments", type: "choice", choices: [...PA_CHOICES.secondDayLineDate] },
  friMutzeFactorWords: { mode: "edit", label: "Friday Plus Mutze Shabbos Words When Not One and a Half Days", group: "Offers", type: "choice", choices: [...PA_CHOICES.friMutzeFactorWords] },
  mutzeDeliveryLabel: { mode: "edit", label: "Mutze Shabbos Delivery Label on Receipts, Paid Page and Texts", group: "Delivery", type: "choice", choices: [...PA_CHOICES.mutzeDeliveryLabel] },
  mutzeDeliveryLabelDraft: { mode: "edit", label: "Mutze Shabbos Delivery Label: Draft Words ({time} = the Time)", group: "Delivery", type: "text", wording: true, rule: (v) => (!v.includes("{time}") ? "Keep {time} in the words (the delivery time goes there)." : v.length > 120 ? "Keep it to 120 characters or fewer." : /[<>\n]/.test(v) ? "One line of plain words." : null) },
  payDeclineMinutes: { mode: "edit", label: "Payment link: minutes added after a declined card", group: "Payments", type: "int", min: 0, max: 60 },
  phoneHangupCheck1Minutes: { mode: "edit", label: "Caller hung up during a phone card payment: first Sola check (minutes after the hang-up)", group: "Payments", type: "int", min: 1, max: 60 },
  phoneHangupCheck2Minutes: { mode: "edit", label: "Caller hung up during a phone card payment: second Sola check, then the hold is released if not paid (minutes)", group: "Payments", type: "int", min: 1, max: 120 },
  phoneHangupBackupMinutes: { mode: "edit", label: "Caller hung up during a phone card payment: last backup Sola check (minutes)", group: "Payments", type: "int", min: 5, max: 1440 },
  phoneCardStopMinutes: { mode: "edit", label: "Phone card payments: minutes before the Shabbos cut-off with no new card payment", group: "Payments", type: "int", min: 0, max: 60 },
  phoneClosingMinutes: { mode: "edit", label: "Shabbos closing line: minutes before shkiah the phone closes orders and payments", group: "Phone: timing", type: "int", min: 0, max: 120 },
  payYomTovIntoShabbosNotice: { mode: "edit", label: "Payment Link: Notice When Yom Tov Ends on Shabbos (yomtov or shabbos)", group: "Payments", type: "choice", choices: ["yomtov", "shabbos"] },
  closingLinkZman: { mode: "edit", label: "Shabbos Closing Line: the Zman the Payment Link Opens After", group: "Phone: timing", type: "choice", choices: ["rabbeinu_tam", "tzeis", "phone_reopen"] },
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
  phoneLinkHoldMinutes: { mode: "edit", label: "Payment Link Hold: Phone (Minutes)", group: "Payments", type: "int", min: 2, max: 240 },
  adminLinkHoldMinutes: { mode: "edit", label: "Payment Link Hold: Admin New Booking (Minutes)", group: "Payments", type: "int", min: 2, max: 240 },
  nameSpeakingRate: { mode: "edit", label: "Speaking rate for names", group: "Phone: voice", type: "number", min: 0.5, max: 2 },
  paidPromoSkipOptedIn: { mode: "edit", label: "After payment, Line 8: skip it for callers who already get promotions", group: "Phone: after payment", type: "bool" },
  phonePromoJoinMode: { mode: "edit", label: "After Payment, Line 8: How Key 1 Signs Up", group: "Phone: after payment", type: "choice", choices: ["keypad", "yes_text"] }, // new plan WF9
  callbackVerify: { mode: "edit", label: "Call-Back Line: Identity Check Before Using the Saved Order", group: "Phone: welcome", type: "choice", choices: ["none", "order", "house"] }, // new plan WF p.5
  callStatsMore: { mode: "edit", label: "Dashboard: Staff Calls Card", group: "Phone: call log", type: "bool" }, // new plan RS 10.2
  callerPopup: { mode: "edit", label: "Calls on the Line (Caller Pop-Up)", group: "Phone: call log", type: "bool" }, // new plan C2
  callerPopupMinutes: { mode: "edit", label: "Calls on the Line: Longest Call Shown (Minutes)", group: "Phone: call log", type: "int", min: 5, max: 240 }, // audit
  clickToCallOn: { mode: "edit", label: "Click-to-Call (Owner Only; Costs Money per Call)", group: "Phone: call log", type: "bool" }, // new plan F8
  clickToCallRingSeconds: { mode: "edit", label: "Click-to-Call: Seconds the Customer's Phone Rings", group: "Phone: call log", type: "int", min: 10, max: 60 }, // new plan F8
  clickToCallWho: { mode: "edit", label: "Click-to-Call: Who May Call", group: "Phone: call log", type: "choice", choices: ["owner", "owner_secretary"] }, // A32
  phoneCouponOn: { mode: "edit", label: "Coupon by Phone Keypad", group: "Phone: booking", type: "bool" }, // A175
  phoneCouponKey: { mode: "edit", label: "Coupon by Phone Keypad: Cart Key", group: "Phone: booking", type: "choice", choices: ["5", "6", "7", "8", "0"] }, // A175
  callTranscriptionOn: { mode: "edit", label: "Call Transcription (Costs Money per Minute)", group: "Phone: call log", type: "bool" }, // A24
  onTheWayAutoTemplate: { mode: "edit", label: "Out for Delivery: Automatic Text Template", group: "Phone: call log", type: "text", rule: (v) => (!v.trim() || /^custom\.c\d{1,12}$/.test(v.trim()) ? null : "Leave it empty, or type the template's code from Messages and Triggers > Templates (like custom.c1).") }, // A46
  yomTovCutoffLine: { mode: "edit", label: "Yom Tov Cut-Off Line", group: "Phone: call log", type: "choice", choices: ["closing", "saved"] }, // P18
  speechRecognition: { mode: "edit", label: "Speech Recognition", group: "Phone: call log", type: "choice", choices: ["twilio", "google", "google_then_twilio"] }, // Abraham Dec 3, 8:34 PM
  googleSpeechFreeMinutes: { mode: "edit", label: "Google Free Minutes per Month", group: "Phone: call log", type: "int", min: 0, max: 100000 },
  googleSpeechTimeoutSeconds: { mode: "edit", label: "Google Speech: Seconds to Wait Before Twilio's Words", group: "Phone: call log", type: "int", min: 1, max: 10 },
  shiftReminderLines: { mode: "edit", label: "Shift Reminder Texts: Workers and Start Times", group: "Phone: call log", type: "text", rule: (v) => (v.trim() ? checkShiftLines(v) : null) }, // A47
  shiftReminderWords: { mode: "edit", label: "Shift Reminder Texts: Words", group: "Phone: call log", type: "text", rule: (v) => (!v.trim() || (v.includes("{time}") && v.trim().length <= 300) ? null : "Include {time} (the start time), up to 300 characters, or leave it empty for the built-in words.") }, // A47
  shiftReminderMinutes: { mode: "edit", label: "Shift Reminder Texts: Minutes Before (0 = Off; Costs Money per Text)", group: "Phone: call log", type: "int", min: 0, max: 240 }, // A47
  scheduledTextsOn: { mode: "edit", label: "Messages: Send Later", group: "Phone: call log", type: "bool" }, // A39
  secondPhoneTextsOn: { mode: "edit", label: "Texts: a Customer's Extra Phones", group: "Phone: call log", type: "bool" }, // A43
  textingRegistryCheckOn: { mode: "edit", label: "Texting Registration: Check Status", group: "Phone: call log", type: "bool" }, // A52
  bookingAlertPhones: { mode: "edit", label: "New Booking Texts: More Staff Phones (Costs Money per Text)", group: "Phone: call log", type: "text", rule: (v) => (v.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).every((x) => /^\+?1?[\s().-]*\d{3}[\s().-]*\d{3}[\s.-]*\d{4}$/.test(x)) ? null : "Type staff phone numbers only, one per line or separated by commas, like (845) 555-0101.") }, // A51
  shortNoticeAlertHours: { mode: "edit", label: "Short-Notice Booking Text: Hours Ahead (0 = Off)", group: "Phone: call log", type: "int", min: 0, max: 168 }, // A50
  adminCallTransferOn: { mode: "edit", label: "Move a Call to Another Line (Calls on the Line)", group: "Phone: call log", type: "bool" }, // A12
  softphoneOn: { mode: "edit", label: "Phone Bar in Admin (Costs Money per Minute)", group: "Phone: call log", type: "bool" }, // A30
  callRecordingKeepDays: { mode: "edit", label: "Call Recordings: Days Kept (0 = Keep)", group: "Phone: call log", type: "int", min: 0, max: 3650 }, // new plan C3
  phoneCartLeftTemplate: { mode: "edit", label: "Text After a Hang-Up with Items in the Cart: Template", group: "Phone: checkout", type: "text", rule: (v) => (!v.trim() || /^custom\.c\d{1,12}$/.test(v.trim()) ? null : "Leave it empty, or type the template's code from Messages and Triggers > Templates (like custom.c1).") }, // new plan F7
  assignedStaffRoute: { mode: "edit", label: "Known Caller: Their Own Staff Member Rings First", group: "Phone: ringing", type: "choice", choices: ["off", "last_staff", "by_hand"] }, // new plan F9
  assignedStaffList: { mode: "edit", label: "Known Caller: Staff Member by Hand (Customer Phone | Staff Phone)", group: "Phone: ringing", type: "list", rule: (v) => checkAssignedList(v) }, // new plan F9
  eventDayDriverRoute: { mode: "edit", label: "Event Day: The Driver Rings First", group: "Phone: ringing", type: "choice", choices: ["off", "delivery_key", "all_keys"] }, // new plan F10
  assignedRingSeconds: { mode: "edit", label: "Known Caller: Seconds Their Phone Rings First", group: "Phone: ringing", type: "int", min: 5, max: 60 }, // new plan F9/F10
  phoneSiteQuestions: { mode: "edit", label: "Site Questions Before the Total (Surface and Power)", group: "Phone: checkout", type: "bool" }, // new plan F12
  phonePayLinkMode: { mode: "edit", label: "Phone Orders: Payment Link or Staff Call Back First", group: "Phone: checkout", type: "choice", choices: ["send", "staff_confirm"] }, // new plan F6
  phoneSayChanukahDay: { mode: "edit", label: "Dates on Chanukah: Say the Day of Chanukah", group: "Phone: voice", type: "bool" }, // P43
  phoneBox18NoKeyBooks: { mode: "edit", label: "Box 18: No Key Books the Date", group: "Phone: bookings", type: "bool" }, // P18
  phoneKey9Mode: { mode: "edit", label: "Main Menu Key 9: Feedback and Comments", group: "Phone: menus", type: "choice", choices: ["voicemail", "ring_in_hours"] }, // P8
  transferLineSilentLines: { mode: "edit", label: "Lines That Ring with No Connecting Line", group: "Phone: ringing", type: "list", rule: (v) => (v.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).every((x) => SILENT_LINE_KEYS.includes(x)) ? null : "Line numbers only: 0, 2, 4, 5, 6 or 8, one per line. Main menu key 3 rings line 4, key 4 rings line 5 and key 5 rings line 6.") }, // P22 (audit: only lines that ring)
  staffDndPhones: { mode: "edit", label: "Do Not Disturb: Staff Phones Not Rung", group: "Phone: ringing", type: "list", rule: (v) => (v.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).every((x) => x.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length === 10) ? null : "One US phone number per line, for example (845) 555-1234.") }, // new plan RS #9
  staffDndWho: { mode: "edit", label: "Do Not Disturb: Who May Turn It On", group: "Phone: ringing", type: "choice", choices: ["owner", "staff"] }, // new plan RS #9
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
  pastCustomerPromoOn: { mode: "edit", label: "Offers: Suggested Discount for Past Customers", group: "Offers and discounts", type: "bool", }, // new plan A542
  pastCustomerMinOrders: { mode: "edit", label: "Past Customers: Past Orders Needed", group: "Offers and discounts", type: "int", min: 1, max: 50, }, // new plan A542
  pastCustomerPercent: { mode: "edit", label: "Past Customers: Suggested Percent Off", group: "Offers and discounts", type: "int", min: 1, max: 50, }, // new plan A542
  handPriceOn: page("/admin/settings", "Offers and discounts", { label: "Price on an order by hand (Owner, with a reason)", type: "bool" }),
  joinInviteOn: page("/admin/campaigns", "Texts and emails", { label: "JOIN invitation by text (on or off)", type: "bool" }),
  promoStartHour: { mode: "edit", label: "Promo texts: earliest hour (8 = 8 AM; never earlier)", group: "Texts and emails", type: "int", min: 8, max: 20 },
  promoEndHour: { mode: "edit", label: "Promo texts: stop at this hour (21 = 9 PM; never later)", group: "Texts and emails", type: "int", min: 9, max: 21 },
  recordingFlags: lock(SYSTEM, "Phone: voice", { label: "Recordings that need a new recording (automatic)" }),
  recordingValues: lock(SYSTEM, "Phone: voice", { label: "The value each recording was made with (automatic)" }),
  recordingLinks: page("/admin/phone/prompts/slots", "Phone: voice", { label: "Settings spoken inside recordings", type: "json" }),
  staffWaitP29: { mode: "edit", label: "Staff Wait Rules: Music at Once, One Staff Phone at a Time", group: "Phone: ringing", type: "bool" }, // P29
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
  authAppOn: { mode: "edit", label: "Sign-In: Authenticator App for the Owner and the Secretary", group: "System", type: "bool" }, // decided item A35
  reauthOn: { mode: "edit", label: "Sign-In: Ask for the Password Again Before Refunds, Role Changes and Downloads", group: "System", type: "bool" }, // new plan EA-3
  reauthMinutes: { mode: "edit", label: "Sign-In: Ask Again After This Many Minutes", group: "System", type: "int", min: 1, max: 120 }, // new plan EA-3
  jobGuardOn: { mode: "edit", label: "Timed Jobs: One Run at a Time, Stopped After Repeated Failures", group: "System", type: "bool" }, // new plan CR-3.2-4
  jobStopAfterFails: { mode: "edit", label: "Timed Jobs: Failed Runs in a Row Before a Job Is Stopped", group: "System", type: "int", min: 2, max: 20 }, // new plan CR-3.2-4
  staffSendNowOn: { mode: "edit", label: "Held Texts and info@ Emails: Owner Can Send Now (Logged)", group: "Texts and emails", type: "bool" }, // decided item A44
  deliveryFreeTextOn: { mode: "edit", label: "Deliveries: Drivers Can Write Their Own Message (Sent After Your OK)", group: "Delivery", type: "bool" }, // decided item A42
  driverActionIdsOn: { mode: "edit", label: "Deliveries: a Button Press Sent Twice Is Done Once", group: "Delivery", type: "bool" }, // new plan EA-13
  photoTypesOn: { mode: "edit", label: "Deliveries: Ask What Each Photo Shows (Setup, Condition, Damage, Other)", group: "Delivery", type: "bool" }, // new plan CR-12-9
  problemTypesOn: { mode: "edit", label: "Deliveries: Kinds of Problems (Not Ready for Pickup, Damage, No Access, Injury, Other)", group: "Delivery", type: "bool" }, // new plan CR-2-9
  payQrOn: { mode: "edit", label: "Orders: Pay Link QR Code on the Order Page", group: "Orders", type: "bool" }, // new plan CR-8-2
  returnChecklistOn: { mode: "edit", label: "Deliveries: Return Checklist at Pickup (Returned, Damaged, Missing)", group: "Delivery", type: "bool" }, // new plan CR-12-7
  runningLateButton: { mode: "edit", label: "Deliveries: Running Late Button (Empty = Off)", group: "Delivery", type: "text", rule: (v) => (!v.trim() || v.trim() === "delay" || /^custom\.c\d{1,12}$/.test(v.trim()) ? null : "Leave it empty (off), type delay (the approved Delivery Delay words), or a driver template's code from Messages and Triggers > Templates (like custom.c4).") }, // delivery idea #5
  runningLateMinutes: { mode: "edit", label: "Deliveries: Running Late Minute Choices", group: "Delivery", type: "text", rule: (v) => checkLateMinutes(v) }, // delivery idea #5
  runningLateChannel: { mode: "edit", label: "Deliveries: Running Late Sent By (Text, Email or Both)", group: "Delivery", type: "choice", choices: ["text", "email", "both"] }, // delivery idea #5
  runningLateMaxPerStop: { mode: "edit", label: "Deliveries: Running Late Sends per Stop per Day", group: "Delivery", type: "choice", choices: ["1", "2", "3", "4", "5"] }, // delivery idea #5
  runningLateWho: { mode: "edit", label: "Deliveries: Who Can Send Running Late (All or Office)", group: "Delivery", type: "choice", choices: ["all", "office"] }, // delivery idea #5
  driverMileageMode: { mode: "edit", label: "Deliveries: Mileage Entry on the Delivery Screen (Off, Miles or Odometer)", group: "Delivery", type: "choice", choices: ["off", "miles", "odometer"] }, // delivery idea #7
  driverMileageVehicles: { mode: "edit", label: "Deliveries: Mileage Vehicles (One per Line)", group: "Delivery", type: "text", rule: (v) => checkVehicleList(v) }, // delivery idea #7
  driverMileageDays: { mode: "edit", label: "Deliveries: Mileage Days Back a Trip May Be Dated", group: "Delivery", type: "choice", choices: ["0", "1", "2", "3", "4", "5", "6", "7"] }, // delivery idea #7
  problemAlertPhotos: { mode: "edit", label: "Deliveries: Photos With the Problem Email to the Owner (Off, Links or Attach)", group: "Delivery", type: "choice", choices: ["off", "links", "attach"] }, // delivery idea #4
  problemAlertPhotoKinds: { mode: "edit", label: "Deliveries: Which Photos Go With a Problem (All or Damage Only)", group: "Delivery", type: "choice", choices: ["all", "damage"] }, // delivery idea #4
  problemPhotoRequired: { mode: "edit", label: "Deliveries: Photo Required Before Reporting a Problem", group: "Delivery", type: "bool" }, // delivery idea #4
  deliveryPhotoRequiredKind: { mode: "edit", label: "Deliveries: Which Photo Is Required (Any or by Type)", group: "Delivery", type: "choice", choices: ["any", "typed"] }, // delivery idea #2
  orderCoordinatorOn: { mode: "edit", label: "Orders: Project Name and Coordinator Across Many Orders", group: "Orders", type: "bool", }, // new plan A314
  leadFlagsOn: { mode: "edit", label: "Orders: Attention Flags", group: "Orders", type: "bool", }, // new plan A323
  leadFlagList: { mode: "edit", label: "Orders: Attention Flag Names and Colors, One a Line", group: "Orders", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A323
  orderTbdOn: { mode: "edit", label: "Orders: Time to Be Decided", group: "Orders", type: "bool", }, // new plan A336
  incompleteOrdersOn: { mode: "edit", label: "Orders: Incomplete Checkouts List", group: "Orders", type: "bool", }, // new plan A352
  autoCheckInOn: { mode: "edit", label: "Orders: Check-in After the Event List", group: "Orders", type: "bool", }, // new plan A461
  autoCheckInMarkOn: { mode: "edit", label: "Orders: Check-in After the Event Marks Them Picked Up", group: "Orders", type: "bool", }, // new plan A461
  autoCheckInDays: { mode: "edit", label: "Orders: Check-in After the Event, Days After the Pickup Day", group: "Orders", type: "int", min: 1, max: 60, }, // new plan A461
  pickupSheetOn: { mode: "edit", label: "Orders: Customer Pickup Sheet", group: "Orders", type: "bool", }, // new plan A581
  salesRepsOn: { mode: "edit", label: "Orders: Sales Rep on Each Order", group: "Orders", type: "bool", }, // new plan A313
  orderDuplicateOn: { mode: "edit", label: "Duplicate Order", group: "Orders", type: "bool", }, // new plan A293
  orderTemplatesOn: { mode: "edit", label: "Order Templates", group: "Orders", type: "bool", }, // new plan A294
  ordersColumnsPickOn: { mode: "edit", label: "Orders List: Choose Columns", group: "Orders", type: "bool", }, // new plan A346
  ordersSavedViewsOn: { mode: "edit", label: "Orders List: Saved Views", group: "Orders", type: "bool", }, // new plan A347
  ordersTermsFilterOn: { mode: "edit", label: "Orders List: Terms Filter", group: "Orders", type: "bool", }, // new plan A351
  ordersDueColumnOn: { mode: "edit", label: "Orders List: Amount Due Column", group: "Orders", type: "bool", }, // new plan A765
  ordersBulkOn: { mode: "edit", label: "Orders List: Bulk Actions", group: "Orders", type: "bool", }, // new plan A349
  screenLabelsOn: { mode: "edit", label: "Rename Screen Labels", group: "Look", type: "bool", }, // new plan A837
  screenLabelRenames: { mode: "edit", label: "Screen Label Renames", group: "Look", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A837
  sunsetDefaultOn: { mode: "edit", label: "Default Time at Sunset", group: "Orders", type: "bool", }, // new plan A306
  sunsetLeadMinutes: { mode: "edit", label: "Minutes Before Sunset", group: "Orders", type: "int", min: 0, max: 240, }, // new plan A306
  serviceToItemOn: { mode: "edit", label: "Make Catalog Item From a Custom Line", group: "Orders", type: "bool", }, // new plan A301
  pullOnlyOn: { mode: "edit", label: "Things to Bring (Not Charged)", group: "Orders", type: "bool", }, // new plan A303
  pullSheetOn: { mode: "edit", label: "Pull Sheet", group: "Deliveries", type: "bool", }, // new plan A448
  pullStages: { mode: "edit", label: "Pull Sheet Stages", group: "Deliveries", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A449
  pullKits: { mode: "edit", label: "Pull Sheet: What Goes With Each Item", group: "Deliveries", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A457
  pullSheetImageSize: { mode: "edit", label: "Pull Sheet: Picture Size", group: "Deliveries", type: "choice", choices: ["none", "small", "large"] }, // new plan A455
  pullSplitMultiples: { mode: "edit", label: "Pull Sheet: List Multiples One by One", group: "Deliveries", type: "bool", }, // new plan A577
  staffShiftsOn: { mode: "edit", label: "Team: Pick or Trade Stops", group: "Staff", type: "bool", }, // new plan A615
  staffTimeOffOn: { mode: "edit", label: "Team: Time-Off Requests", group: "Staff", type: "bool", }, // new plan A619
  staffTrainingOn: { mode: "edit", label: "Team: Training", group: "Staff", type: "bool", }, // new plan A627
  staffTrainingList: { mode: "edit", label: "Team Training List", group: "Staff", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A627
  staffSafetyOn: { mode: "edit", label: "Team: Safety Records", group: "Staff", type: "bool", }, // new plan A628
  staffSurveyOn: { mode: "edit", label: "Team: Post-Event Survey", group: "Staff", type: "bool", }, // new plan A629
  browserAlertsOn: { mode: "edit", label: "Admin: Browser Pop-Up for New Website Orders", group: "Admin", type: "bool", }, // new plan A526
  staffEventReportOn: { mode: "edit", label: "Team: Event Reports", group: "Staff", type: "bool", }, // new plan A630
  staffPositionsOn: { mode: "edit", label: "Team: Positions", group: "Staff", type: "bool", }, // new plan A632
  staffPositions: { mode: "edit", label: "Team Positions", group: "Staff", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A632
  timeClockOn: { mode: "edit", label: "Team: Time Clock", group: "Staff", type: "bool", }, // new plan A620
  driverPayOn: { mode: "edit", label: "Team: Driver Pay Sheet", group: "Staff", type: "bool", }, // new plan A624
  mileagePayOn: { mode: "edit", label: "Team: Mileage Pay Sheet", group: "Staff", type: "bool", }, // new plan A625
  workerTipsOn: { mode: "edit", label: "Team: Tips to Workers", group: "Staff", type: "bool", }, // new plan A626
  itemExtrasOn: { mode: "edit", label: "Item Tools: Staff Details", group: "Catalog", type: "bool", }, // new plan A195
  itemFieldList: { mode: "edit", label: "Item Tools: Own Fields", group: "Catalog", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A198
  itemDuplicateOn: { mode: "edit", label: "Item Tools: Duplicate an Item", group: "Catalog", type: "bool", }, // new plan A234
  itemImportOn: { mode: "edit", label: "Item Tools: Add Items From a Spreadsheet", group: "Catalog", type: "bool", }, // new plan A232
  itemBulkOn: { mode: "edit", label: "Item Tools: Change Many Items", group: "Catalog", type: "bool", }, // new plan A233
  itemTotalsOn: { mode: "edit", label: "Item Tools: Totals", group: "Catalog", type: "bool", }, // new plan A771
  catParentsOn: { mode: "edit", label: "Item Tools: Parent Categories", group: "Catalog", type: "bool", }, // new plan A191
  catCollectionsOn: { mode: "edit", label: "Item Tools: Collections", group: "Catalog", type: "bool", }, // new plan A194
  catGiftCardOn: { mode: "edit", label: "Item Tools: Gift Card Item Mark", group: "Catalog", type: "bool", }, // new plan A215
  catVideoOn: { mode: "edit", label: "Item Tools: Video Link per Item", group: "Catalog", type: "bool", }, // new plan A218
  catPhotoCropOn: { mode: "edit", label: "Item Tools: Photo Focus Point and Zoom", group: "Catalog", type: "bool", }, // new plan A220
  catBadgesOn: { mode: "edit", label: "Item Tools: Badge on Items", group: "Catalog", type: "bool", }, // new plan A224
  catExportOn: { mode: "edit", label: "Item Tools: Download Item List", group: "Catalog", type: "bool", }, // new plan A236
  catStaffOnlyOn: { mode: "edit", label: "Item Tools: Staff Only Items Hidden From the Website", group: "Catalog", type: "bool", }, // new plan A238
  signDocsOn: { mode: "edit", label: "Documents to Sign", group: "Orders", type: "bool", }, // new plan WF-168
  docMarksOn: { mode: "edit", label: "Documents: Bold and Highlight Marks", group: "Orders", type: "bool", }, // new plan A405
  calendarRevenueOn: { mode: "edit", label: "Calendar: Sales per Day", group: "Calendar", type: "bool", }, // new plan A369
  calendarJobsOn: { mode: "edit", label: "Calendar: Job Colors per Day", group: "Calendar", type: "bool", }, // new plan A370
  calendarHoverParts: { mode: "edit", label: "Calendar: Hover Details", group: "Calendar", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A371
  calendarConflictsOn: { mode: "edit", label: "Calendar: Show Over-Booked Days", group: "Calendar", type: "bool", }, // new plan A372
  parkEventsOn: { mode: "edit", label: "Park Events Mark", group: "Calendar", type: "bool", }, // new plan A367
  parkPlaces: { mode: "edit", label: "Park Events: Park Names", group: "Calendar", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A367
  dashboardRolePresetsOn: { mode: "edit", label: "Dashboard: Ready Cards per Role", group: "Dashboard", type: "bool", }, // new plan A378
  dashboardRolePresets: { mode: "edit", label: "Dashboard: Cards for Each Role", group: "Dashboard", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A378
  chartShareOn: { mode: "edit", label: "Dashboard: Download Charts", group: "Dashboard", type: "bool", }, // new plan A380
  deliveryReportOn: { mode: "edit", label: "Reports: Delivery Report", group: "Dashboard", type: "bool", }, // new plan ED-28
  quoteToolsOn: { mode: "edit", label: "Quote Tools", group: "Bookings", type: "bool", }, // new plan CR-B56
  quoteExpiryDays: { mode: "edit", label: "Quote Tools: Days a Quote Stays Open", group: "Bookings", type: "int", min: 0, max: 1000, }, // new plan A421
  quoteExpiryFrom: { mode: "edit", label: "Quote Tools: Count the Days From", group: "Bookings", type: "choice", choices: ["first", "latest"] }, // new plan A421
  quoteReminderDays: { mode: "edit", label: "Quote Tools: Remind Days Before the End", group: "Bookings", type: "int", min: 0, max: 1000, }, // new plan A422
  quoteExpiryLineDraft: { mode: "edit", label: "Quote Tools: End Date Line (Draft)", group: "Bookings", type: "text", rule: (v) => (String(v).length > 300 || /[<>]/.test(String(v)) ? "Up to 300 letters, without < or >." : null), }, // new plan A424
  quoteAcceptOnlineOn: { mode: "edit", label: "Quotes: Customer Can Accept Online", group: "Bookings", type: "bool", }, // new plan A413
  quoteExpiryListOn: { mode: "edit", label: "Quotes: All Upcoming End Dates in One List", group: "Bookings", type: "bool", }, // new plan A425
  quoteHoldsInquiryOn: { mode: "edit", label: "Quotes: Quote Holds a Website Inquiry", group: "Bookings", type: "bool", }, // new plan A427
  eventPlanFormOn: { mode: "edit", label: "Quotes: Event Planning Form on the Customer's Quote", group: "Bookings", type: "bool", }, // new plan A430
  scanOn: { mode: "edit", label: "Scanning and Labels", group: "Deliveries", type: "bool", }, // new plan A278-A289
  routePlannerOn: { mode: "edit", label: "Route Planner", group: "Deliveries", type: "bool", }, // new plan WF-146
  routeAvgMph: { mode: "edit", label: "Route Planner: Average Speed (Miles an Hour)", group: "Deliveries", type: "int", min: 0, max: 1000, }, // new plan A587
  routeRoadFactor: { mode: "edit", label: "Route Planner: Road Miles per Straight Mile", group: "Deliveries", type: "text", rule: (v) => (!String(v).trim() || (/^\d{1,2}(\.\d{1,2})?$/.test(String(v).trim()) && Number(v) >= 1 && Number(v) <= 5) ? null : "A number from 1 to 5, for example 1.3, or empty."), }, // new plan A587
  routeStopMinutes: { mode: "edit", label: "Route Planner: Minutes on Site", group: "Deliveries", type: "int", min: 0, max: 1000, }, // new plan A559
  routeSkipVehicles: { mode: "edit", label: "Route Planner: Vehicles Left out of One Click", group: "Deliveries", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A549
  vehicleWeightLimits: { mode: "edit", label: "Route Planner: Vehicle Weight Limits", group: "Deliveries", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A553
  vehicleFuel: { mode: "edit", label: "Route Planner: Fuel per Vehicle", group: "Deliveries", type: "list", rule: (v) => (String(v).split("\n").some((t) => t.trim().length > 60 || /[<>]/.test(t)) ? "One a line, up to 60 letters each, without < or >." : null), }, // new plan A554
  routeCostPerMile: { mode: "edit", label: "Route Planner: Cost per Mile", group: "Deliveries", type: "text", rule: (v) => (!String(v).trim() || /^\$?\d{1,4}(\.\d{1,2})?$/.test(String(v).trim()) ? null : "A dollar amount, for example 0.65, or empty."), }, // new plan CR-B127
  dailyDeliveryLimit: { mode: "edit", label: "Route Planner: Most Deliveries a Day", group: "Deliveries", type: "int", min: 0, max: 1000, }, // new plan A588
  orderLostOn: { mode: "edit", label: "Orders: Mark an Order as Lost (with a Reason)", group: "Orders", type: "bool", }, // new plan A331
  orderChecklistOn: { mode: "edit", label: "Orders: Color-Coded Checklist on Each Order", group: "Orders", type: "bool", }, // new plan A324
  recordFilesOn: { mode: "edit", label: "Orders and Customers: Files (Including Files That Came with Texts)", group: "Orders", type: "bool", }, // new plan A318
  orderThreadOn: { mode: "edit", label: "Orders: Team Notes Thread on Each Order", group: "Orders", type: "bool", }, // new plan A317
  unitConflictsOn: { mode: "edit", label: "Equipment Units: Conflicts List (Bookings Short of a Unit)", group: "Delivery", type: "bool" }, // new plan CR-A-253
  quoteSendOn: { mode: "edit", label: "Calculator Quote: Send Quotes to Customers by Email", group: "Bookings", type: "bool" }, // decided item A19
  quoteSubjectDraft: { mode: "edit", label: "Quote email subject (draft words)", group: "Customer words", type: "text", rule: (v) => (v.length <= 150 && !/[<>]/.test(v) ? null : "Up to 150 characters, without < or >.") }, // decided item A19
  quoteWordsDraft: { mode: "edit", label: "Quote email words above the items (draft words)", group: "Customer words", type: "text", rule: (v) => (v.length <= 1000 && !/[<>]/.test(v) ? null : "Up to 1000 characters, without < or >.") }, // decided item A19
  quoteWordsApproved: { mode: "edit", label: "Quote email: subject and words approved (only then can it be sent)", group: "Customer words", type: "bool" }, // decided item A19
  calendarMonthView: { mode: "edit", label: "New Booking Calendar: Whole Months", group: "Bookings", type: "bool" }, // decided item A17
  ownerPastDayBooking: { mode: "edit", label: "New Booking: the Owner Can Book a Past Day (Logged)", group: "Bookings", type: "bool" }, // decided item A17
  dashboardPerUser: { mode: "edit", label: "Dashboard: Each Person Keeps Their Own Cards Shown", group: "System", type: "bool" }, // decided item A13
  dashboardCardsByUser: page("/admin/", "Orders", { label: "Dashboard: each person's own cards shown", type: "text" }), // decided item A13
  menuOrder: { mode: "edit", label: "Side Menu Order (one group per line, e.g. Staff or Orders & Bookings: Calendar, Orders; empty = as decided)", group: "System", type: "text", rule: checkMenuText }, // decided item A12
  menuHideSecretary: { mode: "edit", label: "Side Menu Entries Hidden for the Secretary (names, comma separated; empty = none)", group: "System", type: "text", rule: checkMenuText }, // decided item A12
  menuHideDelivery: { mode: "edit", label: "Side Menu Entries Hidden for Delivery Staff (names, comma separated; empty = none)", group: "System", type: "text", rule: checkMenuText }, // decided item A12
  explicitSave: { mode: "edit", label: "Save Button Instead of Saving at Once", group: "System", type: "bool" }, // decided item A5
  switchStyle: { mode: "edit", label: "Switch Style in Admin", group: "System", type: "choice", choices: ["pill", "toggle"] }, // decided item A4
  infoTextMode: { mode: "edit", label: "info@ Email Texts: Each Email, a Digest, or Once a Day", group: "Texts and emails", type: "choice", choices: ["each", "digest", "daily"] }, // decided item A25
  orderWatchNumbers: { mode: "edit", label: "Watch List: Alert Me on Any Order From These Numbers (one per line)", group: "Texts and emails", type: "text", rule: (v) => (v.length <= 2000 && !/[<>]/.test(v) ? null : "One phone number per line.") }, // decided item A34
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
  depositBalanceWordsDraft: page("/admin/owner-settings/deposit", "Payments", { label: "Balance words for customers (draft)" }),
  depositBalanceWords: page("/admin/owner-settings/deposit", "Payments", { label: "Balance words for customers (approved)" }),
  receiptRefWordsDraft: page("/admin/owner-settings/receipt-line", "Payments", { label: "Receipt transaction number and balance line (draft)" }),
  receiptRefWords: page("/admin/owner-settings/receipt-line", "Payments", { label: "Receipt transaction number and balance line (approved)" }),
  orderPrefixWordsDraft: page("/admin/owner-settings/order-number", "Bookings", { label: "How customers see the order number (draft)" }),
  orderPrefixWords: page("/admin/owner-settings/order-number", "Bookings", { label: "How customers see the order number (approved)" }),
  customBookReports: page("/admin/bookkeeping?tab=reports", "Bookkeeping", { label: "Bookkeeping reports made by the Owner: columns and their order" }),
  booksAgingDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: aging days (where each days-late group ends)" }),
  booksCountyTowns: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: towns added to the sales tax county list" }),
  booksPnlPercent: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: P&L percent of income" }),
  booksReceiptCamera: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: receipt camera" }),
  booksItemCostCategories: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: item costs by category" }),
  booksByItemOrder: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: by item order" }),
  booksRptVendors: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: vendor list download" }),
  booksYearEndPdf: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: year-end PDF" }),
  booksCashByStaff: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: cash by staff" }),
  booksGiftSoldFrom: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: where gift cards sold are counted from" }),
  booksDepositLateDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days before an unmatched bank deposit is listed" }),
  booksDocNamedTerms: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: named payment terms on invoices" }),
  booksQuoteValidDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days a quote is good for" }),
  booksExpectedWindow: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: money expected window" }),
  booksTimeClockSelf: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: staff clock themselves" }),
  booksContractRemindDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days before a vendor contract ends to show it" }),
  booksCostScenarios: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: cost packet order counts" }),
  booksOrderListDue: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: amount due on the order list" }),
  booksRptFulfillment: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: fulfillment download" }),
  booksIncomeByCategory: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: income account by category" }),
  booksPoExport: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: purchase orders in accounting downloads" }),
  booksTaxOverrideFlag: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: flag tax overrides" }),
  booksTimeClock: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: time clock" }),
  booksStaffItemCost: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: staff cost per item" }),
  booksCommissions: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: commissions" }),
  booksContractorSplit: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: contractor split by item" }),
  booksPdfAttach: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: attach the document as a PDF" }),
  booksRptInventory: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: inventory download" }),
  booksDocItemPhotos: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: item photos on documents" }),
  booksDocPriceQty: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: document prices and quantities" }),
  booksDocDescriptions: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: document line details" }),
  booksDocEventInfo: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: guest count and event type on documents" }),
  booksDocSender: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: who made the document" }),
  booksDocCustomFields: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: document custom fields" }),
  booksDocLanguage: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: document language" }),
  booksDocWordsApproved: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: document words approved by Abraham" }),
  booksUsageAlerts: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: usage alerts for paid services" }),
  booksUsageAlertLevels: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: usage alert levels" }),
  booksCostPackets: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: cost approval packets" }),
  booksGiftCards: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: gift cards and sales tax" }),
  booksTipSplit: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: tip split" }),
  booksVendorContracts: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: vendor contracts" }),
  booksVendorEmails: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: vendor email templates" }),
  booksLocations: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: business locations" }),
  booksBankFeed: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank feed" }),
  booksAccountingSync: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: accounting sync preview" }),
  booksRptPay: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: pay by person report" }),
  booksRetentionRemove: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: remove old Books files after review" }),
  booksTaxIds: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: keep tax ID numbers here" }),
  booksTelecomTwilio: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: phone and text costs from Twilio" }),
  booksSupplierCredits: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: supplier credits taken off their bill" }),
  booksUnitValuesWho: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: who enters equipment values" }),
  booksAlertsEmail: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: email the Owner's Books alerts" }),
  booksQbDiscountLines: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: discounts as their own line in the QuickBooks files" }),
  booksDailyReconInvoices: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: invoices in the daily reconciliation" }),
  booksSettingsWho: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: who may change the Sola rate and reminders" }),
  booksDuplicateDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days apart for a possible duplicate bill or invoice" }),
  booksDuplicatePayDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days apart for a possible duplicate payment" }),
  booksUnusualExpense: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: when an expense is unusual" }),
  booksFreeToSpendDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days of bills taken off Free to Spend" }),
  booksYearCloseExtra: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: extra year-end close steps" }),
  booksRenewRemindDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days before a policy or permit ends to remind" }),
  booksAlertsDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days back the Owner's alerts look" }),
  booksChargebackRemindDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days before a chargeback deadline to remind" }),
  booksExemptRemindDays: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: days ahead to check exempt certificates" }),
  booksChargebackEvidence: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: chargeback proof checklist" }),
  booksEquipmentConditions: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: equipment condition choices" }),
  booksProfitBy: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: profit by customer, channel, staff, offer, season or category" }),
  booksReportEmails: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: scheduled report emails" }),
  booksReceiptText: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: paste receipt text suggestion" }),
  booksMilestones: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: payment milestones on an invoice" }),
  booksGoals: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: monthly goals" }),
  booksAlertsOver: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: alert amount" }),
  booksMonthEndPackage: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: month-end package" }),
  booksVehicleCategories: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: vehicle expense categories" }),
  booksSeasonReport: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: income by season" }),
  booksPayback: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: item payback" }),
  booksEquipmentDetails: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: equipment details" }),
  booksImportUndo: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: undo a statement upload" }),
  booksWorkerRecords: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: worker records" }),
  booksReview1099: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: 1099 review" }),
  booksBillLines: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bill lines" }),
  booksAccountPanel: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: customer account panel" }),
  booksChargebackCases: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: chargeback cases" }),
  booksStatementStyles: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: statement styles" }),
  booksExemptReview: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: exempt certificate check" }),
  booksInvoiceTracking: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: invoice tracking" }),
  booksQuoteExpiry: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: quotes expire" }),
  booksCustomerGroups: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: customer groups" }),
  booksRetentionYears: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: keep books files for" }),
  booksHealthCheck: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: books check" }),
  booksUseTaxCategories: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: use tax categories" }),
  booksUseTaxRate: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: use tax rate" }),
  booksTaxFilingDetails: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: sales tax filing details" }),
  booksSupplies: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: supplies stock" }),
  booksCashCount: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: end-of-day cash count" }),
  booksDisasterExport: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: full books export" }),
  booksPlanning: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: budget and cash forecast" }),
  booksBudget: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: monthly budget" }),
  booksCashCushion: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: cash cushion" }),
  booksTaxChecklist: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: sales tax pre-filing checklist" }),
  booksRecords: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: books records" }),
  booksDuplicateBills: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: duplicate bill check" }),
  booksBillApprovalOver: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bills needing the Owner's OK" }),
  booksBankLineTools: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank line tools" }),
  booksBankFileDetails: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank file details" }),
  booksSetupHelper: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: books setup helper" }),
  booksProtectAccounts: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: protect accounts in use" }),
  booksLegalName: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: business legal name" }),
  booksDba: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: doing business as" }),
  booksBusinessAddress: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: business address for reports" }),
  booksEntryStatus: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: entry status column" }),
  booksConfirmAgain: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: confirm again before reopening" }),
  booksCloseChecklist: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: month close checklist" }),
  booksRestoreTest: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: backup restore test reminder" }),
  booksRestoreTestedOn: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: last backup restore test day" }),
  booksBackupPlan: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: backup plan (RPO and RTO)" }),
  booksRptRouteCost: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: delivery day costs report" }),
  booksRptKpi: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: business kpis by month" }),
  booksRptTelecom: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: phone and text costs report" }),
  booksRptJobCost: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: profit per event report" }),
  booksRptOverdue: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: overdue balances report" }),
  booksRptFeesTips: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: delivery fees and tips report" }),
  booksRptYearCompare: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: year against year report" }),
  booksRptCustomers: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: customers report" }),
  booksRptTowns: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: top towns report" }),
  booksRptStaff: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: sales by staff report" }),
  booksRptItems: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: items rented report" }),
  booksRptExpected: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: money expected report" }),
  booksRptOverpaid: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: overpaid bookings report" }),
  booksBusinessReports: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: repeat customers, quote conversion and item utilization reports" }),
  booksUnitValues: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: equipment value and repairs report" }),
  booksDocCategories: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: document expense categories" }),
  booksBookkeeperRole: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: ready-made Bookkeeper role" }),
  booksMoneyDashboard: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: money dashboard" }),
  booksMoneyExceptions: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: money exceptions and daily reconciliation" }),
  booksDepositRecognition: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: deposits for future events" }),
  booksMoneyGuard: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: money guard" }),
  booksMatchSuggestions: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: match suggestions" }),
  booksReconciliation: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: statement reconciliation" }),
  booksBankFileTypes: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank file types" }),
  booksPaidServices: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: paid services register" }),
  booksRefundApproval: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: who approves refunds" }),
  booksInvoiceFooter: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Invoices: footer" }),
  booksInvoiceTermsLine: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Invoices: terms line" }),
  booksInvoiceStreet: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Invoices: street address line" }),
  booksSimpleMode: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: view" }),
  booksDepositCategory: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: deposits in the books" }),
  booksMissingOrders: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: orders missing from the books" }),
  booksOverpaymentCustom: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: the accountant's name for overpayments" }),
  booksOverpaymentName: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: name for money paid above the total" }),
  booksChartLock: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: chart and opening cash after the accountant approves" }),
  booksNotSalesCategories: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: categories that are bank interest or owner money" }),
  booksInterestOwnerMoney: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank interest and owner money in the sales tax report" }),
  booksExtraKinds: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: the Owner's own entry types" }),
  booksEntryKinds: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: entry types" }),
  booksTaxPeriodEdit: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: sales tax filing period can be changed" }),
  booksPhoneCardCustom: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: my own name for card payments by phone" }),
  booksPhoneCardWord: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: name for card payments by phone" }),
  booksReceiptOver: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: ask for a receipt over" }),
  booksTrackDeposits: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: track cash and checks until deposited" }),
  booksOverpaidExtra: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: money paid above the total" }),
  booksBankBalance: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: bank balance from your statement" }),
  booksInvoicePrefixes: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: invoice number prefixes" }),
  booksInvoiceYear: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: year in the invoice number" }),
  booksLateFee: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: late fee on overdue invoices" }),
  taxRoundPerBooking: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Round sales tax once per booking (all days together)" }),
  booksTaxBasis: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: count sales tax by date paid or rental date" }),
  booksCorrectionDate: page("/admin/bookkeeping?tab=settings", "Bookkeeping", { label: "Bookkeeping: corrections may use the original date" }),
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
  closedGreetingSaysDate: { mode: "edit", label: "Closed greeting says the date too (draft words)", group: "Phone: errors", type: "bool" }, // deep check Dec 2 item 10
  reopenNameAfterYomTov: { mode: "edit", label: "Closed greeting: the evening a weekday Yom Tov ends is called", group: "Phone: errors", type: "choice", choices: ["weekday", "mutzeYomTov"] },
  closedGreetingFallback: { mode: "edit", label: "Shabbos or Yom Tov while the closed greeting waits for approval", group: "Phone: errors", type: "choice", choices: ["menu", "voicemail"] }, // deep check Dec 2 item 9
  callEventsKeepDays: { mode: "edit", label: "Call Journey: Days to Keep Each Step (0 = Keep Forever)", group: "System", type: "int", min: 0, max: 3650 }, // deep check Dec 2 item 30
  deliveryOnlyTotal: { mode: "edit", label: "Phone: Say Only the Delivery Total", group: "Phone: menus", type: "bool" }, // Abraham, Dec 3, 2026, 11:10 PM
  itemTakenMenuV2: { mode: "edit", label: "Item Taken Menu v2", group: "Phone: menus", type: "bool" }, // Abraham, Dec 3, 2026
  thuSunWeekendWords: { mode: "edit", label: "Thursday to Sunday: Weekend Special Words", group: "Phone: menus", type: "bool" }, // P21
  key5OrderInfo: { mode: "edit", label: "Key 5 Order Info", group: "Phone: menus", type: "bool" }, // P23
  mainKey8Action: { mode: "edit", label: "Main Menu Key 8", group: "Phone: menus", type: "choice", choices: ["catalog", "schools", "submenu", "operator"] }, // PH-01
  cartKey4Mode: { mode: "edit", label: "Cart Key 4 (Clear the Cart)", group: "Phone: menus", type: "choice", choices: ["confirm_existing", "now", "confirm", "confirm_timed", "remove_list"] }, // PH-02; P8 confirm_existing
  cartClearConfirmSeconds: { mode: "edit", label: "Cart Key 4: Seconds to Wait Before Keeping the Cart", group: "Phone: menus", type: "int", min: 1, max: 15 }, // PH-02
  smsConsentWrongKeys: { mode: "edit", label: "Order Texts Question: Wrong Keys Allowed (0 = No Limit)", group: "Phone: menus", type: "int", min: 0, max: 10 }, // PH-03
  smsConsentWrongThen: { mode: "edit", label: "Order Texts Question: After Too Many Wrong Keys", group: "Phone: menus", type: "choice", choices: ["no_texts", "operator", "no_choice_once"] }, // PH-03
  resumeTakenMeanwhile: { mode: "edit", label: "Welcome Back: Old Items Taken Meanwhile", group: "Phone: menus", type: "choice", choices: ["skip", "name", "one_line", "offer"] }, // PH-04
  laserOfferMode: { mode: "edit", label: "Laser Sets With No Gun Count in the Name: Add-On Offer", group: "Phone: offers", type: "choice", choices: ["name", "item_type", "per_item", "warn"] }, // PH-05
  laserPackSizeOn: { mode: "edit", label: "Laser Tag: Key 9 Offer by Pack Size", group: "Phone: offers", type: "bool" }, // P10
  laserPackSizes: { mode: "edit", label: "Laser Pack Size per Item (Item Number and Pack Size)", group: "Phone: offers", type: "json", rule: (v) => checkLaserPackSizes(v) }, // P10
  oceanTakenLineOn: { mode: "edit", label: "Ocean Balls Taken a Moment Ago: Say the Closest Packs Line", group: "Phone: offers", type: "bool" }, // P13
  oceanAlonePriceOn: { mode: "edit", label: "Ocean Balls: Price When Booked Alone", group: "Bookings", type: "bool" }, // Dec 3, 9:25 PM
  oceanAlonePrices: { mode: "edit", label: "Ocean Balls: Price When Booked Alone (Balls and Dollars, One per Line)", group: "Bookings", type: "text", rule: (v) => checkOceanAlonePrices(v) }, // Dec 3, 9:25 PM
  mazeOnlyNoPacks: { mode: "edit", label: "Maze Alone: No Extra Laser Packs", group: "Bookings", type: "bool" }, // Dec 3, 9:25 PM
  deliveryOceanAloneAsBalloon: { mode: "edit", label: "Ocean Balls Only: Delivery Like a Jumping Balloon", group: "Delivery", type: "bool" }, // P14
  key7DeliveryFromPieces: { mode: "edit", label: "Key 7 Delivery Charges: Current Admin Prices From Recorded Pieces", group: "Phone: ringing", type: "bool" }, // P15
  laserOfferPerItem: { mode: "edit", label: "Laser Add-On Offer per Item (Item Number and key9, another or none)", group: "Phone: offers", type: "json", rule: (v) => checkLaserOfferPerItem(v) }, // PH-05
  payEmailFailed: { mode: "edit", label: "Payment Link Email Failed: What the Caller Gets", group: "Phone: after payment", type: "choice", choices: ["pay_now", "today", "silent", "text", "operator", "retry"] }, // PH-06 / PH-07; P11 pay_now
  termsLinkFlowV2: { mode: "edit", label: "Terms Step Press 1: Text the Link, or Email It to a Number That Replied STOP", group: "Phone: checkout", type: "bool" },
  termsLineEmailOrText: { mode: "edit", label: "Terms Line Says \"by Email or Text Message\" (on once the final Terms are in)", group: "Phone: checkout", type: "bool" },
  stoppedLinkByEmail: { mode: "edit", label: "Number That Replied STOP: Send the Link to the Email on File", group: "Phone: checkout", type: "bool" },
  retiredSlots: { mode: "edit", label: "Lines Retired by the Owner", group: "Phone: voice", type: "text", rule: (v) => checkRetiredSlots(v) }, // PH-09
  ringLine2Visible: { mode: "edit", label: "Key 2 Instructions Not Ready: Ring the Instructions Line", group: "Phone: ringing", type: "bool" }, // PH-09
  phoneStarHouseMode: { mode: "edit", label: "Star on the House Number Screen", group: "Phone: address", type: "choice", choices: ["default", "pound", "star", "star_clears"] }, // PH-10
  phoneStarUnitMode: { mode: "edit", label: "Star on the Unit Screen", group: "Phone: address", type: "choice", choices: ["default", "pound", "star", "star_clears"] }, // PH-10
  extraBalloonsMode: { mode: "edit", label: "Extra Balloons on the Phone (Past the 12 Recorded)", group: "Phone: booking", type: "choice", choices: ["list", "off", "describe", "free_list"] }, // PH-11
  phoneCatsMoreKey: { mode: "edit", label: "More Categories Key on the Categories Menu", group: "Phone: booking", type: "choice", choices: ["9", "8"] }, // PH-12
  phoneAddAnotherCats: { mode: "edit", label: "Categories That Offer Add Another After Each Item (Category Numbers)", group: "Phone: booking", type: "text", rule: (v) => (v.split(/[\s,]+/).filter(Boolean).every((x) => /^\d+$/.test(x)) ? null : "Type category numbers separated by commas, or leave it empty.") }, // PH-12
  newExtReach: { mode: "edit", label: "How Callers Reach New Extensions", group: "Phone: ringing", type: "choice", choices: ["operator", "menu_key", "typed"] }, // P33
  resumeTakenEach: { mode: "edit", label: "Welcome Back: Item Taken Screen for Each Taken Item", group: "Phone: menus", type: "bool" }, // P12
  cartHoldP30: { mode: "edit", label: "Phone Cart Hold: Renewed Only by Keys, Warnings Before Release", group: "Phone: menus", type: "bool" }, // P30
  payNowNoCardGo: { mode: "edit", label: "Payment Link Email Failed, No Card Payment by Phone: What the Caller Gets", group: "Phone: after payment", type: "choice", choices: ["today", "operator", "text"] }, // Dec 4 question
  streetMoreLettersLine: { mode: "edit", label: "Street Keypad Search: Line When More Than Nine Streets Match", group: "Phone: address", type: "bool" }, // Dec 4 question
  termsLinkFailGo: { mode: "edit", label: "Terms Link Could Not Be Sent: Where the Caller Goes", group: "Phone: checkout", type: "choice", choices: ["menu", "terms"] }, // Dec 4 question
  key7NoBoatLine: { mode: "edit", label: "Key 7: Delivery Line Without the Extra Boat Charge", group: "Phone: menus", type: "bool" }, // Dec 4 question
  key7OceanLineP14: { mode: "edit", label: "Key 7: Delivery Line With Ocean Balls Alone (P14)", group: "Phone: menus", type: "bool" }, // Dec 4 question
  oceanPriceChangeLine: { mode: "edit", label: "Ocean Balls: Say the New Price When the Balloon Is Removed", group: "Phone: menus", type: "bool" }, // Dec 4 question
  catsKey0Cart: { mode: "edit", label: "Categories Key 0: Always Open the Cart", group: "Phone: menus", type: "bool" }, // P32
  extReachedBy: { mode: "edit", label: "Added Extensions: Reached By", group: "Phone: ringing", type: "choice", choices: ["none", "key", "operator", "submenu"] }, // PH-15
  extMainKey: { mode: "edit", label: "Added Extensions: Main Menu Key", group: "Phone: ringing", type: "text", rule: (v) => checkExtMainKey(v) }, // PH-15
  checkoutOrderMode: { mode: "edit", label: "Checkout Steps: Which May Change Order", group: "Phone: checkout", type: "choice", choices: ["fixed", "movable", "full"] }, // PH-16
  checkoutStepOrder: { mode: "edit", label: "Checkout Steps: Order After the Address", group: "Phone: checkout", type: "text", rule: (v) => checkCheckoutStepOrder(v) }, // PH-16
  phoneOfferTakenPerCategory: { mode: "edit", label: "Item Taken: Order per Category", group: "Phone: offers", type: "json", rule: (v) => checkTakenPerCategory(v) }, // PH-17
  phoneOfferTakenDaysOnlySingle: { mode: "edit", label: "Item Taken: Nearest Days Only for Items With No Other Size", group: "Phone: offers", type: "bool" }, // PH-17
  phoneThuSunOn: { mode: "edit", label: "Thursday to Sunday on the Phone", group: "Phone: offers", type: "bool" }, // PH-18
  unpaidExitGoodbye: { mode: "edit", label: "Payment Ends Without Paying: The Goodbye", group: "Phone: after payment", type: "choice", choices: ["thanks_bye", "silent", "disconnect", "offer_link"] }, // PH-19
  catalogGotKeys: { mode: "edit", label: "Catalog Email Read-Back: Keys", group: "Phone: menus", type: "choice", choices: ["today", "confirm_ending", "custom"] }, // PH-20
  wentWrongMode: { mode: "edit", label: "Something Went Wrong: Words and Where the Call Goes", group: "Phone: errors", type: "choice", choices: ["today", "menu", "plain"] }, // PH-21
  vmAfterHoursLine: { mode: "edit", label: "Voicemail After Hours: Which Greeting", group: "Phone: voicemail", type: "choice", choices: ["today", "after_hours", "closed"] }, // PH-21
  zeroDeliveryWords: { mode: "edit", label: "Address Saved With No Delivery Charge: Words", group: "Phone: checkout", type: "choice", choices: ["today", "free", "skip"] }, // PH-22
  oceanTakenThen: { mode: "edit", label: "Ocean Balls Taken a Moment Ago: Then", group: "Phone: offers", type: "choice", choices: ["next", "offer"] }, // PH-24
  staffHoldMusicLines: { mode: "edit", label: "Hold Music: Which Lines Use It", group: "Phone: ringing", type: "text", rule: (v) => checkRingLines(v) }, // PH-25
  staffWhisperCaller: { mode: "edit", label: "Staff Hear Who Is Calling", group: "Phone: ringing", type: "choice", choices: ["off", "number", "name_number"] }, // PH-25
  cutoffRules: { mode: "edit", label: "Shabbos Cut-Off: One Rule or Two", group: "Phone: timing", type: "choice", choices: ["one", "both"] }, // PH-27
  streetSearchP20: { mode: "edit", label: "Street Keypad Search: Approved Lines (P20)", group: "Phone: address", type: "bool" }, // P20
  hallSearchWays: { mode: "edit", label: "Hall Search: Ways Offered After Key 4 (P28)", group: "Phone: address", type: "text", rule: (v) => (v.split(/[\s,]+/).filter(Boolean).every((x) => ["name", "letters", "list", "phone"].includes(x.toLowerCase())) ? null : "Use any of: name, letters, list, phone (comma separated), or leave empty for today.") }, // P28
  hallLetterMethod: { mode: "edit", label: "Hall Search: How Letters Are Typed (P28)", group: "Phone: address", type: "choice", choices: ["one_press", "multi_tap"] }, // P28
  callerIdCheck: { mode: "edit", label: "Caller Check Before an Existing Order (P36)", group: "Phone: main menu", type: "choice", choices: ["none", "house"] }, // P36
  lookupHallKey: { mode: "edit", label: "Address Lookup: Key 4 for a Hall", group: "Phone: address", type: "choice", choices: ["off", "speech", "list", "letters", "cs"] }, // PH-28
  hallsListOn: { mode: "edit", label: "Directory: Show the Halls as Their Own List", group: "Customers", type: "bool" }, // decided item A21
  lookupHallIds: { mode: "edit", label: "Address Lookup: Which Directory Entries Are Halls (Entry Numbers)", group: "Phone: address", type: "text", rule: (v) => (v.split(/[\s,]+/).filter(Boolean).every((x) => /^\d+$/.test(x)) ? null : "Type Directory entry numbers separated by commas, or leave it empty.") }, // PH-28
  dirSameAddress: { mode: "edit", label: "Directory: Two Households at the Same Address and Unit", group: "Phone: address", type: "choice", choices: ["none", "ask", "newest"] }, // PH-29
  dirUnitAsk: { mode: "edit", label: "Directory: When to Ask for a Unit", group: "Phone: address", type: "choice", choices: ["today", "never", "multi"] }, // PH-29
  errorAfterPaid: { mode: "edit", label: "Technical Error After a Payment Went Through", group: "Phone: errors", type: "choice", choices: ["today", "approved", "own_words"] }, // PH-30
  spokenDateYear: { mode: "edit", label: "Spoken Dates: Say the Year", group: "Phone: dates", type: "choice", choices: ["never", "next_year"] }, // P14
  threeDigitDate: { mode: "edit", label: "Typed Dates: Three Digits", group: "Phone: dates", type: "choice", choices: ["mdd", "reject"] }, // P17
  someoneHomeLineOn: { mode: "edit", label: "Someone Home Line After a Paid Delivery Call", group: "Phone: after payment", type: "bool" }, // P62
  receiptKnownEmail: { mode: "edit", label: "Receipt by Email: Customer With an Email on File", group: "Phone: after payment", type: "choice", choices: ["ask", "send"] }, // P80
  lookupSayName: { mode: "edit", label: "Address Lookup: Say the Name Found", group: "Phone: address", type: "bool" }, // P64
  phoneSetupOfferOn: { mode: "edit", label: "Setup Offer on the Phone (Box 34, Key 2)", group: "Phone: checkout", type: "bool" }, // P67
  phoneSetupCats: { mode: "edit", label: "Setup Offer on the Phone: Only for These Categories (Category Numbers)", group: "Phone: checkout", type: "text", rule: (v) => (v.split(/[\s,]+/).filter(Boolean).every((x) => /^\d+$/.test(x)) ? null : "Type category numbers separated by commas, or leave it empty.") }, // P67
  smsConsentAsk: { mode: "edit", label: "Order Texts Question (Box 49): Who Is Asked", group: "Phone: checkout", type: "choice", choices: ["not_opted", "always", "never"] }, // P70
  twilioFallbackCheck: { mode: "edit", label: "Twilio Fallback Check on System Status", group: "System", type: "bool" }, // deep check Dec 2 item 26
  ttsHealthCheck: { mode: "edit", label: "Google Voice Check", group: "System", type: "bool" }, // deep check Dec 2 item 27
  ttsHealthLast: lock("Filled in by the Google voice check.", "System", { label: "Last Google Voice Check" }), // item 27
  ttsFallbackVoice: { mode: "edit", label: "Voice for Names When Google Is Down", group: "Phone: voice", type: "choice", choices: ["none", "Polly.Matthew", "Polly.Joanna", "Google.en-US-Standard-D"] }, // item 27
  slowStepAlertSeconds: { mode: "edit", label: "Keep Phone Steps Slower Than (Seconds, 0 = Off)", group: "System", type: "int", min: 0, max: 15 }, // deep check Dec 2 item 28
  ivrErrorLog: { mode: "edit", label: "Keep Phone Steps That Ended in an Error", group: "System", type: "bool" }, // item 28
  ivrLogKeepDays: { mode: "edit", label: "Days to Keep Slow or Failed Phone Steps", group: "System", type: "int", min: 1, max: 365 }, // item 28
  ivrProblemLog: lock("Filled in by the phone line; shown on System status.", "System", { label: "Slow or Failed Phone Steps", page: "/admin/status" }), // item 28
  stopInSentence: { mode: "edit", label: "STOP Inside a Sentence", group: "Texts and promotions", type: "choice", choices: ["promo", "all"] }, // deep check Dec 2 item 29
  ownerPhoneFallback: { mode: "edit", label: "Owner's Phone for Payment Tests (When Not Set in Vercel)", group: "Payments", type: "text", rule: usPhoneRule }, // deep check Dec 2 item 24
  nameVoice: { mode: "edit", label: "Google Voice for Names and Live Lines", group: "Phone: voice", type: "choice", choices: ["en-US-Chirp3-HD-Puck", "en-US-Chirp3-HD-Achird"] }, // deep check Dec 2 item 23
  pricesFromCatalogInLines: { mode: "edit", label: "Delivery Prices Follow Admin in Recorded Lines", group: "Phone: voice", type: "bool" }, // deep check Dec 2 item 17
  hoursLineFromSchedule: { mode: "edit", label: "Hours Follow the Hours Page in the Whole Key 7 Recording", group: "Phone: voice", type: "bool" }, // deep check Dec 2 item 18
  textingNumber: { mode: "edit", label: "Texting Number Said in the Opted-Out Line", group: "Phone: voice", type: "text", rule: usPhoneRule }, // deep check Dec 2 item 20
  allowLetsInPrompts: { mode: "edit", label: "Allow \"Let's\" in Phone Lines", group: "Phone: voice", type: "bool" }, // deep check Dec 2 item 22
  addOfferSaysPrice: { mode: "edit", label: "Add Offers Say the Price", group: "Phone: booking", type: "bool" }, // deep check Dec 2 item 15
  phoneCacheSeconds: { mode: "edit", label: "Phone Recordings: Seconds to Keep the Loaded List (0 = Off)", group: "Phone: timing", type: "int", min: 0, max: 300 }, // deep check Dec 2 item 6
  payLegJoinMode: { mode: "edit", label: "Card Payment Line: How the Sola Call Learns the Hold Line Ended", group: "Payments", type: "choice", choices: ["poll", "push"] }, // deep check Dec 2 item 12
  phoneStepDeadlineSeconds: { mode: "edit", label: "Phone step time limit: seconds before a slow step answers on its own (0 = off)", group: "Phone: errors", type: "int", min: 0, max: 14 }, // deep check Dec 2 item 4
  phoneUnknownStepLine: page("/admin/phone/settings", "Phone: errors", { label: "Line on an unknown step", type: "text" }),
  phoneUnknownStepAction: page("/admin/phone/settings", "Phone: errors", { label: "After an unknown step", type: "text" }),
  hotlineVoiceRate: page("/admin/phone/settings", "Phone: voice", { label: "Hotline voice speed", type: "text" }),
  ttsDraftWording: { mode: "edit", label: "Play Draft Wording by TTS", group: "Phone: voice", type: "bool" }, // TTS fallback, Dec 2, 2026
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
  alertNamesFirstFirst: { mode: "edit", label: "Names in Alerts First Name First", group: "Texts and emails", type: "bool" }, // decided item A47
  missedCallAlerts: page("/admin/voicemail", "Texts and emails", { label: "Missed-call alerts", type: "bool" }),
  incomingTextEmail: page("/admin/voicemail", "Texts and emails", { label: "Email copy of incoming texts", type: "bool" }),
  paymentTestNumbers: page("/admin/phone/phonepay", "Payments", { label: "Card payment test numbers", type: "list" }),
  phoneCardProvider: page("/admin/phone/phonepay", "Payments", { label: "Card payment service on the phone", type: "choice", choices: ["sola", "stripe"] }),
  solaListenOn: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper", type: "bool" }),
  solaListenSteps: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper: payment steps it listens on" }),
  solaListenMaxMinutes: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper: longest time it listens (minutes)", type: "int" }),
  solaListenPauseMs: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper: pause after Sola stops talking (ms)", type: "int" }),
  unconfirmedTryAgainEnding: page("/admin/phone/phonepay", "Payments", { label: "Payment not confirmed: also end with try again later and Bye for now", type: "bool" }),
  solaListenKeyGraceHours: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper: hours the old key still works", type: "int" }),
  solaListenKeyDays: page("/admin/phone/phonepay", "Payments", { label: "Sola listening helper: change the key every (days)", type: "int" }),
  solaWordsOn: page("/admin/phone/phonepay", "Payments", { label: "Sola word listener", type: "bool" }),
  solaWordsApproved: page("/admin/phone/phonepay", "Payments", { label: "Sola word listener: approved words" }),
  solaWordsDeclined: page("/admin/phone/phonepay", "Payments", { label: "Sola word listener: declined words" }),
  solaWordsRefPauseMs: page("/admin/phone/phonepay", "Payments", { label: "Sola word listener: pause after the reference number (ms)", type: "int" }),
  solaWordsRefWaitSeconds: page("/admin/phone/phonepay", "Payments", { label: "Sola word listener: seconds to wait for the reference number", type: "int" }),
  solaWordsCheckMinutes: page("/admin/phone/phonepay", "Payments", { label: "Sola word listener: safety check minutes", type: "int" }),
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
// Deep check W-05 (Dec 2, 2026): the business details in Google's structured data
EXACT.siteSchemaDescription = { mode: "edit", label: "Google business details: the description", group: "Website: Google business details", type: "text", wording: true, rule: (v) => checkSchemaDescription(String(v)) };
EXACT.siteSchemaTown = { mode: "edit", label: "Google business details: the town", group: "Website: Google business details", type: "text", rule: (v) => checkSchemaTown(String(v)) };
EXACT.siteSchemaPriceRange = { mode: "edit", label: "Google business details: the price range (empty = left out)", group: "Website: Google business details", type: "text", rule: (v) => checkPriceRange(String(v)) };
EXACT.siteSchemaProfileLinks = { mode: "edit", label: "Google business details: profile links, one per line (empty = none)", group: "Website: Google business details", type: "list", rule: (v) => checkProfileLinks(String(v)) };
EXACT.siteSchemaMapPinOn = { mode: "edit", label: "Google business details: include the map pin", group: "Website: Google business details", type: "bool" };
// Deep check W-01 / WB-33 (Dec 2, 2026): the website promotions box words (no YES reply), Off until approved
EXACT.webConsentMarketingWeb = { mode: "edit", label: "Website promotions box: the new words (no YES reply)", group: "Website: text updates page", type: "text", wording: true, rule: (v) => checkWebPromoConsent(String(v)) };
EXACT.webConsentMarketingWebOn = { mode: "edit", label: "Website promotions box: use the new words", group: "Website: text updates page", type: "bool" };
EXACT.siteTextsPerDayMax = { mode: "edit", label: "Most texts the website may make us send in a day (0 = no limit)", group: "Website: switches", type: "int", min: 0, max: 100000 };
EXACT.siteA11yExtrasOn = { mode: "edit", label: "Keyboard and screen-reader helps (skip link, sample number read as an example)", group: "Website: switches", type: "bool" };
// WB-42 (Dec 2, 2026): how the typed safety words are shown (caps = today); any case is accepted
EXACT.guardPhraseStyle = { mode: "edit", label: "Safety words for sensitive switches: shown in capitals (today) or Title Case", group: "Sign-in", type: "choice", choices: ["caps", "title"] };
// WB-46 (Dec 2, 2026): what the sign-up and catalog forms say when something fails (today = the error page)
EXACT.siteFormDownLine = { mode: "edit", label: "Sign-up and catalog forms: the line when something fails (today, draft, own, errorpage)", group: "Website: switches", type: "choice", choices: ["today", "draft", "own", "errorpage"] };
EXACT.siteFormDownLineOwn = { mode: "edit", label: "Sign-up and catalog forms: your own line when something fails ({phone} = our number)", group: "Website: switches", type: "text", wording: true, rule: (v) => (String(v).length > 200 ? "Keep it to 200 characters or fewer." : /[<>]/.test(String(v)) ? "Plain words only" : null) };
// WB-53 (Dec 2, 2026): Friday in Google's business hours (out = left out, today)
EXACT.siteGoogleFriday = { mode: "edit", label: "Google business hours: Friday (out = today, earliest chatzos of the year, weekly = this week's chatzos)", group: "Website: Google business details", type: "choice", choices: ["out", "earliest", "weekly"] };
// WB-39 (Dec 2, 2026): the line under the Service Area towns (kept = today)
EXACT.siteAreaLineMode = { mode: "edit", label: "Service Area: the line under the towns (kept = today, removed, own)", group: "Website: switches", type: "choice", choices: ["kept", "removed", "own"] };
EXACT.siteAreaLineOwn = { mode: "edit", label: "Service Area: your own line under the towns (used with own)", group: "Website: switches", type: "text", wording: true, rule: (v) => checkAreaLine(String(v)) };
// WB-48 (Dec 2, 2026): the receipt email's last line (due = today's Total due)
EXACT.receiptLastLine = { mode: "edit", label: "Receipt email: the last line (due = Total due, paid = Total paid when paid in full, both)", group: "Texts and emails", type: "choice", choices: ["due", "paid", "both"] };
// WB-43 / WB-44 (Dec 2, 2026): never-indexed pages: the invoice title style and Google descriptions (defaults = today)
EXACT.siteInvoiceTitleStyle = { mode: "edit", label: "Invoice page: the title (dot = today, bar, number)", group: "Website: search listing", type: "choice", choices: ["dot", "bar", "number"] };
EXACT.siteUnsubscribeDescription = { mode: "edit", label: "Unsubscribe page: the description for Google (empty = none)", group: "Website: search listing", type: "text", wording: true, rule: (v) => checkPageDescription(String(v)) };
EXACT.sitePayDescription = { mode: "edit", label: "Pay page: the description for Google (empty = none)", group: "Website: search listing", type: "text", wording: true, rule: (v) => checkPageDescription(String(v)) };
EXACT.siteInvoiceDescription = { mode: "edit", label: "Invoice page: the description for Google (empty = none)", group: "Website: search listing", type: "text", wording: true, rule: (v) => checkPageDescription(String(v)) };
// Deep check W-15 (Dec 2, 2026): Add to Calendar and the receipt PDF on /paid and in the receipt email, Off; words are drafts
EXACT.paidCalendarOn = { mode: "edit", label: "Paid page and receipt email: Add to Calendar file", group: "Payments", type: "bool" };
EXACT.paidReceiptPdfOn = { mode: "edit", label: "Paid page and receipt email: receipt PDF", group: "Payments", type: "bool" };
EXACT.paidCalendarLabel = { mode: "edit", label: "Paid page: the Add to Calendar link's words", group: "Payments", type: "text", wording: true, rule: (v) => (String(v).trim().length < 3 || String(v).length > 40 ? "3 to 40 characters" : null) };
EXACT.paidReceiptPdfLabel = { mode: "edit", label: "Paid page: the receipt PDF link's words", group: "Payments", type: "text", wording: true, rule: (v) => (String(v).trim().length < 3 || String(v).length > 40 ? "3 to 40 characters" : null) };
// Deep check W-10 (Dec 2, 2026): reviews Abraham pastes in, Off; the title is a draft
EXACT.siteReviewsOn = { mode: "edit", label: "Reviews: show the What Customers Say section", group: "Website: reviews", type: "bool" };
EXACT.siteReviews = { mode: "edit", label: "Reviews: one per line (Name | stars | review | date | source | on or off)", group: "Website: reviews", type: "list", wording: true, rule: (v) => checkReviews(String(v)) };
EXACT.siteReviewsTitle = { mode: "edit", label: "Reviews: the section's title", group: "Website: reviews", type: "text", wording: true, rule: (v) => (String(v).trim().length < 3 || String(v).length > 60 ? "3 to 60 characters" : /[<>]/.test(String(v)) ? "Plain words only" : null) };
// Deep check W-09 (Dec 2, 2026): website visit numbers (cookie-free daily totals), Off
EXACT.siteCatalogToolsOn = { mode: "edit", label: "Category pages: search, sort, list or grid view, badges and featured items (Off = the plain list, today)", group: "Website: pages", type: "bool" };
EXACT.siteCatalogToolsWords = { mode: "edit", label: "Category page tools: your words (search, searchButton, sort, sortOrder, sortName, sortPrice, view, grid, list, none, featured), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkToolWords(String(v)) };
EXACT.siteItemBadges = { mode: "edit", label: "Category pages: badges and featured items, one per line: item name | badge words | featured (both optional)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkBadges(String(v)) };
EXACT.siteUtmOn = { mode: "edit", label: "Website Inquiries: keep the campaign codes (utm_source, utm_medium, utm_campaign) of the page a form was sent from", group: "Website: inquiry forms", type: "bool" };
EXACT.siteFunnelOn = { mode: "edit", label: "Website Inquiries: show the website funnel (visits, inquiries, orders, sources; last 30 days)", group: "Website: inquiry forms", type: "bool" };
EXACT.siteLeadScoreOn = { mode: "edit", label: "Website Inquiries: show a lead score (Hot, Warm, Cool) on each inquiry", group: "Website: inquiry forms", type: "bool" };
EXACT.siteSloganCapsOn = { mode: "edit", label: "Slogan: show it in capitals (the documents' version; Off = Title Case, today)", group: "Website: look", type: "bool" };
EXACT.siteVisitsOn = { mode: "edit", label: "Count website visits (daily totals, no cookies)", group: "Website: switches", type: "bool" };
EXACT.siteVisitsPerIpHour = { mode: "edit", label: "Visit counter: most counts from one internet address in an hour", group: "Website: switches", type: "int", min: 1, max: 1000 };
// Deep check W-08 (Dec 2, 2026): item pages and town pages, Off; their titles and descriptions are drafts
EXACT.siteItemPagesOn = { mode: "edit", label: "Item pages: a page for each catalog item (/rentals/name)", group: "Website: pages", type: "bool" };
EXACT.siteTownPagesOn = { mode: "edit", label: "Town pages: a page for each served town (/areas/name)", group: "Website: pages", type: "bool" };
EXACT.siteItemPageSizeOn = { mode: "edit", label: "Item pages: show the item's size", group: "Website: pages", type: "bool" };
EXACT.siteItemPageTitle = { mode: "edit", label: "Item pages: the title ({item} = the item)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkLandingTemplate(String(v), "{item}", 60) };
EXACT.siteItemPageDescription = { mode: "edit", label: "Item pages: the description for Google ({item} = the item)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkLandingTemplate(String(v), "{item}", 170) };
EXACT.siteTownPageTitle = { mode: "edit", label: "Town pages: the title ({town} = the town)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkLandingTemplate(String(v), "{town}", 60) };
EXACT.siteTownPageDescription = { mode: "edit", label: "Town pages: the description for Google ({town} = the town)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkLandingTemplate(String(v), "{town}", 170) };
// Deep check W-06 (Dec 2, 2026): the Items block on the Owner's pages shows prices only when this is on (Off = no prices)
EXACT.sitePageItemPricesOn = { mode: "edit", label: "Your pages: show prices in the Items block", group: "Website: pages", type: "bool" };
// Deep check W-13 (Dec 2, 2026): the HELP reply's phone and email from Website > Business details (Off = today)
EXACT.helpReplyUsesSiteContact = { mode: "edit", label: "Text rules: the HELP reply uses the website's phone and email", group: "Texts and emails", type: "bool" };
// Deep check W-04 (Dec 2, 2026): invoice links can stop working after a number of days (0 = never, today)
EXACT.invoiceLinkDays = { mode: "edit", label: "Invoice links stop working after (days, 0 = never)", group: "Payments", type: "int", min: 0, max: 3650 };
EXACT.invoiceLinkExpiredOn = { mode: "edit", label: "Invoice links: show the expired-link words (instead of the not-found page)", group: "Payments", type: "bool" };
EXACT.invoiceLinkExpiredText = { mode: "edit", label: "Invoice links: the expired-link words", group: "Payments", type: "text", wording: true, rule: (v) => (String(v).trim().length < 5 ? "Write the words" : null) };
// Deep check W-03 (Dec 2, 2026; Abraham's decision Nov 30, 4:09 PM ET): order emails held over Shabbos and Yom Tov (On)
EXACT.emailHoldRestOn = { mode: "edit", label: "Hold order emails over Shabbos and Yom Tov", group: "Texts and emails", type: "bool" };
EXACT.emailHoldRestKinds = { mode: "edit", label: "Hold order emails: which emails (one per line)", group: "Texts and emails", type: "list", rule: (v) => checkHoldKinds(v) };
// Deep check W-02 (Dec 2, 2026): a texting app's link preview no longer counts as opening the payment link (Off = today)
EXACT.payLinkRealOpenOnly = { mode: "edit", label: "Payment link: count it as opened only when the customer really opens it", group: "Payments", type: "bool" };
EXACT.payLinkPreviewBots = { mode: "edit", label: "Payment link: link-preview robots to ignore (one per line)", group: "Payments", type: "list", rule: (v) => (String(v).split(/[\n,]/).some((x) => x.trim().length === 1) ? "Each name needs at least two letters" : null) };
EXACT.siteBookPathTarget = { mode: "edit", label: "Booking addresses (/book, /booking, /reserve, /order): where they go", group: "Website: switches", type: "choice", choices: ["unavailable", "home", "contact", "rentals"] };
EXACT.siteLogoSkyHeader = { mode: "edit", label: "Logo on light blue: in the website header", group: "Website: switches", type: "bool" };
EXACT.siteLogoSkyFooter = { mode: "edit", label: "Logo on light blue: in the website footer (instead of the written name)", group: "Website: switches", type: "bool" };
EXACT.siteLogoSkyTab = { mode: "edit", label: "Logo on light blue: as the browser tab icon", group: "Website: switches", type: "bool" };
EXACT.siteAreaCardStyle = { mode: "edit", label: "Service Area: card style (today = hero style C, A = soft white, B = yellow top accent)", group: "Website: switches", type: "choice", choices: ["today", "A", "B"] };
EXACT.adminExportExcelOn = { mode: "edit", label: "Admin downloads: Download Excel button on All Orders", group: "Admin", type: "bool" };
EXACT.adminExportSheetsOn = { mode: "edit", label: "Admin downloads: Google Sheets buttons on Reports", group: "Admin", type: "bool" };
EXACT.optionLayers = { mode: "edit", label: "Extra options for the deep check settings (rules by channel, item, customer, order, dates, times, Shabbos and Yom Tov; who may change each). Edited on the Options page.", group: "Owner: extra options", type: "json", wording: true, rule: (v) => checkLayers(String(v), (key, value) => { const d = configDef(key); if (!d) return "unknown setting"; if (d.mode === "page") return typeof value === "boolean" ? null : "choose On or Off."; const r = validateConfig(d, typeof value === "boolean" ? String(value) : String(value ?? "")); return r.ok ? null : r.error; }, (key) => layerAllowed(key, configDef(key))) };
EXACT.siteAvailabilityInfoOn = { mode: "edit", label: "Item pages: a Check a Date box that says likely free or likely booked, only as a guide (Off = availability never shown, today)", group: "Website: pages", type: "bool" };
EXACT.siteAvailabilityWords = { mode: "edit", label: "Check a Date box: your words (label, button, free, booked, note, badDate), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkAvailWords(String(v)) };
EXACT.siteApiPartnersOn = { mode: "edit", label: "Partner access: partners with a key may ask whether an item is free on a date (/api/v1/availability; Off = not available, today)", group: "Website: pages", type: "bool" };
EXACT.siteApiPartners = { mode: "edit", label: "Partner access: one partner per line as partner name | key (key 24 to 100 letters, digits, - or _)", group: "Website: pages", type: "text", rule: (v) => checkPartners(String(v)) };
EXACT.siteApiPartnerPerHour = { mode: "edit", label: "Partner access: questions per partner key per hour", group: "Website: pages", type: "int", min: 1, max: 10000 };
EXACT.siteInquiryPhotosOn = { mode: "edit", label: "Contact form: customers may add up to 3 photos, seen only by staff (kept in the free photo storage; Off = no files, today)", group: "Website: pages", type: "bool" };
EXACT.siteInquiryPhotoWords = { mode: "edit", label: "Contact form photos: your words (label, help, tooBig, notPhoto), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkPhotoWords(String(v)) };
EXACT.siteItemVideosOn = { mode: "edit", label: "Item pages: show the video listed for an item (YouTube or Vimeo; Off = photos only, today)", group: "Website: pages", type: "bool" };
EXACT.siteItemVideos = { mode: "edit", label: "Item videos: one per line as item name | YouTube or Vimeo link", group: "Website: pages", type: "text", rule: (v) => checkItemVideos(String(v)) };
EXACT.siteSubCategoriesOn = { mode: "edit", label: "Category pages: sub-categories under a parent category (Off = every category stands alone, today)", group: "Website: pages", type: "bool" };
EXACT.siteSubCategories = { mode: "edit", label: "Sub-categories: one line per parent as Parent category: Sub-category, Sub-category", group: "Website: pages", type: "text", rule: (v) => checkSubCategories(String(v)) };
EXACT.siteCollectionsOn = { mode: "edit", label: "Collections: pages for hand-picked groups of rentals (Off = no collection pages, today)", group: "Website: pages", type: "bool" };
EXACT.siteCollections = { mode: "edit", label: "Collections: one per line as Collection name | address-word | item, item, item", group: "Website: pages", type: "text", rule: (v) => checkCollections(String(v)) };
EXACT.catalogPhotoBgRemoveOn = { mode: "edit", label: "Catalog photos: remove the background with remove.bg (a paid service: about $9 a month for 40 photos; Off = photos kept as uploaded, today)", group: "Catalog", type: "bool" };
EXACT.siteHiddenItems = { mode: "edit", label: "Items kept off the website (one item name per line; still in the catalog and on the phone; empty = every active item shows, today)", group: "Website: pages", type: "text", rule: (v) => checkHiddenItems(String(v)) };
EXACT.siteHoverPreviewOn = { mode: "edit", label: "Category pages: show an item's description when the mouse is over it or it is selected (Off = names, photos and prices only, today)", group: "Website: pages", type: "bool" };
EXACT.sitePortfolioOn = { mode: "edit", label: "Past events page: your photos of past events with captions (/past-events; Off = no page, today)", group: "Website: pages", type: "bool" };
EXACT.sitePortfolio = { mode: "edit", label: "Past events photos: one per line as photo link | caption", group: "Website: pages", type: "text", rule: (v) => checkPortfolio(String(v)) };
EXACT.sitePortfolioWords = { mode: "edit", label: "Past events page: your words (heading, intro), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkPortfolioWords(String(v)) };
EXACT.siteVisitorCityOn = { mode: "edit", label: "Home page: a line for the visitor's town (we deliver there, or where we deliver; Off = nothing shown, today)", group: "Website: pages", type: "bool" };
EXACT.siteVisitorCityWords = { mode: "edit", label: "Visitor's town line: your words (inArea with {town}, outArea), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkCityWords(String(v)) };
EXACT.siteItemQuantityOn = { mode: "edit", label: "Item pages: show how many of the rental you own (never how many are free; Off = hidden, today)", group: "Website: pages", type: "bool" };
EXACT.siteItemQuantityWords = { mode: "edit", label: "Item count label: your words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkQuantityLabel(String(v)) };
EXACT.siteItemFiltersOn = { mode: "edit", label: "Category pages: filter pills from your item tags (Off = no filters, today)", group: "Website: pages", type: "bool" };
EXACT.siteItemFilters = { mode: "edit", label: "Item tags for the filters: one \"Item name | Tag, Tag\" per line", group: "Website: pages", type: "text", wording: true, rule: (v) => checkItemFilters(String(v)) };
EXACT.siteItemFilterAllLabel = { mode: "edit", label: "Filters: the show-all pill, your words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkShortLabel(String(v)) };
EXACT.siteSoldOutOn = { mode: "edit", label: "Category pages: a badge on items you mark as booked up (Off = no badge, today)", group: "Website: pages", type: "bool" };
EXACT.siteSoldOutItems = { mode: "edit", label: "Booked up items: one item name per line", group: "Website: pages", type: "text", rule: (v) => checkSoldOutItems(String(v)) };
EXACT.siteSoldOutLabel = { mode: "edit", label: "Booked up badge: your words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkShortLabel(String(v)) };
EXACT.siteMegaMenuOn = { mode: "edit", label: "Menu: a list of your category pages (Off = today's menu)", group: "Website: pages", type: "bool" };
EXACT.siteMegaMenuLabel = { mode: "edit", label: "Categories menu entry: your words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkShortLabel(String(v)) };
EXACT.inquiryTasksOn = { mode: "edit", label: "Website Inquiries: add follow-up tasks and appointments to an inquiry (Off = today)", group: "Website: inquiry forms", type: "bool" };
EXACT.siteVisitDetailOn = { mode: "edit", label: "Website visits: also count each page's views and which links are tapped (Off = the four daily totals only, today)", group: "Website: switches", type: "bool" };
EXACT.siteLeadPagesOn = { mode: "edit", label: "Website Inquiries: note how many website pages the visitor saw before asking (Off = today)", group: "Website: inquiry forms", type: "bool" };
EXACT.catalogPhotoCrop = { mode: "edit", label: "Catalog photos: cut each new photo to one shape from its middle (off = kept as uploaded, today)", group: "Catalog", type: "choice", choices: ["off", "4:3", "1:1", "16:9"] };
EXACT.siteSeasonCloseWords = { mode: "edit", label: "Hours: the words for a day that ends at the season's closing time (empty = your words: the season's closing time)", group: "Website: words", type: "text", wording: true, rule: (v) => (String(v).length > 60 || /[<>]|\n/.test(String(v)) ? "One line of plain words, up to 60 characters." : null) };
EXACT.siteLeadPagesPrivacyLine = { mode: "edit", label: "Privacy Policy: your line about the pages-seen count (shown only while that count is on; empty = draft on previews, none on the live site)", group: "Website: words", type: "text", wording: true, rule: (v) => checkPrivacyLine(String(v)) };
EXACT.siteClarityId = { mode: "edit", label: "Microsoft Clarity project code (free heat maps), empty = none", group: "Website: switches", type: "text", rule: (v) => checkClarity(String(v)) };
EXACT.siteAnalyticsPrivacyLine = { mode: "edit", label: "Privacy Policy: your line about analytics, ad codes and heat maps (shown only while analytics is on; empty = draft on previews, none on the live site)", group: "Website: words", type: "text", wording: true, rule: (v) => checkAnalyticsPrivacyLine(String(v)) };
EXACT.siteCookieChoicesLabel = { mode: "edit", label: "Cookie notice: your label for the link under the footer that shows the notice again (empty = no link)", group: "Website: words", type: "text", wording: true, rule: (v) => checkChoicesLabel(String(v)) };
EXACT.deliveryOnTheWayText = { mode: "edit", label: "Delivery: on-the-way link and page (W1)", group: "Website: switches", type: "bool" };
EXACT.deliveryTrackWords = { mode: "edit", label: "Delivery: on-the-way page words (W1, one 'name: words' per line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkTrackWords(String(v)) };
EXACT.deliveryTrackLocationOn = { mode: "edit", label: "Delivery: show the driver's live location on the on-the-way page (W1, needs the driver's phone to share it)", group: "Website: switches", type: "bool" };
EXACT.rainAlert = { mode: "edit", label: "Rain alert the day before (W5)", group: "Website: switches", type: "bool" };
EXACT.rainAlertPercent = { mode: "edit", label: "Rain alert: chance of rain that counts (percent, 10 to 100)", group: "Website: switches", type: "int", min: 10, max: 100 };
EXACT.rainAlertCustomer = { mode: "edit", label: "Rain alert: tell the customer (needs your own words below)", group: "Website: switches", type: "bool" };
EXACT.rainAlertChannel = { mode: "edit", label: "Rain alert: by text, email or both", group: "Website: switches", type: "choice", choices: ["text", "email", "both"] };
EXACT.rainAlertWords = { mode: "edit", label: "Rain alert: your words to the customer ({date}, {chance}, {phone})", group: "Website: words", type: "text", wording: true, rule: (v) => checkRainWords(String(v)) };
EXACT.safetyRulesOnline = { mode: "edit", label: "Safety rules signed online before delivery (W2; needs Documents on)", group: "Website: switches", type: "bool" };
EXACT.safetyRulesTemplate = { mode: "edit", label: "Safety rules: the document template number to use (Documents page)", group: "Website: switches", type: "text" };
EXACT.safetyRulesChannel = { mode: "edit", label: "Safety rules link: by text, email or both", group: "Website: switches", type: "choice", choices: ["text", "email", "both"] };
EXACT.safetyRulesDraw = { mode: "edit", label: "Safety rules page: drawn signature", group: "Website: switches", type: "choice", choices: ["required", "optional", "off"] };
EXACT.safetyRulesWords = { mode: "edit", label: "Safety rules link: your words ({date}, {link})", group: "Website: words", type: "text", wording: true, rule: (v) => checkSafetyWords(String(v)) };
EXACT.safetyRulesRemindOn = { mode: "edit", label: "Safety rules: remind once the day before if not signed", group: "Website: switches", type: "bool" };
EXACT.safetyRulesRemindWords = { mode: "edit", label: "Safety rules reminder: your words ({date}, {link})", group: "Website: words", type: "text", wording: true, rule: (v) => checkSafetyWords(String(v)) };
EXACT.safetyRulesPageWords = { mode: "edit", label: "Safety rules page: your words (one 'name: words' per line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkSignWords(String(v)) };
EXACT.siteGiftCardsOn = { mode: "edit", label: "Gift cards bought on the website (W3; needs Gift Cards on)", group: "Website: switches", type: "bool" };
EXACT.siteGiftCardAmounts = { mode: "edit", label: "Website gift cards: the amounts (whole dollars, commas)", group: "Website: switches", type: "text", rule: (v) => checkAmounts(String(v)) };
EXACT.siteGiftCardCustomOn = { mode: "edit", label: "Website gift cards: let the buyer type another amount", group: "Website: switches", type: "bool" };
EXACT.siteGiftCardMin = { mode: "edit", label: "Website gift cards: lowest typed amount (dollars)", group: "Website: switches", type: "text" };
EXACT.siteGiftCardMax = { mode: "edit", label: "Website gift cards: highest typed amount (dollars)", group: "Website: switches", type: "text" };
EXACT.siteGiftCardSendBy = { mode: "edit", label: "Website gift cards: send the code by", group: "Website: switches", type: "choice", choices: ["buyer", "email", "text", "both"] };
EXACT.siteGiftCardRecipientOn = { mode: "edit", label: "Website gift cards: ask who it is for and a short message", group: "Website: switches", type: "bool" };
EXACT.siteGiftCardExpiryYears = { mode: "edit", label: "Website gift cards: end date (none, or 9 years or more)", group: "Website: switches", type: "text", rule: (v) => checkExpiryYears(String(v)) };
EXACT.siteGiftCardCodeWords = { mode: "edit", label: "Website gift cards: your words with the code ({code}, {amount}, {message}, {from}, {expires}, {phone})", group: "Website: words", type: "text", wording: true, rule: (v) => checkGiftCodeWords(String(v)) };
EXACT.siteGiftCardWords = { mode: "edit", label: "Website gift cards page: your words (one 'name: words' per line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkGiftWords(String(v)) };
EXACT.siteItemCalendarOn = { mode: "edit", label: "Item pages: calendar of free dates (ideas #1)", group: "Website: switches", type: "bool" };
EXACT.siteItemCalendarMonths = { mode: "edit", label: "Item pages calendar: how many months", group: "Website: switches", type: "choice", choices: ["1", "2", "3"] };
EXACT.siteItemCalendarWords = { mode: "edit", label: "Item pages calendar: your words (heading, free, booked, note)", group: "Website: words", type: "text", wording: true, rule: (v) => checkCalendarWords(String(v)) };
EXACT.siteCompareOn = { mode: "edit", label: "Compare rentals side by side (ideas #3)", group: "Website: switches", type: "bool" };
EXACT.siteCompareMax = { mode: "edit", label: "Compare: up to how many items", group: "Website: switches", type: "choice", choices: ["2", "3", "4"] };
EXACT.siteCompareWords = { mode: "edit", label: "Compare: your words (heading, pick, button, price, size, link)", group: "Website: words", type: "text", wording: true, rule: (v) => checkCompareWords(String(v)) };
EXACT.siteSpaceFitOn = { mode: "edit", label: "Will it fit: yard size check (ideas #4)", group: "Website: switches", type: "bool" };
EXACT.siteItemSpace = { mode: "edit", label: "Will it fit: each item's space (Item | length | width, feet)", group: "Website: switches", type: "text", rule: (v) => checkItemSpace(String(v)) };
EXACT.siteSpaceClearanceFt = { mode: "edit", label: "Will it fit: free space on every side (feet, 0 to 20)", group: "Website: switches", type: "int", min: 0, max: 20 };
EXACT.siteSpaceWords = { mode: "edit", label: "Will it fit: your words (heading, intro, length, width, button, fits, none, note)", group: "Website: words", type: "text", wording: true, rule: (v) => checkSpaceWords(String(v)) };
EXACT.siteItemGalleryOn = { mode: "edit", label: "Item pages: more photos and videos (ideas #5)", group: "Website: switches", type: "bool" };
EXACT.siteItemGallery = { mode: "edit", label: "Item pages: photos and videos (Item | link, link, ...)", group: "Website: switches", type: "text", rule: (v) => checkGallery(String(v)) };
EXACT.siteItemSchemaOn = { mode: "edit", label: "Item pages: product details for Google (ideas #17)", group: "Website: switches", type: "bool" };
EXACT.siteZoneMapOn = { mode: "edit", label: "Delivery area page with the map (ideas #14)", group: "Website: switches", type: "bool" };
EXACT.siteZoneFeesOn = { mode: "edit", label: "Delivery area page: show the fee by town", group: "Website: switches", type: "bool" };
EXACT.siteZoneTownFees = { mode: "edit", label: "Delivery area page: towns and fees (Town | fee)", group: "Website: switches", type: "text", rule: (v) => checkTownFees(String(v)) };
EXACT.siteZoneWords = { mode: "edit", label: "Delivery area page: your words (heading, intro, town, fee, map)", group: "Website: words", type: "text", wording: true, rule: (v) => checkZoneWords(String(v)) };
EXACT.siteGoogleMapOn = { mode: "edit", label: "Home page: Google map and profile link (ideas #18)", group: "Website: switches", type: "bool" };
EXACT.siteGooglePlace = { mode: "edit", label: "Google map: the place to show (as Google lists it)", group: "Website: switches", type: "text" };
EXACT.siteGoogleProfileUrl = { mode: "edit", label: "Google map: your Google Business profile link", group: "Website: switches", type: "text", rule: (v) => checkProfileUrl(String(v)) };
EXACT.siteGoogleWords = { mode: "edit", label: "Google map: your words (heading, profile)", group: "Website: words", type: "text", wording: true, rule: (v) => checkGoogleWords(String(v)) };
EXACT.siteHolyBannerOn = { mode: "edit", label: "Home page: automatic Shabbos and Yom Tov banner (ideas #19)", group: "Website: switches", type: "bool" };
EXACT.siteHolyBannerDays = { mode: "edit", label: "Shabbos and Yom Tov banner: days before to start showing", group: "Website: switches", type: "choice", choices: ["0", "1", "2", "3"] };
EXACT.siteHolyBannerWords = { mode: "edit", label: "Shabbos and Yom Tov banner: your words ({name}, {closes}, {opens})", group: "Website: words", type: "text", wording: true, rule: (v) => checkHolyBanner(String(v)) };
EXACT.siteInvoicePdfOn = { mode: "edit", label: "Customer invoice page: Download as PDF button (ideas #20)", group: "Website: switches", type: "bool" };
EXACT.siteInvoicePdfLabel = { mode: "edit", label: "Customer invoice page: your words for the PDF button", group: "Website: words", type: "text", wording: true };
EXACT.sitePackagesPageOn = { mode: "edit", label: "Party packages page (ideas #2)", group: "Website: switches", type: "bool" };
EXACT.siteBundleBuilderOn = { mode: "edit", label: "Party packages page: build your own package", group: "Website: switches", type: "bool" };
EXACT.siteBundleRules = { mode: "edit", label: "Build your own package: discount rules (items | percent or dollars)", group: "Website: switches", type: "text", rule: (v) => checkBundleRules(String(v)) };
EXACT.sitePackageWords = { mode: "edit", label: "Party packages page: your words (one 'name: words' per line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkPackageWords(String(v)) };
EXACT.siteQuoteFormOn = { mode: "edit", label: "Request a price form for bigger events (ideas #7)", group: "Website: switches", type: "bool" };
EXACT.siteQuoteWords = { mode: "edit", label: "Request a price form: your words (one 'name: words' per line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkQuoteWords(String(v)) };
EXACT.siteOrderLookupOn = { mode: "edit", label: "Check my order by number and phone (ideas #15; needs Abraham's approval)", group: "Website: switches", type: "bool" };
EXACT.siteOrderLookupWords = { mode: "edit", label: "Check my order: your words (one 'name: words' per line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkLookupWords(String(v)) };
EXACT.quoteAutoRemindOn = { mode: "edit", label: "Quote reminder sent automatically (ideas #9)", group: "Website: switches", type: "bool" };
EXACT.quoteAutoRemindChannel = { mode: "edit", label: "Quote reminder: by text, email or both", group: "Website: switches", type: "choice", choices: ["text", "email", "both"] };
EXACT.quoteAutoRemindWords = { mode: "edit", label: "Quote reminder: your words ({name}, {number}, {date}, {phone})", group: "Website: words", type: "text", wording: true, rule: (v) => checkMessageWords(String(v)) };
EXACT.siteReferralOn = { mode: "edit", label: "Referral codes on the price request form (ideas #11)", group: "Website: switches", type: "bool" };
EXACT.siteReferralNewDollars = { mode: "edit", label: "Referral codes: new customer's discount (dollars)", group: "Website: switches", type: "text" };
EXACT.siteReferralWords = { mode: "edit", label: "Referral codes: website words (field, line)", group: "Website: words", type: "text", wording: true, rule: (v) => checkReferWords(String(v)) };
EXACT.siteLoyaltyOn = { mode: "edit", label: "Loyalty discount for returning customers (ideas #12)", group: "Website: switches", type: "bool" };
EXACT.siteLoyaltyMinOrders = { mode: "edit", label: "Loyalty discount: past rentals needed", group: "Website: switches", type: "text" };
EXACT.siteLoyaltyPercent = { mode: "edit", label: "Loyalty discount: percent off", group: "Website: switches", type: "text" };
EXACT.siteLoyaltyLineOn = { mode: "edit", label: "Loyalty discount: show a line on the website", group: "Website: switches", type: "bool" };
EXACT.siteLoyaltyWords = { mode: "edit", label: "Loyalty discount: website words (line, {percent})", group: "Website: words", type: "text", wording: true, rule: (v) => checkLoyalWords(String(v)) };
EXACT.siteWaitlistOn = { mode: "edit", label: "Waitlist for booked dates (ideas #13)", group: "Website: switches", type: "bool" };
EXACT.siteWaitlistNotify = { mode: "edit", label: "Waitlist: who is told when a day frees up", group: "Website: switches", type: "choice", choices: ["staff", "customer", "both"] };
EXACT.siteWaitlistWords = { mode: "edit", label: "Waitlist: website words (heading, intro, item, date, name, phone, email, consent, button, link, done, free, error)", group: "Website: words", type: "text", wording: true, rule: (v) => checkWaitlistWords(String(v)) };
EXACT.siteWaitlistTextWords = { mode: "edit", label: "Waitlist: your words when a day frees up ({name}, {item}, {date}, {phone})", group: "Website: words", type: "text", wording: true, rule: (v) => checkMessageWords(String(v)) };
EXACT.siteAuditOn = { mode: "edit", label: "Website Check: accessibility, search and speed (ideas #16 and #17)", group: "Website: switches", type: "bool" };
EXACT.siteAuditSlowMs = { mode: "edit", label: "Website Check: a page is slow over (milliseconds)", group: "Website: switches", type: "text", rule: (v) => (/^\d{3,5}$/.test(String(v).trim()) && Number(v) >= 300 && Number(v) <= 10000 ? null : "Write 300 to 10000.") };
EXACT.siteCouponFieldOn = { mode: "edit", label: "Coupon code field on the price request form (ideas #10)", group: "Website: switches", type: "bool" };
EXACT.siteCouponWords = { mode: "edit", label: "Coupon code field: website words (field)", group: "Website: words", type: "text", wording: true, rule: (v) => checkCouponWords(String(v)) };
EXACT.siteTranslateOn = { mode: "edit", label: "Website translation with Weglot (a paid service: free up to 2,000 words, then from $17 a month; Off = English only, today)", group: "Website: pages", type: "bool" };
EXACT.siteWeglotCode = { mode: "edit", label: "Weglot project code (wg_ and 32 letters or digits; from your own Weglot account)", group: "Website: pages", type: "text", rule: (v) => checkWeglotCode(String(v)) };
EXACT.siteInquiryExtraOn = { mode: "edit", label: "Contact form: also ask on-site contact, how many, delivery, surface, power, access, guests and a request-not-booking box (party planner; Off = the short form, today)", group: "Website: inquiry forms", type: "bool" };
EXACT.siteInquiryExtraWords = { mode: "edit", label: "Contact form extra questions: your words, one per line as name: words (empty = the draft, preview site only)", group: "Website: inquiry forms", type: "text", wording: true, rule: (v) => checkInquiryExtraWords(String(v)) };
EXACT.siteBlogOn = { mode: "edit", label: "Blog: a Party Ideas and News page (/blog) listing your pages marked as posts (Off = no page, today)", group: "Website: pages", type: "bool" };
EXACT.siteBlogPosts = { mode: "edit", label: "Blog posts: one per line, the page's address from Your pages | its date (for example summer-party-ideas | 2026-12-03)", group: "Website: pages", type: "text", rule: (v) => checkBlogPosts(String(v)) };
EXACT.siteBlogWords = { mode: "edit", label: "Blog page: your words (heading, intro, more), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkBlogWords(String(v)) };
EXACT.siteAnalyticsOn = { mode: "edit", label: "Google Analytics, Google Ads or Meta pixel, after a cookie notice (free; live site only; Off = none, today)", group: "Website: switches", type: "bool" };
EXACT.siteGa4Id = { mode: "edit", label: "Google Analytics 4 code (G-...), empty = none", group: "Website: switches", type: "text", rule: (v) => checkGa4(String(v)) };
EXACT.siteAdsId = { mode: "edit", label: "Google Ads code (AW-...), empty = none", group: "Website: switches", type: "text", rule: (v) => checkAds(String(v)) };
EXACT.siteMetaPixelId = { mode: "edit", label: "Meta (Facebook) pixel code (numbers), empty = none", group: "Website: switches", type: "text", rule: (v) => checkPixel(String(v)) };
EXACT.siteCookieWords = { mode: "edit", label: "Cookie notice: your words (text, accept, decline), one per line as name: words (empty = nothing shows or loads)", group: "Website: switches", type: "text", wording: true, rule: (v) => checkCookieWords(String(v)) };
EXACT.siteAnnouncementStyle = { mode: "edit", label: "Announcements: a banner at the top (today) or a popup window once per visit", group: "Website: pages", type: "choice", choices: ["banner", "popup"] };
EXACT.siteContactButtonOn = { mode: "edit", label: "A Text Us and Call Us button in the corner of every page (opens the phone's own text or call screen)", group: "Website: pages", type: "bool" };
EXACT.siteWidgetWords = { mode: "edit", label: "Popup and corner button: your words (close, text, call), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkWidgetWords(String(v)) };
EXACT.siteIconColor = { mode: "edit", label: "Website icons: color (today) or black and white (the rental system document's version)", group: "Website: look", type: "choice", choices: ["color", "mono"] };
EXACT.siteIconStyle = { mode: "edit", label: "Website icons: line weight (regular = today, bold, thin)", group: "Website: look", type: "choice", choices: ["regular", "bold", "thin"] };
EXACT.siteLogoSizePct = { mode: "edit", label: "Website logo: size in percent (100 = today)", group: "Website: look", type: "int", min: 60, max: 160 };
EXACT.siteShowMiddletown = { mode: "edit", label: "Service Area: show Middletown on the website (off = never shown, the standing rule)", group: "Website: look", type: "bool" };
EXACT.siteAreaLayout = { mode: "edit", label: "Service Area: town tiles layout (grid = today, list)", group: "Website: look", type: "choice", choices: ["grid", "list"] };
EXACT.siteNavLayout = { mode: "edit", label: "Website menu: spread evenly (today) or to the left", group: "Website: look", type: "choice", choices: ["even", "left"] };
EXACT.siteHoursHidden = { mode: "edit", label: "Our Hours: lines to hide (names before the colon, one per line; empty = none)", group: "Website: look", type: "text", rule: (v) => (String(v).length > 300 ? "Keep it under 300 letters." : /[<>]/.test(String(v)) ? "Use plain names, for example Sunday." : null) };
EXACT.siteMotzeiLineOn = { mode: "edit", label: "Our Hours: show the Mutze Shabbos customer service line", group: "Website: look", type: "bool" };
EXACT.siteCatalogPreset = { mode: "edit", label: "Catalog card: look (today, compact, bright)", group: "Website: look", type: "choice", choices: ["today", "compact", "bright"] };
EXACT.siteErrorHeadingOwn = { mode: "edit", label: "Page not found: your own heading (empty = Abraham's words)", group: "Website: look", type: "text", wording: true, rule: (v) => (String(v).length > 120 ? "Keep the heading under 120 letters." : /[<>]|\n/.test(String(v)) ? "One line of plain words." : null) };
EXACT.siteErrorTextOwn = { mode: "edit", label: "Page not found: your own line before the phone number (empty = Abraham's words)", group: "Website: look", type: "text", wording: true, rule: (v) => (String(v).length > 400 ? "Keep it under 400 letters." : /[<>]/.test(String(v)) ? "Plain words only." : null) };
EXACT.greyLineHome = { mode: "edit", label: "Grey line under the home page sign-up box (short = today, long)", group: "Website: look", type: "choice", choices: ["short", "long"] };
EXACT.greyLineTextAlerts = { mode: "edit", label: "Grey line on the Text Updates page (short = today, long)", group: "Website: look", type: "choice", choices: ["short", "long"] };
EXACT.greyLinePay = { mode: "edit", label: "Grey line under the payment page text boxes (short = today, long)", group: "Website: look", type: "choice", choices: ["short", "long"] };
EXACT.siteSamplePhoneOn = { mode: "edit", label: "Sign-up boxes: light grey sample number (on = today)", group: "Website: look", type: "bool" };
EXACT.signupConfirmEveryJoin = { mode: "edit", label: "Website sign-up confirmation text: on every re-join (off = the first time ever only)", group: "Website: text updates page", type: "bool" };
EXACT.catalogOldLinkMode = { mode: "edit", label: "Old catalog links: open the current catalog (today) or show a notice with the new link", group: "Catalog", type: "choice", choices: ["current", "notice"] };
EXACT.sitePickupOn = { mode: "edit", label: "Website checkout: customer pickup, no delivery charge (Owner only)", group: "Payments", type: "bool" };
EXACT.sitePickupAddress = { mode: "edit", label: "Website checkout: pickup address", group: "Payments", type: "text", rule: (v) => (String(v).length > 200 ? "Keep it under 200 letters." : /[<>]/.test(String(v)) ? "Plain words only." : null) };
EXACT.sitePickupTimes = { mode: "edit", label: "Website checkout: pickup times (customer words)", group: "Payments", type: "text", wording: true, rule: (v) => (String(v).length > 200 ? "Keep it under 200 letters." : /[<>]/.test(String(v)) ? "Plain words only." : null) };
EXACT.sitePickupOffItems = { mode: "edit", label: "Website checkout: items with no pickup (item numbers, comma separated)", group: "Payments", type: "text", rule: (v) => (/^[\d,\s]*$/.test(String(v)) ? null : "Item numbers only, comma separated.") };
EXACT.websiteRabbeinuTamMinutes = { mode: "edit", label: "Website checkout and payment link: open again this many minutes after sunset on Mutze Shabbos and after Yom Tov (Rabbeinu Tam; 72 = today)", group: "Payments", type: "int", min: 30, max: 120 };
EXACT.websiteCloseEarlyMinutes = { mode: "edit", label: "Website checkout and payment link: close this many minutes before shkiah (0 = today)", group: "Payments", type: "int", min: 0, max: 240 };
EXACT.siteCatalogLineMode = { mode: "edit", label: "Catalog line: email us (today) or the catalog card's form only", group: "Website: look", type: "choice", choices: ["mailto", "form"] };
EXACT.sitePhotosOn = { mode: "edit", label: "Website photos: show the uploaded photos on the home page (off = no photos, as decided)", group: "Website: look", type: "bool" };
EXACT.sitePhotos = { mode: "edit", label: "Website photos: the uploaded photos (set by Upload Photo at Admin > Website)", group: "Website: look", type: "text", rule: (v) => checkSitePhotos(String(v)) };
EXACT.signupYesAskText = { mode: "edit", label: "Text sign-up, YES way: the text asking to reply YES (empty = the YES way cannot run)", group: "Website: text updates page", type: "text", wording: true, rule: (v) => checkYesAsk(String(v)) };
EXACT.signupYesPageLine = { mode: "edit", label: "Text sign-up, YES way: the line on the page after that text (empty = the YES way cannot run)", group: "Website: text updates page", type: "text", wording: true, rule: (v) => (String(v).length > 200 ? "Keep it under 200 letters." : /[<>]|\n/.test(String(v)) ? "One line of plain words." : null) };
// New plan NP-W28..W33 (Website-First 3.2 F and G, Dec 3, 2026): the website inquiry forms (leads only), off by default
EXACT.sitePhase1Lock = { mode: "edit", label: "Phase 1 lock: the website stays information and inquiry only (online booking and its pickup option forced off)", group: "Website: switches", type: "bool" };
EXACT.sitePriceDisplay = { mode: "edit", label: "Prices on item pages and the Items block: as the prices switch (today), none, Call for pricing, From and the price, or the exact price", group: "Website: pages", type: "choice", choices: ["switch", "none", "call", "from", "exact"] };
EXACT.sitePriceCallWords = { mode: "edit", label: "Prices: your words for Call for pricing (empty = the draft, shown on the preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => (/\bmiddletown\b/i.test(String(v)) ? "Middletown is served but never shown on the website: please leave it out." : String(v).length > 60 ? "Keep it under 60 letters." : /[<>]|\n/.test(String(v)) ? "One line of plain words." : null) };
EXACT.sitePriceFromWord = { mode: "edit", label: "Prices: your word before a starting price, such as From (empty = the draft, shown on the preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => (/\bmiddletown\b/i.test(String(v)) ? "Middletown is served but never shown on the website: please leave it out." : String(v).length > 30 ? "Keep it under 30 letters." : /[<>]|\n/.test(String(v)) ? "One line of plain words." : null) };
EXACT.siteAnnouncementsOn = { mode: "edit", label: "Seasonal announcements on the home page (each shows only between its dates)", group: "Website: pages", type: "bool" };
EXACT.siteAnnouncements = { mode: "edit", label: "Seasonal announcements: one per line, start date | end date | words", group: "Website: pages", type: "text", wording: true, rule: (v) => checkAnnouncements(String(v)) };
EXACT.siteTitleStyle = { mode: "edit", label: "Page titles: how the page name and Hup Up Attractions are joined (CF-2)", group: "Website: pages", type: "choice", choices: ["bar", "comma", "name"] };
EXACT.siteFaqDatesOn = { mode: "edit", label: "FAQ: use each question's Dates line (show it only between its dates)", group: "Website: pages", type: "bool" };
EXACT.siteFooterHoursAreaOn = { mode: "edit", label: "Footer: office hours and service area (CF-3)", group: "Website: pages", type: "bool" };
EXACT.siteA11yStatementOn = { mode: "edit", label: "Accessibility statement page (/accessibility)", group: "Website: pages", type: "bool" };
EXACT.siteA11yStatement = { mode: "edit", label: "Accessibility statement: your words (empty = the draft, shown on the preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkA11yStatement(String(v)) };
EXACT.siteClosuresOn = { mode: "edit", label: "Hours section: holiday and temporary closure lines with dates, and an after-hours line (today: none, the phone handles holidays)", group: "Website: pages", type: "bool" };
EXACT.siteClosures = { mode: "edit", label: "Closures: one per line, start date | end date | words (shown in the hours list between those dates)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkAnnouncements(String(v)) };
EXACT.siteAfterHoursLine = { mode: "edit", label: "After-hours line under the hours (your words; empty = none)", group: "Website: pages", type: "text", wording: true, rule: (v) => (String(v).length > 200 ? "Keep it under 200 letters." : /[<>]|\n/.test(String(v)) ? "One line of plain words." : null) };
EXACT.siteAreaUnsupported = { mode: "edit", label: "Service area: places not served, never shown or promised on the website (one per line; empty = none)", group: "Website: words", type: "text", rule: (v) => (String(v).length > 2000 ? "Keep the list under 2,000 characters." : /[<>]/.test(String(v)) ? "Plain words only." : null) };
EXACT.siteAreaZips = { mode: "edit", label: "Service area: ZIP codes served, shown under the towns (empty = none, today)", group: "Website: words", type: "text", rule: (v) => checkZips(String(v)) };
EXACT.siteAreaZipLabel = { mode: "edit", label: "Service area: your words before the ZIP codes (empty = the draft, preview site only)", group: "Website: words", type: "text", wording: true, rule: (v) => (String(v).length > 60 ? "Keep it under 60 letters." : /[<>]|\n/.test(String(v)) ? "One line of plain words." : null) };
EXACT.siteItemDetailsOn = { mode: "edit", label: "Item pages: public details (capacity, ages, space, power, surface, wet or dry, safety, included, add-ons, getting ready, conditions)", group: "Website: pages", type: "bool" };
EXACT.siteItemDetails = { mode: "edit", label: "Item details: one block per item (the item's name, then field: words lines), blocks separated by ---", group: "Website: pages", type: "text", wording: true, rule: (v) => checkItemDetails(String(v)) };
EXACT.siteItemDetailLabels = { mode: "edit", label: "Item details: your field names, one per line as field: name (empty = the draft names, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkItemDetailLabels(String(v)) };
EXACT.siteCatalogApiOn = { mode: "edit", label: "Catalog for the future apps (/api/v1/catalog, read only, public details only)", group: "Website: pages", type: "bool" };
EXACT.sitePageScheduleOn = { mode: "edit", label: "Your pages: publish and unpublish dates", group: "Website: pages", type: "bool" };
EXACT.sitePageSchedule = { mode: "edit", label: "Page dates: page name | start date | end date (or - for no end), one per line", group: "Website: pages", type: "text", rule: (v) => checkPageSchedule(String(v)) };
EXACT.sitePageSeoOn = { mode: "edit", label: "Your pages: search settings per page and moves from old addresses", group: "Website: pages", type: "bool" };
EXACT.sitePageSeo = { mode: "edit", label: "Page search settings: page name | index or noindex | sharing picture address (or -), one per line", group: "Website: pages", type: "text", rule: (v) => checkPageSeo(String(v)) };
EXACT.sitePageMoves = { mode: "edit", label: "Page moves: old page name | new page name, one per line (a permanent move)", group: "Website: pages", type: "text", rule: (v) => checkPageMoves(String(v)) };
EXACT.siteMediaLibraryOn = { mode: "edit", label: "Media library at Admin > Website (title, type, size, width and height, upload date, where used)", group: "Website: look", type: "bool" };
EXACT.siteMediaDetails = { mode: "edit", label: "Media library details (filled in by Upload Photo)", group: "Website: look", type: "text", rule: (v) => checkMediaDetails(String(v)) };
EXACT.siteCategoryPagesOn = { mode: "edit", label: "Category pages: a page for each active catalog category (/categories/name)", group: "Website: pages", type: "bool" };
EXACT.siteCategorySeo = { mode: "edit", label: "Category pages: category name | search title | search description, one per line", group: "Website: pages", type: "text", wording: true, rule: (v) => checkCategorySeo(String(v)) };
EXACT.siteFaqSearchFrom = { mode: "edit", label: "Questions and answers page: show the search box from this many questions", group: "Website: pages", type: "int", min: 1, max: 200 };
EXACT.siteFaqOn = { mode: "edit", label: "Questions and answers page (/faq), with search when there are more than 10", group: "Website: pages", type: "bool" };
EXACT.siteFaq = { mode: "edit", label: "Questions and answers: Q: question, then A: answer on the next line, a blank line between them", group: "Website: pages", type: "text", wording: true, rule: (v) => checkFaq(String(v)) };
EXACT.siteFaqWords = { mode: "edit", label: "Questions and answers page: your words (heading, intro, search, none, call), one per line as name: words (empty = the draft, preview site only)", group: "Website: pages", type: "text", wording: true, rule: (v) => checkFaqWords(String(v)) };
EXACT.siteInquiryFormOn = { mode: "edit", label: "Contact inquiry form (/contact): a lead only, never a booking", group: "Website: inquiry forms", type: "bool" };
EXACT.siteInquiryOrgFormOn = { mode: "edit", label: "Schools, corporate and organizations inquiry form (/contact/organizations)", group: "Website: inquiry forms", type: "bool" };
EXACT.siteInquiryWords = { mode: "edit", label: "Inquiry forms: your words, one per line as name: words (empty = the draft, shown on the preview site only)", group: "Website: inquiry forms", type: "text", wording: true, rule: (v) => checkInquiryWords(String(v)) };
EXACT.siteOrgCalloutOn = { mode: "edit", label: "Home page: a short line for schools, camps and organizations with a button to their form (shows only while that form shows)", group: "Website: inquiry forms", type: "bool" };
EXACT.siteInquiryPerPhoneHour = { mode: "edit", label: "Inquiry forms: most forms from one phone number in an hour", group: "Website: inquiry forms", type: "int", min: 1, max: 20 };
EXACT.siteInquiryDuplicateDays = { mode: "edit", label: "Inquiry forms: a form from the same phone or email within this many days is linked to the first (no second alert)", group: "Website: inquiry forms", type: "int", min: 1, max: 365 };
EXACT.signupCodesPerPhoneHour = { mode: "edit", label: "Text sign-up codes: most codes to one phone number in an hour", group: "Website: switches", type: "int", min: 1, max: 20 };
EXACT.signupCodesPerIpHour = { mode: "edit", label: "Text sign-up codes: most codes from one internet address in an hour", group: "Website: switches", type: "int", min: 1, max: 100 };
EXACT.signupCodeWrongTries = { mode: "edit", label: "Text sign-up codes: wrong tries before a code ends", group: "Website: switches", type: "int", min: 1, max: 20 };
EXACT.siteInquiryPerIpHour = { mode: "edit", label: "Inquiry forms: most forms from one internet address in an hour", group: "Website: inquiry forms", type: "int", min: 1, max: 100 };
EXACT.signupCodeMode = { mode: "edit", label: "Text sign-up code box: today (open sign-up on the live site), draft (code check with the draft words), own (code check with your own words), off (homepage sign-up box hidden)", group: "Website: text updates page", type: "choice", choices: ["today", "draft", "own", "off", "yes"] };
EXACT.signupCodeOwnWords = { mode: "edit", label: "Text sign-up code box: your own words, one \"name: words\" per line (used with own; empty = today)", group: "Website: text updates page", type: "text", wording: true, rule: (v) => checkOwnCodeWords(String(v)) };
EXACT.siteLogoSource = { mode: "edit", label: "Website logo: by link (today), by upload, or both (upload first)", group: "Website: business details", type: "choice", choices: ["url", "upload", "both"] };
EXACT.siteLogoUploaded = { mode: "edit", label: "Website logo: the uploaded picture (set by Upload Logo at Admin > Website; empty = none)", group: "Website: business details", type: "text", rule: (v) => (!String(v).trim() || /^\/api\/catalog-photo\/catalog\/logo\/[a-z0-9-]+\.(jpg|png|webp)$/.test(String(v).trim()) ? null : "Use Upload Logo at Admin > Website, or leave it empty.") };
EXACT.siteSectionBreaks = { mode: "edit", label: "Home page: section breaks with the logo (spots 1 to 9, comma separated; empty = none)", group: "Website: switches", type: "text", rule: (v) => checkSectionBreaks(v) };
EXACT.siteCatalogTextMode = { mode: "edit", label: "Catalog card: how Text Me the Catalog checks the number (today, code, email only, reply)", group: "Website: switches", type: "choice", choices: ["today", "code", "email", "reply"] };
EXACT.siteCatalogReplyAskText = { mode: "edit", label: "Catalog card, reply way: the text asking to reply CATALOG (empty = not approved yet)", group: "Website: switches", type: "text", wording: true, rule: (v) => (String(v).length > 320 ? "Keep it to 320 characters or fewer." : /[<>]/.test(String(v)) ? "Plain words only" : null) };
EXACT.siteCatalogReplyAskedLine = { mode: "edit", label: "Catalog card, reply way: the line on the page after that text is sent (empty = not approved yet)", group: "Website: switches", type: "text", wording: true, rule: (v) => (String(v).length > 200 ? "Keep it to 200 characters or fewer." : /[<>]/.test(String(v)) ? "Plain words only" : null) };
EXACT.siteOnlineBooking = { mode: "edit", label: "Online booking (phase 1: off, or a preview only the Owner can try)", group: "Website: switches", type: "choice", choices: ["off", "preview"] };
EXACT.seasonalJoinConfirmScope = { mode: "edit", label: "Sign-up confirmation switch covers: JOIN/START texts and the phone line (asBuilt), or every channel with the website (all)", group: "Texts and promotions", type: "choice", choices: ["asBuilt", "all"] };
EXACT.startReplyMode = { mode: "edit", label: "Twilio's own START and JOIN reply: leave (console), approved confirmation, shorter draft, or off (app only)", group: "Texts and promotions", type: "choice", choices: ["console", "approved", "short", "app"] };
EXACT.unprovenSignupMode = { mode: "edit", label: "Unproven website sign-ups: leave (today), ask them to reply YES (Owner sends), or keep them out of promotions", group: "Texts and promotions", type: "choice", choices: ["leave", "ask", "exclude"] };
EXACT.unprovenAskText = { mode: "edit", label: "Unproven website sign-ups: the text asking to reply YES (empty = not approved, nothing sent)", group: "Texts and promotions", type: "text", wording: true, rule: (v) => (String(v).length > 320 ? "Keep it to 320 characters or fewer." : String(v).trim() && !/\bSTOP\b/.test(String(v)) ? "Keep how to stop in the text (Reply STOP to stop)." : null) };
EXACT.firstTextEndingMode = { mode: "edit", label: "First text ending: short for new numbers and long after consent (today), long both times, or short both times", group: "Texts and promotions", type: "choice", choices: ["today", "long", "short"] };
EXACT.websiteHoldMode = { mode: "edit", label: "Website orders: how long items are held before payment (once a website checkout exists)", group: "Payments", type: "choice", choices: ["phone", "admin", "own", "continue"] };
EXACT.websiteHoldMinutes = { mode: "edit", label: "Website orders: own hold (minutes)", group: "Payments", type: "int", min: 2, max: 240 };
EXACT.siteHomeSections = { mode: "edit", label: "Home page: the sections, in order (add off to hide one)", group: "Website: switches", type: "list", rule: (v) => checkHomeSections(v) };

/** Website plan item 69 (Abraham, Dec 2, 2026): the legal pages' text and effective date (customer words), Terms on/off */
for (const [k, label] of [["Privacy", "Privacy Policy"], ["Terms", "Terms and Conditions"], ["SmsTerms", "text message terms"]] as const) {
  EXACT[`legal${k}Text`] = { mode: "edit", label: `Legal pages: the ${label} page's text (empty = today's)`, group: "Website: legal pages", type: "list", wording: true, rule: (v) => checkLegalText(v, k === "Privacy" ? "privacy" : k === "Terms" ? "terms" : "smsTerms") };
  EXACT[`legal${k}Date`] = { mode: "edit", label: `Legal pages: the ${label} page's effective date (empty = today's)`, group: "Website: legal pages", type: "text", wording: true, rule: (v) => checkLegalDate(v) };
}
EXACT.termsLiveOn = { mode: "edit", label: "Legal pages: Terms and Conditions on the live website", group: "Website: legal pages", type: "bool" };
EXACT.termsSwitchScope = { mode: "edit", label: "Legal pages: what the Terms switch controls (website only, all four places, or separate switches)", group: "Website: legal pages", type: "choice", choices: ["website", "all", "separate"] };
EXACT.termsLivePayOn = { mode: "edit", label: "Legal pages: Terms box on the payment page (separate switches only)", group: "Website: legal pages", type: "bool" };
EXACT.termsLiveBookingOn = { mode: "edit", label: "Legal pages: Terms question on New booking (separate switches only)", group: "Website: legal pages", type: "bool" };
EXACT.termsLivePhoneOn = { mode: "edit", label: "Legal pages: Terms step on the phone line (separate switches only)", group: "Website: legal pages", type: "bool" };
EXACT.payReviewPageMode = { mode: "edit", label: "Payment link: straight to the secure card page while there is no Terms box (direct), or always our review page with the Setup box (review)", group: "Payments", type: "choice", choices: ["direct", "review"] };
EXACT.smsTermsLock = { mode: "edit", label: "Legal pages: lock the texting terms page (editable, locked, or Owner with typed confirm)", group: "Website: legal pages", type: "choice", choices: ["editable", "locked", "confirm"] };

/** Website plan item 68 (Abraham, Dec 2, 2026): the logo and the brand colors (Owner; previewed first; not words) */
EXACT.siteLogoUrl = { mode: "edit", label: "Business details: the logo (a secure link to a picture; empty = today's logo)", group: "Website: business details", type: "text", rule: (v) => checkLogoUrl(v) };
EXACT.siteColors = { mode: "edit", label: "Business details: the brand colors (name and code, one per line)", group: "Website: business details", type: "list", rule: (v) => checkColors(v) };

/** Website plan item 67 (Abraham, Dec 2, 2026): the Owner's own pages (customer words) */
EXACT.sitePages = { mode: "edit", label: "Your own pages (name | Title | on or off | menu or no menu, then the text; --- between pages)", group: "Website: pages", type: "list", wording: true, rule: (v) => checkSitePages(v) ?? placeholderPageOn(v) };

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

// "Secretary" is a role, not a secret (decided items A3 and A12: their settings were hidden from All Settings)
const SECRET = /(apikey|api_key|secret(?!ary)|token|password|pin$|webhook)/i;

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

/**
 * CLAUDE.md: Middletown is served but never shown on the public website (audit Dec 3, 2026). Every website words
 * setting refuses it when saved, on top of its own check; the ones below are not shown words (addresses, dates, the
 * list of towns not served, hidden hours names, the photo list's details), so they keep only their own check.
 */
const NOT_SHOWN_WEBSITE_TEXT = new Set(["siteAreaUnsupported", "siteHoursHidden", "siteMediaDetails", "siteLogoUploaded", "siteLogoUrl", "siteSectionBreaks", "siteSchemaPriceRange", "legalPrivacyDate", "legalTermsDate", "legalSmsTermsDate"]);
export const MIDDLETOWN_REFUSED = "Middletown is served but never shown on the website: please leave it out.";
function withNoMiddletown(key: string, group: string, type: ConfigType, def: unknown, rule: Rule | undefined): Rule | undefined {
  if (!group.startsWith("Website") || type !== "text" || NOT_SHOWN_WEBSITE_TEXT.has(key) || /\bmiddletown\b/i.test(String(def ?? ""))) return rule;
  return (v) => (/\bmiddletown\b/i.test(String(v)) ? MIDDLETOWN_REFUSED : rule ? rule(v) : null);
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
        rule: s.mode === "edit" ? withNoMiddletown(key, s.group, type, def, s.rule ?? ruleFor(type, s.min, s.max, s.choices)) : undefined,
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
/** P10: {"item number": pack size}, a whole number from 1 to 99 for each item. */
export function checkLaserPackSizes(v: string): string | null {
  if (!v.trim()) return null;
  try {
    const m = JSON.parse(v) as unknown;
    if (!m || typeof m !== "object" || Array.isArray(m)) return 'Write it as {"item number": pack size}.';
    for (const [k, n] of Object.entries(m as Record<string, unknown>)) if (!/^\d+$/.test(k) || !Number.isInteger(Number(n)) || Number(n) < 1 || Number(n) > 99) return `Item ${k}: the pack size is a whole number from 1 to 99.`;
    return null;
  } catch {
    return 'Write it as {"item number": pack size}.';
  }
}
/** Ocean balls price when booked alone: one "balls | dollars" per line. */
export function checkOceanAlonePrices(v: string): string | null {
  for (const line of v.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\d+)\s*\|\s*(\d+(?:\.\d{1,2})?)$/.exec(line);
    if (!m) return `"${line}": write the number of balls, a bar, then the price in dollars (for example 200 | 20).`;
  }
  return null;
}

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
