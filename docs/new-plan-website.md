# New plan, Website section: Phase plan for Abraham's approval (Dec 3, 2026)

Sources: (1) Website-First Master Developer Specification, Phase 1, v2.0 (WF, controlling); (2) Complete Rental System
Developer Specification (D1, with the 849-item checklist in Appendix A); (3) Future Customer App (C); (4) Future
Employee/Driver App (E). Order of authority: Abraham's decisions, then WF, then D1, then C and E.
Nothing new from these documents is built until Abraham approves this plan (Part 0). No customer login, no customer
access to internal records, no online self-service booking, in any form.

## Summary
- Items taken: 54 after merging the same item from different documents (WF section 1 and 3, D1 website lines and the website rows of the 849-item checklist #636-740 plus
  #137, #190-199, #217-239, #250, #320, #382-383, #446, #491-499, #535-539, #589, #792-798, #838-845; C and E website
  and backend lines).
- Already exist: 24. Partly built: 11. New: 8. Future phase: 6. Not built, needs his specific approval: 1 (cart,
  checkout, accounts, portal). Conflicts with live or decided: 5. Differences between the documents: 9.
  Questions: 12. Costs: 9.

## A. Already exist (24, nothing to do)
Exact name; header with logo, menu, phone and Call to Reserve; mobile menu keeps the phone; design tokens; no customer
login, cart or checkout on the public site; home statement, slogan, phone, hours and service area; categories made in
Admin without code; item name, description, category and photos; "Call to ask about this rental"; availability never
shown; no account pricing shown; About page (Owner pages); contact click-to-call, hours and instructions; Privacy Policy
and SMS Terms; version history and "Last updated" date; draft and publish by allowed roles; history and restore; file
type and size checks; previews noindex with no live data; keyboard, focus, labels and alt text; town pages only by
switch; reviews only when approved; no third-party analytics (only our own daily visit counts).

## B. Phase 1 (Website-First): implementation checklist, time, acceptance test
Order = highest risk first. Each piece: its own Admin switch, default OFF, one-line note, new words DRAFT.

