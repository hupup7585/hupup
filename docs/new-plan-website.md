# New plan: Website section (Hark for Abraham, Dec 3, 2026)

Sources: Website-First Master Developer Specification, Phase 1 (WF, the controlling document), Complete Rental System
Developer Specification (D1), Future Customer App (C) and Future Employee/Driver App (E). Where they disagree, WF wins.
Status: EXISTS (built as written), PARTIAL (finish), NEW (build), plus CONFLICT (today stays ON as default, the document
version is an Admin switch, OFF), QUESTION (Owner must choose; every option built where it can be), COST (not signed up;
price listed). Every new feature sits behind its own Admin switch, default OFF; new customer words stay draft.

| ID | Source | Item | Status |
|---|---|---|---|
| NP-W01 | WF 1, D1-01 | Exact name "Hup Up Attractions" everywhere | EXISTS |
| NP-W02 | WF 1, D1-11 | Slogan shown | EXISTS; CONFLICT: the documents show it in capitals, the capitals style guide (Nov 30) says no ALL CAPS. Today stays; "Slogan in capitals" switch OFF |
| NP-W03 | WF 1 | Main titles without decorative hyphens, slashes or dots | PARTIAL: browser titles use "Page \| Hup Up Attractions"; CONFLICT: today stays, "Plain titles" switch OFF |
| NP-W04 | WF 3.1 | Header: logo, navigation, phone, Call to Reserve / Contact Us | EXISTS |
| NP-W05 | WF 3.1 | Mobile navigation keeps contact information | EXISTS |
| NP-W06 | WF 3.1 | Footer: name, phone, email, hours, service area, policy links | PARTIAL: hours and service area are their own sections by Abraham's decision; CONFLICT: "Footer hours and area" switch OFF |
| NP-W07 | WF 3.1 | Design tokens for colors, type, buttons, focus | EXISTS |
| NP-W08 | WF 3.1 | Reusable page templates editable without a developer | PARTIAL (Owner pages with blocks) |
| NP-W09 | WF 3.1, 19, D1-05/10/20 | No customer login, account, cart, checkout or dashboard | EXISTS (online booking is Owner preview only); NEW: "Phase 1 inquiry-only website" lock switch, OFF, that blocks online booking, pickup checkout and any cart even if switched on |
| NP-W10 | WF 3.2A | Home: clear statement, slogan, phone and hours, service area | EXISTS |
| NP-W11 | WF 3.2A, D1-56 | Home: main categories with links to their own pages | PARTIAL: no category pages yet |
| NP-W12 | WF 3.2A | Home: school, corporate and organization callout | NEW (draft words) |
| NP-W13 | WF 3.2A/H, D1-12 | FAQ with clear next step to call; FAQ page; search when long | PARTIAL (FAQ blocks on Owner pages); NEW FAQ page with search |
| NP-W14 | WF 3.2A, C-04 | Seasonal announcements with publish and unpublish dates | NEW |
| NP-W15 | WF 3.2B, D1-13 | Categories created and ordered in Admin without code | EXISTS |
| NP-W16 | WF 3.2B, D1-43 | Category title, description, icon, image, SEO fields, visibility; category pages | PARTIAL |
| NP-W17 | WF 3.2C, D1-15, C-05 | Item page: name, description, category, photos | EXISTS |
| NP-W18 | WF 3.2C | Item page: capacity, age guidance, footprint, site needs, power/blower, anchoring/surface, wet/dry, safety notes | PARTIAL (dimensions only) |
| NP-W19 | WF 3.2C | Item page: included accessories and add-ons; preparation instructions and rental conditions | NEW |
| NP-W20 | WF 3.2C | "Call to ask about this rental" | EXISTS |
| NP-W21 | WF 3.2C, C-07/C-10, D1-52 #639 | Availability never shown as guaranteed; optional indicator labelled "subject to staff confirmation" | EXISTS (none shown); NEW indicator switch OFF |
| NP-W22 | WF 3.2C, D1-42, D1-56 | Price display by Admin setting: hidden, Call for pricing, "from" price, exact price | PARTIAL (on/off only) |
| NP-W23 | WF 3.2C, C-06 | Public content never exposes cost, stock, internal notes, supplier, bookings | PARTIAL: add one public catalog reader that strips them, with a test |
| NP-W24 | WF 3.2D | About page | EXISTS (Owner pages) |
| NP-W25 | WF 3.2E, D1-36 | Service area: towns, ZIP codes, unsupported areas never promised | PARTIAL (towns); NEW ZIP list |
| NP-W26 | WF 3.2E, D1-36/41 | Delivery fee $10 Kiryas Joel / $15 surrounding, covers delivery and pickup, after approval | PARTIAL (built from Admin prices); QUESTION: approve the wording |
| NP-W27 | WF 3.2F | Contact: click-to-call, hours, contact instructions | EXISTS |
| NP-W28 | WF 3.2F, D1-06/16, C-09 | Inquiry form (name, phone, email optional, event date optional, town/address optional, rental interest, message, callback time) | NEW |
| NP-W29 | WF 3.2F, C-11/C-14 | Two separate unticked consent boxes; inquiry works without SMS consent | NEW |
| NP-W30 | WF 3.2F, WF 15.3, C-18 | Inquiry creates a lead only, no booking or hold | NEW |
| NP-W31 | WF 3.2F | Spam protection, rate limits, validation, duplicate detection, confirmation | NEW |
| NP-W32 | WF 3.2F, D1-16 | Staff notification and lead assignment; Admin inquiry list with statuses | NEW |
| NP-W33 | WF 3.2G | School, corporate and organization inquiry form (organization, contact, attendance, PO, location) | NEW |
| NP-W34 | WF 3.2G | No account pricing or net terms shown publicly | EXISTS |
| NP-W35 | WF 3.2I | Hours: weekly schedule, holidays, temporary closures, after-hours guidance, effective dates | PARTIAL |
| NP-W36 | WF 3.2J | Privacy Policy, SMS Terms | EXISTS |
| NP-W37 | WF 3.2J, D1-38 | Rental terms and cancellation/weather policy when approved | PARTIAL (Terms page on switch); QUESTION |
| NP-W38 | WF 3.2J | Accessibility statement and contact | NEW (draft words) |
| NP-W39 | WF 3.2J | Version history and last-updated date | EXISTS |
| NP-W40 | WF 3.3 | Add, edit, preview, publish, unpublish, schedule content | PARTIAL: scheduling of pages, FAQs and announcements |
| NP-W41 | WF 3.3 | Draft and published; only allowed roles publish | EXISTS |
| NP-W42 | WF 3.3 | Revision history and restore | EXISTS |
| NP-W43 | WF 3.3, D1-44 | Media library: title, alt text, type, size, dimensions, upload date, where used | PARTIAL |
| NP-W44 | WF 3.3 | File type and size checks; private files kept apart | EXISTS |
| NP-W45 | WF 3.3, D1-18/57 | SEO per page: title, description, address, canonical, sharing picture, no-index; 301 redirects | PARTIAL |
| NP-W46 | WF 3.3, D1-44 #238 | Archive instead of deleting content a live page uses | PARTIAL (Garbage for items) |
| NP-W47 | WF 2.9, D1-24, C-02, E-02 | Documented, versioned public catalog API for future apps (no prices or stock unless switched) | NEW (read-only, OFF) |
| NP-W48 | WF 2.2, C-09 | Inquiry API shared by website and future apps | NEW (same service as the form) |
| NP-W49 | D1-25 | "Lead created" event | NEW (staff alert) |
| NP-W50 | WF 2.4, D1-27 | Previews noindex and never use live data | EXISTS |
| NP-W51 | D1-14 | Simple black-and-white category icons | PARTIAL (icon style switch) |
| NP-W52 | D1-16 | Duplicate leads merged only with permission | NEW |
| NP-W53 | D1-17, WF 14 | Keyboard, focus, contrast, labels, alt text | EXISTS |
| NP-W54 | D1-18 | Town pages only where unique | EXISTS (switch) |
| NP-W55 | D1-19/39, C-16 | Analytics consent-aware and OFF until approved | EXISTS (only our own visit counts, no third party); QUESTION |
| NP-W56 | D1-56 | Catalog: search, filters (age, size, wet/dry), sorting, list/grid, featured items, badges | NEW (switches OFF) |
| NP-W57 | D1-50 | Reviews and testimonials with approval | EXISTS |
| NP-W58 | D1-46 | Customer file upload from the website | QUESTION (private files, scanning); not built |
| NP-W59 | D1-59 | Party planner form, popups, chat popup, blog, translation, cookie notice | QUESTION |
| NP-W60 | D1-52..55, D1-60, D1-61 #796, D1-48 | Cart, checkout, pay online, customer accounts, portal, abandoned cart, gift cards, booking plugins | CONFLICT with WF: not built; stays OFF |
| NP-W61 | D1-47/49 | Website funnel dashboard, lead scoring, UTM tracking | PARTIAL (visit counts); QUESTION |

