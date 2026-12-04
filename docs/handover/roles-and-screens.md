# Roles and Screens

Generated from the code by `npx tsx scripts/handover-docs.ts` (do not edit by hand). Who may open each Admin screen, from the check at the top of each page. The Owner can also tick an Owner screen for a Secretary (Admin > Staff > Roles); the server checks every action again (tests/o13-every-action-refuses-signed-out.test.ts).

| Screen | Owner | Secretary | Delivery |
| --- | --- | --- | --- |
| /admin/account | yes | yes |  |
| /admin/activity | yes |  |  |
| /admin/automations | yes |  |  |
| /admin/bookings-by-date | yes | yes |  |
| /admin/bookkeeping/invoice/[id] | yes | if given Books |  |
| /admin/bookkeeping | yes | if given Books |  |
| /admin/bookkeeping/print | yes | if given Books |  |
| /admin/bookkeeping/statement | yes | if given Books |  |
| /admin/calendar | yes | yes |  |
| /admin/calendar/weather | yes | yes |  |
| /admin/calendar-sync | yes |  |  |
| /admin/calls | yes | yes |  |
| /admin/campaigns/email | yes |  |  |
| /admin/campaigns | yes | yes |  |
| /admin/catalog/item-tools | yes |  |  |
| /admin/catalog | yes |  |  |
| /admin/catalog/stock-rules | yes |  |  |
| /admin/catalog/types | yes |  |  |
| /admin/catalog-send | yes |  |  |
| /admin/compliance | yes | yes |  |
| /admin/config/options | yes |  |  |
| /admin/config | yes |  |  |
| /admin/confirm | yes | yes | yes |
| /admin/customers/[id] | yes | yes |  |
| /admin/customers/directory | yes |  |  |
| /admin/customers/duplicates | yes |  |  |
| /admin/customers/give-discount | yes | yes |  |
| /admin/customers/import | yes | yes |  |
| /admin/customers | yes | yes |  |
| /admin/delivery-settings | yes |  |  |
| /admin/design | yes | yes |  |
| /admin/discounts | yes |  |  |
| /admin/documents/[id] | yes | yes |  |
| /admin/documents | yes | yes |  |
| /admin/guides | yes | yes |  |
| /admin/holidays | yes |  |  |
| /admin/holidays/times | yes |  |  |
| /admin/hours | yes |  |  |
| /admin/inbox/[id] | yes |  |  |
| /admin/inbox/labels | yes |  |  |
| /admin/inbox/new | yes |  |  |
| /admin/inbox | yes |  |  |
| /admin/inbox/sent/[id] | yes |  |  |
| /admin/inquiries | yes | yes |  |
| /admin/keys | yes |  |  |
| /admin/links | yes |  |  |
| /admin/marketing | yes | yes |  |
| /admin/message-triggers | yes |  |  |
| /admin/messages/bulk | yes |  |  |
| /admin/messages | yes | yes |  |
| /admin/offers | yes |  |  |
| /admin/orders/[id] | yes | yes |  |
| /admin/orders/[id]/pickup-sheet | yes | yes |  |
| /admin/orders/check-in | yes |  |  |
| /admin/orders/incomplete | yes | yes |  |
| /admin/orders | yes | yes |  |
| /admin/owner-settings/after-sale | yes |  |  |
| /admin/owner-settings/auto-replies | yes |  |  |
| /admin/owner-settings/business-numbers | yes |  |  |
| /admin/owner-settings/deposit | yes |  |  |
| /admin/owner-settings/discount-combine | yes |  |  |
| /admin/owner-settings/feature-register | yes |  |  |
| /admin/owner-settings/new-plan-words | yes |  |  |
| /admin/owner-settings/order-number | yes |  |  |
| /admin/owner-settings/outage-import | yes |  |  |
| /admin/owner-settings | yes |  |  |
| /admin/owner-settings/payment-link | yes |  |  |
| /admin/owner-settings/payment-reminders | yes |  |  |
| /admin/owner-settings/receipt-line | yes |  |  |
| /admin/owner-settings/saved-card | yes |  |  |
| /admin/owner-settings/season-rules | yes |  |  |
| /admin/owner-settings/staff-app-keys | yes |  |  |
| /admin/owner-settings/staff-schedule | yes |  |  |
| /admin/owner-settings/statuses | yes |  |  |
| /admin/owner-settings/stripe-backup | yes |  |  |
| /admin/owner-settings/surface-accessories | yes |  |  |
| /admin/owner-settings/switch-board | yes |  |  |
| /admin/owner-settings/words | yes |  |  |
| /admin/owner-settings/words/translations | yes |  |  |
| /admin | yes |  |  |
| /admin/pauses | yes |  |  |
| /admin/pay-sheets | yes |  |  |
| /admin/payments/exceptions | yes |  |  |
| /admin/payments/more | yes | yes |  |
| /admin/phone/card-blocks | yes | yes |  |
| /admin/phone/dnd | yes | yes |  |
| /admin/phone/library | yes |  |  |
| /admin/phone/live | yes | yes |  |
| /admin/phone/menu-names | yes | yes |  |
| /admin/phone/menu-order | yes |  |  |
| /admin/phone/music | yes |  |  |
| /admin/phone/offers | yes |  |  |
| /admin/phone/phonepay | yes |  |  |
| /admin/phone/prompts | (see page) |  |  |
| /admin/phone/prompts/slots | yes |  |  |
| /admin/phone/pronunciation | yes |  |  |
| /admin/phone/screens/[id] | yes |  |  |
| /admin/phone/screens/building-blocks | yes |  |  |
| /admin/phone/screens/changing-parts | yes |  |  |
| /admin/phone/screens/combined | yes |  |  |
| /admin/phone/screens | yes |  |  |
| /admin/phone/screens/recordings | yes |  |  |
| /admin/phone/settings | yes |  |  |
| /admin/phone/settings/voicemail-boxes | yes |  |  |
| /admin/phone/studio | yes |  |  |
| /admin/phone/timing | yes |  |  |
| /admin/pos | yes | yes |  |
| /admin/privacy-requests | yes |  |  |
| /admin/pull-sheet | yes | yes |  |
| /admin/quote-tools | yes | if given Books |  |
| /admin/reports | yes | yes | yes |
| /admin/route-planner/packet | yes | yes |  |
| /admin/route-planner | yes | yes |  |
| /admin/sales-reps | yes | yes |  |
| /admin/scan/labels | yes | yes |  |
| /admin/scan | yes | yes | yes |
| /admin/search | yes | yes |  |
| /admin/services | yes |  |  |
| /admin/settings | yes |  |  |
| /admin/staff | yes |  |  |
| /admin/status | yes |  |  |
| /admin/team | yes | yes |  |
| /admin/time-clock | yes | yes |  |
| /admin/units | yes | yes |  |
| /admin/voicemail | yes | yes |  |
| /admin/website/online-booking | yes |  |  |
| /admin/website | yes |  |  |
