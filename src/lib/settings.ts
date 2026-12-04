import { rememberCodeSwitches } from "@/lib/code-switches";
import { and, eq } from "drizzle-orm";
import { SCHEMA_DEFAULTS } from "@/lib/site-schema";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME } from "@/lib/config";
import { DEFAULT_LOCATION, rememberLocation } from "@/lib/business-location";
import { rememberPaymentTiming } from "@/lib/payment-timing";
import { rememberPaOptions } from "@/lib/pa-options";
import { TIMER_DEFAULTS } from "@/lib/ivr/timers";
import { SITE_WORD_DEFAULTS } from "@/lib/site-words";
import { SEO_DEFAULTS } from "@/lib/site-seo";
import { HOME_SECTIONS_DEFAULT } from "@/lib/home-sections";
import { COLORS_DEFAULT_TEXT } from "@/lib/site-colors";
import { PREVIEW_BOTS_DEFAULT } from "@/lib/pay-link-bots";
import { HOLD_KINDS_DEFAULT } from "@/lib/held-email-kinds";
import { LANDING_DEFAULTS } from "@/lib/seo-landing-defaults";

/** Admin-editable settings with defaults. Stored in app_settings (key -> jsonb). */
export const SETTING_DEFAULTS = {
  smsForwardEnabled: true,
  /** Voicemail text alerts also carry the MP3 as an MMS (Abraham turned it on, Nov 10, 2026; sends once Twilio texting works). */
  voicemailMms: true,
  /** New plan 9C item 20 (Abraham, Dec 2, 2026): voicemail box choices (JSON, src/lib/vm-box-rules.ts); blank = today */
  vmBoxRules: "",
  /** Owner alerts (Abraham, Nov 9, 2026): a missed-call alert, and an email copy of every text to the hotline. */
  missedCallAlerts: true,
  // decided item A47 (Dec 1, 2026): names last name first; the alternative, first name first, is Off
  alertNamesFirstFirst: false,
  // Abraham, Nov 29, 2026, 12:15 AM: "Keep this device signed in" on the sign-in screen, per role (Owner can turn it off)
  keepSignedInOwner: true,
  keepSignedInOffice: true,
  keepSignedInDriver: true,
  /** Deep check A-07 (Dec 2, 2026): own choice per role made in Staff > Roles ("5:yes,7:no"); empty = base switch */
  keepSignedInRoles: "",
  /** Q55 (Abraham, Dec 1, 2026): wrong passwords in a row before the password sign-in locks (15 minutes) */
  signInPassTries: "5",
  /** Q55 (Abraham, Dec 1, 2026): wrong texted or emailed codes in 24 hours before the code sign-in locks (24 hours) */
  signInCodeTriesPerDay: "20",
  /** Item 43 (Abraham, Dec 2, 2026): the phone booking window (src/lib/phone-booking-window.ts). Today: 3 months, from today. */
  /** Item 42 (Abraham, Dec 2, 2026): Delivery settings > Rental days (src/lib/rental-days.ts). Blank = today's times. */
  /** Item 45 (Abraham, Dec 2, 2026): a prefix for order numbers (none to start; shown once connected and approved) */
  orderNumberPrefix: "",
  /** Item 65 (Abraham, Dec 2, 2026): business numbers (src/lib/business-numbers.ts). Blank = today's number. */
  /** Item 70 (Abraham, Dec 2, 2026): System status > Jobs (src/lib/job-settings.ts) */
  jobsOff: "[]",
  backupWeekday: "Sunday",
  voicemailKeepDays: "30",
  jobFailureEmails: "",
  businessHotline: "",
  infoAlertPhone: "",
  callbackCallerId: "",
  sharedNumbers: "[]",
  orderWatchNumbers: "",
  authAppOn: false, // decided item A35: password or a sent code (the decision); an authenticator app is the alternative (Owner and Secretary)
  reauthOn: false, // new plan EA-3: the password or PIN again before refunds, role changes and downloads; Off = as today
  reauthMinutes: "10", // new plan EA-3: how long a sign-in or a right password counts before it is asked again
  jobGuardOn: false, // new plan CR-3.2-4: timed jobs run one at a time and stop after repeated failures; Off = as today
  jobStopAfterFails: "3", // new plan CR-3.2-4: failed runs in a row before a job is Stopped
  authAppSecrets: "", // decided item A35: each person's authenticator key, encrypted (set up under My Account; never shown in All Settings)
  staffSendNowOn: false, // decided item A44: held texts and info@ emails wait until after Shabbos or Yom Tov (the decision); the Owner's Send Now is the alternative
  deliveryFreeTextOn: false, // decided item A42: template texts only (the decision); a driver's own words after the Owner's OK is the alternative
  driverActionIdsOn: false, // new plan EA-13: a driver button press sent twice is done once; Off = as today
  photoTypesOn: false, // new plan CR-12-9: each delivery photo gets a type (Setup, Condition, Damage, Other), and a photo resent with the same upload id is saved once (Main proof ED-18, migration 0192); Off = not asked
  problemTypesOn: false, // new plan CR-2-9 + EA-12: drivers pick the kind of problem; office list; injury words Owner only; Off = free text only
  payQrOn: false, // new plan CR-8-2: a QR code of the pay link on the Admin order page; Off = no QR
  returnChecklistOn: false, // new plan CR-12-7: pickup return checklist per unit (Returned, Damaged, Missing); Off = no checklist
  runningLateButton: "", // delivery idea #5 (Dec 4, 2026): one-tap Running Late text on a stop; "" = Off (today), "delay" = the approved Delivery delay words, custom.cN = the Owner's own driver text
  runningLateMinutes: "15, 30, 45, 60", // delivery idea #5: the minute choices when the words have {minutes}
  runningLateChannel: "text", // delivery idea #5: text (email only without text consent, as today), email, or both
  runningLateMaxPerStop: "2", // delivery idea #5: Running Late sends per stop per day (1 to 5)
  runningLateWho: "all", // delivery idea #5: all (the stop's driver, Owner, Secretary) or office (Owner and Secretary)
  driverMileageMode: "off", // delivery idea #7 (Dec 4, 2026): miles from the Delivery screen into the Books mileage log; off (today), miles, or odometer
  driverMileageVehicles: "", // delivery idea #7: the vehicles to choose from, one per line (empty = none asked)
  driverMileageDays: "1", // delivery idea #7: how many days back a trip may be dated (0 = today only, up to 7)
  problemAlertPhotos: "off", // delivery idea #4 (Dec 4, 2026): the stop's photos with the Owner's problem email; off (today), links, attach
  problemAlertPhotoKinds: "all", // delivery idea #4: all the stop's photos, or damage (only photos marked Damage; needs photoTypesOn)
  problemPhotoRequired: false, // delivery idea #4: a problem report (or a unit marked Damaged at pickup) needs a photo first; Off = today
  deliveryPhotoRequiredKind: "any", // delivery idea #2 (Dec 4, 2026): with Photo Required on, any photo (today) or typed (Setup at delivery, Condition or Damage at pickup; needs photoTypesOn)
  orderCoordinatorOn: false, // new plan A314 project coordinator across many orders
  leadFlagsOn: false, // new plan A323 colored attention flags on orders and website inquiries
  leadFlagList: "Call Back: red\nWaiting on Customer: yellow\nImportant: green", // new plan A323 the Owner's flag names and colors, one a line
  orderTbdOn: false, // new plan A336 delivery or pickup time To Be Decided (staff only)
  incompleteOrdersOn: false, // new plan A352 list of checkouts started but not finished (read only)
  autoCheckInOn: false, // new plan A461 list delivered orders whose pickup day passed (Run Check-in)
  autoCheckInMarkOn: false, // new plan A461 second switch: Run Check-in marks those orders Picked Up
  autoCheckInDays: "2", // new plan A461 days after the pickup day before an order is listed
  pickupSheetOn: false, // new plan A581 printable customer pickup sheet
  salesRepsOn: false, // new plan A313 A634 sales rep on orders and each rep's leads
  orderDuplicateOn: false, // new plan A293 Duplicate Order: New Booking filled from an old order's chosen parts
  orderTemplatesOn: false, // new plan A294 order templates: a named set of items loaded on New Booking
  ordersColumnsPickOn: false, // new plan A346 choose which columns the Orders list shows
  ordersSavedViewsOn: false, // new plan A347 saved views of the Orders list per staff member
  ordersTermsFilterOn: false, // new plan A351 filter the Orders list by Terms signed or not
  ordersDueColumnOn: false, // new plan A765 Amount Due column on the Orders list
  ordersBulkOn: false, // new plan A349 bulk team note or to-do on ticked orders, show only ticked
  screenLabelsOn: false, // new plan A837 rename words on the Admin screens (for example Quote to Estimate)
  screenLabelRenames: "", // new plan A837 the renames, one Old = New a line
  sunsetDefaultOn: false, // new plan A306 default time at sunset in Event Details
  sunsetLeadMinutes: "0", // new plan A306 minutes before sunset for the Arrive By default
  serviceToItemOn: false, // new plan A301 make a Catalog item from a custom line
  pullOnlyOn: false, // new plan A303 things to bring that are not charged
  pullSheetOn: false, // new plan A448 pull sheet page with stages, close, categories, team member, export, report
  pullStages: "", // new plan A449 the pull sheet stages, one a line
  pullKits: "", // new plan A457 packing list templates, Item = things that go with it
  pullSheetImageSize: "none", // new plan A455 item picture size on the pull sheet
  pullSplitMultiples: false, // new plan A577 list multiples one by one on the pull sheet
  staffShiftsOn: false, // new plan A615 workers ask for open stops or trade their stops, the office approves
  staffTimeOffOn: false, // new plan A619 time-off requests
  staffTrainingOn: false, // new plan A627 training items with a quiz question
  staffTrainingList: "", // new plan A627 Title | Question | Answer, one a line
  staffSafetyOn: false, // new plan A628 safety records per worker with dates that run out
  staffSurveyOn: false, // new plan A629 manager post-event survey per order
  browserAlertsOn: false, // new plan A526 browser pop-up for a new website order or inquiry while Admin is open
  staffEventReportOn: false, // new plan A630 worker event report per order
  staffPositionsOn: false, // new plan A632 positions list and each worker's position
  staffPositions: "", // new plan A632 the positions, one a line
  timeClockOn: false, // new plan A620 time clock, clock in and out and breaks, hours per week
  driverPayOn: false, // new plan A624 driver pay sheet per delivery and pickup
  mileagePayOn: false, // new plan A625 mileage pay sheet from the mileage log
  workerTipsOn: false, // new plan A626 tips paid to workers, entered by hand
  itemExtrasOn: false, // new plan A195 A198 A216 A222 CR-4-6 CR-5.4-1 staff details per item
  itemFieldList: "", // new plan A198 own field names for items, one a line
  itemDuplicateOn: false, // new plan A234 duplicate an item
  itemImportOn: false, // new plan A232 add items from spreadsheet rows
  itemBulkOn: false, // new plan A233 bulk edit items: category, turn off, add a tag
  itemTotalsOn: false, // new plan A771 totals under the item list
  catParentsOn: false, // new plan A191 parent categories (sub-categories) in Admin
  catCollectionsOn: false, // new plan A194 collections (hand-picked item sets) in Admin
  catGiftCardOn: false, // new plan A215 gift card sale item mark (record only)
  catVideoOn: false, // new plan A218 a video link per item (staff details)
  catPhotoCropOn: false, // new plan A220 photo crop settings (focus point and zoom) per item
  catBadgesOn: false, // new plan A224 badge per item (New, Popular or the Owner's words)
  catExportOn: false, // new plan A236 download the item list as a spreadsheet file
  catStaffOnlyOn: false, // new plan A238 Staff Only items left off the website
  signDocsOn: false, // new plan WF-168 CR-B107 CR-B108 CR-B125 A388-A412 A340-A342 documents to sign
  docMarksOn: false, // new plan A405 bold and highlight marks in documents and terms
  calendarRevenueOn: false, // new plan A369 daily sales on the Calendar
  calendarJobsOn: false, // new plan A370 coloured job counts per day
  calendarHoverParts: "", // new plan A371 what the Calendar hover shows
  calendarConflictsOn: false, // new plan A372 over-booked mark on the Calendar
  parkEventsOn: false, // new plan A367 park events mark
  parkPlaces: "", // new plan A367 park names, one a line
  dashboardRolePresetsOn: false, // new plan A378 ready dashboards per role
  dashboardRolePresets: "", // new plan A378 role: card, card lines
  chartShareOn: false, // new plan A380 download chart numbers
  deliveryReportOn: false, // new plan ED-28 delivery report
  quoteToolsOn: false, // new plan CR-B56 CR-B57 A302 A414 A421-A424 A428 A429 quote tools
  quoteExpiryDays: "0", // new plan A421 days a quote stays open
  quoteExpiryFrom: "first", // new plan A421 count from first or latest send
  quoteReminderDays: "0", // new plan A422 days before the end to remind
  quoteExpiryLineDraft: "", // new plan A424 draft expiry line for the quote email
  quoteAcceptOnlineOn: false, // new plan A413 A415 A426 accept a quote online (conflict with Part 0: Off)
  quoteExpiryListOn: false, // new plan A425 every open quote with its end date, soonest first
  quoteHoldsInquiryOn: false, // new plan A427 a quote holds a website inquiry
  eventPlanFormOn: false, // new plan A430 customer event planning form on the quote link (draft words)
  scanOn: false, // new plan A278-A289 CR-B104 ED-15 A849 scanning and labels
  routePlannerOn: false, // new plan WF-146 CR-B98 CR-B100 CR-B101 CR-B127 A543-A588 route planner
  routeAvgMph: "30", // new plan A587 average speed for drive estimates
  routeRoadFactor: "1.3", // new plan A587 straight line to road miles
  routeStopMinutes: "20", // new plan A559 default minutes on site
  routeSkipVehicles: "", // new plan A549 vehicles left out of the one-click order
  vehicleWeightLimits: "", // new plan A553 vehicle weight limits
  vehicleFuel: "", // new plan A554 fuel per vehicle
  routeMapVia: "grid" as "grid" | "link" | "embed", // Admin idea #6 (Dec 4, 2026): grid (today), link (free Google Maps link), embed (Google map, needs a key)
  routeGoogleTimesOn: false, // Admin idea #6: PAID Google Routes drive-time check, about $0.005 a check; Off = estimates only
  routeCostPerMile: "", // new plan CR-B127 cost per mile estimate
  dailyDeliveryLimit: "0", // new plan A588 daily delivery limit warning
  orderLostOn: false, // new plan A331 mark an order lost with a reason
  orderChecklistOn: false, // new plan A324 color-coded checklist on each order
  recordFilesOn: false, // new plan A318 / A319 / A477 files on an order or a customer
  orderThreadOn: false, // new plan A317 / A522 team notes thread on each order
  unitConflictsOn: false, // new plan CR-A-253: a Conflicts list on Equipment Units (bookings short of a unit); Off = not shown
  quoteSendOn: false, // decided item A19: the Quote tab is read only (the decision); emailing it is the alternative
  quoteSubjectDraft: "", // decided item A19: the quote email subject (customer words, draft until approved)
  quoteWordsDraft: "", // decided item A19: the quote email words (customer words, draft until approved)
  quoteWordsApproved: false, // decided item A19: the Owner approved the subject and words above
  calendarMonthView: false, // decided item A17: week rows (the decision); whole months is the alternative
  ownerPastDayBooking: false, // decided item A17: past days can't be booked (the decision); Owner only, logged, is the alternative
  dashboardPerUser: false, // decided item A13: one Dashboard for everyone (the decision); per-user layouts are the alternative
  dashboardCardsByUser: "", // decided item A13: each person's own Cards Shown (JSON by user id), used only while dashboardPerUser is on
  menuOrder: "", // decided item A12: empty = the decided menu order
  menuHideSecretary: "", // decided item A12: menu entries hidden for the Secretary (empty = none)
  menuHideDelivery: "", // decided item A12: menu entries hidden for Delivery staff (empty = none)
  explicitSave: false, // decided item A5: changes save at once (the decision); a Save button is the alternative
  switchStyle: "pill", // decided item A4: the two-button pill (the decision); "toggle" is the alternative
  infoTextMode: "each", // decided item A25: a text for each info@ email (the decision); digest / daily are the alternatives // decided item A34: the Owner's watch list of numbers (empty = Off)
  /** Item 64 (Abraham, Dec 2, 2026): sign-in numbers and ways for each role (src/lib/sign-in-rules.ts). Blank = today. */
  signInLockMinutes: "15",
  signInCodeMinutes: "10",
  signInCodeTries: "5",
  signInSessionHours: "12",
  /** Deep check A-29 (Dec 2, 2026): the shortest staff password (10 to start; never fewer) */
  signInMinChars: "10",
  /** Deep check A-29 (Dec 2, 2026): the API Keys page: minutes open with no activity, wrong tries, minutes locked */
  keysUnlockMinutes: "10",
  keysTries: "5",
  keysLockMinutes: "30",
  signInCodeSends: "5",
  signInWays: "{}",
  /** Item 44 (Abraham, Dec 2, 2026): statuses, stages and conditions: order, off, added (src/lib/status-lists.ts) */
  statusLists: "{}",
  /** Item 73 (Abraham, Dec 2, 2026): pronunciations for the live voice; empty = today's two (src/lib/pronunciation.ts) */
  pronunciations: "",
  /** Item 72 (Abraham, Dec 2, 2026): Bookkeeping numbers (src/lib/books-settings.ts). Empty = today's. */
  /** Item 71 (Abraham, Dec 2, 2026): reports made on the Reports page (src/lib/custom-reports.ts) */
  customReports: "[]",
  customBookReports: "[]",
  /** Draft customer words waiting for Abraham's OK, and the approved copy (src/lib/draft-words.ts). Empty to start. */
  depositWordsDraft: "",
  depositWords: "",
  depositBalanceWordsDraft: "",
  depositBalanceWords: "",
  receiptRefWordsDraft: "", // Books P2-13: draft line for the receipt (transaction number and balance)
  receiptRefWords: "", // Books P2-13: approved line (empty = no line)
  orderPrefixWordsDraft: "",
  orderPrefixWords: "",
  booksAgingDays: "",
  booksBankMatchDays: "5",
  /** Books audit Dec 2, 2026: towns added to the sales tax county list, one county per line ("Rockland: Hillcrest"). Empty = the built-in list. */
  booksCountyTowns: "",
  books1099Cents: "",
  books1099AccountantOk: "",
  /** "annual" only with booksTaxAccountantOk "yes"; empty = New York's quarterly periods (src/lib/books-settings.ts). */
  booksSalesTaxFrequency: "",
  booksTaxAccountantOk: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPnlPercent: "",
  booksReceiptCamera: "",
  booksItemCostCategories: "",
  booksByItemOrder: "",
  booksRptVendors: "",
  booksYearEndPdf: "",
  booksCashByStaff: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksGiftSoldFrom: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDepositLateDays: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDocNamedTerms: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksQuoteValidDays: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksExpectedWindow: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTimeClockSelf: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksContractRemindDays: "",
  booksCostScenarios: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksOrderListDue: "",
  booksRptFulfillment: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksIncomeByCategory: "",
  booksPoExport: "",
  booksTaxOverrideFlag: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTimeClock: "",
  booksStaffItemCost: "",
  booksCommissions: "",
  booksContractorSplit: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPdfAttach: "",
  booksRptInventory: "",
  booksDocItemPhotos: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDocPriceQty: "",
  booksDocDescriptions: "",
  booksDocEventInfo: "",
  booksDocSender: "",
  booksDocCustomFields: "",
  booksDocLanguage: "",
  booksDocWordsApproved: "",
  booksUsageAlerts: "",
  booksUsageAlertLevels: "",
  booksCostPackets: "",
  booksGiftCards: "",
  booksTipSplit: "",
  booksVendorContracts: "",
  booksVendorEmails: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksLocations: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBankFeed: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksAccountingSync: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRptPay: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRetentionRemove: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTaxIds: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTelecomTwilio: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSupplierCredits: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksUnitValuesWho: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksAlertsEmail: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksQbDiscountLines: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDailyReconInvoices: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSettingsWho: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDuplicateDays: "",
  booksDuplicatePayDays: "",
  booksUnusualExpense: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksFreeToSpendDays: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksYearCloseExtra: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRenewRemindDays: "",
  booksAlertsDays: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksChargebackRemindDays: "",
  booksExemptRemindDays: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksChargebackEvidence: "",
  booksEquipmentConditions: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksProfitBy: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksReportEmails: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksReceiptText: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMilestones: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksGoals: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksAlertsOver: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMonthEndPackage: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksVehicleCategories: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSeasonReport: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPayback: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksEquipmentDetails: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksImportUndo: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksWorkerRecords: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksReview1099: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBillLines: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksAccountPanel: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksChargebackCases: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksStatementStyles: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksExemptReview: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksInvoiceTracking: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksQuoteExpiry: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksCustomerGroups: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRetentionYears: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksHealthCheck: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksUseTaxCategories: "",
  booksUseTaxRate: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTaxFilingDetails: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSupplies: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksCashCount: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDisasterExport: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPlanning: "",
  booksBudget: "",
  booksCashCushion: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTaxChecklist: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRecords: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDuplicateBills: "",
  booksBillApprovalOver: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBankLineTools: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBankFileDetails: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSetupHelper: "",
  booksProtectAccounts: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksLegalName: "",
  booksDba: "",
  booksBusinessAddress: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksEntryStatus: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksConfirmAgain: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksCloseChecklist: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRestoreTest: "",
  booksRestoreTestedOn: "",
  booksBackupPlan: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRptRouteCost: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRptKpi: "",
  booksRptTelecom: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRptJobCost: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRptOverdue: "",
  booksRptFeesTips: "",
  booksRptYearCompare: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRptCustomers: "",
  booksRptTowns: "",
  booksRptStaff: "",
  booksRptItems: "",
  booksRptExpected: "",
  booksRptOverpaid: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBusinessReports: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksUnitValues: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDocCategories: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBookkeeperRole: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMoneyDashboard: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMoneyExceptions: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDepositRecognition: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMoneyGuard: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMatchSuggestions: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksReconciliation: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBankFileTypes: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPaidServices: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksRefundApproval: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksInvoiceFooter: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksInvoiceTermsLine: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksInvoiceStreet: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSimpleMode: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksDepositCategory: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksMissingOrders: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksOverpaymentCustom: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksOverpaymentName: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksChartLock: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksNotSalesCategories: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksInterestOwnerMoney: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksExtraKinds: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksEntryKinds: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTaxPeriodEdit: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPhoneCardCustom: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksPhoneCardWord: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksReceiptOver: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTrackDeposits: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksOverpaidExtra: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksBankBalance: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksInvoicePrefixes: "",
  booksInvoiceYear: "",
  booksLateFee: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  taxRoundPerBooking: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksTaxBasis: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksCorrectionDate: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksQuickbooksAccounts: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSolaMatchTolerance: "",
  booksSolaBatchDays: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksSolaFees: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksReuseExemptCert: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksFilesBackup: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  salesTaxByCounty: "",
  salesTaxCountyRates: "",
  /** Books deep check (Dec 3, 2026): Books Options (src/lib/books-options.ts); empty = today. */
  booksOptionsAccountantOk: "",
  booksCancelFeeTax: "",
  booksEstimatedTax: "",
  booksMoveDueDates: "",
  booksGovHolidays: "",
  booksCountyTownsAll: "",
  /** Item 46 (Abraham, Dec 2, 2026): a deposit confirms the order (src/lib/deposit-rules.ts). Off to start, as today. */
  depositOn: "no",
  depositKind: "percent",
  depositValue: "50",
  depositBalanceDaysBefore: "0",
  rentalDeliveryWindow: "",
  rentalPickupBy: "",
  rentalSameDayReuse: "yes",
  rentalPickupRules: "{}",
  rentalTypeTimes: "{}",
  phoneBookAheadMonths: "3",
  phoneBookAheadDays: "",
  phoneBookEarliestDays: "0",
  phoneBookWindowByCategory: "{}",
  // An alert to the Owner when a device signs in for the first time (held over Shabbes and Yom Tov)
  newDeviceAlertOn: true,
  incomingTextEmail: true,
  smsForwardPhone: "",
  smsHelpReplyEnabled: true,
  smsHelpText: `${BUSINESS_NAME}: For help, call (845) 777-7585 or email info@hupupattractions.com. Msg & data rates may apply. Reply STOP to opt out.`,
  supportPhone: "",
  /* Checkout pricing (Abram's decisions; editable in admin). Lists are one place per line. */
  deliveryFeeKjCents: "1000",
  /**
   * Delivery pricing (Abraham, Nov 27, 2026, 10:13-10:30 AM ET; src/lib/delivery-flat.ts): ONE flat charge per booking.
   * Bounce houses, laser tag (wins when on the booking) and the first paddle boat, each inside / outside Kiryas Joel;
   * ocean balls free; each extra paddle boat adds the extra-boat amount (on); "Add $5 for each extra item" for every
   * item is off by default (its amount is deliveryExtraItemCents).
   */
  deliveryBounceKjCents: "1000",
  deliveryBounceOutCents: "1500",
  deliveryLaserKjCents: "1500",
  deliveryLaserOutCents: "2000",
  deliveryPaddleKjCents: "1000",
  deliveryPaddleOutCents: "1500",
  deliveryExtraBoatOn: true,
  deliveryExtraBoatCents: "500",
  deliveryExtraItemOn: false,
  deliveryExtraItemCents: "500",
  /** Abraham, Nov 27, 2026, 1:20 AM: which settings and prices are spoken inside which recordings (JSON; empty = the
   *  starting list), and the slots that need a new recording because one of them changed (filled in automatically) */
  recordingLinks: "",
  recordingFlags: "[]",
  recordingAlertEmailOn: true, // decided item A11: the alert email (On); Off = the Owner's banner only
  /** Abraham, Nov 30, 2026, 10:17 PM ET: the value each slot's whole recording was made with ("<slot>|<source>" -> raw
   *  value). While the setting still equals it, the whole recording plays; filled in automatically */
  recordingValues: "{}",
  deliveryFeeAreaCents: "1500",
  /** New plan item 57 (Dec 2, 2026), Delivery settings: zones on or off, their order and prices (JSON,
   *  src/lib/delivery-zone-list.ts); the map link (empty = today's map); how close to a zone line counts as on it
   *  (meters); the counties served outside every zone (Census codes, empty = Orange County, NY only). Empty = today. */
  deliveryZoneList: "",
  deliveryMapUrl: "",
  zoneLineMeters: "10",
  deliveryCounties: "",
  /** Anywhere else in Orange County (outside every colored area on the map), Owner-editable (Abraham, Nov 17, 2026). */
  deliveryFeeOutsideCents: "2000",
  /**
   * Free delivery promo (Abraham, Nov 17, 2026), Owner only, off by default. While on (and today is within the dates,
   * Eastern time; a blank date is open-ended): Kiryas Joel free, the nearby towns $10. The $20 zone keeps its price.
   */
  deliveryPromoOn: false,
  /**
   * Laser tag: every third set half price (Abraham, Nov 25, 2026, 4:03 PM; replaces the old laser offer
   * switch). ON: every 3rd full set (maze + guns) and every 3rd extra gun set is half price, counted apart.
   */
  laserThirdSetHalfOn: true,
  /** Offers (Abraham, Nov 17, 2026), Owner on/off, all off until he switches them on. They never combine. */
  offerThuSunOn: false,
  // The Offers page intro line (Abraham, Nov 26, 2026), editable on that page
  offersIntro: "Turn each offer on or off here. Customers only get the offers that are on.",
  offerFourthSundayOn: false,
  /**
   * Catalog by text (Abraham, Nov 17, 2026): two messages, picture 1 with the catalog words, then picture 2 alone.
   * Owner uploads them in Admin, Catalog. Blank = the words only, as before.
   */
  catalogTextPicture1: "",
  // Music (Abraham, Nov 17, 2026): the songs (ids, in order) for each place; empty = no music there
  musicStaffWait: "",
  /** Abraham, Nov 27, 2026, 1:20 AM: hold music while staff are rung (staff phones then show the hotline number) */
  staffHoldMusicOn: true, // P29 (Abraham, Dec 3, 2026): on once the staff wait rules passed their tests
  staffWaitP29: true, // P29: music at once, one staff phone at a time (Admin timers), then voicemail; off = the waits before
  // Email signature (Abraham, Nov 17, 2026): empty = the approved default (src/lib/email-brand.ts)
  emailSignature: "",
  /** New plan item 38 (Dec 2, 2026): General Settings > Email look (JSON, src/lib/email-look.ts). Empty = today's look. */
  emailLook: "",
  // Catalog email (Abraham, Nov 17, 2026): the catalog's name (added to the subject) and attach the PDF automatically
  catalogName: "",
  // Mailing address at the bottom of promotional emails (Abraham will give it; blank until then)
  emailMailingAddress: "",
  // Catalog by text (Abraham, Nov 17, 2026, item 14): the photos in order, each with its own text (JSON list)
  catalogTextItems: "",
  // When a catalog by text was asked for but no catalog photos are in Admin (Nov 18, 2026): shown on Catalog email & text
  catalogTextMissingAt: "",
  catalogAutoAttach: true,
  // Catalog email wording, edited by the Owner (Abraham, Nov 17, 2026). Blank = the approved wording. {Catalog Name} is filled in.
  catalogEmailSubjectText: "",
  catalogEmailBodyText: "",
  musicPayConnect: "",
  /** New plan 9B (Abraham, Dec 2, 2026): each music place's rules (JSON, src/lib/music-places.ts); blank = today's behavior */
  musicPlaceRules: "",
  /** Batch 4 (Abraham, Nov 25, 2026): two separate payment-link holds. Links sent from the phone line: 10 minutes.
   * Links staff send from Admin New booking: 25 minutes. The spoken and texted wording says these times. */
  /** Abraham, Nov 25, 2026, 12:36: household names spoken live 10 percent faster (Google speaking rate). */
  nameSpeakingRate: "1.1",
  phoneLinkHoldMinutes: "10",
  /** The payment-link timer (Abraham, Nov 30, 2026, 10:34 / 10:38 / 10:39 PM ET; src/lib/late-payment.ts payTimer) */
  payStartMinutes: "5",
  // Item 60 (Abraham, Dec 2, 2026): the start-paying minutes once per link (false, Q17 as before) or each time
  payStartEachTime: false,
  payAddMinutes: "3",
  payAddMaxUses: "2",
  payAddWarnMinutes: "1",
  payDeclineMinutes: "10",
  /** Pricing audit open questions (PA items, Dec 3, 2026; src/lib/pa-options.ts): each starts at today's behavior */
  phoneDiscountSay: "always", // PA-07: box 156 for every customer discount (or percent ones only, or Admin only)
  offerWordsOnNumberChange: "fixed", // PA-08: offer words stay as written when an offer number changes
  laserPackMultiDay: "kept", // PA-09: the laser pack price on a booking of several days
  phoneSaysWhichDiscount: "nothing", // PA-10: the phone does not say which discount was used (draft lines)
  laserPackOldSwitch: "today", // PA-11: the old third pack switch turns the every Nth pack price on or off
  paddleBoatPriceMode: "today", // PA-12: the Admin price, else the catalog price
  paddlePriceMismatchWarn: false, // PA-12: Admin warning when the catalog price is not the price charged
  discountEndRule: "drop", // PA-17: a customer discount past its end date drops off when the order is priced again
  mutzeOverHundredScope: "rentals", // PA-18: a Mutze Shabbos price over 100 percent covers the rentals only
  holidayDeliveryPromo: "allowed", // PA-19: the free delivery promo also runs in Chanukah and Chol Hamoed weeks
  deliveryOtherPrice: "bounce", // PA-20: "Other" catalog items are delivered at the bounce house price
  deliveryOtherKjCents: "1000", // PA-20: their own price in Kiryas Joel (only with "own")
  deliveryOtherOutCents: "1500", // PA-20: their own price outside Kiryas Joel (only with "own")
  deliveryLaserPackExtra: "each", // PA-21: every laser set and pack counts for the extra item amount
  deliveryTwoZonePhoneWords: "", // WF-31: what phone key 7 says about delivery while the two-zone fee is on (empty = nothing; no unapproved words)
  deliveryTwoZoneSiteWords: "", // WF-31: the website delivery charges words while the two-zone fee is on (empty = the box is not shown; no unapproved words)
  deliveryTwoZoneOceanFree: false, // WF-31 open question for Abraham: with the two-zone fee on, an ocean balls only booking stays free (Off = it pays the zone fee)
  deliveryTwoZoneOnly: false, // WF-31 (Main's plan, Dec 3, 2026): one two-zone delivery fee per booking (Off = today's per-item rules)
  deliveryRulesOn: false, // new plan WF-30 (Main, Dec 3, 2026): the Owner's ZIP and town delivery rules are checked first (Off = today's map and item rules)
  deliveryRulesOnly: false, // WF-30: with the rules on, an address that fits no rule gets no automatic price (Off = today's map steps price it)
  deliveryRules: "", // WF-30: one rule per line, "ZIP 10950: $12" or "Town Harriman: $18.50" (blank = none)
  deliveryDistanceBandsOn: false, // WF-30: distance bands need a paid map service: locked off (placeholder)
  deliveryPromoWaivesExtraItem: false, // PA-21: the promo does not waive the extra item amount
  setupCountRule: "all", // PA-22: Setup counts every item by quantity
  setupDaysRule: "firstUnpaidDay", // PA-22: one Setup line on the first day still waiting for payment
  feeAddOncePerOrder: false, // PA-23: staff may add the same added fee to an order again
  addedFeesAutomatic: "waiting", // PA-23: Every Order and Between Two Dates fees wait to be connected
  secondDayLineDate: "today", // PA-26: the date on the second-day line as today
  friMutzeFactorWords: "fixed", // PA-27: Friday plus Mutze Shabbos words as today
  mutzeDeliveryLabel: "today", // PA-29: "Mutze Shabbos, delivery from 8:10 PM" as today
  mutzeDeliveryLabelDraft: "Mutze Shabbos delivery: from {time}", // PA-29: draft words (not used until chosen)
  /** Payments decisions Y1-Y20 (section A, Dec 3, 2026; src/lib/y-options.ts): each starts at today's behavior */
  deliveryPriceBase: "flat", // Y1: one flat delivery charge by item kind (map = the zone price on the delivery map)
  deliveryChargeDays: "perOrder", // Y1: one delivery charge per booking (perDay = on every day)
  deliveryFreeOverCents: "0", // Y1: free delivery from this rentals amount (0 = off)
  deliveryCustomerCents: "", // Y1: a customer's own delivery price by phone number (blank = none)
  deliveryOwnerOverrideOn: false, // Y2: the Owner may set an order's delivery price by hand, with a reason
  zoneLinePrice: "lower", // Y2: a house on a zone line pays the lower price
  fourthSundayDeliveryTimes: "1", // Y3: the free 4th Sunday's delivery at the usual price
  fourthSundayFreeDelivery: false, // Y4: the free 4th Sunday does not make delivery free
  fourthSundayReward: "free", // Y4: the 4th Sunday's rental is free (percent = a percent off)
  fourthSundayPercent: "50", // Y4: the percent off (only with "percent")
  fourthSundayFrom: "", // Y4: the free 4th Sunday from this date (blank = always)
  fourthSundayTo: "", // Y4: until this date (blank = always)
  officeDiscountMaxPercent: "0", // Y6: 0 = only the Owner gives discounts
  promoCodesOn: false, // Y6: coupon codes from the Discounts page are not checked (no box for customers yet)
  dollarDiscountDays: "perDay", // Y7: a dollar customer discount comes off each day order, as the code does today
  laserPackCount: "perGroup", // Y8: gun sets and full sets are each counted on their own for the every Nth pack
  laserPackHolidayOff: false, // Y8: the every Nth pack price stays on in Chanukah and Chol Hamoed
  paddleTierTable: "", // Y10: blank = the two paddle boat prices
  oceanSecondDay: "halfOff", // Y12: ocean balls' second day at half off
  twoDayAddons: "fullDays", // Y13: two full days for every item
  shabbosTimesByCategory: "", // Y14: times by category for a closed day kept from the day before (blank = the one number)
  friMutzeDates: "", // Y15: blank = today's Friday plus Mutze Shabbos rule
  closedDayTimesByType: "", // Y17: times by item type for a closed day (blank = the one number)
  thuSunRepriceOn: false, // Y18: the Owner's reprice of unpaid Thursday to Sunday bookings is hidden
  setupPriceByCategory: "", // Y19: Setup price per item by category (blank = first plus additional)
  salesTaxNewPercent: "", // Y20: a new sales tax rate (blank = off)
  salesTaxNewFrom: "", // Y20: from this date
  deliveryTaxFree: false, // Y20: delivery is taxed
  untaxedItems: "", // Books B4: catalog items with no sales tax (blank = every item taxed)
  taxCategoriesOn: false, // new plan WF-34 (Main, Dec 3, 2026): tax categories on catalog items (Off = every item taxed as today, apart from untaxedItems)
  taxCategoryList: "", // WF-34: the tax categories, one per line "Name: taxed" or "Name: not taxed" (blank = Taxable: taxed, Non-Taxable: not taxed)
  cardApprovedKeepMinutes: "60",
  solaAutoMatchOn: true, // Abraham, Dec 3, 2026, 10:46 AM ET (decided): a Card Approved order is matched to its Sola sale right away, by Sola's reference
  websiteLinkHoldMinutes: "", // Y23: website payment link hold (blank = as today, the phone hold)
  payReopenHolidayOverrides: "", // Y26: per closure "name = minutes" or "name = nextMorning" (blank = as today)
  payRefusedShabbesOrder: "payAfter", // Y28: payAfter (today) or cancel
  payLinkNumberAfterPayment: false, // Y29: Off = the order number in the link text and email (today)
  payLinkNoNumberTextDraft: "", // Y29: draft words, used only with the switch On
  payLinkNoNumberSubjectDraft: "", // Y29: draft email subject, used only with the switch On
  payLinkStarMainMenu: false, // Y30: Off = star goes back to the card payment offer (today)
  payLinkPrefillSkip: "", // Y32: fields left blank on the card page (blank = everything prefilled, today)
  payLinkBillingBox: "unchecked", // Y33: unchecked (today), prechecked or hidden
  paidPendingPage: false, // Y34: Off = today's page before the approval is recorded
  paidPendingWordsDraft: "", // Y34: draft words for the pending page (empty = today's page even when On)
  hangupAutoVoid: false, // Y37: MONEY, Owner only, Off: never voids
  cardApprovedCountsPaid: false, // Y38: Off = Card Approved is not counted in the balance (today)
  solaPhonePayOwnerNumberOnly: false,
  solaSweepLookbackDays: "45",
  previewNoMoney: false,
  paymentExceptionsOn: false, // Website-First p5/p7: the Payment Exceptions List and its Dashboard card (Off = today)
  paymentExceptionsDays: "30", // audit (Dec 3, 2026): how many days back the Payment Exceptions List and its card look (1 to 365)
  paymentExceptionsStuckMinutes: "10", // audit (Dec 3, 2026): a refund still sending, or a Stripe notice still being handled, after this many minutes is listed (1 to 1440)
  bridgeVoidUnderGuard: false, // question (a), Dec 3, 2026: the admin-key Sola void tool also stops while the Money Guard is on (Off = today: not guarded)
  depositBalanceByLink: false, // B-20 gap: the balance after a deposit paid by the payment link (Off = today: not payable by link)
  depositSplitRule: "firstDay", // B-20: a set-dollar deposit over several days, by each day's total; leftover cent on the first day (Books)
  receiptRefLineOn: false, // Books P2-13: the receipt shows the transaction number and the balance left (Off = today)
  phoneDepositOn: false, // B-20 phone: the phone card payment takes the deposit (Off = today: the full amount; needs the spoken deposit line approved)
  paymentPlanOn: false, // NEW PLAN Phase 1: payment plans in parts, Owner only (Off = today: no plans)
  paymentPlanLinkPart: false, // question (c), Dec 3, 2026: while a plan is active, the payment link takes the next part (Off = today: the whole balance)
  /** Payment reminder emails (Complete Rental System #75-#79): Off to start; messages only, never a charge (src/lib/payment-reminders.ts) */
  paymentRemindersOn: false,
  paymentReminderDays: "3,1",
  paymentReminderMax: "2",
  paymentReminderBeforeDeposit: "balance", // question (b), Dec 3, 2026: before the deposit is paid, {balance} is the whole balance (today) or the deposit still missing
  paymentReminderSubjectDraft: "",
  paymentReminderSubject: "",
  paymentReminderWordsDraft: "",
  paymentReminderWords: "",
  offlineBankTransferOn: false, // Website-First p7: Bank Transfer offered when recording a payment by hand (Off = today)
  offlineReferenceRequired: "never", // never (today) | checkAndBank | allOffline
  offlineAwaitingReview: false, // Off = today: no review mark on payments recorded by hand
  refundReasonRequired: false,
  payWindowEndRule: "end",
  liveRefundsWho: "permitted",
  everyVoidWaitsForOwner: false, // Payments Q5: the system's own Sola voids wait for the Owner (Off = today: they void as decided before)
  payLinkQrOn: false, // Payments second step: the order's payment link as a QR code on the Admin order page (Off = today)
  solaWaitBeforeDeclineOn: false, // Abraham, Dec 3, 2026, 3:19 PM ET: wait for Sola (hold music, looks every 2 s) before the not-approved line (Off = today)
  solaWaitBeforeDeclineSeconds: "15", // how long that wait may last (5 to 60 seconds)
  // Payments, Abraham's approved list of 26 (Dec 3, 2026, 2:52 PM ET): every one Off (today's behavior) until switched on
  paymentPoliciesOn: false, // A63/A67/A68/A73/A60: named payment policies and a standing policy per customer (Off = none)
  paymentPolicies: "", // the policies list (JSON), edited on Payments > More Payment Tools
  depositPerItemOn: false, // A57: the deposit may be each item's own deposit (Catalog), summed (Off = percent or amount as today)
  securityDepositOn: false, // A58/A59/CR-B65: a refundable security deposit recorded on the order (Off = none)
  securityDepositMethod: "fixed", // A59: fixed | percentOrder | percentItemValue
  securityDepositValue: "", // A59: dollars (fixed) or a whole percent ("" = no suggestion)
  cardHoldOn: false, // ideas #4 (Dec 4, 2026): damage deposit held on the card (Sola authorization only); Off = none
  cardHoldRelease: "pickup", // ideas #4: pickup | days | ownerClick
  cardHoldReleaseDays: "3", // ideas #4: days after the event, for "days"
  cardHoldWordsDraft: "", // ideas #4: the card page's description (draft)
  cardHoldWords: "", // ideas #4: approved copy ("" = no description)
  poNumberOn: false, // A74: a PO number on the order and the invoice (Off = none)
  invoicePoLabelDraft: "", // A74: draft invoice PO line
  invoicePoLabel: "", // A74: approved invoice PO line (empty = no line)
  hideCashInstructions: false, // A86: the payment link page leaves out cash methods (Off = shown as today)
  paymentReminderTextsOn: false, // A45: payment reminders as texts too (Off = email only; costs about $0.0083 a segment)
  paymentReminderTextWordsDraft: "", // A45: draft text words
  paymentReminderTextWords: "", // A45: approved text words (empty = no text)
  splitPaymentOn: false, // A92: one payment recorded in 2 to 4 parts (Off = one at a time, as today)
  combinedBillingOn: false, // A102/A103/CR-B68: a customer's statement of open balances (Off = one order at a time)
  monthlyBillingOn: false, // A104: a customer's statement for one month (Off = none)
  combinedSummaryTitleDraft: "", // A103: draft statement title
  combinedSummaryTitle: "", // A103: approved statement title
  giftCardsOn: false, // A98/A99/A215: gift cards (Off = none)
  loyaltyOn: false, // A101: loyalty points ledger (Off = none)
  loyaltyPointsPerDollar: "1", // A101: points per whole dollar paid
  loyaltyPointValueCents: "1", // A101: what one point is worth (cents, staff only)
  postEventChargesOn: false, // CR-B07/CR-B70/A106: charges after the event, Owner review (Off = service lines by hand, as today)
  // Payments, parked items built around Abraham's open questions (Dec 3, 2026): each Off; new customer words are drafts
  depositPerOrderOn: false, // A61: the Owner types this order's own deposit (Off = the deposit rule, as today)
  paymentPolicyPerOrderOn: false, // A65/A66: a payment policy for one order, and a new policy made from the order (Off = the customer's)
  offlineReceiptOn: false, // A84: an email receipt when cash, a check or another hand payment is recorded (Off = none, as today)
  offlineReceiptSubjectDraft: "", // A84: draft subject
  offlineReceiptSubject: "", // A84: approved subject (empty = no email)
  offlineReceiptWordsDraft: "", // A84: draft words
  offlineReceiptWords: "", // A84: approved words (empty = no email)
  cashPerOrderOn: false, // A85: cash can be left off one order's payment page (Off = as today)
  giftCardPayPageOn: false, // A97: a gift card code box on the payment page (Off = none; also needs gift cards On and approved words)
  giftCardPayPageWordsDraft: "", // A97: draft words above the box
  giftCardPayPageWords: "", // A97: approved words (empty = no box)
  giftCardPayPageDoneDraft: "", // A97: draft line after a gift card is used ({amount})
  giftCardPayPageDone: "", // A97: approved (empty = no box)
  giftCardPayPageNoDraft: "", // A97: draft line when a gift card cannot be used
  giftCardPayPageNo: "", // A97: approved (empty = no box)
  damageWaiverGiveBackOn: false, // A108: Owner button to give back the damage waiver as a discount on the order (Off = none)
  orderTipsOn: false, // A109: a tip line on the order, amount only, no tax (Off = none; also needs an approved line name)
  statementEmailSubjectWordsDraft: "Your statement from Hup Up Attractions", // Books B-27: draft statement email subject (staff only)
  statementEmailSubjectWords: "", // Books B-27: approved subject (empty = no Email Statement button, today)
  statementEmailMessageWordsDraft: "Hello {name},\n\nHere is your statement from Hup Up Attractions. The balance due is {balance}.\n\nYou can view and print it here:\n{link}\n\nThank you,\nHup Up Attractions\n(845) 777-7585", // Books B-27: draft statement email (staff only)
  statementEmailMessageWords: "", // Books B-27: approved message (empty = nothing is sent, today)
  invoiceTextMessageWordsDraft: "Hup Up Attractions: your invoice {number} is ready: {link}", // Books: draft invoice text (staff only)
  invoiceTextMessageWords: "", // Books: approved invoice text (empty = no Send Invoice by Text button, today)
  changedTimeTextWordsDraft: "Hup Up Attractions: An update on your order {order}: delivery on {day} starts about {time}.", // Books BK-02: draft changed delivery time message (staff only)
  changedTimeTextWords: "", // Books BK-02: approved message (empty = nothing is sent, today)
  changedTimeSubjectWordsDraft: "Hup Up Attractions: an update on your order {order}", // Books BK-02: draft email subject (staff only)
  changedTimeSubjectWords: "", // Books BK-02: approved email subject (empty = nothing is sent, today)
  tipLineNameDraft: "", // A109: draft name of the tip line customers see
  tipLineName: "", // A109: approved name (empty = no tip line)
  // Ideas #3 (Abraham, Dec 4, 2026): the customer pays with several cards on the payment link (Off = one card, as today)
  payLinkSplitOn: false,
  payLinkSplitMaxCards: "2", // 2 to 4 cards
  payLinkSplitMinDollars: "10", // the smallest amount per card
  payLinkSplitWordsDraft: "", // draft words above the amount box
  payLinkSplitWords: "", // approved words (empty = no box)
  // Ideas #8 (Abraham, Dec 4, 2026): a tip at checkout on the payment link (Off = none, as today)
  payTipOn: false,
  payTipMode: "percent", // percent | dollars
  payTipChoices: "10,15,20", // up to 5 choices (percents, or dollar amounts)
  payTipBase: "rentals", // percent of: rentals | total
  payTipCustomOn: false, // also a box for the customer's own amount
  payTipMaxDollars: "200", // the largest tip taken
  payTipGoesTo: "deliveryStaff", // deliveryStaff | bothStaff | business (the tips report)
  payTipHeadingDraft: "", // draft heading above the tip choices
  payTipHeading: "", // approved heading (empty = no tip box; the tip line name must be approved too)
  notReadyFeeDollars: "", // CR-B70: the suggested not-ready fee ("" = none)
  refundOwnerAboveDollars: "", // phase plan item 4: refunds above this many dollars are the Owner's only ("" = no limit, today)
  chargeCardAnyAmountOn: false, // Y42: Charge Card Now is capped at the balance due (today)
  chargeCardOwnerOnly: false, // Y42: Charge Card Now follows Money and charges (today)
  payMethodChangeOn: false, // Y45: the Change Payment Method panel (new; Off until Abraham turns it on)
  payMethodChangeOwnerOnly: false, // Y45: Owner and Secretary may change a recorded payment method
  correctPaymentAskOwner: false, // Y46: only the Owner corrects a payment amount (today)
  setupAdminOn: true, // Y47: Setup offered in Admin New booking (today)
  setupWebsiteOn: true, // Y47: Setup offered on the pay page (today)
  setupPhoneOn: true, // Y47: Setup offered on the phone (today)
  officeSendsInvoices: false, // Y48: Books invoices only with Books access (today)
  invoiceAfterChangeStyle: "today", // Y49: one invoice, Paid lines then Total due (today)
  invoiceCreditNoteWords: "", // Y49: draft words for the credit note line (empty = today)
  invoiceBadgeOn: true, // Y50: Paid or Unpaid badge on invoices (today)
  docItemPhotosOn: false, // new plan A418 item photos on printed quotes
  docHidePriceQtyOn: false, // new plan A435 hide unit price and quantity on invoices and quotes
  docHideLineDetailOn: false, // new plan A436 hide the line under each item on invoices and quotes
  docShowEventOn: false, // new plan A439 guest count and event type on invoices and quotes
  docShowSenderOn: false, // new plan A440 sales rep or sender name on invoices and quotes
  docPrintDetails: "", // new plan A442 which equipment details print under each item
  docAccentColor: "today", // new plan A443 accent color on documents from a fixed list
  docFontSize: "normal", // new plan A443 print size on documents
  docLanguage: "english", // new plan A444 document headings language (draft translations)
  oldSolaSalesMode: "list",
  cardApprovedShowPaidWho: "everyone",
  declinedLineStyle: "today",
  phonePaySameAmountRoute: "today",
  editOrderAddedCollect: "link",
  editOrderOwnerOnly: false, // decided item A28: Off = Owner and Secretary use Edit Order (the decision)
  paymentReceivedTextOnShabbos: "send",
  payLinkCutoffMode: "atCutoff",
  payLinkCloseBeforeCutoffMinutes: "0",
  phonePayMatchByOrder: false,
  payLinkTextFailEmail: false,
  pciReminderMonth: "",
  pciSaqNote: "",
  solaHealthCheck: false,
  stripeBackupAlertMinutes: "30", // payments audit (Dec 4, 2026): minutes between "Sola failed" Owner emails, per place and kind (5 to 240)
  solaHealthFromHour: "8", // payments audit (Dec 4, 2026): the health check's first hour, Eastern (0 to 23)
  solaHealthToHour: "22", // its end hour, Eastern (1 to 24; after the first hour)
  solaHealthEveryMinutes: "15", // how often it runs (5 to 120 minutes)
  solaDownAutoLinkOnly: false,
  solaHealthDown: false,
  dailySolaReconcile: false,
  dailySolaReconcileTime: "08:00",
  dailyPaymentsExport: false,
  phonePayPinOneTimeUrl: false,
  payCheckBudgetMs: "9000",
  payAnswerBudgetMs: "12000",
  payVoidTimeoutMs: "5000",
  payEndLegWaitMs: "3000",
  payDialTimeoutSeconds: "30",
  payDialTimeLimitSeconds: "900",
  payWatchStopMinutes: "16",
  payPreviousTrySlackSeconds: "5",
  payTryLookbackHours: "48",
  payCheckFailedWindowMinutes: "60",
  stripePayMaxTries: "3",
  stripePayCardWaitSeconds: "10",
  stripePayRetryWaitSeconds: "8",
  paySolaNoticeAlertMinutes: "60",
  cardRetryNoKey: "end",
  afterLastTry: "end",
  taxRounding: "perDay",
  payLinkAmountCheck: false,
  phonePayDeclinesBlockOn: false,
  voidNoInvoiceAfterDecline: true,
  unmatchedPhoneChargeReport: false,
  cardApprovedVerifyRef: false,
  cardApprovedMaxPerOrder: "0",
  linkPayVoidPhoneCharges: false,
  /** Q18 / Q21 (Abraham, Dec 1, 2026, 11:04 PM ET: two hours): a payment link works again for this many minutes after Shabbos / Yom Tov ends */
  payReopenWindowMinutes: "120",
  /** Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): no new phone card payment in the last minutes before the Shabbos / Yom Tov cut-off */
  phoneCardStopMinutes: "10",
  /** Shabbos / Yom Tov closing line (Abraham, Dec 1, 2026, 11:35-11:46 PM ET): the phone's closing mode starts this many
   *  minutes before shkiah on Erev Shabbos and Erev Yom Tov (16 = 1 minute before candle lighting in Monroe) */
  phoneClosingMinutes: "16",
  // New plan 9A items 1 to 3 (Abraham, Dec 2, 2026): no key and wrong key, today's behavior by default
  phoneMenuNoKeyEnd: "hangup",
  phoneMenuNoKeyEndLine: "no_input_final",
  phoneNoKeyLine: "no_choice",
  phoneNoKeyEnd: "hangup",
  phoneNoKeyEndLine: "no_input_final",
  phoneNoKeyVoicemailBox: "main",
  phoneScreenTiming: "",
  phoneWrongKeyLine: "not_valid",
  phoneWrongKeyLimit: "0",
  phoneWrongKeyEnd: "operator",
  phoneWrongKeyEndLine: "none",
  phoneKeypadOnly: "",
  phoneTermsTries: "2",
  phoneSmsConsentNoKey: "no",
  phoneCardOptionNoKey: "card",
  phonePayChoiceNoKey: "link",
  phoneWaitOutLines: "4",
  phoneVmAccessCode: "*74",
  /** ...the zman the closing line's payment link opens after: "rabbeinu_tam" (Admin's reopen time) or "tzeis" (nightfall,
   *  regular Mutze Shabbos). Not decided yet (item 7): Rabbeinu Tam until Abraham decides */
  closingLinkZman: "rabbeinu_tam",
  payYomTovIntoShabbosNotice: "yomtov",
  /** ...minutes after that zman the link opens (1); it stays open for payReopenWindowMinutes (two hours), and the hold and
   *  the spoken {end time} are the end of that window (zman + 2 hours 1 minute) */
  closingLinkOpenAfterMinutes: "1",
  /** Q24 (Abraham, Dec 2, 2026): Sola checks after a caller hung up during a phone card payment (minutes after the hang-up) */
  phoneHangupCheck1Minutes: "5",
  phoneHangupCheck2Minutes: "10",
  phoneHangupBackupMinutes: "60",
  /** On: Abraham approved the button's words (Nov 30, 2026, 12:19 AM ET: "Need more time? Add 3 minutes") */
  payAddButtonOn: true,
  /** New plan 3J item 2 (Abraham, Dec 2, 2026): the Phone screens editor's new controls (a pause after a line, and
   *  what comes next) reach the phone line only when this is on. Off: the phone line plays exactly as today, including
   *  every change already made live on Phone screens. */
  phoneScreensEditorOn: false,
  /** Open question built both ways (Dec 2, 2026): when a payment link refused for Shabbos or Yom Tov opens again. "q21" = right after the last closed day ends (today); "next_working_day" = when business hours start on the first open day. */
  payLinkReopenRule: "q21" as "q21" | "next_working_day",
  /** Open question (Dec 2, 2026), built both ways: what the editor switch covers. "new" = only the new-plan controls (today); "all" = every Phone screens change (off = the phone exactly as built). */
  phoneScreensEditorScope: "new" as "new" | "all" | "split",
  /** Deep check MN-02 option c: with the scope "split", whether the changes made with the Nov 26 editor play (on = today). */
  phoneScreensOldChangesOn: true,
  /** New plan WF-35 (Website-First p7, p10 test 9): a confirmed or paid order keeps its line prices and offer when prices change later. Off = today (repriced). */
  lockLinePricesWhenConfirmed: false,
  /** New plan WF-16 (Website-First p6 §5, plan item 8): accessories that are limited stock (a blower for every bounce house) count in availability and the locked booking step. Off = today. */
  accessoryStockCheck: false,
  /** WF-16: JSON, item product id -> [{ accessoryProductId, qtyPerUnit }] (e.g. {"12": [{"accessoryProductId": 30, "qtyPerUnit": 1}]}). Empty = no needs. */
  accessoryNeeds: "",
  /** New plan CR-7 (Complete Rental p7, plan item 10): cleaning or turnaround days after pickup hold the unit. Off = today. */
  ownerSummarySections: "orders, money, calls, problems", // Admin idea #2: the parts of the Owner daily summary (the alert is Off)
  ownerSummarySkipQuiet: false, // Admin idea #2: Off = the summary is sent even on a quiet day
  excelBackupOn: false, // Admin idea #12: all data as one Excel workbook (Owner only; Off)
  excelBackupVia: "download" as "download" | "email", // Admin idea #12: download, or email to the Owner
  excelBackupTables: "", // Admin idea #12: empty = every table, or table names separated by commas
  seasonRulesOn: false, // Admin idea #10 (Dec 4, 2026): items closed for the season (Off = as today)
  bulkPriceChangeOn: false, // Admin idea #9 (Dec 4, 2026): change many prices at once on a later day (needs priceHistoryOn); Off = one item at a time
  bulkPriceRound: "none" as "none" | "dollar" | "five", // Admin idea #9: rounding of the new prices
  campaignTemplatesOn: false, // Admin idea #8 (Dec 4, 2026): Use a Template on Write a Campaign; Off = as today
  campaignTemplates: "", // Admin idea #8: one per line, "Name | offer text" (each campaign still needs Approve Wording)
  campaignTargetingOn: false, // Admin idea #8: send a campaign only to customers with chosen tags; Off = everyone signed up
  campaignTargets: "", // Admin idea #8: JSON {"campaign id": ["tag"]}, saved on the Campaigns page
  cleanOnReturnOn: false, // Admin idea #4 (Dec 4, 2026): a picked-up unit waits for Cleaned before its next booking; Off = as today
  careChecklists: "", // Admin idea #4: cleaning steps per item, one line each: "item ID: step, step"
  careChecklistRequired: false, // Admin idea #4: every cleaning step must be ticked before Cleaned is saved; Off = steps optional
  driverCleanMarkOn: false, // Admin idea #4: drivers see a Mark Cleaned button on each pickup unit; Off = as today
  seasonRules: "", // one rule per line: "item ID: MM-DD to MM-DD", "c:category ID: ...", or one time YYYY-MM-DD
  rentalBuffersOn: false,
  /** CR-7: JSON, product id (or "c:<category id>") -> days after pickup, e.g. {"12": 1, "c:3": 2}. An item's own entry wins. Empty = none. */
  rentalBufferDays: "",
  /** New plan CR-2 (Complete Rental p5 §4, p8 §5.4, plan item 9): packages are counted by their contents (two packages sharing the only maze never both go out). Off = today. */
  packagesOn: false,
  packageLinkOn: false, // new plan A250 a New Booking link that fills in one package
  /** CR-2: JSON, package product id -> { item product id: units per package } (e.g. {"40": {"12": 1, "13": 2}}). Empty = no packages. */
  packageContents: "",
  /** New plan WF-19 (Website-First p6 §5, p10 test 6; plan item 4): the pickup day also counts against stock, on every channel. Reverses Abraham's Nov 24, 2026 rule (the pickup day is free for a new booking) only while On. Off = today. */
  blockPickupDay: false,
  /** New plan WF-12 (Website-First p6, plan item 13): one audit line per changed order field (who, from, to, how). Off = today (nothing new written). */
  orderFieldHistoryOn: false,
  /** New plan WF-36 (Website-First p7 §6, plan item 18): "Why This Price" on the Admin order page, each price step with its rule and amount (read only). Off = today. */
  priceTraceOn: false,
  /** New plan CR-12 (Complete Rental p9 §7.1, plan item 15): every channel's totals are worked out in the document's order (src/lib/price-pipeline.ts): items, price by hand, services, delivery, fees, discounts and offers, then one sales tax, deposit. Off = today's steps, unchanged. */
  pricingOrderSpec71: false,
  /** New plan WF-27 (Website-First p7 §6, plan item 16): each order line keeps the price rule and version that priced it (src/lib/price-rules.ts, migration 0170). Off = nothing recorded, as today. */
  priceRuleVersionsOn: false,
  /** New plan WF-21 (Website-First p6, plan item 6): every hold created by a payment step lasts exactly 10 minutes (src/lib/uniform-payment-hold.ts). Off = today (phone link 10, Admin link 25, website as its own settings). */
  uniformTenMinutePaymentHold: false,
  /** New plan WF-17 (Website-First p6, plan item 14): status changes outside the allowed table (src/lib/order-status-rules.ts) are refused and logged. Off = today (any change accepted). */
  orderStatusRulesOn: false,
  /** New plan CR-4 (Complete Rental p6 §4.1, plan item 32): the Owner may archive a finished order (hidden from the order lists, everything kept; Unarchive brings it back). Off = today (no Archive button; every order listed). */
  orderArchiveOn: false,
  /** New plan CR-5 (Complete Rental p6 §4.1, plan item 34): a closed-day span (1.5 days) is also saved and read as an exact number (span_days_exact) and its extra is worked out in whole hundredths, so it is exact to the cent. Off = today (span_days only). */
  fractionalSpanOn: false,
  /** New plan WF-26 (Website-First p6 §5, plan item 36): equipment details the Owner marks Public on an item show on its website page; every other detail stays internal. Off = today (no equipment detail on the website). */
  equipmentDetailsPublicOn: false,
  /** Main WF-215 / CR-B112 / CR-B157 (Dec 3, 2026): the Owner's read-only Feature Register page (/admin/owner-settings/feature-register): every one of the 849 checklist items with its status, filtered by section and status. Off = no page, as today. */
  featureRegisterPageOn: false,
  /** New plan A458 (Dec 3, 2026): staff pick the setup surface on New Booking and Edit Order, and the free accessories for that surface (stakes, sandbags) are added to the order (src/lib/surface-accessories.ts). Off = today (nothing picked, nothing added). */
  surfaceAccessoriesOn: false,
  /** Feature register A212 (Dec 3, 2026): a Services line on the list below is a sales item: adding it to an order takes one unit from its supply (Supplies Stock), removing it puts the unit back (src/lib/sales-items.ts). Off = today. */
  salesItemsOn: false,
  /** A212: one sales item per line, "Service name: Supply name" (e.g. "Popcorn Kit: Popcorn Packs"). Empty = none. */
  salesItemSupplies: "",
  /** Feature register A599 (Dec 3, 2026): a sign-in with the "Look Only" tick (Staff > Roles) can open its screens but every change is refused (src/lib/read-only-users.ts). Off = today (the tick does nothing). */
  readOnlyUsersOn: false,
  /** A458: one rule per line, "surface: Accessory xN per item kind" (e.g. "grass: Stakes x4 per bounce house"), or "surface: no stakes". Surfaces: grass, concrete (or asphalt), indoor, sand, other. Numbers proposed, waiting for Abraham. */
  surfaceAccessoryRules: "grass: Stakes x4 per bounce house\nconcrete: Sandbags x4 per bounce house\nindoor: no stakes",
  /** A458: draft website words asking the customer for the setup surface, waiting for Abraham's OK (src/lib/draft-words.ts); the approved copy is empty, so nothing is asked. */
  surfaceQuestionWordsDraft: "Where will the rental be set up? Grass, concrete or asphalt, indoors, sand, or something else.",
  surfaceQuestionWords: "",
  /** Main proof CR-B46 (Complete Rental p7 §5.3): each lead, quote and order is shown on the document's lifecycle (src/lib/rental-lifecycle.ts). Off = today (nothing worked out). */
  rentalLifecycleOn: false,
  /** Main proof CR-B53 (Complete Rental p8 §6.1, checklist A331): staff mark an unbooked order lost or declined, or reopen it as a staff hold, with a reason. Off = today (no such actions). */
  orderLostReopenOn: false,
  /** Main proof CR-B47 / D-1 (Complete Rental p7 §5.3 against Website-First p6 §4.4), built both ways: who may put a quote's items on hold (src/lib/quote-hold.ts). "never" = today; "staff_explicit" = staff press Hold on one quote; "owner_only" = only the Owner. */
  quoteHoldMode: "never" as "never" | "staff_explicit" | "owner_only",
  /** Main proof CR-B49 (Complete Rental p8 §6.1): the staff item search with free, owned, price, details, accessories, alternatives and conflicts (src/lib/item-search.ts, /api/v1/staff/items). Off = today (no search). */
  itemSearchOn: false,
  /** Main proof CR-B51 (Complete Rental p8 §6.1, checklist A302): optional lines on a saved quote, outside its total, moved in when the customer says yes (src/lib/quote-optional-lines.ts). Off = today. */
  optionalQuoteLinesOn: false,
  /** Main proof CR-B59 (Complete Rental p9 §7, checklist A148, A149): customer pickup and staffed service, each with its own fee and allowed items (src/lib/delivery-methods.ts). Off = today (every order delivered and priced as now). */
  deliveryMethodsOn: false,
  /** CR-B59: one method a line, "pickup: $0" or "staffed: $75 items 12, 13". Empty = only delivery. Fees proposed, waiting for Abraham. */
  deliveryMethodRules: "",
  /** Coupon conditions, one module (Main proof 2 CR-B60 and Main proof 3 A170-A174, consolidated Dec 3, 2026; src/lib/coupons.ts): from, min, uses, per customer, items, days, only (phones), per unit. Off = today (a coupon without conditions works as now; one with conditions is refused). */
  couponRulesOn: false,
  /** Main proof ED-25 (Driver App p5 §14, migration 0192): staff app changes sent with a one-time key are done once, and a change made offline never overwrites a later office change (src/lib/api-v1.ts). Off = today. */
  apiOfflineSyncOn: false,
  /** Main proof CR-B138 / ED-26 (Complete Rental p16 §18; Driver App p5): the event list a staff app reads (/api/v1/staff/events, src/lib/event-feed.ts). Read only; sends nothing. Off = today. */
  eventFeedOn: false,
  /** Main proof ED-14 (Driver App p2 §6): take back a Delivered or Picked Up marked by mistake, one step, with a reason (src/lib/delivery-stop-steps.ts undoStopDone). Off = today. */
  stopUndoOn: false,
  /** Main proof CR-B102 / CR-B140 (Complete Rental p13 §12, p16 §19): drivers can save Deliveries to the phone's home screen as an app (src/lib/driver-app.ts, /staff-app.webmanifest). Off = today. */
  driverAppInstallOn: false,
  /** Main proof CR-B51 (Complete Rental p8 §6.1, checklist A295): staff repeat an order every week or month, each repeat its own staff hold, checked like a booking (src/lib/recurring-orders.ts). Off = today. */
  recurringOrdersOn: false,
  /** Main proof 4, A253-A255 (Dec 3, 2026): the Dashboard's Stock Conflicts card lists every upcoming day booked beyond stock with the orders that cause it, and close turnarounds (picked up and delivered the same day) (src/lib/stock-conflicts.ts). Off = today (no card). */
  stockConflictListOn: false,
  /** Main proof 4, A335: the Dashboard lists orders still marked Delivered after their pickup day (late returns). Off = today (nothing listed). */
  lateReturnsOn: false,
  /** Main proof 4, A257: the Owner or Secretary sets buffer days on one order (days held before delivery and after pickup), counted on every channel (src/lib/order-buffers.ts). Off = today (no box, nothing counted). */
  orderBufferDaysOn: false,
  /** Main proof 4, A325 (the lock side of D-6): the first staff member who opens Edit Order holds the order for 15 minutes or until they save; others' saves are refused (src/lib/edit-order.ts editLockHolder). Off = today (no lock). */
  editLockOn: false,
  /** Main proof 4, A328: Recalculate Totals on the order page (Owner only, unpaid open orders): prices, delivery and tax worked out again from today's rules (src/lib/order-recalc.ts). Off = today (no button). */
  recalcTotalsOn: false,
  /** Main proof 4, A333: the paper order import also takes past dates, recorded as finished (Picked Up) orders for history (src/lib/outage-import.ts). Off = today (a past date is refused). */
  pastOrderImportOn: false,
  /** Main proof 4, A259 (question Q-3 / D-3), every option built: "never" = a booking never goes beyond stock (today); "owner" = the Owner on New Booking may book the listed items beyond stock up to their extra units, to sub-rent; "staff" = the Owner or the Secretary may (src/lib/overbooking.ts). */
  overbookingMode: "never",
  /** Main proof 4, A259: the items that may be booked beyond stock and how many extra units, one "item number: extra units" per line. Empty = none. Read only when overbookingMode is not "never". */
  overbookItems: "",
  quoteAcceptHeadingWordsDraft: "Accept This Quote", // Admin deep audit Dec 4: draft words, Quote: Accept Online
  quoteAcceptHeadingWords: "", // approved copy (empty = not approved: the part does not show to customers)
  quoteAcceptBodyWordsDraft: "If everything looks right, type your full name and press Accept. We will call you to confirm the booking and the payment.", // Admin deep audit Dec 4: draft words, Quote: Accept Online
  quoteAcceptBodyWords: "", // approved copy (empty = not approved: the part does not show to customers)
  quoteAcceptButtonWordsDraft: "Accept", // Admin deep audit Dec 4: draft words, Quote: Accept Online
  quoteAcceptButtonWords: "", // approved copy (empty = not approved: the part does not show to customers)
  quoteAcceptDoneWordsDraft: "Thank you. We have your acceptance and will be in touch soon.", // Admin deep audit Dec 4: draft words, Quote: Accept Online
  quoteAcceptDoneWords: "", // approved copy (empty = not approved: the part does not show to customers)
  eventPlanHeadingWordsDraft: "Tell Us About Your Event", // Admin deep audit Dec 4: draft words, Quote: Event Planning Form
  eventPlanHeadingWords: "", // approved copy (empty = not approved: the part does not show to customers)
  eventPlanBodyWordsDraft: "Fill in what you know so far. We will look it over and call you if anything needs to change.", // Admin deep audit Dec 4: draft words, Quote: Event Planning Form
  eventPlanBodyWords: "", // approved copy (empty = not approved: the part does not show to customers)
  eventPlanButtonWordsDraft: "Send Event Details", // Admin deep audit Dec 4: draft words, Quote: Event Planning Form
  eventPlanButtonWords: "", // approved copy (empty = not approved: the part does not show to customers)
  eventPlanDoneWordsDraft: "Thank you. We have your event details.", // Admin deep audit Dec 4: draft words, Quote: Event Planning Form
  eventPlanDoneWords: "", // approved copy (empty = not approved: the part does not show to customers)
  eventPlanErrorWordsDraft: "Please check the details and try again.", // Admin deep audit Dec 4: draft words, Quote: Event Planning Form
  eventPlanErrorWords: "", // approved copy (empty = not approved: the part does not show to customers)
  pickupSheetTitleWordsDraft: "Customer Pickup Sheet", // Admin deep audit Dec 4: draft words, Customer Pickup Sheet
  pickupSheetTitleWords: "", // approved copy (empty = not approved: the part does not show to customers)
  pickupSheetIntroWordsDraft: "You are picking up these items from Hup Up Attractions and bringing them back at the return time below.", // Admin deep audit Dec 4: draft words, Customer Pickup Sheet
  pickupSheetIntroWords: "", // approved copy (empty = not approved: the part does not show to customers)
  pickupSheetAgreeWordsDraft: "I received the items listed above in good condition and will bring them back on time.", // Admin deep audit Dec 4: draft words, Customer Pickup Sheet
  pickupSheetAgreeWords: "", // approved copy (empty = not approved: the part does not show to customers)
  pickupSheetSignatureWordsDraft: "Customer Signature", // Admin deep audit Dec 4: draft words, Customer Pickup Sheet
  pickupSheetSignatureWords: "", // approved copy (empty = not approved: the part does not show to customers)
  pickupSheetPrintedNameWordsDraft: "Printed Name", // Admin deep audit Dec 4: draft words, Customer Pickup Sheet
  pickupSheetPrintedNameWords: "", // approved copy (empty = not approved: the part does not show to customers)
  pickupSheetDateWordsDraft: "Date", // Admin deep audit Dec 4: draft words, Customer Pickup Sheet
  pickupSheetDateWords: "", // approved copy (empty = not approved: the part does not show to customers)
  docViewGuestsWordsDraft: "Guest count", // Admin deep audit Dec 4: draft words, Quotes and Invoices: Extra Lines
  docViewGuestsWords: "", // approved copy (empty = not approved: the part does not show to customers)
  docViewEventTypeWordsDraft: "Event type", // Admin deep audit Dec 4: draft words, Quotes and Invoices: Extra Lines
  docViewEventTypeWords: "", // approved copy (empty = not approved: the part does not show to customers)
  docViewSenderWordsDraft: "Prepared by", // Admin deep audit Dec 4: draft words, Quotes and Invoices: Extra Lines
  docViewSenderWords: "", // approved copy (empty = not approved: the part does not show to customers)
  surveyServiceWordsDraft: "From 1 to 5, how happy were you with our service (calls, delivery and pickup)?", // Admin deep audit Dec 4: draft words, Satisfaction Survey by Phone
  surveyServiceWords: "", // approved copy (empty = not approved: staff do not read it to customers)
  surveyExperienceWordsDraft: "From 1 to 5, how was the party or event overall?", // Admin deep audit Dec 4: draft words, Satisfaction Survey by Phone
  surveyExperienceWords: "", // approved copy (empty = not approved: staff do not read it to customers)
  surveyItemWordsDraft: "From 1 to 5, how was the item you rented (clean, working, as shown)?", // Admin deep audit Dec 4: draft words, Satisfaction Survey by Phone
  surveyItemWords: "", // approved copy (empty = not approved: staff do not read it to customers)
  afterSaleSurveyOn: false, // After-sale messages (Dec 4, 2026): send the survey message automatically (Off = never, as today)
  afterSaleSurveyDaysAfter: "3", // After-sale messages: days after pickup
  afterSaleSurveyChannel: "email", // After-sale messages: email, text or both
  afterSaleSurveySubjectWordsDraft: "How was your rental?", // After-sale messages: draft words (never sent until approved)
  afterSaleSurveySubjectWords: "", // approved copy (empty = not approved: nothing is sent)
  afterSaleSurveyMessageWordsDraft: "Hup Up Attractions: Thank you for renting with us! How did your event go? Please tell us in a short survey: {link}", // After-sale messages: draft words (never sent until approved)
  afterSaleSurveyMessageWords: "", // approved copy (empty = not approved: nothing is sent)
  afterSaleUpsellOn: false, // After-sale messages (Dec 4, 2026): send the add-on suggestion automatically (Off = never, as today)
  afterSaleUpsellDaysAfter: "2", // After-sale messages: days after the booking
  afterSaleUpsellChannel: "email", // After-sale messages: email, text or both
  afterSaleUpsellSubjectWordsDraft: "Add more to your event?", // After-sale messages: draft words (never sent until approved)
  afterSaleUpsellSubjectWords: "", // approved copy (empty = not approved: nothing is sent)
  afterSaleUpsellMessageWordsDraft: "Hup Up Attractions: Thank you for booking with us! Many customers who rent the {item} also add the {addon}. Would you like us to add it to your order? Reply or call us at (845) 777-7585.", // After-sale messages: draft words (never sent until approved)
  afterSaleUpsellMessageWords: "", // approved copy (empty = not approved: nothing is sent)
  afterSaleReferralOn: false, // After-sale messages (Dec 4, 2026): send the referral invitation automatically (Off = never, as today)
  afterSaleReferralDaysAfter: "3", // After-sale messages: days after pickup
  afterSaleReferralChannel: "email", // After-sale messages: email, text or both
  afterSaleReferralSubjectWordsDraft: "Tell your friends about us", // After-sale messages: draft words (never sent until approved)
  afterSaleReferralSubjectWords: "", // approved copy (empty = not approved: nothing is sent)
  afterSaleReferralMessageWordsDraft: "Hup Up Attractions: Thank you for renting with us! When friends book with us, ask them to give your code {code}, so we know you sent them.", // After-sale messages: draft words (never sent until approved)
  afterSaleReferralMessageWords: "", // approved copy (empty = not approved: nothing is sent)
  afterSaleSurveyLink: "", // After-sale messages: the survey link, put where the words say {link}
  upsellCheckoutLineWordsDraft: "Add the {addon} to go with your {item}?", // A531 draft words: the add-on line before checkout (never shown on the website until approved)
  upsellCheckoutLineWords: "", // approved copy (empty = not approved)
  docLanguageSpanishApproved: false, // Admin deep audit Dec 4: Abraham's OK for the Spanish quote and invoice headings on the customer's link
  docLanguageFrenchApproved: false, // Admin deep audit Dec 4: Abraham's OK for the French quote and invoice headings on the customer's link
  /** Deep check MN-03 (Dec 3, 2026), built every way: what main-menu key 7 says. "recording" = the customer service hours recording (today); "cs_read" = the customer service hours read from the Hours page; "office" = the office hours from the Hours page; "both" = customer service hours, then office hours. */
  key7HoursSource: "recording" as "recording" | "cs_read" | "office" | "both" | "today_next" | "today_next_full",
  /** Idea #1 (Dec 4, 2026): say the key instead of pressing it: "off" (today, keys only), "main_menu" or "every_menu". */
  phoneSpeakKeys: "off",
  /** Idea #2 (Dec 4, 2026): the key that plays a screen again: "off" (today), "#", "0", "7", "8" or "9" (only where the screen does not use it). */
  phoneRepeatKey: "off",
  /** Idea #2: how many times in a row one screen can be played again (1 to 5). */
  phoneRepeatMax: "3",
  /** Idea #2: "off" (today) or "menu" (the main menu says the draft repeat_hint line). */
  phoneRepeatHint: "off",
  /** Idea #5 (Dec 4, 2026; needs Abraham's approval): move an order to another date from the order status: "off" (today), "request" or "move". */
  phoneReschedule: "off",
  /** Idea #5: no change closer than this many days before the order day. */
  phoneRescheduleMinDays: "2",
  /** Idea #5: how staff hear about it: "email" (free), "text" or "both". */
  phoneRescheduleAlert: "email",
  /** Idea #6 (Dec 4, 2026; needs Abraham's approval): add an item to an order from the order status: "off" (today) or "customer_service". */
  phoneAddToOrder: "off",
  /** Idea #6: how staff hear about it: "email" (free), "text" or "both". */
  phoneAddToOrderAlert: "email",
  /** Idea #7 (Dec 4, 2026): pay an order still waiting for payment from the order status: "off" (today) or "order_status" (key 4). */
  phonePayBalance: "off",
  /** Idea #15 (Dec 4, 2026): test call mode: "off" (today) or "on" for the numbers below. */
  phoneTestCallMode: "off",
  /** Idea #15: the Owner's test numbers, one a line. */
  phoneTestCallNumbers: "",
  /** Idea #15: on a test call, "ring" staff as usual or "skip" (say which line would ring). */
  phoneTestCallRing: "ring",
  /** Idea #15: "off" or "start" (a line at the start says it is a test call). */
  phoneTestCallAnnounce: "off",
  /** Idea #13 (Dec 4, 2026): a call summary to staff when a call ends: "off" (today), "text", "email" or "both". */
  phoneCallSummary: "off",
  /** Idea #13: which calls: "all", "booked", "not_booked" or "missed". */
  phoneCallSummaryWhen: "all",
  /** Idea #13: to "owner" (ADMIN_PHONE and ADMIN_EMAIL) or "list" (the numbers and emails below). */
  phoneCallSummaryTo: "owner",
  /** Idea #13: staff numbers for the summary text, one a line. */
  phoneCallSummaryPhones: "",
  /** Idea #13: staff emails for the summary, one a line. */
  phoneCallSummaryEmails: "",
  /** Idea #12 (Dec 4, 2026): a wish for the day after the greeting: "off" (today) or "after_greeting". */
  phoneHolidayGreeting: "off",
  /** Idea #12: which days get the wish (chanukah, chol_hamoed, purim, lag_baomer, erev_yomtov, erev_shabbes). */
  phoneHolidayGreetingDays: "chanukah,chol_hamoed,purim,lag_baomer,erev_yomtov,erev_shabbes",
  /** Idea #9 (Dec 4, 2026): VIP callers, one number per line ("| note" after it), as Blocked callers. */
  phoneVipCallers: "",
  /** Idea #9: "off" (today), "ring" (straight to staff) or "greeting_ring" (the greeting, then staff). */
  phoneVipAction: "off",
  /** Idea #9: the staff line a VIP caller rings (0, 2, 4, 5, 6 or 8). */
  phoneVipLine: "4",
  /** Idea #9: that line closed: "menu" (the usual main menu) or "ring" (ring anyway, with the line's own closed rules). */
  phoneVipWhenClosed: "menu",
  /** Idea #4 (Dec 4, 2026): the ZIP code check: "off" (today) or "key7" (offered after the key 7 hours). */
  phoneZipCheck: "off",
  /** Idea #4: "say" the delivery charge, or "none" (only whether we deliver). */
  phoneZipCheckFee: "say",
  /** Idea #4: ZIP codes shared by Kiryas Joel and its town; both charges are said (one per line or comma). */
  phoneZipCheckKjZips: "10950",
  /** Idea #3 (Dec 4, 2026): whose hours "today_next" reads: "cs" (customer service) or "office". */
  phoneHoursTodayLine: "cs",
  /** Idea #3: when key 7 says the next open day: "always" or "when_closed" (only once closed for the rest of today). */
  phoneHoursNextWhen: "always",
  /** MN-03: words before the customer service hours when key 7 reads them (draft; empty = none). */
  key7CsIntro: "",
  /** MN-03: words before the office hours when key 7 reads them (draft; empty = none). */
  key7OfficeIntro: "",
  /** MN-01 (owner options, Dec 3, 2026): how Abraham approves combined (whole-screen) recordings for upload. "each" = his
   *  literal y per file (today); "batch" = one y for a listed batch (the Combined Recordings page lists file name and
   *  screen). A third answer, automatic when every line is ready, needs Abraham's rule change and is not selectable. */
  combinedUploadApproval: "each" as "each" | "batch",
  /** MN-04 (owner options, Dec 3, 2026): how keys 2 and 6 treat an attraction list the Owner changed. "as_today" = the
   *  list once the menu line's words say it (today); "none" = added attractions never offered; "draft_voice" = the
   *  suggested words in the computer voice until recorded (not approved words: off unless picked); "approved_only" =
   *  only once the menu line has a recording that says the list. */
  attractionMenuWordsMode: "as_today" as "as_today" | "none" | "draft_voice" | "approved_only",
  /** MN-06 (owner options, Dec 3, 2026): the older item-taken lines on key 2. "as_today" = they play (today); "retire" =
   *  never played, the newer approved lines play (refused until each has one); "fallback" = the newer line when it has a
   *  recording, else the older one. See src/lib/taken-old-slots.ts. */
  takenOldSlots: "as_today" as "as_today" | "retire" | "fallback",
  /** MN-07 (owner options, Dec 3, 2026): what Make Live does with an unsafe Phone screens edit. "block" = refuse every
   *  stuck-caller problem and broken key (today); "block_critical" = refuse only loops, no way out and keys to a missing
   *  screen; "warn" = warn only for those. Other broken keys are refused in every answer. See src/lib/screen-stuck.ts. */
  screenSafetyMode: "block" as "block" | "block_critical" | "warn",
  /** MN-08 (owner options, Dec 3, 2026): the voice of each part. "puck_until_all" = today; "achird_fixed_puck_live" =
   *  recordings for fixed parts, the computer voice (Puck) for every changing part; "achird_everywhere" = Achird for every
   *  part with no recording, only with the paid Google voice already on (Admin refuses it otherwise). src/lib/voice-mode.ts */
  voiceSwitchMode: "puck_until_all" as "puck_until_all" | "achird_fixed_puck_live" | "achird_everywhere",
  /** M1 alternative (Owner options, Dec 3, 2026): a Secretary may save draft wording on Hotline prompts (never approve or
   *  publish). Off = today: only the Owner drafts and approves. src/lib/prompt-drafters.ts */
  officeDraftPrompts: false,
  /** M3 alternative (Owner options, Dec 3, 2026): a Make Recording button on each confirmed slot (Google Text-to-Speech,
   *  saved waiting for Use This One). Costs money: off, turned on only on the slots page with the safety check.
   *  Off = today: Hark makes every recording outside the app. src/lib/make-recording.ts */
  makeRecordingOn: false,
  recordingStudio: false,
  studioPuckSpeed: "95", // Recording Studio item 9: Make from Text speed for Puck clips, percent (5 percent slower)
  studioTemplates: "",
  studioScheduleOn: false, // Recording Studio item 35: scheduled recordings (date range, Chanukah, Chol Hamoed, summer, days); Off = today
  studioSchedules: "", // Recording Studio item 35: the schedule rules (JSON list), used only while studioScheduleOn is on
  studioEmailApproveOn: false, // Recording Studio item 38: approve a clip's words by email (signed one-time links, 7 days); Off = today
  studioEmailUseButtonOn: false, // Recording Studio item 38: a Use This One button in that email (needs the above too); Off
  hallStableKeysOn: false, // Recording Studio item 17: the phone's full hall list uses each hall's saved key number; Off = alphabetical place (today)
  hallKeyNumbers: "", // Recording Studio item 17: hall id -> key number (JSON), kept when another hall is cut
  studioHallListsBuilt: "", // Recording Studio item 17: list id -> fingerprint when that list was last made (JSON)
  studioPhonePin: "", // Recording Studio item 36: the Owner's PIN for record by phone (4 to 8 digits); blank = never accepted
  studioPhoneRecordOn: false, // Recording Studio item 36: record a slot by phone with the Owner's PIN (Twilio minutes cost money); Off // Recording Studio item 29: templates with fill-in parts (JSON list); blank = none // Recording Studio (Abraham, Dec 4, 2026): Owner's editor for phone recordings; Off until every test passes
  /** M4 alternative (Owner options, Dec 3, 2026): the voice per slot for a line with no recording, as JSON (slot -> puck or
   *  achird; achird only while the paid Google voice is already on). Blank = default for every slot = today. src/lib/slot-voices.ts */
  slotVoices: "",
  /** M5 alternative (Owner options, Dec 3, 2026): check each upload automatically (the file loads and has a sensible
   *  length); a failed file is kept and its slot shows a warning. Off = today: Hark verifies every upload plays. src/lib/audio-check.ts */
  checkUploadsOn: false,
  /** M7 alternative (Owner options, Dec 3, 2026): a changing part with a missing word clip. "computer_word" = that word in
   *  the computer voice (today); "skip_word" = left out; "whole_line" = the whole line the usual way. src/lib/ivr/prompts.ts */
  missingClipMode: "computer_word" as "computer_word" | "skip_word" | "whole_line",
  /** M8 alternative (Owner options, Dec 3, 2026): a pause length per menu, as JSON (menu -> milliseconds). Blank = every
   *  menu keeps today's half-second pause. Per line: Phone screens; every menu: Phone timing. src/lib/ivr/menu-pauses.ts */
  menuPauseMs: "",
  /** M11 alternative (Owner options, Dec 3, 2026): the Google voice characters used (the tally; each Google voice call adds
   *  to it, Admin can correct it), and an alert email to the Owner at a chosen percent of 999,000 (off). src/lib/tts-tally.ts */
  ttsCharsUsed: "0",
  ttsAlertOn: false,
  ttsAlertPercent: "90",
  /** Settings plan step 4: the Orders CSV columns switched off on the Orders page, one name per line (empty: all on). */
  ordersCsvColumnsOff: "",
  /** Settings plan step 4: the kinds of results switched off on the Search page, one per line (empty: all on). */
  searchKindsOff: "",
  /** Settings plan step 4: the Dashboard cards switched off, one per line (empty: all on). */
  dashboardCardsOff: "",
  posQuotesOn: false, // new plan WF-4.4-7 / WF-4.4-8: Save as Quote on New Booking, with versions; Off = no button
  dashboardFiltersOn: false, // new plan WF-4.1-7: Dashboard filters (category, placed by, channel, status, area); Off = none
  catalogHistoryOn: false, // new plan WF-3.3-4: Catalog change history with Put Back; Off = no list
  catalogDraftsOn: false, // new plan WF-3.3-2: Save as Draft / Publish Draft for live Catalog items; Off = Save Item only
  editPresenceOn: false, // new plan WF-4.4-11: warn when another staff member opened the same order to edit; Off = no warning
  stopOrderOn: false, // new plan WF-8-5: Up and Down on Deliveries to set the stop order by hand; Off = by time
  deliveryStopOrder: "", // new plan WF-8-5: the order set by hand, per day (set on Deliveries)
  equipmentDetailsOn: false, // new plan WF-5-13..16 / WF-12-2: staff equipment details on Catalog items and driver stops; Off = none
  equipmentDetailFields: "Jumping balloons: Capacity, Blower, Outlet Distance, Anchoring, Surface, Wind Limit, Wet or Dry, Cleaning\nMaze: Modules, Footprint, Compatible Pieces, Power, Staffing\nLaser: Sets, Guns, Vests, Headsets, Chargers, Batteries\nPaddle: Boat Number, Capacity, Safety Equipment, Launch Location", // WF-5-13..16 field names per category
  eventDetailsOn: false, // new plan WF-4.4-3: venue, on-site contact and phone, event type, surface, power, guests; Off = none
  customerNoteOn: false, // new plan CR-A-315: a Note for the Customer on the order, shown on the pay page as typed; Off = none
  messagePauseOn: false, // new plan CR-20-2: Pause Automatic Messages on an order; Off = hidden, nothing skipped
  customerTimelineOn: false, // new plan WF-4.2-5: orders, Bookkeeping documents, emails and inquiries in the customer timeline
  customerContactsOn: false, // new plan WF-4.2-3 / WF-4.2-4: more contacts and a type on each customer; Off = not shown
  customerTagsOn: false, // new plan A468 / CR-4-3 tags on each customer
  customerFieldsOn: false, // new plan A469 own customer fields
  customerFieldList: "", // new plan A469 the names of the own fields, one a line
  customerReferralOn: false, // new plan A474 referred by
  customerSurveyOn: false, // new plan A533 customer satisfaction survey answers taken by phone
  referralRewardsOn: false, // new plan A538 referral program, who referred whom and rewards marked as given
  referralRewardDollars: "0", // new plan A538 the reward for a referral, in dollars
  customerBlockOn: false, // new plan A478 / CR-A-478 block a customer with a reason; Owner override
  customerIdNoteOn: false, // new plan A475 ID on file, a short note only (waits for Abraham's decision)
  customerChecklistOn: false, // new plan A483 customer checklist of tick boxes
  customerChecklistItems: "", // new plan A483 the customer checklist items, one a line
  customerLastContactOn: false, // new plan A467 last contact and last customer action dates
  savedVenuesOn: false, // Main's plan CR-3 (Dec 3, 2026): On = an order can be linked to one of its customer's saved addresses as its venue (src/lib/saved-venues.ts); Off = as today
  customerTypes: "Family\nSchool\nShul\nCamp\nCompany\nOrganization", // new plan WF-4.2-4: the customer types staff choose from, one a line
  vehiclesOn: false, // new plan WF-8-2 / WF-8-6: vehicles and helpers on stops; Off = not shown
  amendmentPdfOn: false, // new plan WF-10-4: the order's changes record as a PDF for staff; Off = not shown
  signedCopyPdfOn: false, // new plan WF-10-3: a PDF copy of each terms acceptance on the order page; Off = not shown
  paidNeedsApprovalOn: false, // new plan WF-12-7: a paid feature needs its approval date before it is turned on; Off = as today
  featureApprovals: "", // new plan WF-12-5: the Owner's approval dates, one "switch = date" a line
  couponsOn: false, // new plan WF-6-8: coupon codes on Add Discount; Off = no coupon field
  couponCodes: "", // new plan WF-6-8: the Owner's codes, one a line (SUMMER10 = 10%, WELCOME = $25 until 2027-08-31)
  freeDeliveryOverOn: false, // new plan WF-6-8: free delivery over an amount; Off = as today
  freeDeliveryOverDollars: "", // new plan WF-6-8: the amount (the rentals' price), set by the Owner
  minOrderOn: false, // new plan WF-6-8: a minimum order on New Booking; Off = as today
  minOrderDollars: "", // new plan WF-6-8: the minimum (the rentals' price), set by the Owner
  durationPricingOn: false, // Main row 24 (WF-28): day and season prices on items; Off = today's prices
  durationPriceRules: "", // one a line: Sunday = 110%, Chol Hamoed = 120%, 2026-12-20 to 2027-01-05 = 90%, Castle Bounce House: Sunday = $160
  customerPriceListsOn: false, // Main row 24 (WF-29): a customer's own item prices; Off = today's prices
  customerPriceList: "", // one a line: (845) 555-1234: Castle Bounce House = $150
  damageWaiverOn: false, // Main row 24 (WF-33 / CR-14): a damage waiver line on New Booking orders, Owner only; Off = none (it charges the customer)
  damageWaiverPercent: "", // the waiver, a percent of the item prices (empty = none)
  damageWaiverLineName: "", // customer-facing line name: draft until the Owner approves it (empty = no line)
  damageWaiverTaxed: true, // whether the waiver line is taxed (ask the accountant)
  // Main proof 3 (Dec 3, 2026): checklist rows built behind switches, each Off (or at today's choice) by default
  rateRulesOn: false, // A110, A112, A114-A117, A121, A122, A124, A193, A241, A242: more item price rules; Off = today's prices
  rateRules: "", // one a line: Castle Bounce House: hour = $40, week = $500, fixed = $200, type School = 90%, Party Pack: contents = 90%
  extraCategoriesOn: false, // A192: an item also listed under other categories; Off = its one category
  extraCategories: "", // one item a line: Castle Bounce House: Water Rides, Party Packages
  feeRulesOn: false, // A150-A152, A164, A165, A189: automatic surface, sandbag, guest, item and category fees; Off = none
  feeRules: "", // customer wording (line names): surface concrete: Hard Surface Fee = $25
  discountAfterTaxOn: false, // A131: new discounts come off after the sales tax; Off = before it, as today
  damageWaiverOptional: false, // A158: the waiver is offered (staff add it on the customer's yes); Off = added by itself while the waiver is on
  damageWaiverExcludedItems: "", // A159: items left out of the waiver, one a line (empty = none)
  minOrderByArea: "", // A162: minimums by ZIP or town, one a line (empty = one minimum, as today)
  minOrderMeasure: "rentals", // A163: rentals (today) or total
  deliveryMilesOn: false, // A141, A142, A146: straight-line distance rules from the warehouse (free map services); Off = never
  warehouseLatLng: "", // the warehouse spot for the distance rules, "41.34, -74.17"
  deliveryRuleOrder: "written", // A143: written (today) or zip-distance-state-mile
  taxBasis: "destination", // A179: destination (today: the event address's rate) or origin (the business's own rate)
  taxPerLineOn: false, // A186: Why This Price shows each line's part of the sales tax; Off = not shown
  priceTaxDisplay: "added", // A187: added (today) or included (staff price checks with the tax in)
  taxExemptReasonsOn: false, // A181: why an order is tax exempt (resale, exempt organization); Off = no reason
  taxExemptReasons: "Exempt Organization\nResale\nGovernment Agency", // the reasons, one a line
  nestedAccessoriesOn: false, // A209: an accessory's own accessories count too; Off = one level, as today
  nestedPackagesOn: false, // A243: packages inside packages (nestedPackageContents); Off = one level, as today
  nestedPackageContents: "", // the packages that may contain other packages, the same format as packageContents
  packageExtrasOn: false, // A244, A249: New Booking reminds staff of a package's add-ons and service; Off = nothing
  packageExtras: "", // one a line: Party Pack: offer Ball Pit, Popcorn Machine; remind Setup
  packageUnpackOn: false, // A245, A246: a package's contents changed on one order only; Off = refused
  packageChoices: "", // one a line: Party Pack: Castle Bounce House | Princess Bounce House
  packingListPartsOn: false, // A208, A247: the packing list also shows accessories and package contents; Off = items only
  packageContentsOrder: "", // A247: the order of a package's items on the packing list, one a line: Party Pack: Maze, Slide
  variationsOn: false, // A199: versions of one product (sizes, models); Off = each item on its own
  itemVariations: "", // one a line: Castle Bounce House: Small = #12, Large = #13
  priceFormulaOn: false, // A135: a short sum in the Price by Hand box; Off = a plain amount only
  textSecondNumberOn: false, // A43: order and payment texts also go to a customer's other phones; Off = one number
  identityCheckOn: false, // new plan WF-4.2-8: an order opened from a call hides private details until Identity Confirmed; Off = as today
  moreDriverStagesOn: false, // new plan WF-8-7: more driver steps (accepted, loaded, arrived, back, checked); Off = today's six
  posAlternativesOn: false, // new plan WF-4.4-5: New Booking shows the nearest options when an item has none free; Off = as today
  posReadBackOn: false, // new plan WF-4.4-9: New Booking reads the order back and needs the Confirmed tick; Off = as today
  packingListOn: false, // new plan WF-8-4: Deliveries shows the day's packing list; Off = as today
  stockViewOn: false, // new plan WF-5-9: Stock by Day grid on Equipment Units (read only); Off = as today
  outageImportOn: false, // CR-17: Paper Order Import after an outage (Settings > Paper Order Import, Owner only); Off = no page, as today
  taxConfirmOn: false, // new plan WF-6-10: Sales Tax shows who confirmed the rate, warning until confirmed; Off = as today
  taxConfirmed: "", // {"percent","by","day","checkedWith"} of the last confirmation
  mfaRequiredOn: false, // new plan WF-13-8: two-step sign-in (authenticator app) for the Owner and ticked roles; Off = as today
  supportAccessOn: false, // new plan WF-13-6: time-limited staff access (Staff); Off = as today
  apiV1On: false, // new plan WF-8 / CA-1 / ED-1: the staff contract /api/v1/staff with staff keys; Off = every /api/v1/staff call answers 404, as today
  overrideReasonRequiredOn: false, // new plan WF-6-13: every discount needs a reason; Off = optional, as today
  priceHistoryOn: false, // new plan WF-6-1: scheduled price changes in Catalog (history is always kept); Off = as today
  inspectOnReturnOn: false, // new plan WF-5-12: a picked-up unit waits for Inspected before its next booking; Off = as today
  stockBufferOn: false, // new plan WF-5-4: keep spare units back (Equipment Units); Off = as today
  stockBuffers: "", // "item ID: units" per line
  stockBlocksOn: false, // new plan: Blocked dates (Equipment Units) take units out of stock; Off = as today
  dashboardCardsOptIn: "", // new plan WF-4.1: Inventory Problems and Money Problems cards, off until ticked
  /** Settings plan step 4: the Calendar week lengths switched off, in days, one per line (empty: all on). */
  calendarSpansOff: "",
  /** Settings plan step 4: the Customers list shows matching directory households when a number is searched (on: as today). */
  customersDirectoryMatchesOn: true,
  /** Settings plan step 4: New booking payment choices switched off, one per line (empty: all on). */
  posPayChoicesOff: "",
  /** Settings plan step 4: the longest hold staff can set on New booking or an order (days; was a fixed 90). */
  staffHoldMaxDays: "90",
  askBeforeRevive: false, // decided item A32: Off = a cash payment in full revives an automatically cancelled order
  /** Amsterdam fix (Abraham, Dec 2, 2026): how many directory suggestions New Booking shows (5 to 50; 12 as before). */
  directorySuggestMax: "12",
  directoryFuzzyOn: false, // decided item A20: Off = names matched from their start (the decision)
  /** Settings plan step 4: item photos in New booking's item picker (on: as today). */
  posItemPhotosOn: true,
  configSecretaryReadOnly: false, // decided item A3: All Settings is the Owner's; On = the Secretary may look (read only)
  configDetailedView: false,
  guardConfirmMode: "both", // decided item A10: the safety check asks for the code and the typed words (the decision)
  configCompareOn: false, // decided item A2: Off = history with Undo and Reset (the decision); On adds Compare with Now // decided item A6: All Settings explanations short (the decision); On adds each setting's name and where it is read
  posPickerStyle: "full", // decided item A18: photo, "Category - Item", price (the decision); nameOnly / list are the alternatives
  /** Settings plan "Not editable yet" (Dec 1, 2026): the size of New booking's "N available" number (large: as today). */
  posAvailableSize: "large",
  /** Settings plan step 5: a stop needs its photo before Delivered / Picked up (off: as today). */
  deliveryPhotoRequired: false,
  customServicePricesTick: false,
  /** Deep check A-22 (Dec 2, 2026): fees marked Every Order or Between Two Dates are added to new bookings (Off = never) */
  autoFeesOn: false,
  taxOverrideOn: false, // new plan WF-37 (Dec 3, 2026): On = the Owner (or the tick "Change an Order's Sales Tax by Hand") can set an order's sales tax by hand, with a reason; Off = as today
  taxExemptRulesOn: false, // new plan WF-6 (Dec 3, 2026): On = marking an order tax-exempt needs the tick "Mark Orders Tax-Exempt" (not the Owner) and a certificate number; Off = as today
  ordersNoDeleteOn: false, // new plan (Dec 3, 2026): On = the database refuses to delete any order (cancel instead); Off = as today
  orderEditConflictCheckOn: false, // new plan WF-4.4 (Dec 3, 2026): Off = today (the last save wins); On = a save is refused when someone else changed the order after it was opened
  // Main proof part 1 (Dec 3, 2026): every one Off = today
  extraUnitStatusesOn: false, // WF-109 (src/lib/stock-statuses.ts): On = Cleaning and Retired are unit statuses too
  customerProfileExtrasOn: false, // CR-B25 (src/lib/record-profiles.ts): On = a billing address on the customer page (tags, referred by, block: Admin's customerTagsOn, customerReferralOn, customerBlockOn)
  orgBillingDetailsOn: false, // CR-B26: On = purchase order details and consolidated billing on the customer page
  venueDetailsOn: false, // CR-B27: On = access instructions, map pin, permit, surface and power for each saved venue
  lineTaxSnapshotOn: false, // CR-B31 (src/lib/line-tax-snapshot.ts): On = each order line keeps its tax category, rate, taxable amount and overrides
  askBeforeMoveCustomer: false, // deep check A-10: Off = a phone of another customer moves the booking to them, as today
  editAddKeepDeliveryOn: false, // open question (Dec 3, 2026): On = items added to a paid order keep the delivery charge it was paid with; Off = priced again as today
  confirmUnpaidNeedsReason: false, // deep check A-11: Off = confirm an unpaid order without a reason, as today
  deliveryBalanceDueOk: "yes", // deep check A-16: drivers may mark Delivered while a balance is due (today)
  deliveryMarkDaysAhead: "1", // AD-08: a stop can be marked done from the day before (today)
  deliveryPhotoStops: "both", // AD-09: when a photo is needed, for both stops (today)
  setupTempPrice: "", // AD-01: a Setup price for everyone (e.g. "150"); empty = the Services price (today)
  setupTempUntil: "", // AD-01: until when (Eastern date or date and time); empty = until changed back
  setupPriceMode: "tiered", // AD-01: "tiered" first + each additional (today) or "flat" one price whatever the item count
  duplicatesSuggestOnly: false, // decided item A22: Off = Merge buttons on Possible Duplicate Customers (the decision)
  mergeConsentRecords: "keep", // AD-06: keep (today), show (read-only copy on the kept record) or refuse the merge
  staffPageVersion: "full", // AD-10: full (today), simple, or per_person
  staffPageSimpleFor: "", // AD-10: names or staff ids (or "owner") who get the simpler Staff page, when per_person
  itemTypesLocked: false, // AD-11 (b): lock Catalog > Item types editing until every section reads them
  careRemindersOn: false, // A-17: Equipment Units care reminders (off = nothing shown or blocked)
  careInspectEveryRentals: "0", // A-17: inspection due after this many rentals (0 = off)
  careInspectEveryDays: "0", // A-17: inspection due this many days after the last (0 = off)
  careBlockOverdue: false, // A-17: skip a unit with an overdue inspection when assigning units
  weatherToolsOn: false, // A-18: Calendar > Weather Day (move, credit, refund link)
  storeCreditOn: false, // A-18: store credit per customer (Owner gives; staff mark used)
  weatherWordsDraft: "", // A-18: the customer message, draft until approved
  weatherWordsApproved: false, // A-18: the Owner approved the words above
  signatureAtDelivery: "off", // A-19: off (today), optional, or required before Delivered
  signatureWordsDraft: "", // A-19: the words the customer signs under (draft until approved)
  signatureWordsApproved: false, // A-19: the Owner approved those words
  reviewAskOn: false, // A-20: ask for a review after pickup (off = never)
  reviewLink: "", // A-20: the Google review link, put where the words say {link}
  reviewWordsDraft: "", // A-20: the request's words (draft until approved)
  reviewWordsApproved: false, // A-20: the Owner approved those words
  reviewDaysAfter: "1", // A-20: days after pickup
  reviewEveryMonths: "6", // A-20: at most once per customer in this many months
  reviewChannel: "text", // A-20: text, email or both (only with order-text consent)
  privacyEraseOn: false, // A-33: the Owner's Erase Personal Details button on the customer page
  customerImportOn: false, // new plan A484 import customers
  customerLinksOn: false, // new plan A480 link customers together (family or business)
  bookingsRangeOn: false, // decided item A15: Bookings by Date shows one date (the decision); On adds a range, print and CSV
  routeStartTime: "", // decided item A43: empty = no start time shown (deliveries start 9 AM until done, as decided)
  storagePlaces: "", // A-34: storage places, one per line "Name: address"; on with two or more
  staffSchedulesOn: false, // A-31: staff schedules (Calendar shows who works; Deliveries notes someone off)
  staffSchedules: "", // A-31: one line per person "Name: Sun, Mon | off 2026-12-10"
  staffScheduleEditorOn: false, // Admin idea #5 (Dec 4, 2026): grid editor and routes per staff page; Off = text in All Settings, as today
  staffScheduleBlockOff: false, // Admin idea #5: refuse a stop for someone off that day; Off = saved with a note, as today
  officeDiscountsOn: false, // order discounts (Dec 2, 2026): Off = only the Owner adds or removes a discount
  officeDiscountMax: "", // order discounts: the biggest discount the Secretary may give, in dollars; empty = no limit
  optionRules: "[]", // deep check addendum: the Owner's option rules (where and when another value applies); none = today
  settingChangeRoles: "{}", // deep check addendum (6): who may change a setting besides the Owner; none = the Owner only
  closeAreasField: "show", // AD-07: the unused Close-by Areas box: show it labelled Not used now (today) or hide it
  websiteHoldMinutes: "10", // AD-12: used when websiteHoldFrom is "own"
  deliveryPhotoDrivers: "", // AD-09 (d): names of the staff who need the photo; empty = everyone (today)
  latePaymentClaimMinutes: "4", // deep check A-14 (Dec 3, 2026): the short hold while a late payment is checked // deep check A-04 (Dec 3, 2026): Off = any office staff may type a service amount, as today
  cardApprovedShowPaid: false,
  savedCardWaitsForSola: false,
  /** Decision 15 (Abraham, Nov 30, 2026, 10:48 / 10:49 PM ET): a 13th-and-up jumping balloon on the phone; off, the
   *  phone stays at its 12 balloon keys (src/lib/ivr/balloon-menu.ts). On does nothing until Abraham approves the words
   *  for those balloons (no line for them exists yet). */
  phoneExtraBalloonsOn: false,
  /** Text auto-replies (Abraham, Nov 30, 2026, 12:33 AM ET): the same reply is not sent again to a number for this many
   *  days (each reply can have its own on the Text auto-replies page); the catalog by text: 7 days */
  smsRepeatDays: "30",
  smsCatalogRepeatDays: "7",
  // Q64 (Dec 2, 2026): who gets an email automatic reply; "real" = today, until Abraham picks
  emailAutoReplyWho: "real",
  emailAutoReplyTrusted: "",
  emailAutoReplyTrustCatalog: false,
  // O-01 / OT-07 (Dec 2, 2026): the Cloudflare scheduler's timing, applied by the next live build; today every 5 minutes
  schedulerCron: "*/5 * * * *",
  // O-03 (deep check, Dec 2, 2026): a Dashboard card with each scheduled job's last run; off by default
  dashboardJobHealth: false,
  /** O15: a preview or development build never sends a real text or email (off = today: its keys decide). */
  previewNoRealSends: false,
  /** O20: an email to the Owner when the website stops answering, and when it is back (the free Cloudflare scheduler). */
  uptimeAlertsOn: false,
  /** O47: no email to an address that bounced or marked us as spam (until cleared); sign-in codes always go. */
  emailSkipBadAddresses: false,
  emailCcOn: false, // new plan A508 copy others on staff-written emails from the Admin inbox
  orderEmailHistoryOn: false, // new plan A511 list of emails sent about the order on the order page
  shortLinksOn: false, // new plan A513 our own short links with a click count
  shortLinkHosts: "", // new plan A513 other websites a short link may send visitors to
  mailchimpExportOn: false, // new plan A540: the Owner's download of promotion sign-ups for a Mailchimp import (Off; open question)
  trackingLinksOn: false, // new plan A539 tracking links with campaign tags and square barcodes for flyers
  campaignFiltersOn: false, // new plan A528 choose promotion recipients by filters, preview only
  upsellAfterBookingOn: false, // new plan A530 add-on offer after booking, staff preview with draft words
  upsellAtCheckoutOn: false, // new plan A531 add-on offer before checkout, staff preview with draft words
  upsellRules: "", // new plan A530 A531 offer rules, Item = Add-on, one a line
  /** Plan O48 (Dec 3, 2026): keep Resend's "opened" and "clicked" notices and show them (Off = not kept, as today; Abraham: yes or no?). */
  emailReadReceiptsOn: false,
  /** O23: how often the backup runs: weekly on the backup day (Abraham's decision, item 70) or daily. */
  backupHowOften: "weekly",
  /** O24: read each backup back right after it is made and check every table's rows (off = today). */
  backupCheckOn: false,
  /** O6: the new-device email also goes to the staff member who signed in (off = only the Owner's alert, as today). */
  newDeviceEmailToStaff: false,
  /** O3: keep when each staff member last used Admin and show it on the Staff page (off = not kept, as today). */
  staffLastActiveOn: false,
  // O-02 (Dec 2, 2026): the full jobs run every this many hours (System status > Jobs); 3 = today
  fullJobsEveryHours: "3",
  // O-04 (Dec 2, 2026): where the Owner's sign-in code goes when the Owner has no email saved; blank = today's address
  ownerCodeEmail: "",
  // O-06 (Dec 2, 2026): a kept-signed-in device is signed out after this many unused days; blank = never (today)
  keptDeviceIdleDays: "",
  // O-07 (Dec 2, 2026): the staff sign-in code words; blank = today's words (must keep {code} and {minutes})
  signInCodeTextWords: "",
  signInCodeEmailSubject: "",
  signInCodeEmailWords: "",
  /** New plan item 33 (Abraham, Dec 2, 2026): Messages and triggers > Templates, the driver list's order, what is off,
   *  and the Owner's own templates (JSON, src/lib/message-templates.ts). Empty = today's list exactly. */
  messageTemplates: "",
  /** New plan item 34 (Dec 2, 2026): the Owner's own triggers (JSON, src/lib/message-triggers.ts). Empty = none. */
  messageTriggers: "",
  /** Deep check A-23 (Dec 2, 2026): the Owner's own triggers send by themselves (Off = nothing is sent, as before) */
  ownTriggersSendOn: false,
  /** Deep check A-25 (Dec 3, 2026): the phone books up to the Admin booking window (Off = three months, as today) */
  phoneWindowFromAdmin: false,
  /** Deep check AD-02 (Dec 3, 2026): where the order number prefix shows: "none" (today) or "admin" (Admin only) */
  orderPrefixShow: "none",
  /** New plan item 35 (Dec 2, 2026), Messages and triggers > Text rules (src/lib/text-rules.ts): today's values */
  orderStopGapDays: "30",
  helpReplyText: "",
  // O-10 (Dec 2, 2026): Twilio has no API for its HELP reply; on = the app answers HELP itself with the words above
  // (turn Twilio's HELP reply off in the Console first, or the customer gets two). Off = today: Twilio answers HELP.
  helpReplyByApp: false,
  // O-13 (Dec 2, 2026): days without an info@ email before the Owner's "no email received" alert (alert off by default)
  inboundQuietDays: "3",
  /** New plan A50 (Dec 3, 2026): an order is short notice when its day begins within this many hours (alert is Off by default). */
  /** New plan A39 (Dec 3, 2026): the Owner may choose when a typed text goes out (Off = sent at once, as today). */
  inboxHideOn: false,
  contractEmailOn: false, // WF-166 / CR-B94: the rental agreement email from the order page (Off)
  contractEmailSubjectDraft: "", // WF-166: its subject (draft until approved)
  contractEmailWordsDraft: "", // WF-166: its words, with {link} (draft until approved)
  contractEmailWordsApproved: false, // WF-166: only then can it be sent
  translationsOn: false, // A838: translations of the customer words (Settings > Wording > Translations)
  translationLanguage: "", // A838: the language's name (blank = none chosen)
  translationsApproved: false, // A838: the Owner approved the translations (only then can they be used)
  damageWaiverCoverDollars: "", // A848: damage covered up to this amount (blank = not set)
  damageWaiverWordsDraft: "", // A848: the words customers would see (draft)
  damageWaiverWordsApproved: false, // A848
  calendarSyncOn: false, // CR-B133 / A786: Google Calendar sync (company calendar)
  calendarCompanyId: "", // A786: the company calendar id, shared with the service account
  calendarDaysAhead: "90", // audit (Dec 4): how many days ahead the Google Calendar sync sends (7 to 365)
  calendarStaffOn: false, // A787: also each driver's own Google calendar
  pausesOn: false, // CR-B151: pause one order or one customer (Admin > Pauses)
  pauseTexts: false, // CR-B19: pause all texts (sign-in codes still go)
  pauseEmails: false, // CR-B19: pause all emails (sign-in codes still go)
  pauseCalendarSync: false, // CR-B19: pause the Google Calendar sync
  pauseWeather: false, // CR-B19: pause the weather and wind alerts
  deadLetterListOn: false, // WF-34 / CR-B143: System Status list of work that gave up, with Try Again
  slowQueryWatchOn: false, // CR-B144: slow database queries on System Status
  slowQueryMs: "500", // CR-B144: average milliseconds from which a query counts as slow
  bulkOrderTextsOn: false, // A38 / CR-B90: one text to a filtered group of orders, with a logged reason (costs texts)
  bulkOrderTextsMax: "200", // audit (Dec 4): the most phone numbers one group text may go to (1 to 1000)
  uploadScreenOn: false, // WF-75: refuse programs, scripts, PDFs that run code and macro files on Admin uploads
  emailCardCheckOn: false, // CR-B97: an email that looks like it holds a card number is not sent
  emailBlastOn: false, // A527: email newsletters (Owner only)
  emailBlastAudience: "promo_consent", // A527: promo_consent or all_with_email
  emailBlastPerDay: "90", // A527: at most this many a day (Resend free plan: 100 a day)
  automationListOn: false, // CR-B33 / CR-B148: Admin > Automations list
  adminAutosaveOn: false, // A610: autosave long Admin forms in this browser
  /** New plan A846 (Dec 3, 2026): Admin > Report a Problem for every staff member (Off = as today). */
  bugReportOn: false,
  /** New plan A41 (Dec 3, 2026): "Save as Customer" on a text conversation with no customer name (Off = as today). */
  customerFromTextOn: false,
  // O-15 / O-16 (Dec 2, 2026): backups. Blank / off = today (the weekly email with the data backup attached)
  backupKeepWeeks: "",
  backupFilesOn: false,
  backupLockOn: false,
  // O-20 (Dec 2, 2026): switches that were in the code; blank = today's values (src/lib/code-switches.ts)
  codeSwitchOverrides: "",
  // OT-15 (Dec 2, 2026): Google Maps first for addresses, only when on (needs a key with a card: costs past the free credit)
  geoGoogleOn: false,
  // OT-05 (Dec 2, 2026): text auto-replies while "texts to test numbers only" is on: "test" (today) or "send"
  autoReplyTestWindow: "test",
  // OT-06 (Dec 2, 2026): address re-check found another zone with the same delivery charge: "send" (today) or "skip"
  zoneSameChargeEmail: "send",
  payBreakdownPickupLine: "kept",
  catalogTextMode: "series",
  catalogJoinInvite: "none",
  // Deep check addendum (Dec 2, 2026, 10:45 PM): more choices and custom values, all blank or off = today
  catalogTextMaxPictures: "",
  catalogJoinInviteWords: "",
  payBreakdownPickupWords: "",
  storageOldPhotoDays: "30",
  storageRawCopyDays: "90",
  settingScopes: "",
  // Decided items, Other (Dec 2, 2026): Abraham's decision stays the default; the alternatives are choices, off
  promoSecondNumber: "",
  startJoinMode: "instant",
  joinConfirmWhen: "first_time",
  restTextHold: "promos_only",
  stopFooterEvery: "first_text",
  emailTagline: "slogan",
  geoOrder: "google_census_osm",
  jobEveryHours: "",
  extraStopWords: "",
  extraHelpWords: "",
  extraNopromoWords: "",
  /** New plan item 36 (Dec 2, 2026), Campaigns: the JOIN invitation switch (off, as today) and the promo sending hours
   *  (8 AM to 9 PM today; never wider: src/lib/area-code-tz.ts) */
  joinInviteOn: false,
  /** New plan item 58 (Dec 2, 2026): the Owner may set an order's rentals amount by hand, with a reason (General
   *  Settings switch). Off = today: nobody changes a price by hand. */
  handPriceOn: false,
  /** New plan item 37 (Dec 2, 2026): Messages and triggers > Owner alerts (JSON, src/lib/owner-alert-routes.ts). Empty
   *  = today: every alert on, by email to the Owner; info@ texts to (845) 777-7585. */
  ownerAlertRoutes: "",
  /** New plan item 39 (Dec 2, 2026): per message, the English date or English and Hebrew (JSON, src/lib/message-dates.ts).
   *  Empty = English everywhere, as today. */
  messageDates: "",
  promoStartHour: "8",
  promoEndHour: "21",
  adminLinkHoldMinutes: "25",
  catalogTextPicture2: "",
  deliveryPromoStart: "",
  deliveryPromoEnd: "",
  /** Orange County, NY sales tax, applied to the whole order including delivery. */
  salesTaxPercent: "8.125",
  /** Kiryas Joel ($10 zone). Full list to come from Abram. */
  zoneKjPlaces: "Kiryas Joel\nKiryas Yoel\nTown of Palm Tree\nPalm Tree",
  /** Surrounding towns ($15 zone), all in Orange County. */
  zoneAreaPlaces: "Monroe\nBlooming Grove\nWoodbury\nHighland Mills\nChester\nHarriman\nMiddletown\nWashingtonville",
  /* Address check with two backups (Abraham, Nov 27, 2026, 2:02 AM): the rest of Orange County by town name (used only
     when no map service answers), the two free backups, and the re-check timing */
  zoneCountyPlaces:
    "Orange County\nGoshen\nNewburgh\nNew Windsor\nWarwick\nFlorida\nPort Jervis\nCornwall\nCornwall on Hudson\nMontgomery\nWalden\nMaybrook\nPine Bush\nWallkill\nGreenwood Lake\nTuxedo\nTuxedo Park\nOtisville\nWesttown\nSlate Hill\nUnionville\nPine Island\nSugar Loaf\nCampbell Hall\nCircleville\nBullville\nCuddebackville\nHuguenot\nVails Gate\nSalisbury Mills\nMountainville\nCentral Valley\nRock Tavern\nHighland Falls\nWest Point\nFort Montgomery\nSouthfields\nArden\nHamptonburgh\nCrawford\nDeerpark\nMount Hope\nMinisink\nWawayanda\nGreenville",
  geoBackupCensusOn: true,
  geoBackupOsmOn: true,
  addressRecheckEarlyMinutes: "15",
  addressRecheckEarlyForMinutes: "60",
  addressRecheckLaterMinutes: "60",
  /* Jewish calendar (Abraham, 2026-11-06). Diaspora; zmanim for Monroe / Kiryas Joel. Booleans as "yes"/"no". */
  /* Sola PhonePay (Abraham, Nov 14, 2026): card by phone through Sola's free PhonePay line. Off; Owner test first. */
  /** The Owner's sign-in username (Abraham, Nov 14, 2026); staff usernames live on their accounts */
  ownerUsername: "",
  solaPhonePayOn: true, // Abraham, Nov 18, 2026: passed the test; on for every caller
  // Card payment by phone limits (Abraham, Nov 17, 2026): tries per call, and declines per caller phone in 24 hours
  phonePayTriesPerCall: "6", // Abraham, Dec 1, 2026, 12:17 PM ET: 6 card tries per call (was 3)
  phonePayDeclinesPerDay: "5",
  // Abraham, Nov 18, 2026: up to 5 calls with card tries per caller number in 24 hours (replaces 5 declines)
  phonePayCallsPerDay: "5",
  phonePayBlockHours: "24", // item 61 (Abraham, Dec 2, 2026): hours back the calls with card tries are counted
  phonePaySolaNoResultMinutes: "3", // payments audit (Dec 2, 2026): caller silent on Sola, minutes before we hang up the Sola line (Abraham, Dec 1: about 3)
  phonePayEmailsOff: "",
  phoneSaysDiscount: true, // Q50, Abraham's final decision (Dec 3, 2026, 11:03 PM ET): stays On; box 156 tells a caller with a discount (as Nov 19) // item 61: failed-try emails to the Owner turned off (comma list); "" = every one on, as before
  // Chanukah and Chol Hamoed rentals (Abraham, Nov 18, 2026, approved): one price per booking day, picked up the next
  // morning; Friday is one full day, picked up 1 hour after Shabbes; no promos, discounts or offers those weeks.
  holidayPerDayChanukah: true,
  holidayPerDayCholHamoed: true,
  holidayNoPromos: true,
  holidayPickupAfterShabbesMin: "60",
  holidayMutzeDeliveryAfterMin: "120", // Abraham, Nov 22, 2026: about two hours after Shabbes, everywhere
  holidaySundayPickup: "09:00",
  holidayFridayMutzeDays: "1.5",
  // Q26 (Abraham, Dec 2, 2026, 12:07 AM): an item kept over a closed day costs this many times its own day price
  closedDayPriceTimes: "1.5",
  // Item 47 (Abraham, Dec 2, 2026): the closed-day offer On/Off, and its price on Chanukah and Chol Hamoed (2 day prices)
  closedDayOfferOn: "yes",
  /** Edit Order (add items only) on Delivered and Picked-up orders: "yes" as today, "no" hides it (src/lib/edit-order.ts) */
  editDeliveredOrders: "yes",
  closedDayHolidayTimes: "2",
  // Q30 (Abraham, Dec 2, 2026, 12:10 AM): laser tag, every Nth pack this percent off (on/off: laserThirdSetHalfOn)
  laserPackEvery: "3",
  // Q29 (Abraham, Dec 2, 2026): paddle boats per order, boats 1-2 at $60, boat 3 and after at $45 (item pricing)
  paddleBoatPriceCents: "", // empty = the boat's own catalog price ($60)
  paddleBoatLaterPriceCents: "4500",
  paddleBoatLaterFrom: "3",
  laserPackPercent: "50",
  // One discount per order and which may combine (Abraham, Dec 2, 2026, 12:04-12:11 AM): Admin > Discount Combining
  discountCombine: "",
  // New plan item 49 (Abraham, Dec 2, 2026, 1:34 AM ET): Admin > Offers. The numbers of the current offers, and the
  // Owner's own offers built from blocks (empty list = prices exactly as before)
  thuSunTimes: "1.5",
  fourthSundayAfter: "3",
  customOffers: "",
  offerWordsDraft: "", // question 49 parked for Abraham: draft words for the Thursday to Sunday note and the free Sunday name (not used until approved)
  // Item 50 (Abraham, Dec 2, 2026): Admin > Discounts, discounts for everyone, a category, a date range, first
  // bookings, schools and organizations (JSON list; empty = none)
  discountRules: "",
  // Item 51 (Abraham, Dec 2, 2026): General settings > Fees and Tax. The promo price per zone (empty "anywhere else" =
  // no promo there, as before), sales tax per delivery zone and the added fees list (JSON lists; empty = none)
  deliveryPromoKjCents: "0",
  deliveryPromoAreaCents: "1000",
  deliveryPromoOutsideCents: "",
  taxRatesByZone: "",
  addedFees: "",
  // Item 52 (Abraham, Dec 2, 2026): Catalog, laser tag add-ons. "Only with a maze" (on = as before) and each add-on's
  // own price with a maze and without one (JSON by item id; empty = as before)
  laserAddonsMazeOnly: true,
  laserAddonPriceRules: "",
  // Item 59 (Abraham, Dec 2, 2026): General settings > Payment Methods (JSON list; empty = today's methods as they are)
  paymentMethodList: "",
  payLinkOwnMethodsOn: false, // payments audit: your own methods on the payment link (off: as before; on = Abraham's OK of the words)
  payLinkOwnMethodsTitle: "Other Ways to Pay", // draft heading above them on the payment link // JSON list; empty = no offers of the Owner's own
  holidayMutzeAloneDays: "1",
  /** Bug 2 (parked): how the days box above is used ("off" = not used, as today; draft until Abraham approves). */
  mutzeAloneDaysUse: "off",
  /** Books audit (parked): a cancelled booking's invoice: "asToday" or "nothingOwed" (draft until Abraham approves). */
  invoiceCancelledBooking: "asToday",
  /** Books audit Dec 2, 2026: the payment terms new invoices start with (days; 0 = due now, as before). */
  invoiceTermsDays: "0",
  // After Sola shows a DECLINED charge: seconds to wait (Sola is saying the result) before hanging up the call to Sola,
  // so the caller never hears Sola cut off mid-sentence or its new-amount question (Abraham, Nov 18, 2026). Set from a test call.
  phonePayDeclineHangupSeconds: "6",
  // Sola hang-up helper (Abraham, Nov 18, 2026, option a): Twilio sends the Sola call audio to our free Cloudflare
  // helper, which hangs up about half a second after Sola stops talking once Sola's record shows the result. Off until
  // the real test call passes (then the Owner ticks it in Admin > Phone > Sola PhonePay).
  solaListenOn: false,
  // P1 item 4 (Abraham, Dec 3, 2026): everything about the listening helper editable in Admin
  solaListenSteps: "direct,music,backup", // the payment steps it listens on
  solaListenMaxMinutes: "10", // the longest time it listens to one call to Sola (1 to 30)
  solaListenPauseMs: "500", // the pause after Sola stops talking before the hang-up (200 to 3000 ms)
  solaListenKeyDays: "45", // P1 item 3: the helper key changes by itself every this many days (1 to 365)
  // Q-P4b (parked for Abraham, Dec 4, 2026; Off = today): the "could not confirm your payment" ending also plays
  // "Please try again later.", the thank-you and "Bye for now!" (the P4 pieces) when the caller presses no key
  unconfirmedTryAgainEnding: false,
  solaListenKeyGraceHours: "2", // P1 item 4 (audit): hours the old key still works after a change (1 to 24)
  // Sola word listener (Abraham approved Dec 3, 2026, 7:58 PM ET): acts on what Sola SAYS (Off = today; needs the helper)
  solaWordsOn: false,
  solaWordsApproved: "approved", // Sola's word for approved (comma-separated)
  solaWordsDeclined: "declined,denied,not approved", // Sola's words for declined (comma-separated)
  solaWordsRefPauseMs: "1000", // Sola's pause after the reference number before the hang-up (300 to 5000 ms)
  solaWordsRefWaitSeconds: "15", // after approved, how long to wait for the reference number (5 to 60 s)
  solaWordsCheckMinutes: "15", // safety check window: Sola's report must show the heard number by then (5 to 120)
  // Silence check: no Sola voice, no key tones and no result for this many seconds = check Sola once more, then box 147
  phonePaySilenceSeconds: "20",
  /** New plan 9B item 17 (Abraham, Dec 2, 2026): the "please hold" line before the payment line (on, which recording),
   *  the longest the call to Sola waits for that line to finish before joining (seconds), and the wait before calling
   *  Sola a second time (seconds). Admin > Phone > Sola PhonePay. Defaults are today's. */
  /** New plan 9C item 24 (Dec 2, 2026): offers during the call (src/lib/phone-offers.ts); defaults are today's */
  phoneOfferSecondDayOn: true,
  phoneOfferLaserSetOn: true,
  phoneOfferSecondOneOn: true,
  phoneOfferOceanOn: true,
  phoneOfferOceanRepeat: "once",
  phoneOfferLaserMaxSets: "3",
  phoneOfferNearestBefore: "60",
  phoneOfferNearestAfter: "90",
  /** Deep audit (item 24): the jumping balloons (item numbers) that lead to the ocean balls offer; blank = every one */
  phoneOfferOceanItems: "",
  /** Deep audit (item 24): item taken keys, "sizes" (1 sizes, 2 days; today) or "dates" (used once the line says it) */
  phoneOfferTakenOrder: "sizes",
  phonePayHoldLineOn: true,
  phonePayHoldLine: "pay_hold_secure",
  phonePayHoldMaxWait: "60",
  phonePayRetryWaitSeconds: "3",
  /** Menus made of several recordings: the Owner's order (JSON, src/lib/ivr/menu-order.ts). Empty = the default order. */
  menuOrders: "",
  solaPhonePayOwnerOnly: false,
  solaPhonePayNumber: "+18334343354",
  solaPhonePayBackup: "+18444227356",
  /** Digits sent to PhonePay: w = half a second; {pin} {amount} {dollars} {order}. Matches Abraham's Nov 15 test call:
   * wait for the greeting, PIN and pound; wait for the amount question, amount in cents and pound; wait, then 1 to
   * confirm. Nothing after that: the caller types the card. */
  solaPhonePayDigits: "wwwwwwwwww{pin}#wwwwwwwwwwwwwwwwwwwwwwww{amount}#wwwwwwwwww1",
  /** Owner custom charge (owner voicemail menu, key 7): its own digits (leave {amount} out if PhonePay should let the
   * Owner type the amount) and the highest amount allowed, in cents ($5,000.00). */
  solaPhonePayCustomDigits: "wwwwwwwwww{pin}#",
  solaPhonePayCustomCapCents: "500000",
  /** Payment test list (Abraham, Nov 15, 2026): while PhonePay is "test numbers only", only these callers are offered
   * pay by card. One phone number per line. */
  paymentTestNumbers: "+18457777585\n+18457990925\n+18452135239",
  /** Which service takes card payments on the phone line (Owner only, Admin > Phone > Sola PhonePay): "sola" (Sola
   * PhonePay, the live default) or "stripe" (Twilio Pay with the Stripe connector, test numbers only until Abraham
   * approves Stripe live mode). Sola stays for the staff POS and the website either way. */
  phoneCardProvider: "sola",
  /** Delivery fees by map area (Abraham, Nov 15, 2026): the shapes from his Google map, with his names and prices
   * (JSON, filled by the live build and Admin > Delivery settings > Reload the map). Empty = the town-name rule. */
  deliveryAreas: "",
  /** Achird for the whole line (Abraham, Nov 15, 2026): Owner-only, off. When on, lines with changing parts are put
   * together from Hark's recordings (pieces, numbers, letters, rental names) whenever every part is recorded. */
  achirdWholeLine: false,
  /** Google voice for the changing parts (option B): Owner-only, off. Needs GOOGLE_TTS_API_KEY; costs money. */
  googleLiveVoice: false,
  ttsDraftWording: false, // TTS fallback (Abraham, Dec 2, 2026, 11:54 PM ET): true = draft (unapproved) wording also plays by TTS; off as he asked
  /** Texting test window (Abraham, Nov 16, 2026). Off since Nov 25, 2026 ("You can turn on the text messages."): every
   * customer gets texts (consent rules unchanged). The Owner can switch it in Admin > Phone settings. */
  smsTestOnly: false,
  /** O41: a test address; when set, every email (except sign-in codes) goes only there. Blank = today. */
  emailTestOnlyTo: "",
  /** O40: emergency pause: stop every text and email at once, sign-in codes excepted (off = today). */
  emergencyPauseSends: false,
  requestRefOn: false,
  privacyRequestLogOn: false,
  privacyRequestDueDays: "45",
  retentionReviewYears: "0",
  /** O18: a "Run Again" button on a failed timed job in System Status (off = today). */
  jobRerunButtons: false,
  /** O46: System Status checks the email domain's SPF, DKIM and DMARC records (off = today). */
  emailDnsCheckOn: false,
  /** O22: System Status shows the database size and the largest tables (off = today). */
  usageDisplayOn: false,
  /** Plan O60 (Dec 3, 2026): Owner emails at 50/75/90% of the free database and email limits (off = today). */
  budgetAlertsOn: false,
  /** Plan O30 (Dec 3, 2026): who to call after Abraham in an emergency ("" = Abraham only, as today). Shown on Admin > Guides. */
  incidentBackupContact: "",
  /** Plan O60: a monthly dollar amount for texts ("" = no text budget alert; Abraham sets it). */
  textBudgetDollars: "",
  /** O21: System Status lists which outside services have their keys set (names only; off = today). */
  connectionsPanelOn: false,
  /** O38: the Owner can download every texting consent record for a number as one file (off = today). */
  consentEvidenceExport: false,
  /** O8: internet addresses staff may use Admin from, one per line (blank = anywhere, today; the Owner is never blocked). */
  adminIpAllowList: "",
  /** O52: email the Owner when a serious weather alert covers a booked day in the next 3 days (off = today). */
  weatherAlertsOn: false,
  /** Plan O52 wind (Dec 3, 2026): wind or gusts (mph) on a booked day that alert the Owner ("" = no wind alert, as today). */
  weatherWindMph: "",
  weatherAlertDays: "3",
  /** Plan O68 (Dec 3, 2026): target seconds for a public page to load on a phone ("" = no target, as today; Abraham: 2 or 3?). */
  pageLoadTargetSeconds: "",
  /** CR-B141 (Dec 3, 2026): the load test's targets, passed by hand to scripts/load-test.ts --targets ("" = docs/performance-targets.md defaults). */
  loadTestTargets: "",
  /** O42: the same text or email to the same person within this many minutes is not sent again (0 = today). */
  duplicateGuardMinutes: "0",
  smsTestNumbers: "+18457777585\n+18457990925",
  deliveryAreasLoadedAt: "",
  /** The $10 streets (Hark's Kiryas Joel list, Nov 15, 2026), one per line. Every other address in the delivery areas
   * is $15 (Ruach Hchaim $20). Owner-editable in Admin > Delivery settings. */
  localStreets: "Acres Road\nAmsterdam Way\nAnipoli Drive\nApta Way\nAustra Parkway\nBakertown Road\nBeer Shava Street\nBerdichev Drive\nBuchanan Court\nCarter Lane\nChernobyl Court\nChevron Road\nChust Road\nCounty Route 105\nDaj Boulevard\nDavid Weider Boulevard\nDinev Road\nDriveway\nDrubige Way\nDzikov Street\nEahal Court\nFillmore Court\nForest Road\nFrankfurt Road\nG Road\nGarfield Road\nGetzil Berger Boulevard\nGorlitz Court\nHamaspik Way\nHamburg Way\nHayes Court\nHershey Friedman Way\nIron Hill Plaza\nIsrael Zupnick Drive\nKahan Drive\nKalev Way\nKarlin Boulevard\nKarlsburg Road\nKashinov Road\nKerestier Court\nKomarna Way\nKoritz Court\nKosnitz Drive\nKrakow Boulevard\nKrolla Drive\nLeipnik Way\nLemberg Court\nLipa Friedman Lane\nLiska Way\nLizensk Boulevard\nLublin Way\nMaglenitz Street\nMelitz Road\nMeron Drive\nMezabish Place\nMezabish Road\nMeziritch Street\nMinkach Way\nMordche Sher Boulevard\nMountain Road\nNadvorna Way\nNickelsburg Road\nNicklesburg Road\nNininger Road\nOrshava Court\nPaksh Place\nPilnua Road\nPrag Boulevard\nPremishlan Way\nPreshburg Boulevard\nQuickway Road\nRadamsk Way\nRatzfert Way\nRimenev Court\nRovna Court\nRuzhin Road\nS M Rosmer Road\nSanz Court\nSasev Court\nSatmar Drive\nSchunnemunk Road\nSeven Springs Mountain Road\nShinev Court\nSiget Court\nState Route 17 West\nStrelisk Court\nStropkov Court\nTaitch Court\nTarnigrad Way\nTarnopol Way\nTaylor Court\nTeverya Way\nToltchav Way\nTzfas Road\nUngvar Street\nUnnamed Street\nVan Buren Drive\nVitebsk Street\nVolova Court\nVyoel Moshe Drive\nYoel Klein Boulevard\nZenta Road\nZiditchoc Street\nZlotchev Way",
  calendarEnabled: "yes",
  calendarLatitude: String(DEFAULT_LOCATION.latitude), // Books item 55: the starting location, from business-location.ts
  calendarLongitude: String(DEFAULT_LOCATION.longitude),
  /** Erev Shabbes closes at: "chatzos" (halachic midday) or "candles" (candle lighting) */
  erevShabbosClose: "chatzos",
  /** Erev Yom Tov closes at: "chatzos" or "candles" (pending Abraham; default chatzos) */
  erevYomTovClose: "chatzos",
  /** Minutes before sunset for candle lighting (used only when a "candles" close is chosen) */
  /** Abraham, Nov 26, 2026, 11:51 PM: the phone stops new bookings and payment this many minutes before candle lighting */
  /** Abraham, Nov 27, 2026, 12:19 AM: the latest time to book for the same day (regular days, HH:MM, 24-hour) */
  sameDayCutoff: "15:30",
  /** ...and on Friday and Erev Yom Tov: "chatzos" (halachic midday) or a time HH:MM */
  sameDayCutoffErev: "chatzos",
  /** Abraham, Nov 27, 2026, 12:33 AM: same-day delivery takes about this many hours (from-to), close by ... */
  sameDayHoursClose: "2.5-3.5",
  /** ... and in the surrounding areas */
  sameDayHoursFar: "3.5-4.5",
  /** Map areas counted as close by for that notice, one per line; empty = the Kiryas Joel (local) zone only */
  sameDayCloseAreas: "",
  /** Abraham, Nov 27, 2026, 12:47 AM: failed address tries before the caller goes back to the address-method menu */
  addressTriesBeforeMenu: "5",
  phoneCutoffMinutes: "15",
  /** ...and a caller's cart at that moment is saved until this many minutes after Shabbes / Yom Tov ends */
  shabbesSaveMinutes: "60",
  candleLightingMinutes: "15", // Abraham, Nov 14, 2026: Monroe lights 15 minutes before the first shkia
  /** Reopen after Shabbes / Yom Tov: minutes after sunset, or "tzeis" for nightfall at 8.5 degrees */
  reopenAfter: "72", // Abraham, Nov 14, 2026: reopen at Rabbeinu Tam, 72 minutes after sunset
  /** Item 48 (Abraham, Dec 2, 2026): extra minutes after the reopen time before the phone opens again (0 to 30) */
  reopenExtraMinutes: "2",
  closeCholHamoed: "no",
  closeChanukah: "no",
  closePurim: "yes",
  closeTishaBav: "yes",
  closeMinorFasts: "no",
  closeLagBaomer: "no",
  /** Books item 53 (Abraham, Dec 2, 2026): "yes" closes every phone line on Mutze Shabbos and on the evening after a
   * Yom Tov ends (switch on the Hours page). "no" (the starting value): each line follows its own Mutze Shabbos hours. */
  closeMutzeShabbos: "no",
  /** BK-10 (Dec 3, 2026): the evening before a closed Purim or Tisha B'Av (the day starts the evening before). "" (as
   *  today): the normal evening hours, closed from midnight. "closedAtSunset": closed from sunset. "ownHours": the
   *  hours in holidayEveHours. */
  holidayEveBefore: "",
  /** BK-10: own hours for those evenings, one per line: "Purim: 19:00-21:00" or "Tisha B'Av: closed". */
  holidayEveHours: "",
  /** Owner overrides, one per line: "2027-01-01 closed" or "2027-04-25 open" (optionally followed by a note) */
  calendarOverrides: "",
  /** Books item 54 (Abraham, Dec 2, 2026): the business's own days on Business hours & holidays: a name, and which
   * phone lines the day's Open / Closed / hours entry is for (JSON by date: {"2027-01-05": {"name": "Staff day",
   * "lines": ["cs"]}}). No lines (the starting value) = every line and bookings, exactly as before. */
  calendarDayExtras: "{}",
  /* Office hours (walk-ins and live calls), Eastern time, "HH:MM-HH:MM" (24-hour). The automated phone system
     books 24/7 regardless. Items marked "to confirm" are Abraham's pending answers. */
  /** Hours page (Abraham, Nov 25, 2026, 4:54 PM): every line's schedule, groups and date overrides, as JSON; empty = the decided defaults. */
  hoursSchedules: "",
  hoursMonThu: "10:30-19:00",
  /** Friday opening; closing follows the Erev Shabbes rule (chatzos) until Abraham confirms. */
  hoursFridayOpen: "10:30",
  hoursSunday: "11:30-19:00",
  /** Motzei Shabbes opening: "tzeis+120" = 2 hours after Shabbes ends (Abraham), "tzeis", or HH:MM. */
  hoursMotzeiOpen: "tzeis+120",
  hoursMotzeiCloseWinter: "23:00",
  hoursMotzeiCloseSummer: "00:00",
  /** Which Motzei Shabbes closing applies: "dst" = summer while daylight saving time is in effect (to confirm). */
  hoursMotzeiSeason: "dst",
  /** Chol Hamoed hours (opening to confirm). */
  hoursCholHamoed: "10:30-22:30",
  /** Chanukah: same late hours as Chol Hamoed (Abraham). Friday of Chanukah still closes at chatzos. */
  hoursChanukah: "10:30-22:30",
  /*
   * "Speak to someone" (hotline option 0) routing. One number per line: "Label | phone | ring seconds".
   * Empty = ring FORWARD_PHONE / ADMIN_PHONE as before. sequential = one after another; simultaneous = all at once.
   */
  operatorTargets: "",
  operatorMode: "sequential",
  /** The person answering must press 1, so a personal voicemail picking up doesn't take the call. */
  operatorAcceptPrompt: true,
  operatorAcceptText: "Call from the Hup Up Attractions hotline. To accept, press 1. To pass, press 2.",
  /*
   * Ring lists for main-menu keys 2 (equipment instructions and guidance), 4 (customer service), 5 (issues during a
   * rental), 6 (delivery and pickup) and 8 (schools, corporate events and organizations; the list key 2 had before
   * Nov 8, 2026). Same format as operatorTargets. Empty = ring the operator list (key 0).
   */
  /*
   * Abraham (Phone Menu v3): each line rings its list this many times (25 seconds a ring, set per number), then
   * that line's voicemail. After hours: 0 and 5 still ring, 6 rings 8:00 AM to 10:30 PM (Friday and Erev Yom Tov
   * until 4:00 PM or an hour before candle lighting, whichever is earlier); the rest go to voicemail. Shabbes and
   * Yom Tov: nothing rings. The announcement staff hear is editable per line (empty = the standard one).
   */
  ringAttempts0: "3",
  ringAttempts2: "3",
  ringAttempts4: "3",
  ringAttempts5: "3",
  ringAttempts6: "3",
  ringAttempts8: "3",
  /* Abraham (section 17): after hours, Shabbes and Yom Tov every extension goes to voicemail; switch per line in Admin */
  ringAfterHours0: false,
  ringAfterHours2: false,
  ringAfterHours4: false,
  ringAfterHours5: false,
  ringAfterHours6: false,
  ringAfterHours8: false,
  /* After-hours window per line, editable in Phone settings (Abraham, Nov 14, 2026). Key 6 keeps the approved hours. */
  ringAfterFrom0: "", ringAfterTo0: "", ringErevTo0: "", ringErevToSummer0: "", ringErevBefore0: "0",
  ringAfterFrom2: "", ringAfterTo2: "", ringErevTo2: "", ringErevToSummer2: "", ringErevBefore2: "0",
  ringAfterFrom4: "", ringAfterTo4: "", ringErevTo4: "", ringErevToSummer4: "", ringErevBefore4: "0",
  ringAfterFrom5: "", ringAfterTo5: "", ringErevTo5: "", ringErevToSummer5: "", ringErevBefore5: "0",
  ringAfterFrom6: "08:00", ringAfterTo6: "22:30", ringErevTo6: "15:00", ringErevToSummer6: "16:00", ringErevBefore6: "90",
  ringAfterFrom8: "", ringAfterTo8: "", ringErevTo8: "", ringErevToSummer8: "", ringErevBefore8: "0",
  ringAnnounce0: "",
  ringAnnounce2: "",
  ringAnnounce4: "",
  ringAnnounce5: "",
  ringAnnounce6: "",
  ringAnnounce8: "",
  /** Extension names staff hear in the call announcement (empty = the default name for that key). */
  /** New plan 9C item 21 (Abraham, Dec 2, 2026), Phone settings, every default today's: each line's extension number
   *  (staff hear it; blank = no number), on/off, what an empty list rings (the operator list, or voicemail), and whether
   *  staff phones show the hotline number instead of the caller's. */
  ringNumber0: "0",
  ringNumber2: "2",
  ringNumber4: "3",
  ringNumber5: "4",
  ringNumber6: "5",
  ringNumber8: "",
  ringOn0: true,
  ringOn2: true,
  ringOn4: true,
  ringOn5: true,
  ringOn6: true,
  ringOn8: true,
  ringFallback2: "operator",
  ringFallback4: "operator",
  ringFallback5: "operator",
  ringFallback6: "operator",
  ringFallback8: "operator",
  ringShowHotline0: false,
  ringShowHotline2: false,
  ringShowHotline4: false,
  ringShowHotline5: false,
  ringShowHotline6: false,
  ringShowHotline8: false,
  /** Item 21: extensions the Owner added (one per line "number | name"); they need Claude to connect them to a key. */
  ringExtraLines: "",
  /** Parked question (Dec 2, 2026): each added extension rings like one of the lines, JSON {number: line key}; blank = not connected */
  ringExtraRoutes: "",
  /** 9C item 22 (Dec 2, 2026): the order of the 12 recorded jumping balloons on the phone and which are read; blank = box 153 as recorded */
  phoneBalloonList: "",
  /** 9C item 30 (Dec 2, 2026): the computer voice for lines with no recording (a Twilio Chirp3 HD voice); blank = IVR_VOICE, today Puck */
  hotlineVoice: "",
  /** 9C item 30: the speaking speed for lines with no recording, 0.75 to 1.5; "1" = normal (today) */
  hotlineVoiceRate: "1",
  /** 9C item 31 (Dec 2, 2026): system errors (src/lib/error-steps.ts); defaults today's */
  phoneErrorLine: "tech_error",
  phoneErrorAction: "hangup",
  phoneStepDeadlineSeconds: "0", // deep check Dec 2 item 4: 0 = off (today)
  closedGreetingSaysDate: false, // deep check Dec 2 item 10 (draft words)
  reopenNameAfterYomTov: "weekday", // deep check Dec 2 item 10: "weekday" (today) or "mutzeYomTov"
  closedGreetingFallback: "menu", // deep check Dec 2 item 9: "menu" (today) or "voicemail"
  callEventsKeepDays: "0", // deep check Dec 2 item 30: 0 = keep call events forever (today)
  deliveryOnlyTotal: true, // Abraham, Dec 3, 2026, 11:10 PM ET: the phone says only the one delivery charge for the order; off = the per-item lines before
  itemTakenMenuV2: true, // Item taken menu v2 (Abraham, Dec 3, 2026, 10:50 PM ET): Screens 1 to 4, on once its tests passed (his Dec 3 rule); Off = the menu before v2
  key5OrderInfo: true, // P23: main menu key 5 says the caller's nearest upcoming order first (words approved Dec 3, 10:57 PM; on once its tests passed); Off = rings line 6 as today
  mainKey8Action: "catalog", // PH-01: "catalog" (today), "schools", "submenu" (both once their line is approved) or "operator"
  cartKey4Mode: "confirm_existing", // P8 (Abraham, Dec 3, 2026, 9:02 PM ET; on once its tests passed): the recorded clear_cart_confirm, then 1 clears
  // PH-02 choices before P8: "now", PH-02: "now" (today), "confirm", "confirm_timed" or "remove_list" (each once its line is approved)
  cartClearConfirmSeconds: "5", // PH-02 (c): seconds with no key before the cart is kept
  smsConsentWrongKeys: "3", // P9 (Abraham, Dec 3, 2026): 3 wrong keys in a row = no texts, on to Box 56 (was 0 = no limit)
  // PH-03 before P9: PH-03: wrong keys allowed on the order texts question (0 = no limit, today)
  smsConsentWrongThen: "no_texts", // PH-03: then "no_texts", "operator" or "no_choice_once"
  resumeTakenMeanwhile: "skip", // PH-04: "skip" (today), "name", "one_line" (once its line is approved) or "offer"
  laserOfferMode: "name", // PH-05: "name" (today), "item_type", "per_item" or "warn"
  // Batch Dec 3, 2026 (Abraham, 9:02 to 9:30 PM ET; Hark sent 11:53 PM): each on once its tests passed (Dec 3 rule)
  laserPackSizeOn: true, // P10: the key 9 offer by each laser item's pack size (Admin laserPackSizes; blank = from the name)
  laserPackSizes: "{}", // P10: {"item number": pack size}; any whole number; 6 and 4 have key 9 lines
  oceanTakenLineOn: true, // P13: ocean balls taken a moment before confirming: ocean_taken (press 1 = the sizes left)
  oceanAlonePriceOn: true, // ocean balls booked with no jumping balloon on the day: the price when booked alone
  oceanAlonePrices: "200 | 20\n500 | 30\n700 | 40", // balls | dollars, the price when booked alone
  mazeOnlyNoPacks: true, // maze alone ("Inflatable maze only"): the extra laser packs stay only with a maze with guns
  deliveryOceanAloneAsBalloon: true, // P14: ocean balls only: the jumping balloon delivery charge; never "0 dollars"
  key7DeliveryFromPieces: true, // P15: key 7 delivery charges from recorded pieces and number clips, current Admin prices
  laserOfferPerItem: "{}", // PH-05: {"item number": "key9" | "another" | "none"}
  payEmailFailed: "pay_now", // P11 (Abraham, Dec 3, 2026): "pay_now" (on once its tests passed); PH-06 / PH-07: "today", "silent", "text", "operator" or "retry"
  termsLinkFlowV2: true, // Terms press 1 (Abraham, Dec 3, 2026): one-text request, STOP -> email, START within 24 h -> text once
  termsLineEmailOrText: false, // Abraham, Dec 3, 2026: the Terms line "by email or text message" stays off until the final Terms are in
  stoppedLinkByEmail: true, // Abraham, Dec 3, 2026, 11:49 PM ET: a STOP number's link goes to the email on file with no question
  retiredSlots: "", // PH-09: lines waiting for words that the Owner retired (never played; empty = none, today)
  ringLine2Visible: false, // PH-09: key 2 instructions not ready ring the instructions line (2) instead of customer service
  phoneStarHouseMode: "default", // PH-10: "default" (the item 44 switch, off = today), "pound", "star" or "star_clears"
  phoneStarUnitMode: "default", // PH-10: the same for the unit screen
  extraBalloonsMode: "list", // PH-11: "list" (today, item 47), "off", "describe" or "free_list"
  phoneCatsMoreKey: "9", // PH-12: the categories menu key for more categories ("9" today, or "8")
  phoneAddAnotherCats: "", // PH-12: category numbers whose items offer "To add another, press 1." (empty = none, today)
  newExtReach: "operator", // P33: "operator" (today), "menu_key" or "typed"; 2 and 3 need approved main-menu words
  resumeTakenEach: true, // P12 (Abraham, Dec 3, 2026, 9:16 PM ET): welcome back plays the item-taken screen for each taken item
  cartHoldP30: true, // P30 (Abraham, Dec 3, 2026, 11:30 PM ET): 25-minute hold renewed only by keys, warnings at 20 and 24 minutes, released at hang-up
  payNowNoCardGo: "today", // Dec 4 question: P11 pay now chosen but card payment on the call is not open: "today", "operator" or "text"
  streetMoreLettersLine: false, // P20 question (Dec 4, 2026): more than nine streets: the draft street_search_more_letters line first (off; words waiting)
  termsLinkFailGo: "menu", // Terms link could not be sent (Dec 4, 2026 question): "menu" (today, went_wrong) or "terms" (went_wrong_try, the Terms step again; once its words are approved)
  key7NoBoatLine: false, // Dec 4 question: key 7 with no extra-boat charge plays the draft line without the boat amount, once approved
  key7OceanLineP14: false, // P14/P15 question (Dec 4, 2026): key 7 plays the draft delivery_charges_live_p14 (ocean balls alone pay the bounce house charge) once approved
  oceanPriceChangeLine: false, // Dec 4, 2026 question: after a balloon is removed and the ocean balls price changes, the draft ocean_price_changed line (off; words waiting)
  phoneOrderStatus: false, // P-A (Abraham approved Dec 4, 2026, 11:00 AM ET): order status by caller number (off; draft lines)
  phoneOrderStatusKey: "5", // P-A: the main menu key for the order status offer (5 or pound; proposed to Hark)
  phoneOrderStatusRecentDays: "3", // P-A: orders this many days back still count as recent (0 to 30)
  phoneCallbackOffer: false, // P-B (Abraham approved Dec 4, 2026): call back offer instead of waiting on hold (off; draft lines)
  phoneCallbackOfferSeconds: "120", // P-B: seconds of waiting before the offer (30 to 900)
  phoneCallbackLines: "4", // P-B: the staff lines that offer it (4 = customer service)
  phoneTextPhotoTerms: false, // P-C (Abraham approved Dec 4, 2026): a photo of the item by text on the item screens (off; draft lines). The Terms by text is already built (Terms step, key 1)
  phonePhotoScreens: "both", // P-C: which item screens offer it: both, balloon (balloon details), product (other items)
  phonePhotoKey: "3", // P-C: the key (3 to 9; 0, 1, 2 and star are used on those screens)
  phoneMissedCallText: false, // P-D (Abraham approved Dec 4, 2026): one text after a missed call (off; draft words; A2P: only numbers with order-text consent)
  phoneMissedCallTextWhen: "both", // P-D: both, hangup (hung up before a menu choice) or after_hours (called while closed)
  phoneMissedCallTextLink: "book", // P-D: the link in the text: book (the booking page) or home (the home page)
  catsKey0Cart: true, // P32 (Abraham, Dec 3, 2026, 11:27 PM ET): categories key 0 always opens the cart; empty: back to the categories
  extReachedBy: "none", // PH-15: "none" (today: added extensions are not on any menu), "key", "operator" or "submenu"
  extMainKey: "#", // PH-15: the main menu key for added extensions ("#" is the only key the main menu does not use)
  checkoutOrderMode: "fixed", // PH-16: "fixed" (today), "movable" (Box 34 and Box 49) or "full" (also the Terms)
  checkoutStepOrder: "directions, sms, terms", // PH-16: the Owner's order (used only with "movable" or "full")
  phoneOfferTakenPerCategory: "", // PH-17: {"category id": "sizes" | "dates" | "days_only"}; blank = the order above (today)
  phoneOfferTakenDaysOnlySingle: false, // PH-17: items with no other size get the nearest-days-only menu (off = today)
  thuSunWeekendWords: true, // P21 (Abraham, Dec 3, 2026, 10:59 PM ET): Box 18 key 4 says the weekend special line; on once its tests passed. Off = the line before
  phoneThuSunOn: true, // PH-18: Thursday to Sunday on the phone follows the Offers switch (today); off = not by phone
  unpaidExitGoodbye: "thanks_bye", // PH-19: "thanks_bye" (today), "silent", "disconnect" or "offer_link"
  catalogGotKeys: "today", // PH-20: "today" (pound, 1, 2), "confirm_ending" (1, 2, 3 once approved) or "custom" (the words' keys)
  wentWrongMode: "today", // PH-21: went_wrong with an error action other than the main menu: "today", "menu" or "plain"
  vmAfterHoursLine: "today", // PH-21: after-hours greeting: "today", "after_hours" (vm_after_hours) or "closed" (vm_closed)
  zeroDeliveryWords: "today", // PH-22: delivery of 0 dollars: "today" ("0 dollars"), "free" (draft) or "skip" (address saved line)
  oceanTakenThen: "next", // PH-24: an ocean balls set taken a moment ago: "next" (today: just booked line, go on) or "offer"
  staffHoldMusicLines: "all", // PH-25 (d): with hold music on, the lines that use it: "all" (today) or ring line keys, e.g. "4, 0"
  staffWhisperCaller: "off", // PH-25 (b): staff hear who is calling before press 1: "off" (today), "number" or "name_number"
  cutoffRules: "one", // PH-27: "one" (today: payments close with the closing line) or "both" (also the older cut-off before candle lighting)
  streetSearchP20: true, // P20 (Dec 3, 2026): the approved street keypad lines (on once their tests passed)
  hallSearchWays: "", // P28: the hall search ways after key 4, in order, e.g. "name, letters, list, phone"; empty = today
  hallLetterMethod: "one_press", // P28: "one_press" (key 2 = A, B or C) or "multi_tap" (2 once = A, twice = B)
  callerIdCheck: "none", // P36: "none" (today) or "house" (the house number check before an existing order is heard)
  lookupHallKey: "off", // PH-28: lookup screen 1 key 4 for a hall: "off" (today), "speech", "list", "letters" or "cs"
  hallsListOn: false, // decided item A21: halls stay in the Directory (the decision); On = a Halls list on the Directory page
  lookupHallIds: "", // PH-28: the Directory entry numbers that are halls (empty = entries with no first name and no phone)
  dirSameAddress: "none", // PH-29: two households at the same address and unit: "none" (today: no match), "ask" or "newest"
  dirUnitAsk: "today", // PH-29: the unit question for a house in the Directory: "today", "never" (no unit there) or "multi" (only 2+ units)
  errorAfterPaid: "today", // PH-30: a technical error after the card was approved: "today" (error line, before-payment goodbye), "approved" or "own_words"
  spokenDateYear: "never", // P14 (decided Nov 18: weekday, month, ordinal day): "never" (decided) or "next_year" (the year too for a date next year)
  threeDigitDate: "mdd", // P17 (decided Nov 26: 105 = January 5th): "mdd" (decided) or "reject" (3 digits not taken; the caller tries again)
  someoneHomeLineOn: true, // P62 (decided Nov 30): "Please make sure someone is home to receive it." at the end of a paid delivery call
  receiptKnownEmail: "ask", // P80 (decided Nov 25: receipt by email offered): "ask" (decided) or "send" (an email on file gets it with no question)
  lookupSayName: true, // P64 (decided Nov 23): the lookup reads the name it found with the address; off = the address only
  phoneSetupOfferOn: true, // P67 (decided Dec 1): Box 34 offers setup (key 2) when a Setup service is priced
  phoneSetupCats: "", // P67: the category numbers whose items get the setup offer (empty = every category, as decided)
  smsConsentAsk: "not_opted", // P70 (decided Nov 25): Box 49 asks only callers not yet signed up: "not_opted", "always" or "never"
  twilioFallbackCheck: false, // deep check Dec 2 item 26: read the hotline number's fallback address at Twilio (off = no check)
  ttsHealthCheck: false, // deep check Dec 2 item 27: one Google voice check an hour in business hours (off = none)
  ttsHealthLast: "", // deep check Dec 2 item 27: the last check's result (written by the check)
  ttsFallbackVoice: "none", // deep check Dec 2 item 27: the voice for names when Google fails ("none" = the hotline voice)
  slowStepAlertSeconds: "0", // deep check Dec 2 item 28: keep phone steps slower than this (0 = off, today)
  ivrErrorLog: false, // deep check Dec 2 item 28: keep phone steps that ended in a caught error (off, today)
  ivrLogKeepDays: "30", // deep check Dec 2 item 28: days the kept slow or failed steps stay
  ivrProblemLog: "[]", // deep check Dec 2 item 28: the kept steps (the last 200)
  stopInSentence: "promo", // deep check Dec 2 item 29: "promo" (today: promotional texts only) or "all" (a full STOP)
  ownerPhoneFallback: "+18457777585", // deep check Dec 2 item 24: the Owner's phone when ADMIN_PHONE is missing (today's)
  nameVoice: "en-US-Chirp3-HD-Puck", // deep check Dec 2 item 23: the Google voice for names and live lines (today Puck)
  pricesFromCatalogInLines: false, // deep check Dec 2 item 17: delivery prices linked to the lines that say them (off, today)
  hoursLineFromSchedule: false, // deep check Dec 2 item 18: the hours linked to the whole key 7 recording too (off, today)
  textingNumber: "+18454157585", // deep check Dec 2 item 20: the texting number spoken in the opted-out line (today's)
  allowLetsInPrompts: true, // deep check Dec 2 item 22: "Let's" may be saved (today); off refuses it like any contraction
  addOfferSaysPrice: false, // deep check Dec 2 item 15: off (today); plays the priced drafts once approved
  phoneCacheSeconds: "0", // deep check Dec 2 item 6: 0 = off (today); 30 recommended
  payLegJoinMode: "poll", // deep check Dec 2 item 12: "poll" (today, checks every second) or "push"
  phoneUnknownStepLine: "went_wrong",
  phoneUnknownStepAction: "menu",
  /** 9C item 25 (Dec 2, 2026): checkout steps the Owner can switch off (src/lib/checkout-steps.ts); all on as today */
  phoneCheckoutDirectionsOn: true,
  phoneCheckoutBreakdownOn: true,
  phoneAddressLookupOn: true,
  /** Deep audit (item 25): an address with units in the directory must type a unit (today); off = asks 1 unit, 2 none */
  phoneUnitRequiredOn: true,
  /** Audit (item 25): the order texts question (Box 49) before the delivery instructions (Box 34); off = Box 34 first (today) */
  phoneCheckoutSmsFirst: false,
  /** 9C item 28 (Dec 2, 2026): welcome back (src/lib/welcome-back.ts); defaults are today's */
  phoneWelcomeBackOn: true,
  phoneWelcomeBackCalls: "1",
  phoneWelcomeBackDays: "0",
  /** 9C item 23 (Dec 2, 2026): key 2 and key 6 recordings per attraction type (src/lib/attraction-lines.ts); blank = today's */
  phoneAttractionLines: "",
  /** 9C item 26 (Dec 2, 2026): the most streets read after a keypad street search (1 to 9, keys 1 to 9); default 9 as today */
  phoneStreetMatchesMax: "9",
  ringName0: "",
  ringName2: "",
  ringName4: "",
  ringName5: "",
  ringName6: "",
  ringName8: "",
  /** Key 9 (feedback and comments voicemail) name in alerts */
  ringName9: "",
  ringTargets2: "",
  ringMode2: "sequential",
  ringAccept2: true,
  ringTargets4: "",
  ringMode4: "sequential",
  ringAccept4: true,
  ringTargets5: "",
  ringMode5: "sequential",
  ringAccept5: true,
  ringTargets6: "",
  ringMode6: "sequential",
  ringAccept6: true,
  ringTargets8: "",
  ringMode8: "sequential",
  ringAccept8: true,
  /**
   * Caller blocking (checked first on every call). One per line: pattern | note.
   * Patterns: an exact number, * for any digits (+1845*), ? for one digit (+1845555????), or "withheld".
   */
  blockedCallers: "",
  /** 9C item 32 (Dec 2, 2026): caller IDs that count as withheld (one per line); defaults today's list (caller-filter.ts) */
  phoneWithheldList: "anonymous\nrestricted\nunknown\nunavailable\nprivate\n+266696687\n+86282452253\n+8656696",
  /** 9C item 32: what blocked callers get: busy (today), line (a recording slot, then hang up) or voicemail */
  phoneBlockedAction: "busy",
  phoneBlockedLine: "",
  /** 9C item 27 (Dec 2, 2026): the keypad email endings, one per line (src/lib/email-endings.ts); used once the ending menu's words name them */
  phoneEmailEndings: "gmail.com\noutlook.com\nyahoo.com\nicloud.com",
  /** 9C item 26 (Dec 2, 2026): the zip menu's zips in key order (src/lib/zip-menu.ts); used once the menu's words name them */
  phoneZipMenu: "10950\n10930\n10918\n10992\n10917\n10926",
  /** Hotline item 44 (Dec 2, 2026): star ends the house number and unit entry at once (pound then waits); off = today */
  phoneStarNowHouseUnit: false,
  /** 9C item 26 (Dec 2, 2026): letters the keypad street search compares, 2 to 8 (the intro line's number wins when it plays) */
  phoneStreetLetters: "4",
  /** 9C item 22 (Dec 2, 2026): categories that ask the quantity on the phone, JSON {category id: highest 2-9}; blank = none (today) */
  phoneQtyAsk: "",
  /** 9C item 22 (Dec 2, 2026): key 9 on the categories menu lists categories without a key 1 to 7; off = today */
  phoneCatsMore: false,
  /** 9C item 23 (Dec 2, 2026): the attractions on keys 2 and 6, one per line (1, 2, 3 or c<category id>); blank = 1, 2, 3 (today) */
  phoneAttractionTypes: "",
  /**
   * Call recording (Abraham O): OFF until he approves the notice wording and turns it on himself (Owner-only switch
   * in Settings). When on, every call hears the recording notice first; recording starts only after it.
   */
  callRecording: false,
  /** Hark's review item 9 (Nov 26, 2026): a fresh code and typed words before turning on call recording, the Google
   *  voice, PhonePay or Stripe. Off until Abraham approves the screenshots. */
  sensitiveSwitchGuard: true, // Q62 (Abraham, Dec 1, 2026, 10:32 PM ET): locked on, it cannot be switched off
  /** Admin handoff Phase 2 (Nov 27, 2026): switches that were set in code, now Owner settings, each at today's value. */
  liveRefundsOn: false,
  invoiceEmailOn: true,
  staffPromoMode: "owner_preview",
  /** Admin plan Phase 2 (Nov 28, 2026): the seasonal offers sign-up confirmation text (approved and on since Nov 27,
   *  2026) was switched on in code; now an Owner setting, at today's value (on). */
  seasonalJoinConfirmOn: true,
  seasonalJoinConfirmScope: "asBuilt", // WB-45: website sign-ups always get the confirmation (today)
  startReplyMode: "console", // WB-35: the Twilio console reply unchanged (today)
  unprovenSignupMode: "leave", // WB-54: as today
  unprovenAskText: "", // WB-54 ask: the Owner's approved words (empty = nothing can be sent)
  firstTextEndingMode: "today", // WB-47: short ending for brand-new numbers, long footer on the first order text after consent
  /** Admin plan (Nov 28, 2026): the pay page's notice from the Shabbes / Yom Tov cut-off until the phone reopens. Starts
   *  as today's placeholder (PAYMENTS_CLOSED_PLACEHOLDER, not approved); the Owner can publish his own exact words. */
  payClosedNotice: "Payments are closed at this time.",
  /** Abraham, Nov 30, 2026, 12:44 AM ET (approved exact): the line over the order on /paid once the payment is recorded. */
  paidConfirmedLine: "Thank you, your payment was received and your order is confirmed.",
  /** Claude question 41 (Nov 30, 2026, 10:26 PM ET): the notice when Shabbes and Yom Tov are back to back, with {day} and
   *  {time} (the reopen day and time). Empty until Abraham approves its words: the notice above shows instead. */
  payClosedReopenNotice: "",
  /** Abraham, Nov 29, 2026, 12:09 AM ET: the pay page during the Shabbes window, his exact words ({start} = Shabbes ends,
   *  Rabbeinu Tam; {end} = one hour later); the line break before "A good Shabbes!" is its own line. */
  payShabbesNotice: "Our payments are closed for Shabbes, this link will open again right after Shabbes, on Mutze Shabbos at {start}, and stay open for two hours, until {end}. Please make sure to finish your payment then, and your order will be all set.\nA good Shabbes!",
  /** Admin handoff Phase 4 (Nov 27, 2026): explicit item types from Catalog > Item types (JSON); empty = from the names. */
  itemTypes: "",
  /** Abraham, Nov 26, 2026, 8:34 PM: staff may book Mutze Shabbes every week (not the phone, not the website) */
  staffMutzeEveryWeek: true,
  /** Abraham, Nov 26, 2026: at most this many promo texts per customer per calendar year (the wording says 5) */
  promosPerYear: "5",
  pastCustomerPromoOn: false, // new plan A542 suggested discount for past customers, staff apply it by hand
  pastCustomerMinOrders: "3", // new plan A542 past orders needed for the suggested discount
  pastCustomerPercent: "10", // new plan A542 the suggested percent off for past customers
  /** Mutze Shabbes by staff: delivery this many minutes after Shabbes ends (150 = two and a half hours) */
  staffMutzeDeliveryAfterMin: "150",
  /** Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): a delivery time from midnight until this time belongs to the Saturday before */
  mutzeNightCutoff: "06:00",
  /** Q60 (Abraham, Dec 1, 2026, 10:32 PM ET): the one-time JOIN invite, exact approved wording; editable in Admin > Campaigns */
  /** Q54 (Abraham, Dec 1, 2026): the Owner's names for the phone menus in the call log ({ menu ID: name }); Admin only */
  phoneMenuNames: "{}",
  joinInviteText: "Hup Up Attractions: You will receive text notifications and updates about your order. To also receive our special offers and new rentals, reply JOIN.",
  /** Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM): "percent:<1-200>" or "minus:<cents>" per week kind; 100 percent = as before */
  mutzePriceChanukah: "percent:100",
  mutzePriceCholHamoed: "percent:100",
  mutzePriceRegular: "percent:100",
  /** Abraham, Nov 28, 2026, 10:40 PM: "Add the extra option ... But dont turn it on." Off; locked until the phone lines are approved */
  phoneMutzeRegularWeeks: false,
  /** Bookkeeping (Abraham T): Sola processing rate, to estimate fees and the net deposit per payment. Owner sets them from the Sola statement. */
  solaFeePercent: "0",
  solaFeeCents: "0",
  /** Bookkeeping reminders: days before a bill, sales tax or estimated tax due date. */
  bookReminderDays: "7",
  /** Balance sheet: cash in the bank on the day the books start (Owner enters it; cents) and that date. */
  bookOpeningCashCents: "0",
  bookOpeningDate: "",
  /** General ledger (Bookkeeping spec): set by the Owner once the accountant approves. Empty = not set up yet. */
  glChartApprovedBy: "",
  glChartApprovedOn: "",
  glFiscalYearStartMonth: "",
  glAccountingMethod: "",
  glBaseCurrency: "USD",
  /** Journal entries at or above this amount (cents) need a second person to approve. Empty = always (until the Owner sets it). */
  glApprovalThresholdCents: "",
  /** Stock / warehouse address: where the delivery run starts and ends (Delivery screen route links). Owner only. */
  stockAddress: "",
  /** Website note under the hours (Abraham's wording). */
  hoursWebsiteNote: "Please note that you can book at any time using our automated phone system.",
  /** Line 8 after payment (Abraham, Nov 26, 2026; his answer is still open): skip the question for a caller who already gets promotions. */
  paidPromoSkipOptedIn: true,
  phonePromoJoinMode: "keypad", // New plan (Dec 3, 2026), WF9: "keypad" (today, Abraham Dec 1: key 1 signs up) or "yes_text" (key 1 texts the YES request; enrolled only on YES within 24 hours)
  callbackVerify: "none", // New plan (WF p.5): call-back line identity check: "none" (today), "order" (last 4 digits of the order number) or "house" (house number)
  callStatsMore: false, // New plan (RS 10.2, #26-28): dashboard Staff Calls card (answered, answer time, hung up while ringing, per staff); off
  callerPopup: false, // New plan C2 (RS 10.2, #1): Admin > Phone > Calls on the Line, the live call with the matched customer ("identity not confirmed"); off
  callerPopupMinutes: "15", // audit: Calls on the Line leaves out a call older than this many minutes (5 to 240)
  clickToCallOn: false, // New plan F8 / D (RS #30-33, EA p.4): Owner-only click-to-call bridge; costs money per call, Off until Abraham says yes
  clickToCallRingSeconds: "30", // click-to-call: seconds the customer's phone rings (10 to 60)
  clickToCallWho: "owner", // A32 (RS A-checklist p.24): who may place business-number calls from Admin: "owner" (to start) or "owner_secretary"
  phoneCouponOn: false, // A175 (RS A-checklist p.29): a coupon code typed on the phone keypad in the cart; Off; also needs couponsOn and the approved lines
  phoneCouponKey: "7", // A175: the cart key that starts the coupon entry (5, 6, 7, 8 or 0; 1 to 4 and 9 are taken)
  callTranscriptionOn: false, // A24 (RS A-checklist p.23): type up call recordings with speech-to-text (needs call recording on); costs money per minute, Off
  onTheWayAutoTemplate: "", // A46 (RS A-checklist p.24): the Owner's own template (custom.cN) texted once when a delivery is marked Out for Delivery; empty = by hand only (today)
  yomTovCutoffLine: "closing", // P18 (Abraham Dec 3, 2026): "closing" = the Yom Tov closing line (Dec 1, today); "saved" = the Yom Tov cut-off line with the real weekday and time
  speechRecognition: "twilio", // Abraham Dec 3, 2026, 8:34 PM: who types up a speaking step: "twilio" (today, default until he picks), "google", "google_then_twilio"
  googleSpeechFreeMinutes: "60", // Google free minutes a month (mode google_then_twilio); our own count, starts again on the 1st
  googleSpeechTimeoutSeconds: "3", // wait for Google's words before the step goes on with Twilio's
  shiftReminderLines: "", // A47 (RS A-checklist p.24): "Name | phone | start time", one per worker
  shiftReminderWords: "", // A47 audit Dec 4: the staff reminder words with {time}; empty = the built-in words
  shiftReminderMinutes: "0", // A47: minutes before the shift the reminder text goes; 0 = Off (today); costs money per text
  scheduledTextsOn: false, // A39 (RS A-checklist p.24): Send Later on the Owner's reply box in Messages; Off (today: texts go at once)
  secondPhoneTextsOn: false, // A43 (RS A-checklist p.24): texts from and to a customer's saved extra phones are filed under that customer (needs More Contacts on); Off
  textingRegistryCheckOn: false, // A52 (RS A-checklist p.24): Campaigns asks Twilio for the 10DLC campaign status each time it opens; Off
  bookingAlertPhones: "", // A51 (RS A-checklist p.24): more staff phones texted for every new paid booking; empty = only the Owner (today); costs money per text
  shortNoticeAlertHours: "0", // A50: an order for a day within these hours also texts "Short notice"; 0 = Off (today)
  adminCallTransferOn: false, // A12 (RS A-checklist p.23): move a live call to another ring line from Calls on the Line; Off (today: the keypad only)
  softphoneOn: false, // A30 (RS A-checklist p.24): the in-Admin phone bar (browser calls showing the business number); costs money per minute, Off
  callRecordingKeepDays: "0", // New plan C3 (RS 10.2): days call recordings are kept; 0 = kept (today; recording itself is off)
  phoneCartLeftTemplate: "", // New plan F7 (RS #49): the Owner's own approved template texted once after a hang-up with items in the cart (order-text consent only); empty = no text (today)
  assignedStaffRoute: "off", // New plan F9 (RS #2): a known caller's own staff member rings first: "off" (today), "last_staff" or "by_hand"
  assignedStaffList: "", // New plan F9: "customer phone | staff phone", one per line (by_hand)
  eventDayDriverRoute: "off", // New plan F10 (RS #3): on the delivery or pickup day, that stop's driver rings first: "off" (today), "delivery_key" (key 5) or "all_keys"
  assignedRingSeconds: "20", // New plan F9/F10: seconds the assigned phone rings before the line's own list (when not already on it)
  phoneSiteQuestions: false, // New plan F12 (RS 10.3): the surface and power questions before the total; off, and silent until Abraham approves the words
  phonePayLinkMode: "send", // New plan F6 (WF p.1, RS p.3): "send" = the payment link (today); "staff_confirm" = staff call back first (draft line)
  phoneSayChanukahDay: false, // P43 (decided Nov 21, never built): on = a Chanukah date is read with its day; off until Abraham confirms, since the slots approved word for word on Nov 25-26 read the date only
  phoneBox18CheckFirst: false, // Dec 4 (Admin's question for Abraham): an item that is not free that date (taken, or closed by a season rule) skips Box 18 and goes straight to the item taken screen; off = today (Box 18 first, then item taken after key 1)
  phoneBox18NoKeyBooks: false, // P18 alternative: no key on Box 18 (book, next day, other date) books the item for that date, as key 1; off = asks again
  phoneKey9Mode: "voicemail", // P8 alternative: "voicemail" (today, the feedback box 24/7) or "ring_in_hours" (office open: rings customer service; closed: the feedback box)
  transferLineSilentLines: "", // P22 alternative: line numbers (0, 4, 5, 6, 8 ...) that ring without the connecting line first; empty = every line says it (today)
  staffDndPhones: "", // New plan (RS #9): Do Not Disturb, staff phones never rung (one per line); empty = today
  staffDndWho: "owner", // New plan (RS #9): who may turn Do Not Disturb on: "owner" (Owner only) or "staff" (each staff member for their own phone)
  /** Disconnect ending (Abraham, Nov 26, 2026): minutes of silence with items in the cart before the disconnect check, and seconds to wait for a key. */
  /** How offers combine (Admin handoff Phase 4, Nov 26, 2026): "best" = only the biggest saving (as always); "add" = they add up. */
  offersStacking: "best",
  /** Phone timing (Admin handoff Phase 3): every wait on the phone line, defaults equal to the old built-in values. */
  ...TIMER_DEFAULTS,
  /** Website words (Admin handoff website Phase W2, Nov 27, 2026): the home page's words, starting as Abraham's approved text. */
  ...SITE_WORD_DEFAULTS,
  /** Website switches (website Phase W4, Nov 27, 2026): the catalog card on the home page (on, as today) and the most
   *  catalog sends from one internet address in 24 hours (10, as today). */
  siteCatalogCardOn: true,
  siteCatalogSendsPerAddressPerDay: "10",
  siteLogoSkyHeader: false, // WB-38: logo on light blue, each a switch (off = today)
  siteLogoSkyFooter: false,
  siteLogoSkyTab: false,
  siteAreaCardStyle: "today", // WB-38: Service Area cards in today's hero style (Option C)
  adminExportExcelOn: false, // WB-38: All Orders Excel button (off = today, CSV only)
  adminExportSheetsOn: false, // WB-38: Reports Google Sheets buttons (off = today)
  siteIconStyle: "regular", // decided items
  siteLogoSizePct: "100", // decided items
  siteShowMiddletown: false, // decided items
  siteAreaLayout: "grid", // decided items
  siteNavLayout: "even", // decided items
  siteHoursHidden: "", // decided items
  siteMotzeiLineOn: false, // decided items
  siteCatalogPreset: "today", // decided items
  siteErrorHeadingOwn: "", // decided items
  siteErrorTextOwn: "", // decided items
  greyLineHome: "short", // decided items
  greyLineTextAlerts: "short", // decided items
  greyLinePay: "short", // decided items
  siteSamplePhoneOn: true, // decided items
  signupConfirmEveryJoin: false, // decided items
  catalogOldLinkMode: "current", // decided items
  sitePickupOn: false, // decided items
  sitePickupAddress: "", // decided items
  sitePickupTimes: "", // decided items
  sitePickupOffItems: "", // decided items
  websiteRabbeinuTamMinutes: "72", // long list item 1: Rabbeinu Tam, 72 minutes after sunset (today)
  websiteCloseEarlyMinutes: "0", // decided items
  siteCatalogLineMode: "mailto", // decided items
  signupYesAskText: "", // decided item W18: the YES way's text (empty = cannot run)
  signupYesPageLine: "", // decided item W18: the page line after it
  siteTitleStyle: "bar", // new plan CF-2: page titles "Name | Hup Up Attractions" (today)
  siteFaqDatesOn: false, // new plan P1-15 follow-up: FAQ question dates not used (today: every question shows)
  siteFooterHoursAreaOn: false, // new plan CF-3: footer is contact only (today, Abraham's decision)
  siteA11yStatementOn: false, // new plan P1-14: no accessibility page (today)
  siteA11yStatement: "", // new plan P1-14: draft words, preview only
  siteClosuresOn: false, // new plan P1-12: no holidays or closures on the website (Abraham: the phone handles them)
  siteClosures: "",
  siteAfterHoursLine: "",
  siteAreaUnsupported: "", // new plan P1-13: none
  siteAreaZips: "", // new plan P1-13: no ZIP line (today)
  siteAreaZipLabel: "",
  siteItemDetailsOn: false, // new plan P1-8: no details on item pages (today)
  siteItemDetails: "",
  siteItemDetailLabels: "",
  siteCatalogApiOn: false, // new plan P1-19: the app catalog address answers "not available" (today)
  sitePageScheduleOn: false, // new plan P1-15: every page that is on shows (today)
  sitePageSchedule: "",
  sitePageSeoOn: false, // new plan P1-17: pages indexed as today, the site sharing picture, no moves
  sitePageSeo: "",
  sitePageMoves: "",
  siteMediaLibraryOn: false, // new plan P1-16: Admin > Website shows the photos as today
  siteMediaDetails: "", // filled in by Upload Photo
  siteCategoryPagesOn: false, // new plan P1-7: no category pages (today)
  siteCategorySeo: "",
  siteFaqSearchFrom: "11", // long list C: the search box from 11 questions (more than 10, today)
  siteFaqOn: false, // new plan P1-11: no FAQ page (today)
  siteFaq: "", // new plan P1-11: no questions yet
  siteFaqWords: "", // new plan P1-11: draft page words, preview only
  siteAnnouncementsOn: false, // new plan P1-10: no announcements (today)
  siteAnnouncements: "", // new plan P1-10: none
  sitePriceDisplay: "switch", // new plan P1-9: as the prices switch (today)
  sitePriceCallWords: "", // new plan P1-9: draft "Call for pricing", preview only
  sitePriceFromWord: "", // new plan P1-9: draft "From", preview only
  sitePhase1Lock: false, // new plan NP-W09: each switch works as today
  siteInquiryFormOn: false, // new plan NP-W28: no contact inquiry form (today)
  siteInquiryOrgFormOn: false, // new plan NP-W33: no organizations inquiry form (today)
  siteOrgCalloutOn: false, // new plan P1-6: no organizations line on the home page (today)
  siteInquiryWords: "", // new plan NP-W28: empty = the draft words, preview site only
  signupCodesPerPhoneHour: "3", // long list C: 3 codes an hour per phone (today)
  signupCodesPerIpHour: "10", // long list C: 10 codes an hour per internet address (today)
  signupCodeWrongTries: "5", // long list C: 5 wrong tries end a code (today)
  siteInquiryPerPhoneHour: "3", // long list C: 3 forms an hour from one phone (today)
  siteInquiryDuplicateDays: "30", // long list C: same person within 30 days is linked (today)
  siteInquiryPerIpHour: "10", // new plan NP-W31: 10 forms an hour from one internet address
  sitePhotosOn: false, // decided item W2: no photos (Abraham, Nov 3, 2026)
  sitePhotos: "", // decided item W2: set by Upload Photo
  optionLayers: "", // DEEP CHECK addendum: extra option rules per DEEP CHECK setting (none = today)
  signupCodeMode: "today", // WB-34: the code box (today = open sign-up on the live site until the words are approved)
  signupCodeOwnWords: "", // WB-34: own code box words (name: words per line)
  siteLogoSource: "url", // WB-51: the logo link field (today)
  siteLogoUploaded: "", // WB-51: set by Upload Logo (Admin > Website)
  siteSectionBreaks: "", // WB-37: no section break (today); 2 = between Our Rentals and Why Choose
  siteCatalogTextMode: "today", // WB-36: the ticked box, then the catalog texts (today)
  siteCatalogReplyAskText: "", // WB-36 reply way: the Owner's approved words (empty = off on the live site)
  siteCatalogReplyAskedLine: "",
  /** Website plan items 67-69 (Abraham, Dec 2, 2026), each starting as today's website: the home page sections in
   *  order, the Owner's own pages (none), the logo (today's) and brand colors (today's), the legal pages' own text and
   *  effective date (empty = today's) and Terms on the live website (off, as today). */
  siteHomeSections: HOME_SECTIONS_DEFAULT,
  ...SCHEMA_DEFAULTS, // deep check W-05: Google business details (today's structured data)
  webConsentMarketingWeb: "", // deep check W-01: the new box words (empty = today's)
  webConsentMarketingWebOn: false,
  siteTextsPerDayMax: "0", // deep check W-14: no business-wide cap (today)
  guardPhraseStyle: "caps", // WB-42: TURN ON CALL RECORDING (today)
  siteFormDownLine: "today", // WB-46: as today (the error page)
  siteFormDownLineOwn: "", // WB-46: none yet
  siteGoogleFriday: "out", // WB-53: Friday left out of Google's hours (today)
  siteAreaLineMode: "kept", // WB-39: today's line
  siteAreaLineOwn: "", // WB-39: none yet
  receiptLastLine: "due", // WB-48: Total due (today)
  siteInvoiceTitleStyle: "dot", // WB-43: today's title
  siteUnsubscribeDescription: "", // WB-44: none (today)
  sitePayDescription: "", // WB-44: none (today)
  siteInvoiceDescription: "", // WB-44: none (today); draft: Your invoice from Hup Up Attractions. View or print it here.
  paidCalendarOn: false, // deep check W-15: no calendar file (today)
  paidReceiptPdfOn: false, // deep check W-15: no receipt PDF (today)
  paidCalendarLabel: "Add to Calendar", // deep check W-15: draft
  paidReceiptPdfLabel: "Download Receipt (PDF)", // deep check W-15: draft
  siteReviewsOn: false, // deep check W-10: no reviews section (today)
  siteReviews: "", // deep check W-10: none until Abraham pastes them in
  siteReviewsTitle: "What Customers Say", // deep check W-10: draft
  siteVisitsOn: false, // deep check W-09: no counting (today)
  siteSloganCapsOn: false, // new plan CF-1: Title Case (today, capitals style guide)
  siteAvailabilityInfoOn: false, // new plan difference 3: availability never shown (today)
  siteAvailabilityWords: "", // empty = the draft words (preview site only)
  siteItemVideosOn: false, // coverage A218: item pages show photos only (today)
  siteItemVideos: "", // item name | link lines
  siteSubCategoriesOn: false, // coverage A191: every category stands alone (today)
  siteSubCategories: "", // Parent: Child, Child lines
  siteCollectionsOn: false, // coverage A194: no collection pages (today)
  siteCollections: "", // name | slug | items lines
  catalogPhotoBgRemoveOn: false, // coverage A219: photos kept as uploaded (today); remove.bg is paid, waiting on Abraham's yes
  siteHiddenItems: "", // coverage A238: every active item shows (today)
  siteHoverPreviewOn: false, // coverage A686: no hover preview (today)
  sitePortfolioOn: false, // coverage A693: no past events page (today)
  sitePortfolio: "", // photo | caption lines
  sitePortfolioWords: "", // empty = the draft words (preview site only)
  siteVisitorCityOn: false, // coverage A716/A710: nothing about the visitor's town (today)
  siteVisitorCityWords: "", // empty = the draft words (preview site only)
  siteItemQuantityOn: false, // coverage A692 (conflict): counts never shown (today)
  siteItemQuantityWords: "", // empty = the draft label (preview site only)
  siteItemFiltersOn: false, // coverage A690: no filters (today)
  siteItemFilters: "", // empty = no tags
  siteItemFilterAllLabel: "", // empty = the draft (preview only)
  siteSoldOutOn: false, // coverage A683: no badge (today)
  siteSoldOutItems: "", // empty = none
  siteSoldOutLabel: "", // empty = the draft (preview only)
  siteMegaMenuOn: false, // coverage A691: today's menu
  siteMegaMenuLabel: "", // empty = the draft (preview only)
  inquiryTasksOn: false, // coverage A495/A496: today's page
  siteVisitDetailOn: false, // coverage A492/A383: totals only (today)
  siteLeadPagesOn: false, // coverage A493: nothing kept (today)
  catalogPhotoCrop: "off", // coverage A220: kept as uploaded (today)
  siteSeasonCloseWords: "", // empty = Abraham's words (Dec 3, 2026)
  siteLeadPagesPrivacyLine: "", // Abraham's open question: no line on the live site until his words
  siteClarityId: "", // open heat-map question: none (today)
  siteAnalyticsPrivacyLine: "", // Abraham's open question: no line on the live site until his words
  siteCookieChoicesLabel: "", // no link (today)
  siteTranslateOn: false, // new plan: English only (today); Weglot is paid, waiting on Abraham's yes
  siteWeglotCode: "",
  siteInquiryPhotosOn: false, // new plan (D1 #320): the contact form takes no files (today)
  siteInquiryPhotoWords: "", // empty = the draft words (preview site only)
  siteApiPartnersOn: false, // new plan difference 6: no outside system reads our data (today)
  siteApiPartners: "", // partner name | key lines
  siteApiPartnerPerHour: "120", // new plan difference 6: questions per partner key per hour
  siteInquiryExtraOn: false, // new plan difference 5: the short form (today)
  siteInquiryExtraWords: "", // empty = the draft words (preview site only)
  siteBlogOn: false, // new plan future phase: no blog page (today)
  siteBlogPosts: "",
  siteBlogWords: "", // empty = the draft words (preview site only)
  siteAnalyticsOn: false, // new plan difference 8: no third-party analytics (today)
  siteGa4Id: "",
  siteAdsId: "",
  siteMetaPixelId: "",
  siteCookieWords: "", // empty = the notice and analytics never show or load
  siteAnnouncementStyle: "banner", // new plan future phase: today's banner
  siteContactButtonOn: false, // new plan future phase: no corner button (today)
  siteWidgetWords: "", // empty = the draft words (preview site only)
  siteIconColor: "color", // new plan difference 4: today's colored icon tiles
  siteUtmOn: false, // new plan future phase: campaign codes kept with an inquiry (Off, today)
  siteFunnelOn: false, // new plan future phase: website funnel on Website Inquiries (Off, today)
  siteLeadScoreOn: false, // new plan future phase: lead scores on Website Inquiries (Off, today)
  siteCatalogToolsOn: false, // new plan future phase: category page search, sort, view, badges (Off = plain list, today)
  siteCatalogToolsWords: "", // empty = the draft words (preview site only)
  siteItemBadges: "", // no badges or featured items (today)
  siteVisitsPerIpHour: "60", // Main CR-19 (Dec 3, 2026): at most 60 counts an hour from one internet address
  siteItemPagesOn: false, // deep check W-08: no item pages (today)
  siteTownPagesOn: false, // deep check W-08: no town pages (today)
  siteItemPageSizeOn: false, // deep check W-08: sizes are not on the website yet
  ...LANDING_DEFAULTS, // deep check W-08: draft titles and descriptions
  sitePageItemPricesOn: false, // deep check W-06: no prices on the website, as today
  helpReplyUsesSiteContact: false, // deep check W-13: today's fixed HELP reply
  invoiceLinkDays: "0", // deep check W-04: never (today)
  invoiceLinkExpiredOn: false, // deep check W-04: the not-found page until Abraham approves the words
  invoiceLinkExpiredText: "This invoice link has expired. Please call us at {phone}.", // draft (W-04), needs approval
  emailHoldRestOn: true, // deep check W-03: Abraham decided On (Nov 30, 2026, 4:09 PM ET)
  emailHoldRestKinds: HOLD_KINDS_DEFAULT, // deep check W-03: every order email kind ticked
  payLinkRealOpenOnly: false, // deep check W-02: any open counts, as today
  payLinkPreviewBots: PREVIEW_BOTS_DEFAULT, // deep check W-02: the robots ignored once the switch is on
  siteA11yExtrasOn: false, // deep check W-11: Off until Abraham approves the words
  siteBookPathTarget: "unavailable", // long list item 8: today's "temporarily unavailable" page
  siteOnlineBooking: "off", // W-07: today no online booking; preview = Owner-only try-out page, never saves an order
  websiteHoldMode: "phone", // WB-41: as a phone-line link (10 minutes) until a website checkout exists
  sitePages: "",
  siteLogoUrl: "",
  siteColors: COLORS_DEFAULT_TEXT,
  legalPrivacyText: "",
  legalPrivacyDate: "",
  legalTermsText: "",
  legalTermsDate: "",
  legalSmsTermsText: "",
  legalSmsTermsDate: "",
  termsLiveOn: false,
  termsSwitchScope: "website", // WB-49: the Terms switch covers the website only (today)
  termsLivePayOn: false, // WB-49: separate switches only
  termsLiveBookingOn: false,
  termsLivePhoneOn: false,
  payReviewPageMode: "direct", // WB-52: today, with no Terms box and no delivery address the link goes straight to the card page
  smsTermsLock: "editable", // WB-50: the texting terms page is edited with versions like the other legal pages (today)
  /** Search listing (website Phase W3, Nov 27, 2026): each public page's title and description, starting as today's. */
  ...(SEO_DEFAULTS as Record<"seoHomeTitle" | "seoHomeDescription" | "seoPrivacyTitle" | "seoPrivacyDescription" | "seoTermsTitle" | "seoTermsDescription" | "seoSmsTermsTitle" | "seoSmsTermsDescription" | "seoTextAlertsTitle" | "seoTextAlertsDescription", string>),
  disconnectSilenceMinutes: "3",
  disconnectCheckSeconds: "3",
} as const;

