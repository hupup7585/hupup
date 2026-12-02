/**
 * Settings pages that change what a phone screen does, shown on that screen's page in Phone screens
 * (Phone Line new plan 9C items 22 to 28 and Hotline 44, Dec 2, 2026). Admin only; links, nothing else.
 */
export type SettingsLink = { href: string; label: string; what: string };

const OFFERS: SettingsLink = { href: "/admin/phone/offers", label: "Offers During the Call", what: "Which offers this screen makes (second day, another laser set, a second paddle boat, ocean balls) and how often." };
const NEAREST: SettingsLink = { href: "/admin/phone/offers", label: "Offers During the Call", what: "How many days before and after are searched for the nearest free dates." };
const ATTRACTION: SettingsLink = { href: "/admin/phone/settings#attractions", label: "Key 2 and Key 6: Recordings per Attraction", what: "Which recordings play for each attraction type (key 2 instructions, key 6 about it)." };
const WELCOME: SettingsLink = { href: "/admin/phone/settings#welcome-back", label: "Welcome Back (Unfinished Cart)", what: "Whether a caller with an unfinished cart is welcomed back, and how many calls and days count." };
const CHECKOUT: SettingsLink = { href: "/admin/phone/settings#checkout-steps", label: "Checkout Steps on the Phone", what: "Turn checkout steps on or off: delivery instructions (box 34), the box 56 breakdown and the directory address lookup." };
const ENDINGS: SettingsLink = { href: "/admin/phone/settings#email-endings", label: "Email Endings on the Keypad", what: "The email endings and their keys (a changed list is used only once this screen's approved words name it)." };
const ZIPS: SettingsLink = { href: "/admin/phone/settings#zip-menu", label: "Zip Menu Towns", what: "The towns and keys in the zip menu (a changed list is used only once this screen's approved words name it)." };
const STAR_HOUSE: SettingsLink = { href: "/admin/phone/settings#star-house-unit", label: "Star on the House Number and Unit", what: "Whether star goes back at once while typing (off: as today)." };
const QUANTITY: SettingsLink = { href: "/admin/phone/settings#quantity", label: "How Many on the Phone", what: "Whether the phone asks how many of an item, per category (off: one item, as today)." };
const STREET_LETTERS: SettingsLink = { href: "/admin/phone/settings#address-steps", label: "Address Steps on the Phone", what: "How many letters the keypad street search compares (4 today)." };
const MORE_CATS: SettingsLink = { href: "/admin/phone/settings#more-categories", label: "Key 9 for More Categories", what: "Whether key 9 lists the categories with no phone key (off: as today; its lines wait for Abraham)." };
const STREETS: SettingsLink = { href: "/admin/phone/settings#address-steps", label: "Address Steps on the Phone", what: "The most street matches read to the caller." };

export const SCREEN_SETTINGS_LINKS: Record<string, readonly SettingsLink[]> = {
  booked: [OFFERS],
  "added-menu": [OFFERS],
  "resume-added": [OFFERS, WELCOME],
  attraction: [ATTRACTION],
  book: [WELCOME],
  resume: [WELCOME],
  "nearest-date": [NEAREST],
  "addr-street-pick": [STREETS],
  directions: [CHECKOUT],
  "addr-house": [STAR_HOUSE],
  "addr-unit": [STAR_HOUSE],
  product: [QUANTITY],
  cats: [MORE_CATS],
  "addr-street-keys": [STREET_LETTERS],
  "catalog-ending": [ENDINGS],
  "addr-zip": [ZIPS],
  "addr-lookup": [CHECKOUT],
};

/** Settings that apply to every screen (Phone Line 9C items 30 to 32), linked from the Phone screens list. */
export const PHONE_WIDE_LINKS: readonly SettingsLink[] = [
  { href: "/admin/phone/settings#hotline-voice", label: "Hotline Voice", what: "The computer voice for lines that have no recording yet (Puck today)." },
  { href: "/admin/phone/settings#errors", label: "Errors", what: "What a caller hears and where the call goes when a step fails or is unknown." },
  { href: "/admin/phone/settings#blocked-callers", label: "Blocked and Withheld Callers", what: "Which caller IDs count as withheld, and what blocked callers get (busy today)." },
];
