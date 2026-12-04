# Coverage proof: Website section (Dec 3, 2026)

Every item in the Website coverage register (218 rows), with the file that does it, the test that proves it and the
commit that added that test. Anything without proof was counted as MISSING and then built behind an Admin switch,
Off by default (Abraham, Dec 3, 2026, 1:39 PM). New customer words are drafts: they show on the preview site only
until Abraham types his own in Admin.

## Totals

| | Count |
|---|---|
| Items checked | 218 |
| Built (live as today) | 66 |
| Built behind a switch (Off) | 75 |
| Conflict, built as a switch (today stays the default) | 10 |
| Conflict with Part 0 (customer logins, self-service booking, cart, checkout, portal, gift cards): not built, not even behind a switch | 56 |
| Future phase (needs money or Abraham's decision) | 7 |
| Planned (waiting on Abraham's words) | 4 |
| Still missing | 0 |
| Tests passing (full run) | 11,170 of 11,176 on b1454a3df; the 6 failures fixed in dee00af2a (their 7 files re-run: 551 passed) |

## Waiting on money (built Off, nothing bought)

- Weglot translation (A724, A798): free for 2,000 words and 1 language; Starter about $17 a month.
- remove.bg photo backgrounds (A219): about $9 a month for 40 photos.
- Not built, unpriced paid tools: AI search (A689), rank tracking (A701), SEO grader (A702), AI visibility (A703), a
  click heat map service such as Hotjar (A383: the free page map is built instead).

## Questions for Abraham

1. Part 0 items (56 rows): customer logins, online self-service booking, cart, checkout, portal, gift cards. Not built
   until you approve each one.
2. Wording: delivery charge lines (WF-58), and plan questions 4 to 7 (CR-B173 to CR-B175), including whether the
   Privacy Policy gets lines for analytics (built Off) and for counting pages before an inquiry (A493, built Off).
3. A692: the plan says counts stay hidden; the full system shows how many of an item you own. Built as a switch, Off.
4. A498 prospecting (contacting people who did not ask): yes or no?
5. A733 territory websites: one website today; more later?
6. CA-18 report-a-problem and emergency instructions belong to the customer app, not the website.

## Every item

| ID | Status | File | Test | Commit |
|---|---|---|---|---|
| WF-01 | BUILT | src/app/page.tsx | tests/site.test.ts | d6bd8c453 |
| WF-08 | BUILT | src/lib/website-preview.ts; sitePhase1Lock | tests/new-plan-public-catalog.test.ts | 0737744a0 |
| WF-09 | CONFLICT-SWITCH | sitePhase1Lock (Off); W-07 Owner-only preview saves nothing | tests/website-w07-online-booking.test.ts | 7aa663283 |
| WF-13 | BUILT-OFF-SWITCH | src/lib/inquiries.ts; siteInquiryFormOn | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-14 | BUILT | src/lib/site-copy.ts BUSINESS_NAME | tests/site.test.ts | d6bd8c453 |
| WF-15 | CONFLICT-SWITCH | src/lib/slogan-caps.ts; siteSloganCapsOn | tests/new-plan-cf1-slogan-caps.test.ts | 88301a294 |
| WF-16 | BUILT | src/lib/site-colors.ts; src/lib/category-icons.ts | tests/website-item68-look.test.ts | 5106115a1 |
| WF-17 | CONFLICT-SWITCH | src/lib/title-style.ts; siteTitleStyle | tests/new-plan-cf2-title-style.test.ts | 6a314310d |
| WF-36 | BUILT | src/components/site/SiteHeader.tsx | tests/deep-check-1130b-mobile-menu.test.ts | ff577324d |
| WF-37 | BUILT | src/components/site/SiteHeader.tsx | tests/deep-check-1130b-mobile-menu.test.ts | ff577324d |
| WF-38 | CONFLICT-SWITCH | src/components/site/SiteFooter.tsx; siteFooterHoursAreaOn | tests/new-plan-cf3-footer.test.tsx | f52733ec3 |
| WF-39 | BUILT | src/app/globals.css; src/lib/site-colors.ts | tests/website-w11-a11y.test.ts | dcefe4234 |
| WF-40 | BUILT | src/lib/page-templates.ts | tests/new-plan-page-templates.test.ts | f154f83de |
| WF-41 | BUILT | src/components/site/SiteHeader.tsx (no account or cart) | tests/new-plan-public-catalog.test.ts | 0737744a0 |
| WF-42 | BUILT | src/app/page.tsx | tests/site.test.ts | d6bd8c453 |
| WF-43 | BUILT-OFF-SWITCH | siteOrgCalloutOn | tests/new-plan-org-callout.test.ts | 0612a3b71 |
| WF-44 | BUILT-OFF-SWITCH | src/lib/faq.ts; siteFaqOn | tests/new-plan-faq.test.ts | ae238fce1 |
| WF-45 | BUILT-OFF-SWITCH | src/lib/announcements.ts; siteAnnouncementsOn | tests/new-plan-announcements.test.ts | e51e0d1b3 |
| WF-46 | BUILT | Admin Catalog categories | tests/new-plan-category-pages.test.ts | ee8119dd2 |
| WF-47 | BUILT-OFF-SWITCH | src/lib/category-pages.ts; siteCategoryPagesOn | tests/new-plan-category-pages.test.ts | ee8119dd2 |
| WF-48 | BUILT-OFF-SWITCH | src/app/rentals/[item]/page.tsx; siteItemPagesOn | tests/website-w08-landing-pages.test.ts | be1241e39 |
| WF-49 | BUILT-OFF-SWITCH | src/lib/item-details.ts; siteItemDetailsOn | tests/new-plan-item-details.test.ts | 93613788a |
| WF-50 | BUILT-OFF-SWITCH | src/lib/item-details.ts; siteItemDetailsOn | tests/new-plan-item-details.test.ts | 93613788a |
| WF-51 | BUILT | src/app/rentals/[item]/page.tsx (call button) | tests/website-w08-landing-pages.test.ts | be1241e39 |
| WF-52 | CONFLICT-SWITCH | src/lib/availability-info.ts; siteAvailabilityInfoOn (guide only, labelled) | tests/new-plan-availability-info.test.ts | 6c444291b |
| WF-53 | BUILT | src/lib/price-display.ts; sitePriceDisplay | tests/new-plan-price-display.test.ts | 688055681 |
| WF-54 | BUILT | src/lib/public-catalog.ts | tests/new-plan-public-catalog.test.ts | 0737744a0 |
| WF-55 | BUILT | src/lib/site-pages.ts (Owner pages) | tests/website-item67-pages.test.ts | 829e9c80b |
| WF-56 | BUILT-OFF-SWITCH | siteAreaZips | tests/new-plan-service-area-zips.test.ts | 66408da2b |
| WF-58 | PLANNED | src/components/site/ServiceArea.tsx delivery charge lines; wording waits for Abraham (Q4) | tests/service-area-no-prices.test.ts | 630d28ccb |
| WF-59 | BUILT | siteAreaUnsupported | tests/long-a-unsupported-pair.test.ts | 1343c4911 |
| WF-60 | BUILT | src/app/page.tsx contact and hours | tests/hours-box-customer-service.test.ts | 987009195 |
| WF-61 | BUILT-OFF-SWITCH | src/app/contact/InquiryForm.tsx; siteInquiryFormOn | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-62 | BUILT-OFF-SWITCH | src/app/contact/InquiryForm.tsx (two unticked boxes) | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-63 | BUILT | src/lib/inquiries.ts | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-64 | BUILT | src/lib/inquiries.ts (trap, limits, duplicates) | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-65 | BUILT | src/app/admin/(app)/inquiries/page.tsx | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-66 | BUILT-OFF-SWITCH | siteInquiryOrgFormOn | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-67 | BUILT-OFF-SWITCH | src/lib/faq.ts | tests/new-plan-faq.test.ts | ae238fce1 |
| WF-68 | CONFLICT-SWITCH | siteClosuresOn (Off); hours card = customer service hours | tests/hours-box-customer-service.test.ts | 987009195 |
| WF-69 | BUILT | src/app/privacy, src/app/sms-terms, src/app/terms | tests/website-item69-legal.test.ts | 0683730b7 |
| WF-70 | BUILT-OFF-SWITCH | src/lib/a11y-statement.ts; siteA11yStatementOn | tests/new-plan-a11y-statement.test.ts | ec967a1ed |
| WF-71 | BUILT | src/lib/page-schedule.ts; catalog drafts | tests/new-plan-page-schedule.test.ts | e89404a44 |
| WF-72 | BUILT | src/lib/website-preview.ts | tests/website-w5-preview.test.ts | 5f1832721 |
| WF-73 | BUILT | src/lib/page-undo.ts | tests/audit-combine-undo.test.ts | ce1c32ef3 |
| WF-74 | BUILT-OFF-SWITCH | src/lib/media-library.ts; siteMediaLibraryOn | tests/new-plan-media-library.test.ts | 13ec30267 |
| WF-76 | BUILT-OFF-SWITCH | src/lib/page-seo.ts; sitePageSeoOn | tests/new-plan-page-seo.test.ts | a56ec535a |
| WF-77 | BUILT | src/lib/media-library.ts (archive, never delete) | tests/new-plan-media-library.test.ts | 13ec30267 |
| WF-94 | BUILT | website_inquiries table | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-96 | BUILT | src/lib/inquiries.ts duplicateOf | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-198 | BUILT | src/lib/site-a11y.ts | tests/website-w11-a11y.test.ts | dcefe4234 |
| WF-200 | BUILT | render tests plus Playwright phone and desktop screenshots | tests/long-b-new-plan-pages-render.test.ts | 59821b9fa |
| WF-201 | BUILT | src/lib/public-catalog.ts | tests/new-plan-public-catalog.test.ts | 0737744a0 |
| WF-202 | BUILT | src/lib/inquiries.ts | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| WF-204 | BUILT | Admin Catalog | tests/new-plan-category-pages.test.ts | ee8119dd2 |
| CR-B09 | BUILT | src/lib/terms-content.ts | tests/terms-acceptance.test.ts | 24a10abb8 |
| CR-B13 | BUILT | customer boxes from approved copy; "marketing" only in code names | tests/website-w01-promo-consent.test.ts | d2877659d |
| CR-B15 | BUILT | src/lib/r2.ts (catalog, delivery, inquiry photos in R2 under the 9 GB stop) | tests/new-plan-inquiry-photos.test.ts | 69a419ae1 |
| CR-B73 | BUILT | src/lib/page-templates.ts; item details | tests/new-plan-page-templates.test.ts | f154f83de |
| CR-B74 | CONFLICT-SWITCH | src/lib/decided-alternatives.ts ICON_COLORS; siteIconColor (color = today) | tests/new-plan-icon-color.test.ts | 528acca25 |
| CR-B75 | BUILT | src/lib/inquiries.ts duplicateOf | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| CR-B76 | BUILT | src/app/sitemap.ts, robots, src/lib/seo-landing.ts (town pages Off) | tests/website-w12-robots-sitemap.test.ts | 3e7ec8cd9 |
| CR-B77 | BUILT-OFF-SWITCH | src/lib/site-analytics.ts; siteAnalyticsOn (after consent only) | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| CR-B78 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| CR-B173 | PLANNED | docs/new-plan-website.md question 5 | (question for Abraham) | - |
| CR-B174 | PLANNED | docs/new-plan-website.md question 6 (analytics built Off) | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| CR-B175 | PLANNED | docs/new-plan-website.md question 7 | tests/sms-terms-v2.test.ts | e16fa5101 |
| CA-07 | BUILT-OFF-SWITCH | src/app/api/v1/catalog/route.ts; siteCatalogApiOn | tests/new-plan-catalog-api.test.ts | ffd24112d |
| CA-08 | BUILT-OFF-SWITCH | sitePriceDisplay; siteAvailabilityInfoOn | tests/new-plan-availability-info.test.ts | 6c444291b |
| CA-10 | BUILT-OFF-SWITCH | src/lib/inquiry-extra.ts; siteInquiryExtraOn | tests/new-plan-inquiry-extra.test.tsx | 922cefa79 |
| CA-11 | BUILT | src/lib/inquiries.ts | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| CA-18 | FUTURE PHASE | website pieces: phone, inquiry form, FAQ; report-a-problem and emergency instructions belong to the customer app | tests/new-plan-faq.test.ts | ae238fce1 |
| CA-21 | BUILT | website rules: no ticked boxes | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| CA-23 | BUILT-OFF-SWITCH | siteAnalyticsOn (Off) | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| A96 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A97 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A137 | BUILT | sitePriceDisplay (none = today) | tests/new-plan-price-display.test.ts | 688055681 |
| A191 | BUILT-OFF-SWITCH | src/lib/site-groups.ts; siteSubCategoriesOn | tests/coverage-a191-a194-groups.test.ts | 7eb5cfe3d |
| A194 | BUILT-OFF-SWITCH | src/app/collections/[slug]/page.tsx; siteCollectionsOn | tests/coverage-a191-a194-groups.test.ts | 7eb5cfe3d |
| A197 | BUILT | src/lib/public-catalog.ts | tests/new-plan-public-catalog.test.ts | 0737744a0 |
| A218 | BUILT-OFF-SWITCH | src/lib/site-videos.ts; siteItemVideosOn | tests/coverage-a218-item-videos.test.ts | 3fca69589 |
| A219 | BUILT-OFF-SWITCH | src/lib/photo-bg-remove.ts; catalogPhotoBgRemoveOn (paid: about $9 a month) | tests/coverage-a219-photo-bg-remove.test.ts | b75fa6eb7 |
| A220 | BUILT-OFF-SWITCH | src/lib/photo-crop.ts; catalogPhotoCrop (off) | tests/coverage-a220-photo-crop.test.ts | 097bba493 |
| A224 | BUILT-OFF-SWITCH | src/lib/catalog-tools.ts siteItemBadges | tests/new-plan-catalog-tools.test.ts | 952f5bdc7 |
| A226 | BUILT-OFF-SWITCH | src/lib/item-details.ts | tests/new-plan-item-details.test.ts | 93613788a |
| A229 | BUILT-OFF-SWITCH | src/lib/item-details.ts; dimensions | tests/new-plan-item-details.test.ts | 93613788a |
| A238 | BUILT | src/lib/website-hidden-items.ts; siteHiddenItems (empty = today) | tests/coverage-a238-hidden-items.test.ts | 846a31946 |
| A250 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A320 | BUILT-OFF-SWITCH | src/lib/inquiry-photos.ts; siteInquiryPhotosOn | tests/new-plan-inquiry-photos.test.ts | 69a419ae1 |
| A323 | BUILT | src/lib/inquiries.ts INQUIRY_STATUSES | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| A352 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A382 | BUILT-OFF-SWITCH | src/lib/lead-insights.ts; siteFunnelOn | tests/new-plan-lead-insights.test.ts | 83aacc489 |
| A383 | BUILT-OFF-SWITCH | src/lib/site-visit-detail.ts page map; siteVisitDetailOn (a click heat map service is a question) | tests/coverage-a492-a383-visit-detail.test.ts | 4f4ce1a07 |
| A392 | BUILT | src/lib/terms-content.ts (Terms acceptance box) | tests/terms-acceptance.test.ts | 24a10abb8 |
| A404 | BUILT | src/lib/terms-content.ts | tests/website-item69-legal.test.ts | 0683730b7 |
| A405 | BUILT | src/lib/terms-content.ts | tests/terms-acceptance.test.ts | 24a10abb8 |
| A408 | BUILT | src/lib/terms-content.ts | tests/website-item69-legal.test.ts | 0683730b7 |
| A411 | BUILT | src/lib/terms-content.ts; inquiry-extra acknowledgment | tests/terms-separation.test.ts | 20ac8cb00 |
| A427 | BUILT | src/lib/inquiries.ts | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| A430 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A446 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A489 | BUILT | src/app/admin/(app)/inquiries/page.tsx | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| A491 | BUILT-OFF-SWITCH | src/lib/lead-insights.ts; siteLeadScoreOn | tests/new-plan-lead-insights.test.ts | 83aacc489 |
| A492 | BUILT-OFF-SWITCH | src/lib/site-visit-detail.ts; siteVisitDetailOn | tests/coverage-a492-a383-visit-detail.test.ts | 4f4ce1a07 |
| A493 | BUILT-OFF-SWITCH | src/lib/lead-pages.ts; siteLeadPagesOn | tests/coverage-a493-lead-pages.test.ts | 592e476df |
| A495 | BUILT-OFF-SWITCH | src/lib/inquiry-tasks.ts; inquiryTasksOn | tests/coverage-a495-a496-inquiry-tasks.test.ts | 9b5d8f9c2 |
| A496 | BUILT-OFF-SWITCH | src/lib/inquiry-tasks.ts appointments; inquiryTasksOn | tests/coverage-a495-a496-inquiry-tasks.test.ts | 9b5d8f9c2 |
| A498 | FUTURE PHASE | prospecting (outbound lead lists) needs Abraham's decision on contacting people | (question for Abraham) | - |
| A499 | BUILT-OFF-SWITCH | src/lib/lead-insights.ts; siteUtmOn | tests/new-plan-lead-insights.test.ts | 83aacc489 |
| A531 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A535 | BUILT-OFF-SWITCH | siteReviewsOn | tests/website-w10-reviews.test.ts | 6a9136dc8 |
| A536 | BUILT | siteReviews (Admin list) | tests/website-w10-reviews.test.ts | 6a9136dc8 |
| A537 | BUILT-OFF-SWITCH | siteReviewsOn | tests/website-w10-reviews.test.ts | 6a9136dc8 |
| A589 | BUILT | Service Area words in Admin | tests/website-item66-texts.test.ts | eaa05a0bf |
| A636 | CONFLICT-SWITCH | W-07 online booking: Owner-only preview, saves nothing | tests/website-w07-online-booking.test.ts | 7aa663283 |
| A637 | BUILT-OFF-SWITCH | siteInquiryFormOn | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| A638 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A639 | BUILT-OFF-SWITCH | siteAvailabilityInfoOn | tests/new-plan-availability-info.test.ts | 6c444291b |
| A640 | CONFLICT-SWITCH | W-07 Owner-only preview (date first, then free items) | tests/website-w07-online-booking.test.ts | 7aa663283 |
| A641 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A642 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A643 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A644 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A645 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A646 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A647 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A648 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A649 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A650 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A651 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A652 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A653 | BUILT | Service Area town list | tests/website-item66-texts.test.ts | eaa05a0bf |
| A654 | CONFLICT (Part 0: not built, needs Abraham's specific approval; Google cost listed) | (none) | (none) | - |
| A655 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A656 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A657 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A658 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A659 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A660 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A661 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A662 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A663 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A664 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A665 | BUILT | src/lib/inquiries.ts trap field | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| A666 | BUILT-OFF-SWITCH | src/lib/inquiry-photos.ts (contact form, not checkout) | tests/new-plan-inquiry-photos.test.ts | 69a419ae1 |
| A667 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A668 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A669 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A671 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A672 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A673 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A674 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A675 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A676 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A677 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A678 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A679 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A680 | BUILT-OFF-SWITCH | siteCategoryPagesOn | tests/new-plan-category-pages.test.ts | ee8119dd2 |
| A681 | BUILT-OFF-SWITCH | item pages; siteItemVideosOn | tests/coverage-a218-item-videos.test.ts | 3fca69589 |
| A682 | BUILT | sitePriceDisplay from | tests/new-plan-price-display.test.ts | 688055681 |
| A683 | BUILT-OFF-SWITCH | src/lib/site-browse.ts soldOut; siteSoldOutOn (manual list, never bookings) | tests/coverage-a690-a683-a691-browse.test.ts | 09ba1fccb |
| A684 | BUILT-OFF-SWITCH | siteItemBadges | tests/new-plan-catalog-tools.test.ts | 952f5bdc7 |
| A685 | BUILT-OFF-SWITCH | siteItemBadges featured; Our Rentals | tests/new-plan-catalog-tools.test.ts | 952f5bdc7 |
| A686 | BUILT-OFF-SWITCH | siteHoverPreviewOn | tests/coverage-a686-hover-preview.test.ts | 19d0400f0 |
| A687 | BUILT-OFF-SWITCH | siteCatalogToolsOn | tests/new-plan-catalog-tools.test.ts | 952f5bdc7 |
| A688 | BUILT-OFF-SWITCH | siteCatalogToolsOn | tests/new-plan-catalog-tools.test.ts | 952f5bdc7 |
| A689 | FUTURE PHASE | AI search: money (AI provider usage); not built | (cost question) | - |
| A690 | BUILT-OFF-SWITCH | src/lib/site-browse.ts itemFilters; siteItemFiltersOn | tests/coverage-a690-a683-a691-browse.test.ts | 09ba1fccb |
| A691 | BUILT-OFF-SWITCH | src/lib/site-browse.ts megaMenu; siteMegaMenuOn | tests/coverage-a690-a683-a691-browse.test.ts | 09ba1fccb |
| A692 | CONFLICT-SWITCH | src/lib/item-quantity.ts; siteItemQuantityOn (conflict with WF p4: counts hidden) | tests/coverage-a692-item-quantity.test.ts | 48e5cad67 |
| A693 | BUILT-OFF-SWITCH | src/app/past-events/page.tsx; sitePortfolioOn | tests/coverage-a693-portfolio.test.ts | b1b0facae |
| A694 | BUILT-OFF-SWITCH | siteCatalogToolsOn sort | tests/new-plan-catalog-tools.test.ts | 952f5bdc7 |
| A695 | BUILT-OFF-SWITCH | sitePageSeoOn | tests/new-plan-page-seo.test.ts | a56ec535a |
| A696 | BUILT | src/lib/seo-landing.ts slugify | tests/website-w08-landing-pages.test.ts | be1241e39 |
| A697 | BUILT-OFF-SWITCH | sitePageMoves (308) | tests/new-plan-page-seo.test.ts | a56ec535a |
| A698 | BUILT | src/app/sitemap.ts | tests/website-w12-robots-sitemap.test.ts | 3e7ec8cd9 |
| A699 | BUILT-OFF-SWITCH | siteTownPagesOn | tests/website-w08-landing-pages.test.ts | be1241e39 |
| A700 | BUILT | siteTownPageTitle, siteItemPageTitle | tests/website-w08-landing-pages.test.ts | be1241e39 |
| A701 | FUTURE PHASE | rank tracking: paid tool, unpriced; not used | (cost question) | - |
| A702 | FUTURE PHASE | SEO grader: paid tool, unpriced; not used | (cost question) | - |
| A703 | FUTURE PHASE | AI visibility check: paid tool, unpriced; not used | (cost question) | - |
| A704 | BUILT-OFF-SWITCH | siteItemPagesOn; sitemap | tests/website-w08-landing-pages.test.ts | be1241e39 |
| A705 | BUILT-OFF-SWITCH | siteAnalyticsOn (Ads conversion code) | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| A706 | BUILT-OFF-SWITCH | siteVisitsOn | tests/website-w09-visits.test.ts | 699eb4a80 |
| A707 | BUILT-OFF-SWITCH | siteGa4Id | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| A708 | BUILT-OFF-SWITCH | siteAdsId | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| A709 | BUILT-OFF-SWITCH | siteMetaPixelId | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| A710 | BUILT-OFF-SWITCH | src/lib/site-visitor-city.ts outArea line; siteVisitorCityOn | tests/coverage-a716-a710-visitor-city.test.ts | 48e5cad67 |
| A711 | BUILT | src/lib/inquiries.ts | tests/new-plan-website-inquiries.test.ts | e246007a8 |
| A712 | BUILT-OFF-SWITCH | siteInquiryExtraOn | tests/new-plan-inquiry-extra.test.tsx | 922cefa79 |
| A713 | BUILT-OFF-SWITCH | siteContactButtonOn (Text Us / Call Us) | tests/new-plan-site-widgets.test.tsx | 7b965e3fd |
| A714 | BUILT-OFF-SWITCH | siteAnnouncementStyle popup | tests/new-plan-site-widgets.test.tsx | 7b965e3fd |
| A715 | BUILT-OFF-SWITCH | siteReviewsOn | tests/website-w10-reviews.test.ts | 6a9136dc8 |
| A716 | BUILT-OFF-SWITCH | src/lib/site-visitor-city.ts; siteVisitorCityOn | tests/coverage-a716-a710-visitor-city.test.ts | 48e5cad67 |
| A717 | BUILT | Service Area section; siteSchemaMapPinOn | tests/website-item66-texts.test.ts | eaa05a0bf |
| A718 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A719 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A720 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A721 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A722 | BUILT-OFF-SWITCH | src/components/site/CookieConsent.tsx; siteAnalyticsOn | tests/new-plan-site-analytics.test.ts | 1d34cdc00 |
| A723 | BUILT-OFF-SWITCH | siteA11yExtrasOn; siteA11yStatementOn | tests/website-w11-a11y.test.ts | dcefe4234 |
| A724 | BUILT-OFF-SWITCH | src/lib/site-translate.ts; siteTranslateOn (paid: $17 a month) | tests/new-plan-translate.test.ts | 5704530aa |
| A725 | BUILT-OFF-SWITCH | src/app/blog/page.tsx; siteBlogOn | tests/new-plan-blog.test.ts | f47f374fe |
| A726 | BUILT | page blocks (W-06) | tests/website-w06-page-blocks.test.ts | 8cbdaf622 |
| A727 | BUILT | header and footer words in Admin | tests/website-item67-nav.test.ts | ebcfa0dfe |
| A728 | BUILT | siteColors | tests/website-item68-look.test.ts | 5106115a1 |
| A729 | BUILT | src/lib/page-undo.ts | tests/audit-combine-undo.test.ts | ce1c32ef3 |
| A731 | BUILT | hupupattractions.com | tests/website-w12-robots-sitemap.test.ts | 3e7ec8cd9 |
| A733 | FUTURE PHASE | territory websites: one website today; needs Abraham's decision | (question for Abraham) | - |
| A734 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A735 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A736 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A737 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A738 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A739 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A740 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A796 | CONFLICT (Part 0: not built, needs Abraham's specific approval) | (none: Part 0 forbids it even behind a switch) | tests/new-plan-public-catalog.test.ts (P1-2 lock forces online booking off) | 0737744a0 |
| A798 | BUILT-OFF-SWITCH | Weglot built Off (siteTranslateOn); Elfsight and Lightwidget not used (reviews and photos are our own, free) | tests/new-plan-translate.test.ts | 5704530aa |
