import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";

/* New plan WF-15 T14 / T16 (Website-First p.10, Dec 3, 2026): every new feature is behind its own Admin switch, OFF by
   default, listed in All Settings with an explanation. This list is also the spec-to-switch map for the Admin part. */
const NEW_PLAN_SWITCHES: Record<string, string> = {
  orderEditConflictCheckOn: "WF-4.4-11 Edit Order refuses a save when someone else changed the order",
  ordersNoDeleteOn: "WF-6 order numbers never reused: orders can never be deleted",
  taxOverrideOn: "WF-37 sales tax set by hand with a reason",
  taxExemptRulesOn: "WF-6-13 tax exempt needs the tick and a certificate number",
  overrideReasonRequiredOn: "WF-6-13 every discount needs a reason",
  priceHistoryOn: "WF-6-1 scheduled price changes",
  taxConfirmOn: "WF-6-10 sales tax rate confirmation",
  stockBlocksOn: "WF-5-11 blocked dates take units out of stock",
  stockBufferOn: "WF-5-4 spare units kept back",
  inspectOnReturnOn: "WF-5-12 inspection after pickup",
  stockViewOn: "WF-5-9 Stock by Day grid",
  priceTraceOn: "WF-36 Why This Price on the order page",
  uniformTenMinutePaymentHold: "WF-21 every payment-step hold lasts exactly 10 minutes",
  packingListOn: "WF-8-4 packing list on Deliveries",
  posQuotesOn: "WF-4.4-7/8 Save as Quote on New Booking",
  dashboardFiltersOn: "WF-4.1-7 Dashboard filters",
  catalogHistoryOn: "WF-3.3-4 Catalog change history",
  catalogDraftsOn: "WF-3.3-2 Catalog drafts",
  editPresenceOn: "WF-4.4-11 Edit Order presence warning",
  stopOrderOn: "WF-8-5 manual stop order",
  equipmentDetailsOn: "WF-5-13..16 staff equipment details",
  eventDetailsOn: "WF-4.4-3 event details",
  customerNoteOn: "CR-A-315 note for the customer, apart from staff notes",
  driverActionIdsOn: "EA-13 a driver press sent twice is done once",
  unitConflictsOn: "CR-A-253 Conflicts list on Equipment Units",
  jobGuardOn: "CR-3.2-4 timed jobs one at a time, Stopped after repeated failures",
  messagePauseOn: "CR-20-2 Pause Automatic Messages on an order",
  photoTypesOn: "CR-12-9 a type on each delivery photo",
  problemTypesOn: "CR-2-9 kinds of driver problems, injury Owner only",
  payQrOn: "CR-8-2 pay link QR code on the order page",
  returnChecklistOn: "CR-12-7 pickup return checklist per unit",
  staffPositionsOn: "A632 positions list and each worker's position",
  staffEventReportOn: "A630 worker event report per order",
  staffSurveyOn: "A629 manager post-event survey per order",
  staffSafetyOn: "A628 safety records per worker with dates that run out",
  staffTrainingOn: "A627 training items with a quiz question",
  staffTimeOffOn: "A619 time-off requests",
  staffShiftsOn: "A615 workers ask for open stops or trade their stops, the office approves",
  pullSplitMultiples: "A577 list multiples one by one on the pull sheet",
  pullSheetOn: "A448 pull sheet page with stages, close, categories, team member, export, report",
  pullOnlyOn: "A303 things to bring that are not charged",
  serviceToItemOn: "A301 make a Catalog item from a custom line",
  sunsetDefaultOn: "A306 default time at sunset in Event Details",
  screenLabelsOn: "A837 rename words on the Admin screens (for example Quote to Estimate)",
  ordersBulkOn: "A349 bulk team note or to-do on ticked orders, show only ticked",
  ordersDueColumnOn: "A765 Amount Due column on the Orders list",
  ordersTermsFilterOn: "A351 filter the Orders list by Terms signed or not",
  ordersSavedViewsOn: "A347 saved views of the Orders list per staff member",
  ordersColumnsPickOn: "A346 choose which columns the Orders list shows",
  orderTemplatesOn: "A294 order templates: a named set of items loaded on New Booking",
  orderDuplicateOn: "A293 Duplicate Order: New Booking filled from an old order's chosen parts",
  orderCoordinatorOn: "A314 project coordinator across many orders",
  orderLostOn: "A331 mark an order lost with a reason",
  orderChecklistOn: "A324 color-coded checklist on each order",
  recordFilesOn: "A318 / A319 / A477 files on an order or a customer",
  orderThreadOn: "A317 / A522 team notes thread on each order",
  customerTagsOn: "A468 / CR-4-3 tags on each customer",
  customerFieldsOn: "A469 own customer fields",
  customerReferralOn: "A474 referred by",
  customerBlockOn: "A478 / CR-A-478 block a customer with a reason; Owner override",
  customerIdNoteOn: "A475 ID on file, a short note only (waits for Abraham's decision)",
  customerChecklistOn: "A483 customer checklist of tick boxes",
  customerLastContactOn: "A467 last contact and last customer action dates",
  reauthOn: "EA-3 password again before refunds, role changes and downloads",
  customerTimelineOn: "WF-4.2-5 one customer timeline",
  customerContactsOn: "WF-4.2-3/4 more contacts and a customer type",
  editAddKeepDeliveryOn: "Open question Q3: items added to a paid order keep its delivery charge",
  vehiclesOn: "WF-8-2/8-6 vehicles and helpers",
  amendmentPdfOn: "WF-10-4 changes record for staff",
  signedCopyPdfOn: "WF-10-3 PDF copy of each terms acceptance",
  paidNeedsApprovalOn: "WF-12-7 paid features need an approval date",
  couponsOn: "WF-6-8 coupon codes on Add Discount",
  freeDeliveryOverOn: "WF-6-8 free delivery over an amount",
  minOrderOn: "WF-6-8 minimum order on New Booking",
  identityCheckOn: "WF-4.2-8 identity confirmed before private details",
  moreDriverStagesOn: "WF-8-7 more driver steps",
  posAlternativesOn: "WF-4.4-5 nearest options on New Booking",
  posReadBackOn: "WF-4.4-9 read the order back before booking",
  supportAccessOn: "WF-13-6 time-limited staff access",
  mfaRequiredOn: "WF-13-8 two-step sign-in",
  blockPickupDay: "WF-19 the pickup day counts against stock",
};

describe("new plan switches are all Off by default (WF-15 T14/T16)", () => {
  it.each(Object.entries(NEW_PLAN_SWITCHES))("%s (%s) is Off, in All Settings, with an explanation", (key) => {
    expect((SETTING_DEFAULTS as Record<string, unknown>)[key], key).toBe(false);
    expect(configDef(key), key).toBeTruthy();
    expect((CONFIG_EXPLANATIONS as Record<string, { what?: string }>)[key]?.what, key).toBeTruthy();
  });
  it("the opt-in Dashboard cards start with none switched on", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).dashboardCardsOptIn).toBe("");
  });
});