## Costs (not signed up)
- Vercel Pro $20 a month (D1-31); the account stays on Hobby.
- Media storage: Cloudflare R2 10 GB free, then $0.015 per GB a month; or Vercel Blob (usage-based).
- Google address autocomplete: 10,000 free a month, then $2.83 per 1,000; address validation $17 per 1,000 after 5,000.
- AI search or assistant (unpriced), rank tracking and SEO grader tools (unpriced), Weglot, Elfsight, Lightwidget (unpriced).
- Domain renewal (yearly, existing Cloudflare domain).

## Questions for the Owner
1. Inquiry form words, consent words and the confirmation message (draft until approved).
2. Price display on the website: hidden (today), "Call for pricing", a "from" price, or exact prices.
3. Delivery fee wording ($10 Kiryas Joel, $15 surrounding, covers delivery and pickup).
4. Rental terms, cancellation and weather wording (D1-38).
5. Analytics or ad pixels at all (D1-39); a cookie notice only if yes.
6. SMS terms and privacy kept as they are or reviewed by counsel (D1-40).
7. Customer file upload, party planner, popups, chat, blog, translation: yes or no.
8. Accessibility statement words.
9. Slogan capitals and title separators (documents vs the capitals style guide).
10. Future apps (C-08, C-19, E-03..E-06): app at all; catalog only, request-to-book or full self-service; PWA, store or native; budget.
