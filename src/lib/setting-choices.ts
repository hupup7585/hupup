import type { ConfigDef } from "@/lib/config-registry";
import { ALWAYS_OWNER_GROUPS } from "@/lib/setting-change-roles";
import { CHOICE_INFO } from "@/lib/choice-info";

/**
 * Every choice of a setting shown in plain English (deep check addenda 2 and 3, Abraham, Dec 2, 2026, 10:49-10:50 PM
 * ET): a label and a one-line note for each choice, so nothing is only in code. Switches show On and Off; selectors show
 * every choice; value fields say what they take. The page marks which one is on now and which is the default.
 */
export type ChoiceLine = { value: string; label: string; note: string };

const N: Record<string, Record<string, [string, string]>> = {
  deliveryBalanceDueOk: { yes: ["Yes", "Drivers may mark a stop Delivered while money is still owed (today)."], no: ["No", "The stop says Collect $X First; only the Owner can still mark it Delivered."] },
  catalogPhotoCrop: { off: ["Off", "New photos keep their own shape (today)."], "4:3": ["4:3", "Cut to the website card shape, from the middle."], "1:1": ["1:1 Square", "Cut to a square, from the middle."], "16:9": ["16:9 Wide", "Cut to a wide shape, from the middle."] },
  setupPriceMode: { tiered: ["Tiered", "The first item at the Setup price and each additional item at its own price (today)."], flat: ["Flat", "One Setup price whatever the number of items."] },
  mergeConsentRecords: { keep: ["Keep Where Written", "Consent and Terms records stay on the customer they were written for (today)."], show: ["Keep and Show a Copy", "They stay where written and a read-only copy shows on the kept customer."], refuse: ["Refuse the Merge", "Customers with such records are not merged."] },
  staffPageVersion: { full: ["Full Page", "Everyone sees the full Staff page (today)."], simple: ["Simpler Page", "Everyone sees the simpler page with Lift Sign-In Lock and Can Refund."], per_person: ["Per Person", "Only the people listed get the simpler page; everyone else the full page."] },
  signatureAtDelivery: { off: ["Off", "No signature is asked for (today)."], optional: ["Optional", "The driver can take a signature; Delivered works without one."], required: ["Required", "A signature is needed before Delivered (only once the words are approved)."] },
  reviewChannel: { text: ["Text", "The review request goes by text."], email: ["Email", "The review request goes by email."], both: ["Text and Email", "The review request goes by both."] },
  afterSaleSurveyChannel: { email: ["Email", "The survey message goes by email."], text: ["Text", "The survey message goes by text."], both: ["Email and Text", "The survey message goes by both."] },
  afterSaleUpsellChannel: { email: ["Email", "The add-on suggestion goes by email."], text: ["Text", "The add-on suggestion goes by text."], both: ["Email and Text", "The add-on suggestion goes by both."] },
  afterSaleReferralChannel: { email: ["Email", "The referral invitation goes by email."], text: ["Text", "The referral invitation goes by text."], both: ["Email and Text", "The referral invitation goes by both."] },
  closeAreasField: { show: ["Show", "The unused Close-by Areas box shows, labelled Not Used Now (today)."], hide: ["Hide", "The box is not shown."] },
  deliveryPhotoStops: { both: ["Both Stops", "When photos are needed, both the delivery and the pickup need one (today)."], delivery: ["Delivery Only", "Only the delivery needs a photo."], pickup: ["Pickup Only", "Only the pickup needs a photo."] },
  posAvailableSize: { large: ["Large", "Large Available Now cards on New Booking."], medium: ["Medium", "Medium cards."], small: ["Small", "Small cards."] },
  orderPrefixShow: { none: ["Nowhere", "Order numbers show without a prefix (today)."], admin: ["Admin Only", "The prefix shows on Admin's order page and Orders list; customers keep the plain number."] },
  closingLinkZman: { rabbeinu_tam: ["Rabbeinu Tam", "The payment link opens again after Rabbeinu Tam."], tzeis: ["Tzeis", "The payment link opens again after tzeis."] },
  phoneSmsConsentNoKey: { no: ["No Texts", "No key on the order texts question counts as no."], repeat: ["Ask Once More", "The question is asked once more (never taken as yes)."] },
  phoneCardOptionNoKey: { card: ["Card", "No key on the card offer goes to paying by card."], link: ["Payment Link", "No key goes to the payment link."] },
  phonePayChoiceNoKey: { link: ["Payment Link", "No key on the pay choice goes to the payment link."], card: ["Card", "No key goes to paying by card."] },
  closedDayOfferOn: { yes: ["Yes", "On a closed day the phone offers keeping it from the day before to the day after."], no: ["No", "No such offer."] },
  editDeliveredOrders: { yes: ["Add Items Only", "Delivered and picked-up orders can get items added (today)."], no: ["No", "Delivered and picked-up orders cannot be edited."], full: ["Full Edit", "The Owner may also take items off and change the date and customer."], owner: ["Owner Only", "Only the Owner can edit them."] },
  offersStacking: { best: ["Best One", "Only the best offer applies."], add: ["Add Together", "Offers that apply are added together."] },
  staffPromoMode: { owner_preview: ["Preview", "The staff promo sign-up box is marked Preview."], live: ["Live", "The box works for real."] },
  phoneCardProvider: { sola: ["Sola", "Card payments on the phone go through Sola."], stripe: ["Stripe", "Card payments on the phone go through Stripe."] },
};

const human = (v: string) => v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** The choices of this setting with a label and a note each ([] for a value field). */
export function choiceLines(def: Pick<ConfigDef, "key" | "type" | "choices" | "explain" | "label">): ChoiceLine[] {
  const own = N[def.key];
  if (def.type === "bool") {
    return [
      { value: "true", label: "On", note: own?.true?.[1] ?? (def.explain?.what ? `On: ${def.explain.what}` : `On: ${def.label}.`) },
      { value: "false", label: "Off", note: own?.false?.[1] ?? (def.explain?.ifChanged ? `Off: ${def.explain.ifChanged}` : "Off: this is not used.") },
    ];
  }
  if (def.type === "choice" && def.choices) {
    // the shared wording (choice-info.ts) when this list has none for a choice (Main, Dec 3, 2026: one list later)
    const shared = CHOICE_INFO[def.key] ?? {};
    return def.choices.map((c) => ({
      value: c,
      label: own?.[c]?.[0] ?? shared[c]?.label ?? (human(c) || "None"),
      note: own?.[c]?.[1] ?? shared[c]?.note ?? `Uses "${human(c) || "None"}" for ${def.label.replace(/:.*$/, "").toLowerCase()}.`,
    }));
  }
  return [];
}

/** What a value field takes, in plain words. */
export function valueHint(def: Pick<ConfigDef, "type" | "min" | "max">): string {
  if (def.type === "int") return def.min !== undefined && def.max !== undefined ? `A whole number from ${def.min} to ${def.max}.` : "A whole number.";
  if (def.type === "number") return def.min !== undefined && def.max !== undefined ? `A number from ${def.min} to ${def.max}.` : "A number.";
  if (def.type === "list") return "A list, one entry per line.";
  if (def.type === "json") return "A structured list (edited on its own page).";
  if (def.type === "text") return "Text, an amount, a time or a date, as the setting says.";
  return "";
}

/** Owner only and money: shown with a note, and new ones start Off. */
export const isMoneySetting = (def: Pick<ConfigDef, "group">) => ALWAYS_OWNER_GROUPS.has(def.group);

export const sameChoice = (live: unknown, value: string) => String(live === true ? "true" : live === false ? "false" : live ?? "") === value;