export type Settings = { -readonly [K in keyof typeof SETTING_DEFAULTS]: (typeof SETTING_DEFAULTS)[K] extends boolean ? boolean : string };

/**
 * Neon free plan (Nov 26, 2026): the settings are read many times per call step and page, so one read is kept in
 * memory for 15 seconds on each server instance and cleared at once by every save here. A change made in Admin reaches
 * every instance within 15 seconds. (Tests read the database every time.)
 */
const SETTINGS_TTL_MS = 15_000;
let settingsCache: { at: number; rows: { key: string; value: unknown }[] } | null = null;
export function clearSettingsCache() {
  settingsCache = null;
}
/** Deep check Dec 2 item 5 (H): the last rows read well, used when a read fails (never the factory values mid-call). */
let lastGoodRows: { key: string; value: unknown }[] | null = null;
let lastFailAlert = 0;
async function settingRows(): Promise<{ key: string; value: unknown }[]> {
  if (!process.env.VITEST && settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.rows;
  try {
    const rows = await db.select({ key: schema.appSettings.key, value: schema.appSettings.value }).from(schema.appSettings);
    settingsCache = { at: Date.now(), rows };
    lastGoodRows = rows;
    return rows;
  } catch (e) {
    console.error(lastGoodRows ? "settings load failed, using the last values read" : "settings load failed, using defaults", e);
    // at most one Owner alert an hour from each server instance (the database may be the problem, so no shared count)
    if (Date.now() - lastFailAlert > 3600_000) {
      lastFailAlert = Date.now();
      void import("@/lib/ops-alerts")
        .then((m) => m.alertOwner("Settings could not be read", `The Admin settings could not be read from the database (${(e as Error)?.message ?? e}). ${lastGoodRows ? "The phone and website went on with the last values read." : "No values had been read yet, so the starting values were used."} If this keeps happening, check the database in System status.`))
        .catch(() => undefined);
    }
    if (lastGoodRows) return lastGoodRows;
    throw e;
  }
}
/** For tests: forget the last values read and the alert time. */
export function _resetSettingsFallbackForTests() {
  lastGoodRows = null;
  lastFailAlert = 0;
}

/**
 * The settings in force now: the saved values, with the DEEP CHECK option rules on top (option-layers.ts: channel,
 * category, item, customer, order, dates, weekdays and times, Shabbos/Yom Tov). No rules (the default) = the saved values.
 */
export async function getSettings(): Promise<Settings> {
  const base = await getBaseSettings();
  const raw = (base as Record<string, unknown>).optionLayers;
  if (!raw || raw === "{}") return base;
  try {
    const L = await import("@/lib/option-layers");
    // the move onto Admin's one list (Dec 3, 2026): rules already copied into optionRules are applied there, not twice
    const { uncopiedLayers } = await import("@/lib/option-layers-convert");
    const { parseOptionRules } = await import("@/lib/setting-options");
    const layers = uncopiedLayers(L.parseLayers(raw), new Set(parseOptionRules((base as Record<string, unknown>).optionRules).map((r) => r.id)));
    if (!Object.keys(layers).length) return base;
    const at = new Date();
    let shabbos = false;
    if (L.usesShabbos(layers)) shabbos = (await import("@/lib/website-checkout-window")).websiteCheckoutWindow(at, base as never).closed;
    return L.applyLayers(base as Record<string, unknown>, layers, L.currentLayerCtx(), L.layerNow(at, shabbos)) as Settings;
  } catch (e) {
    console.error("option rules not applied", e);
    return base;
  }
}

/** The saved values only, without option rules (Admin editors show and change these). */
export async function getBaseSettings(): Promise<Settings> {
  const out = { ...SETTING_DEFAULTS } as Settings;
  try {
    const rows = await settingRows();
    for (const r of rows) {
      if (!(r.key in out)) continue;
      // The database hands back a saved "72" as the number 72; keep every value the same type as its default
      const def = (SETTING_DEFAULTS as Record<string, unknown>)[r.key];
      // (a saved list, like the delivery map areas, comes back as a list: kept as its JSON text)
      const v = typeof def === "string" && r.value !== null && typeof r.value !== "string" ? (typeof r.value === "object" ? JSON.stringify(r.value) : String(r.value)) : r.value;
      (out as Record<string, unknown>)[r.key] = v;
    }
  } catch (e) {
    console.error("settings load failed, using defaults", e);
  }
  // Q62 (Abraham, Dec 1, 2026, 10:32 PM ET): the safety check on sensitive switches (live refunds, live payments) is
  // locked on: a value saved earlier (off) is never used
  out.sensitiveSwitchGuard = true;
  if (!out.smsForwardPhone) out.smsForwardPhone = process.env.ADMIN_PHONE || "";
  if (!out.supportPhone) out.supportPhone = process.env.TWILIO_PHONE_NUMBER || "";
  rememberPaymentTiming(out as Record<string, unknown>); // Payments deep check item 16
  rememberLocation(out); // Books item 55: one zmanim location everywhere
  rememberCodeSwitches(out as unknown as Record<string, unknown>); // O-20: the switches that were in the code
  rememberPaOptions(out as Record<string, unknown>); // Pricing audit PA items: the Owner's choices for pure helpers
  // Deep check addendum (Dec 2, 2026): the Owner's option rules that depend only on the time (a date range, weekdays,
  // Shabbos and Yom Tov). Rules for a channel, category, item, customer or order apply where that is known
  // (settingsFor). Nothing saved (the default) = nothing changes.
  if (typeof out.optionRules === "string" && out.optionRules.trim() && out.optionRules.trim() !== "[]") {
    try {
      const { applyOptionRules } = await import("@/lib/setting-options");
      return applyOptionRules(out as unknown as Record<string, unknown>, {}, new Date(), true) as unknown as Settings;
    } catch (e) {
      console.error("option rules not applied", e);
    }
  }
  return out;
}

/** Values in the history are kept wrapped ({ v }) so "12" stays the text "12" (the database turns a bare "12" into 12). */
export const wrapValue = (v: unknown) => ({ v }) as never;
export const unwrapValue = (x: unknown): unknown => (x && typeof x === "object" && "v" in (x as object) ? (x as { v: unknown }).v : x);
type Tx = Pick<typeof db, "select" | "insert" | "update">;

/**
 * The value really stored for a setting (or its default), with no fallbacks filled in from the server (Hark's review
 * M6: a blank forward phone must not be recorded as the server's phone number).
 */
/**
 * Whether a setting's current value is the one a history row saved (Admin deep audit, Dec 4, 2026): a list setting
 * (Discounts, Offers) is kept as the list but its history as the list's text, maybe spaced differently, so text that
 * reads as JSON is compared by what it holds. Used by both Undo buttons.
 */
export function sameSettingValue(a: unknown, b: unknown): boolean {
  const asJson = (v: unknown) => {
    if (typeof v !== "string") return JSON.stringify(v ?? null);
    try {
      return JSON.stringify(JSON.parse(v));
    } catch {
      return JSON.stringify(v);
    }
  };
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (a != null && b != null && typeof a !== "object" && typeof b !== "object" && String(a) === String(b)) || asJson(a) === asJson(b);
}

export async function rawSetting(key: string, tx: Tx = db): Promise<unknown> {
  const [row] = await tx.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, key)).limit(1);
  // customer words (words.<id>): their original text when never changed (Nov 28, 2026)
  const def = (SETTING_DEFAULTS as Record<string, unknown>)[key] ?? (key.startsWith("words.") ? (await import("@/lib/customer-words")).wordDef(key)?.text : undefined);
  if (!row) return def;
  const v = row.value;
  return typeof def === "string" && v !== null && typeof v !== "string" ? (typeof v === "object" ? JSON.stringify(v) : String(v)) : v;
}

