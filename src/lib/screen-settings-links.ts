/**
 * Settings pages that change what a phone screen does, shown on that screen's page in Phone screens
 * (Phone Line new plan 9C items 24 and 26, Dec 2, 2026). Admin only; links, nothing else.
 */
export type SettingsLink = { href: string; label: string; what: string };

const OFFERS: SettingsLink = { href: "/admin/phone/offers", label: "Offers During the Call", what: "Which offers this screen makes (second day, another laser set, a second paddle boat, ocean balls) and how often." };
const NEAREST: SettingsLink = { href: "/admin/phone/offers", label: "Offers During the Call", what: "How many days before and after are searched for the nearest free dates." };
const STREETS: SettingsLink = { href: "/admin/phone/settings#address-steps", label: "Address Steps on the Phone", what: "The most street matches read to the caller." };

export const SCREEN_SETTINGS_LINKS: Record<string, readonly SettingsLink[]> = {
  booked: [OFFERS],
  "added-menu": [OFFERS],
  "resume-added": [OFFERS],
  "nearest-date": [NEAREST],
  "addr-street-pick": [STREETS],
};