| # | Item (WF page) | Status | Work | Time | Acceptance test (plain English) |
|---|---|---|---|---|---|
| P1-1 | Public data guard (p4: never show cost, stock, internal notes, supplier, bookings) | Partly | One public catalog reader used by every public page and the future API; it returns only public fields | 2 h | A test item with a cost, stock count and staff note: none of them appear in any public page or the API |
| P1-2 | Phase 1 lock (p1, p12) | New | Switch "Phase 1: information and inquiry only": when on, online booking (today an Owner-only preview) and any checkout path are forced off | 1 h | With the lock on, the Owner preview of online booking and the booking addresses show "not available"; with it off, today exactly |
| P1-3 | Contact inquiry form (p4 F) | New | Form: name, phone, email optional, event date optional, town/address optional, rental interest, message, callback time; two unticked boxes (order texts, offers); sends without either box | 6 h | Sending the form makes one lead and no order, no hold, no payment; leaving both boxes empty still sends; nothing is pre-ticked |
| P1-4 | Spam, limits, checks, duplicates, confirmation (p4 F, p6) | New | Hidden trap field, 10 per internet address and 3 per phone an hour, field checks, same phone or email within 30 days is linked to the first lead (kept, no second alert), thank-you message | 3 h | A bot filling the trap field saves nothing; the 4th form from one phone in an hour is refused; a repeat is saved and linked, one alert only |
| P1-5 | Staff alert and assignment (p4 F, p5-6 4.3) | New | Owner alert "Website inquiry" (on Owner alerts, email by default); Admin "Website Inquiries" list: statuses new, assigned, contacted, awaiting customer, quote requested, converted, not proceeding, spam; assign, notes, history; "Start order" opens New Booking with the details; link to a customer only by staff | 5 h | A new lead alerts once; staff change status and assign it, each change is in its history; "Start order" fills New Booking; a Delivery account cannot open the list |
| P1-6 | School, corporate and organization form (p4 G) and home callout (p3 A) | New | Organization, contact person, phone, email, event date, location, attendance, rental interests, PO needed, message; same lead list (kind "organization"); a home callout linking to it | 2 h | The form makes an organization lead in the same list; no prices or terms are shown |
| P1-7 | Category pages (p3 A-B) | Partly | A page per category with title, description, icon, picture, order, visibility, its own search title and description | 4 h | Each visible category has its own page with one H1 and its own title; a hidden category has no page and is not in the sitemap |
| P1-8 | Item page details (p3-4 C) | Partly | Public fields: capacity, age guidance, footprint and site needs, power/blower, anchoring/surface, wet/dry, safety notes, included accessories and add-ons, preparation and rental conditions; each shown only when filled | 4 h | A filled field shows on the item page; an empty one shows nothing; staff-only fields never show |
| P1-9 | Price display setting (p4 C) | Partly | Selector: no prices (today), "Call for pricing", a "from" price, exact price | 1 h | Each choice shows exactly that on item and category pages; the price comes from the server |
| P1-10 | Seasonal announcements (p3 A) | New | Announcement with words, start and end dates, on/off; shows on the home page only between the dates | 3 h | An announcement shows on its start date and disappears after its end date, with no one touching it |
| P1-11 | FAQ page with search (p4 H) | Partly | FAQ page from Admin (questions and answers), search box when there are more than 10 | 3 h | Questions edited in Admin show on the page; typing a word filters to the matching questions; Google FAQ data matches the page |
| P1-12 | Hours: holidays, closures, after-hours (p4 I) | Partly | Holiday and temporary closure lines with dates, after-hours contact line, each with effective dates | 3 h | A closure dated next week shows only during that week; the weekly hours stay as set |
| P1-13 | Service area ZIP codes and unsupported areas (p4 E) | Partly | ZIP code list beside the towns; areas marked unsupported never shown or promised | 2 h | An unsupported town never appears on the website or in its search data |
| P1-14 | Accessibility statement (p5 J) | New | Page with draft words and the contact method | 1 h | The page shows only when switched on; it has one H1 and its own title |
| P1-15 | Scheduling (p5 3.3) | Partly | Publish and unpublish dates for Owner pages, FAQs and announcements | 3 h | A page set to publish tomorrow is not visible today and is visible tomorrow |
| P1-16 | Media library (p5 3.3) | Partly | For each picture: title, alt text, type, size, dimensions, upload date, where it is used; a picture in use is archived, not deleted | 4 h | The library lists every detail; trying to remove a picture a live page uses archives it and the page still shows it |
| P1-17 | Search settings per page (p5 3.3) | Partly | Address, canonical address, sharing picture, no-index per page; 301 redirects from old addresses | 4 h | Each page's settings show in its page source; an old address sends a 301 to the new one |
| P1-18 | Page templates (p3 3.1) | Partly | Starting layouts for a new Owner page (text page, FAQ page, picture page) | 2 h | Picking a template fills a new draft page that publishes like any other |
| P1-19 | Read-only catalog API for the future apps (p3 rule 9) | New | /api/v1/catalog: categories and items, public fields only, versioned and documented; OFF; built on the same reader as P1-1 (with Main) | 3 h | With the switch off the address answers "not available"; with it on it returns public fields only, never stock or cost |

Timeline: about 56 working hours in the order above (P1-1 to P1-6 first, about 19 hours; then P1-7 to P1-13, about
20 hours; then P1-14 to P1-19, about 17 hours). Each piece goes to the 2-hourly merge after its tests pass.
Website sessions pause for Shabbos (15 minutes before candle lighting to 10 minutes after havdalah, Monroe).

### Build status (Dec 3, 2026): all 19 built, each OFF by default, new words DRAFT