const sameValue = (a: unknown, b: unknown) => (typeof a === "object" || typeof b === "object" ? JSON.stringify(a) === JSON.stringify(b) : String(a) === String(b));

/** Write the live value only (no history row): used inside a publish, which records its own version. */
export async function writeSettingValue(tx: Tx, key: string, value: unknown, userId: number | null) {
  clearSettingsCache();
  if (key.startsWith("words.")) (await import("@/lib/customer-words")).clearWordsCache();
  await tx
    .insert(schema.appSettings)
    .values({ key, value: value as never, updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never, updatedAt: new Date(), updatedBy: userId } });
}

/**
 * Save a setting from any Admin page or the system (Hark's review H3, Nov 26, 2026): the live value and a history row
 * (the value before, the new value, who, and which page) are written together, so All settings shows every change and
 * Undo always knows the real value before. A save that changes nothing writes no history.
 */
export async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K], userId?: number | null, source = "Saved on its Admin page") {
  let was: unknown;
  const write = async (tx: Tx) => {
    const before = await rawSetting(key, tx);
    was = before;
    await writeSettingValue(tx, key, value, userId ?? null);
    if (sameValue(before, value)) return;
    await tx.update(schema.configVersions).set({ status: "replaced" }).where(and(eq(schema.configVersions.key, key), eq(schema.configVersions.status, "live")));
    await tx.insert(schema.configVersions).values({ key, value: wrapValue(value), previous: wrapValue(before), status: "live", reason: source.slice(0, 300), createdBy: userId ?? null, publishedBy: userId ?? null, publishedAt: new Date() });
  };
  if (typeof db.transaction === "function") await db.transaction((tx) => write(tx as unknown as Tx));
  else await write(db);
  clearSettingsCache();
  // A value spoken inside recordings changed (Nov 27, 2026): flag those recordings (after the save, never inside it)
  // (the Hours page flags its own recordings from the customer service hours only: extra check HP5)
  if (key !== "recordingFlags" && key !== "recordingLinks" && key !== "recordingValues" && key !== "hoursSchedules" && !sameValue(was, value)) {
    const { linkedValueChanged } = await import("@/lib/recording-flags");
    await linkedValueChanged(`setting:${String(key)}`, was ?? (SETTING_DEFAULTS as Record<string, unknown>)[key as string], value, userId ?? null);
  }
}

