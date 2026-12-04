import { bookTabHref } from "@/lib/bookkeeping-tabs";

/**
 * The Settings page (Abraham, Nov 28, 2026, 11:43 to 11:51 PM): one entry at the end of the Admin menu, Owner only,
 * laid out like the dashboard, one tile per section with its settings pages. Every setting page of Admin is here
 * (tests/owner-settings.test.ts checks that none is left out).
 */
export type SettingsTile = { title: string; help: string; links: [href: string, label: string][] };

export const SETTINGS_TILES: SettingsTile[] = [
  {
    title: "Prices and offers",
    help: "Item prices, offers, discounts for one customer and the Mutze Shabbos price.",
    links: [["/admin/catalog", "Catalog (items and prices)"], ["/admin/offers", "Offers and Mutze Shabbos price"], ["/admin/discounts", "Discounts"], ["/admin/catalog-send", "Catalog email & text"]],
  },
  { title: "Orders and items", help: "Item types, the phone booking window, rental days, the order number, the deposit, the statuses and the reports.", links: [["/admin/catalog/types", "Item Types"], ["/admin/owner-settings/season-rules", "Season Rules"], ["/admin/delivery-settings#rental-days", "Rental Days"], ["/admin/owner-settings/order-number", "Order Number"], ["/admin/owner-settings/deposit", "Deposit"], ["/admin/owner-settings/statuses", "Statuses"], ["/admin/reports", "Reports"]] },
  { title: "Delivery", help: "Delivery zones and prices, the warehouse address, delivery texts.", links: [["/admin/delivery-settings", "Delivery settings"]] },
  {
    title: "Wording",
    help: "Your own words for customers: invoices, receipts and payment lines (more places are added step by step), email signature, website hours note.",
    links: [["/admin/owner-settings/words?section=invoice", "Invoices and quotes"], ["/admin/owner-settings/words?section=receipt", "Receipt and payment lines"], ["/admin/settings", "General settings (words and switches)"], ["/admin/owner-settings/switch-board", "Switch Board (every On/Off switch)"], ["/admin/config?q=words", "Other customer words"]],
  },
  {
    title: "Phone and recordings",
    help: "Phone menus, recordings, timing, music, card payments by phone, ringing and blocking.",
    links: [
      ["/admin/phone/settings", "Phone settings"],
      ["/admin/phone/settings/voicemail-boxes", "Voicemail boxes"],
      ["/admin/phone/prompts", "Hotline prompts"],
      ["/admin/phone/pronunciation", "Pronunciation"],
      ["/admin/phone/screens", "Phone screens"],
      ["/admin/phone/library", "Recording library"],
      ["/admin/phone/studio", "Recording Studio"],
      ["/admin/phone/menu-order", "Menu order"],
      ["/admin/phone/timing", "Phone timing"],
      ["/admin/phone/music", "Music"],
      ["/admin/phone/offers", "Offers during the call"],
      ["/admin/phone/phonepay", "Sola PhonePay"],
    ],
  },
  { title: "Payments", help: "Stripe backup for when Sola fails (the switch, the Stripe keys, the Twilio Pay connector, connection tests) and charging a saved card for Edit Order additions (Off by default).", links: [["/admin/owner-settings/stripe-backup", "Stripe Backup"], ["/admin/owner-settings/saved-card", "Saved Card Charges"], ["/admin/config?q=hung up", "Phone Hang-Up Sola Checks"], ["/admin/owner-settings/discount-combine", "Discount Combining"]] },
  { title: "Payment link", help: "The words on the payment link page while payments are closed for Shabbos and Yom Tov, with this week's times.", links: [["/admin/owner-settings/payment-link", "Payment link words"], ["/admin/owner-settings/payment-reminders", "Payment Reminder Emails"], ["/admin/owner-settings/receipt-line", "Receipt Line"], ["/admin/owner-settings/surface-accessories", "Surface Accessories"]] },
  { title: "Texts and emails", help: "Order texts, emails and promo limits.", links: [["/admin/config?q=Texts", "Texts and emails settings"], ["/admin/owner-settings/auto-replies", "Automatic Replies (texts and emails)"], ["/admin/owner-settings/new-plan-words", "New Plan Words for Customers (Drafts)"], ["/admin/owner-settings/after-sale", "After-Sale Messages"], ["/admin/campaigns", "Campaigns"]] },
  { title: "Extra options and who may change", help: "Every setting's extra options (where, when, its own value) are in its box on All Settings. Settings you give to a Secretary or a driver show on their Settings I May Change page.", links: [["/admin/config?q=", "All Settings: Extra Options"], ["/admin/my-settings", "Settings I May Change (staff)"]] },
  { title: "Shabbos and hours", help: "Opening hours of every line, Shabbos and Yom Tov closing, holidays.", links: [["/admin/hours", "Hours"], ["/admin/holidays", "Business hours & holidays"], ["/admin/holidays/times", "Shabbos and Yom Tov times"]] },
  { title: "Staff and logins", help: "Staff members and their roles, API keys, the staff screens.", links: [["/admin/staff", "Staff"], ["/admin/owner-settings/business-numbers", "Business Numbers"], ["/admin/keys", "API keys"], ["/admin/owner-settings/staff-app-keys", "Staff App Keys"], ["/admin/owner-settings/staff-schedule", "Staff Schedule"], ["/admin/design", "Staff Screens (Preview)"]] },
  { title: "Bookkeeping settings", help: "Sola and Stripe fees, invoices by email, live refunds.", links: [[bookTabHref("settings"), "Bookkeeping settings"]] },
  { title: "Everything in one list", help: "Every setting with its value, original value, explanation, history, Undo last change and Reset to original.", links: [["/admin/config", "All settings"], ["/admin/config/options", "Option rules (where and when a setting changes)"], ["/admin/website", "Website preview (live beside the drafts)"], ["/admin/status", "System status"], ["/admin/privacy-requests", "Privacy Requests"], ["/admin/guides", "Guides (Incident, Outage, Safety Switches)"], ["/admin/report-problem", "Report a Problem"], ["/admin/calendar-sync", "Calendar Sync"], ["/admin/pauses", "Pauses"], ["/admin/automations", "Automations"], ["/admin/campaigns/links", "Campaign Links"]] },
];
