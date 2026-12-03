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
  pricingOrderSpec71: "CR-12 one pricing pipeline in the document's order",
  priceRuleVersionsOn: "WF-27 each order line keeps its price rule and version",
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
  outageImportOn: "CR-17 paper order import after an outage",
  savedVenuesOn: "CR-3 an order links to one of its customer's saved venues",
  // Main proof part 1 (Dec 3, 2026)
  extraUnitStatusesOn: "WF-109 Cleaning and Retired unit statuses",
  customerProfileExtrasOn: "CR-B25 customer tags, referral source, blocked status and billing address",
  orgBillingDetailsOn: "CR-B26 purchase order details and consolidated billing",
  venueDetailsOn: "CR-B27 venue access, map pin, permit, surface and power",
  lineTaxSnapshotOn: "CR-B31 each order line keeps its tax category, rate and taxable amount",
  taxCategoriesOn: "WF-34 tax categories on catalog items",
  deliveryRulesOn: "WF-30 ZIP and town delivery rules",
  deliveryRulesOnly: "WF-30 no automatic price outside every delivery rule",
  deliveryDistanceBandsOn: "WF-30 distance bands (paid map service, locked off)",
  durationPricingOn: "Main row 24 WF-28 day and season prices on items",
  customerPriceListsOn: "Main row 24 WF-29 customer price lists",
  damageWaiverOn: "Main row 24 WF-33 / CR-14 damage waiver line (charges the customer, Owner only)",
  autoFeesOn: "Main row 24 CR-14 automatic added fees (deep check A-22)",
  apiV1On: "WF-8 / CA-1 / ED-1 staff contract /api/v1/staff with staff keys",
  orderArchiveOn: "CR-4 archive a finished order instead of deleting it",
  fractionalSpanOn: "CR-5 closed-day spans saved as exact numbers",
  equipmentDetailsPublicOn: "WF-26 equipment details marked public show on the website",
  featureRegisterPageOn: "WF-215 / CR-B112 / CR-B157 the Owner's read-only Feature Register page",
  surfaceAccessoriesOn: "A458 setup surface adds free stakes or sandbags (staff only)",
  salesItemsOn: "A212 sales items take from supplies stock",
  readOnlyUsersOn: "A599 look-only sign-ins",
  rentalLifecycleOn: "Main proof CR-B46 the rental lifecycle step",
  orderLostReopenOn: "Main proof CR-B53 mark lost or declined, and reopen",
  itemSearchOn: "Main proof CR-B49 staff item search",
  pullSheetItemsOn: "Main proof CR-B51 free extras on the packing list",
  optionalQuoteLinesOn: "Main proof CR-B51 optional quote lines",
  deliveryMethodsOn: "Main proof CR-B59 customer pickup and staffed service",
  photoTypesOn: "Main proof CR-B105 / ED-18 photo type and upload id",
  apiOfflineSyncOn: "Main proof ED-25 offline-safe staff app changes",
  eventFeedOn: "Main proof CR-B138 / ED-26 event list for staff apps",
  stopUndoOn: "Main proof ED-14 take back a stop step with a reason",
  driverAppInstallOn: "Main proof CR-B102 / CR-B140 Deliveries on the home screen",
  recurringOrdersOn: "Main proof CR-B51 repeat an order every week or month",
  // Main proof 3 (Dec 3, 2026)
  rateRulesOn: "A110/A112/A114-A117/A121/A122/A124/A193/A241/A242 more item price rules",
  extraCategoriesOn: "A192 items in more than one category",
  feeRulesOn: "A150-A152/A164/A165/A189 automatic surface, sandbag, guest, item and category fees",
  couponRulesOn: "A170-A174 / CR-B60 coupon conditions (one module, Main proof 2 and 3)",
  discountAfterTaxOn: "A131 discounts after the sales tax",
  damageWaiverOptional: "A158 the customer chooses the damage waiver",
  waiverRefundByDiscountOn: "A108 damage waiver given back as a discount",
  deliveryMilesOn: "A141/A142/A146 delivery rules by straight-line miles",
  taxPerLineOn: "A186 sales tax on each line in Why This Price",
  taxExemptReasonsOn: "A181 tax exempt reasons",
  nestedAccessoriesOn: "A209 accessories of accessories",
  nestedPackagesOn: "A243 packages inside packages",
  packageExtrasOn: "A244/A249 package add-on and service reminders",
  packageUnpackOn: "A245/A246 a package changed on one order only",
  packingListPartsOn: "A208/A247 packing list shows accessories and package contents",
  variationsOn: "A199 versions of one product",
  priceFormulaOn: "A135 a short sum in the Price by Hand box",
  textSecondNumberOn: "A43 texts also go to a customer's other phones",
  stockConflictListOn: "Main proof 4, A253-A255 stock conflicts with their orders, and close turnarounds",
  lateReturnsOn: "Main proof 4, A335 late returns on the Dashboard",
  orderBufferDaysOn: "Main proof 4, A257 buffer days on one order",
  editLockOn: "Main proof 4, A325 Edit Order lock (D-6 lock side)",
  recalcTotalsOn: "Main proof 4, A328 Recalculate Totals (Owner, unpaid orders)",
  pastOrderImportOn: "Main proof 4, A333 past orders from before the system",
  dataImportOn: "Main proof 4, A836 customers and items from another system",
};

describe("new plan switches are all Off by default (WF-15 T14/T16)", () => {
  it.each(Object.entries(NEW_PLAN_SWITCHES))("%s (%s) is Off, in All Settings, with an explanation", (key) => {
    expect((SETTING_DEFAULTS as Record<string, unknown>)[key], key).toBe(false);
    expect(configDef(key), key).toBeTruthy();
    expect((CONFIG_EXPLANATIONS as Record<string, { what?: string }>)[key]?.what, key).toBeTruthy();
  });
  it("Main proof 4, A259: booking beyond stock starts at never (today) with no items listed", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).overbookingMode).toBe("never");
    expect((SETTING_DEFAULTS as Record<string, unknown>).overbookItems).toBe("");
    expect(configDef("overbookingMode")).toBeTruthy();
  });
  it("the opt-in Dashboard cards start with none switched on", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).dashboardCardsOptIn).toBe("");
  });
});