export async function deleteSetting(key: string) {
  clearSettingsCache();
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, key));
}

/** The lowest payment link hold (Abraham, Dec 1, 2026, 4:51 PM ET): at 1 the phone would say "one minutes". */
export const MIN_LINK_HOLD_MINUTES = 2;

/** How long a payment link holds the rentals (Batch 4, Nov 25, 2026): "phone" (10) or "admin" New booking (25). */
export async function linkHoldMinutes(kind: "phone" | "admin"): Promise<number> {
  const s = (await getSettings()) as Record<string, unknown>;
  // WF-21: while uniformTenMinutePaymentHold is On, every payment-step hold is exactly 10 minutes (Off = today)
  const { uniformPaymentHoldOn, UNIFORM_PAYMENT_HOLD_MINUTES } = await import("@/lib/uniform-payment-hold");
  if (uniformPaymentHoldOn(s)) return UNIFORM_PAYMENT_HOLD_MINUTES;
  const raw = s[kind === "phone" ? "phoneLinkHoldMinutes" : "adminLinkHoldMinutes"];
  const n = Math.floor(Number(raw));
  if (raw === null || raw === undefined || String(raw).trim() === "" || !Number.isFinite(n) || n > 240) return kind === "phone" ? 10 : 25;
  // a stored value below 2 (0, 1, or less) is treated as 2 (Abraham, Dec 1, 2026)
  return Math.max(MIN_LINK_HOLD_MINUTES, n);
}

/**
 * Deep check AD-12 (Abraham, Dec 2, 2026, 8:40 PM ET): how long a website order would hold the rentals, if a website
 * checkout is built (none today). One setting since Dec 3, 2026: websiteHoldMode (Website's WB-41, src/lib/website-hold.ts:
 * phone, admin, own or continue); the older websiteHoldFrom was removed.
 */
export async function websiteHoldMinutes(): Promise<number> {
  const { websiteHold } = await import("@/lib/website-hold");
  return websiteHold((await getSettings()) as unknown as Record<string, unknown>).minutes;
}