| # | Commit | Admin switch (All settings) | Left open / notes |
|---|---|---|---|
| P1-1, P1-2 | 0737744a | sitePhase1Lock | none |
| P1-3 to P1-5 | e246007a | siteInquiryFormOn, siteInquiryWords, siteInquiryPerIpHour | Form words are drafts (preview only) until Abraham approves; new table, migration 0135_website_inquiries |
| P1-6 | e246007a, 0612a3b7 | siteInquiryOrgFormOn, siteOrgCalloutOn | Draft words |
| P1-7 | ee8119dd | siteCategoryPagesOn, siteCategorySeo | Uses the catalog's own names and descriptions; search lines are the Owner's words |
| P1-8 | 93613788 | siteItemDetailsOn, siteItemDetails, siteItemDetailLabels | Details are typed in a setting (no new catalog columns yet); field names are drafts (preview only) |
| P1-9 | 68805568 | sitePriceDisplay, sitePriceCallWords, sitePriceFromWord | Default "as the prices switch" = today |
| P1-10 | e51e0d1b | siteAnnouncementsOn, siteAnnouncements | none |
| P1-11 | ae238fce | siteFaqOn, siteFaq, siteFaqWords | Draft page words (preview only) |
| P1-12 | e52d7a21 | siteClosuresOn, siteClosures, siteAfterHoursLine | CONFLICT CF-5 with "No holidays on the website": stays off |
| P1-13 | 66408da2 | siteAreaUnsupported, siteAreaZips, siteAreaZipLabel | Draft ZIP label |
| P1-14 | ec967a1e | siteA11yStatementOn, siteA11yStatement | Draft words (preview only) |
| P1-15 | e89404a4 | sitePageScheduleOn, sitePageSchedule | Owner pages; announcements and closures already have dates. FAQ questions: optional Dates line, switch siteFaqDatesOn (Off); question for Abraham: are they needed? |
| P1-16 | 13ec3026 | siteMediaLibraryOn | Pictures were already never deleted; details are kept from the next upload on |
| P1-17 | a56ec535 | sitePageSeoOn, sitePageSeo, sitePageMoves | Next.js sends 308 for a permanent move (Google treats it like 301); each page keeps its own canonical address |
| P1-18 | f154f83d | (buttons under Your pages) | Template words are placeholders in a draft, the page is off |
| P1-19 | ffd24112 | siteCatalogApiOn | Documented in docs/catalog-api-v1.md; price is the website's price words, never cost or stock |

## C2. Built on Dec 3, 2026 (Abraham, 1:39 PM: "all new options possible in a switch"): status

Every item below is built and tested. Today's behavior stays the default. New customer words are DRAFT: they show on the
preview site only, and on the live site only once the Owner types his own words. Paid services are never signed up.

| Item | Commit | Switch (default) | Draft words | Money |
|---|---|---|---|---|
| CF-1 slogan in capitals | 88301a29 | siteSloganCapsOn (Off) | no | no |
| Catalog search, sort, list or grid, badges, featured | 952f5bdc | siteCatalogToolsOn (Off), siteItemBadges | siteCatalogToolsWords | no |
| UTM tracking, website funnel, lead scores (Admin only) | 83aacc48 | siteUtmOn, siteFunnelOn, siteLeadScoreOn (Off) | no (Admin only) | no |
| Difference 4: black-and-white icons | 528acca2 | siteIconColor (color, today) | no | no |
| Announcement popup, corner Text Us / Call Us button | 7b965e3f | siteAnnouncementStyle (box, today), siteContactButtonOn (Off) | siteWidgetWords | no |
| Difference 8: Google Analytics, Ads, Meta pixel after a cookie notice | 1d34cdc0 | siteAnalyticsOn (Off), siteGa4Id, siteAdsId, siteMetaPixelId | siteCookieWords (and a Privacy Policy line in his words) | no (free) |
| Blog | f47f374f | siteBlogOn (Off), siteBlogPosts | siteBlogWords | no |
| Difference 5: extra contact form questions (party planner) | 922cefa7, a23d7104 | siteInquiryExtraOn (Off) | siteInquiryExtraWords | no |
| Difference 3: Check a Date box (guide only) | 6c444291 | siteAvailabilityInfoOn (Off) | siteAvailabilityWords | no |
| Difference 6: partner access with keys | b63802f8 | siteApiPartnersOn (Off), siteApiPartners, siteApiPartnerPerHour (120) | no (partners only) | no |
| Customer photos on the contact form (#320) | 69a419ae | siteInquiryPhotosOn (Off) | siteInquiryPhotoWords | no: the photo storage already in use, under its 9 GB stop (free 10 GB) |
| Translation (Weglot) | 5704530a | siteTranslateOn (Off), siteWeglotCode | Weglot's own button | YES: free up to 2,000 words (the website has more), Starter $17 a month, Business about $33 a month |
| CF-2 title style | built earlier | siteTitleStyle (Bar, today) | no | no |
| CF-3 footer hours and area | ab765cfb | siteFooterHoursAreaOn (Off) | no (same words) | no |
| FAQ dates | built earlier | siteFaqDatesOn (Off) | no | no |

Listed only (money, nothing built): Vercel Pro ($20 a month); Google address autocomplete (10,000 a month free, then
$2.83 per 1,000) and address validation (5,000 free, then $17 per 1,000): both need a Google Cloud billing account,
which is itself a money step, so they wait for Abraham's yes before anything is set up.
Picture storage (difference 9): the free Cloudflare R2 already in use keeps working; Vercel Blob is not used.
Not built (section D, needs his specific approval): cart, checkout, deposits, customer accounts.

## C. Future phase (6, not built now)
Catalog search, filters, sorting, list/grid, badges, featured items (D1 #680-694, D1 p18 Phase 6); customer file upload
(#320); party planner form, popups, chat popup, blog, translation, cookie notice (#711-733); website funnel dashboard,
lead scoring, UTM tracking (#382-383, #491-499); the customer app (C) and the employee/driver app (E): the backend is
kept ready (one shared catalog reader, one inquiry service, versioned API).

## D. Not built without Abraham's specific approval (1)
Cart, checkout, online deposits, instant confirmation, customer accounts and portal, abandoned-cart texts, gift card
sales, booking plugins, thank-you page after booking (D1 p11, p18, #636-679, #718-721, #734-740, #796, #446).
Note: two pieces built before tonight from his earlier approvals are Admin-only and save nothing: the online booking
Owner preview (W-07) and its pickup option (decided item W25). Customers cannot reach either. The lock in P1-2 can
force them off.

## E. Conflicts with live or decided (4): today stays on, the document version is a switch, default OFF
| # | Document and page | Document says | Live today | Switch |
|---|---|---|---|---|
| CF-1 | WF p2, D1 p10 | Slogan in capitals | Capitals style guide (Nov 30): no ALL CAPS | Built (Abraham, Dec 3, 1:39 PM: conflicts as a switch): siteSloganCapsOn (Off = Title Case, today); words never change, screen readers get Title Case |
| CF-2 | WF p2 | Main titles without decorative hyphens, slashes or dots | Page titles "Page \| Hup Up Attractions"; invoice title with a dot (his choice) | Built: siteTitleStyle (Bar = today; Comma; Name only) for the pages that build their title; titles the Owner types are not changed. Question for Abraham: which one |
| CF-3 | WF p3 | Footer has hours and service area | Footer is contact only (Abraham's decision) | Built: siteFooterHoursAreaOn (Off); same words as the Hours and Service Area sections, never Middletown |
| CF-4 | WF p8 (texts) | Offers sign-up needs JOIN then YES within 24 hours | Website sign-up with both boxes signs up at once (Decision 17, Nov 29) | Already built tonight: sign-up check "Reply YES" (off) |
| CF-5 | WF p4 I | Hours: holidays, temporary closures, after-hours guidance | No holidays on the website; the phone system handles them (Abraham's decision, in the home page code) | "Holiday and closure lines" (siteClosuresOn) |
Abraham, Dec 3, 2026: "It should work even they have questions": the plan is built around the open questions, each piece off or draft by default.

## F. Differences between the documents (9): not built until Abraham decides
1. Hosting plan: D1 p18 says Vercel Pro ($20 a month, Hobby is non-commercial); WF p2 names Vercel without a plan; today Hobby.
2. Prices on the website: WF p4 "default may be Call for pricing"; D1 p10 "only if enabled"; D1 #683 "from $X"; C p2 per Owner setting. Today none.
3. Availability on the website: WF p4 only if approved and labelled informational; D1 #639 show or hide real-time availability; C p2 "subject to staff confirmation". Today none.
4. Category icons: D1 p10 simple black-and-white icons, not photos; WF p3 icon and image both editable. Today colored icons.
5. Inquiry form fields: WF p4 (the short list in P1-3); C p2 adds on-site contact, quantity, delivery preference, surface/power/access, guest count, required acknowledgments.
6. Public API: D1 p15 and #792 a public API with keys for availability, catalog and price quotes (third parties); WF p3 APIs only for the future apps.
7. Town pages: D1 p10 only where unique; D1 #699 town landing pages; today off.
8. Analytics: D1 #705-710 GA4, Google Ads, Meta pixel; D1 p10 and p15 off until approved; WF silent. Today none.
9. Picture storage: D1 p19 Cloudflare R2 or Vercel Blob; today pictures are kept in our database.

## G. Questions for Abraham (12), each with options
1. Inquiry form words and box words: (a) approve the draft, (b) change them, (c) keep the form off.
2. Prices on the website: (a) none (today), (b) "Call for pricing", (c) "from" price, (d) exact price.
3. Availability on the website: (a) never (today), (b) informational, "subject to staff confirmation".
4. Delivery fee words ($10 Kiryas Joel, $15 surrounding, covers delivery and pickup): (a) approve, (b) change, (c) not shown.
5. Rental terms, cancellation and weather words (D1 p22 decision 32): (a) keep today's Terms, (b) new wording to approve.
6. Analytics or ad pixels (D1 p22 decision 33): (a) none (today), (b) Google Analytics with a cookie notice, (c) ads pixels too.
7. SMS Terms and Privacy (D1 p22 decision 34): (a) keep as they are, (b) review by a lawyer.
8. Accessibility statement: (a) approve the draft, (b) no page.
9. Slogan capitals, plain titles, footer hours (CF-1 to CF-3): (a) keep today, (b) the document version.
10. Category icons: (a) today's icons, (b) black-and-white icons.
11. Public API: (a) only for our future apps, (b) also for outside partners with keys.
12. Future apps (C p2, p7; E p1, p6-7): (a) no app for now, (b) phone web app (no store cost), (c) store apps; and for the customer app: catalog only, request-to-book, or full self-service.

## H. Costs needing his yes (none signed up)
1. Vercel Pro: $20 a month (only if he wants D1's hosting advice; today Hobby, free).
2. Cloudflare R2 picture storage: free up to 10 GB a month, then $0.015 per GB a month (only if pictures move out of the database).
3. Vercel Blob storage: usage-based (alternative to R2).
4. Google address autocomplete: 10,000 a month free, then $2.83 per 1,000.
5. Google address validation: 5,000 free, then $17 per 1,000.
6. AI search or assistant on the website: no price in the documents; off.
7. Rank tracking and SEO grader tools: no price in the documents; not used.
8. Weglot, Elfsight, Lightwidget widgets: no price in the documents; not used.
9. Domain renewal: yearly, existing Cloudflare domain (already paid by the business).
Phase 1 as planned above uses no new paid service: alerts go through the existing email and text accounts.
