import { STEP_LABELS, type JourneyEvent } from "@/lib/call-journey";

/**
 * Short call log lines (Abraham, Nov 28, 2026, 11:30 PM): "Make sure the call log should be up to five/six words per
 * menu. Just to explain what is this menu. No any long explanation for a menu."
 * Every Journey line is a short plain-English label of at most 6 words saying what the menu or step is, plus the key
 * pressed or the value when there is one. No box numbers, slot names or recorded / live voice details in the line:
 * those stay behind a "Details" toggle (Owner only). Worked out when the page is shown, so the phone system and the
 * saved call records are not changed. The longer meaning of each label is in the call log's help (STEP_HELP).
 */
export const MAX_WORDS = 6;

/** One short label per phone step (every handler in src/lib/ivr/flow.ts). */
export const SHORT_STEP: Record<string, string> = {
  incoming: "Call started",
  "ext33-pick": "Asked for the extension number",
  "ext33-choice": "Extension number typed",
  "cart-warn-key": "Kept the cart after the warning",
  "ocean-taken": "Ocean balls just taken",
  "ocean-taken-choice": "Ocean balls taken choice",
  "terms-link-sent": "Terms link sent",
  "catalog-email-failed": "Catalog email failed",
  "catalog-email-failed-choice": "Catalog email failed choice",
  "hall-ways": "Hall search choices",
  "hall-ways-choice": "Hall search way chosen",
  "hall-name": "Asked to say the hall",
  "hall-letter": "Asked for a hall letter",
  "hall-letter-got": "Hall letter typed",
  "hall-list": "All halls listed",
  "hall-list-choice": "Hall chosen from the list",
  "hall-phone": "Asked for the hall phone",
  "hall-phone-got": "Hall phone number typed",
  "id-house": "Asked for the house number",
  "id-house-got": "House number typed",
  "id-other": "Asked for order phone or house",
  "id-other-got": "Order phone or house typed",
  "order-status": "Order status heard",
  "order-status-options": "Order status options",
  "order-status-choice": "Order status choice",
  "cb-key": "Call back offer key",
  "cb-which": "Call back: which number",
  "cb-which-choice": "Call back number chosen",
  "cb-enter": "Asked for call back number",
  "cb-heard": "Call back number typed",
  "cb-heard-again": "Call back number read back",
  "cb-confirm": "Call back number confirmed",
  "rs-date": "Asked for a new order date",
  "rs-date-got": "New order date typed",
  "rs-confirm": "New order date confirmed",
  "zip-check-key": "ZIP check offer key",
  "zip-check": "Asked for a ZIP code",
  "zip-check-got": "ZIP code typed",
  "key5-info": "Upcoming order info heard",
  "key5-options": "Order info options",
  "key5-choice": "Order info choice",
  "it2-choice": "Item taken menu choice",
  "it2-size": "Other sizes offered",
  "it2-size-choice": "Other size chosen",
  "it2-dates": "Other dates offered",
  "it2-dates-choice": "Other date chosen",
  "it2-date": "Asked for another date",
  "it2-move": "Move cart offered",
  "it2-move-choice": "Move cart choice",
  "record-start": "Recording notice played",
  menu: "Main menu",
  "menu-choice": "Main menu",
  "no-key": "No key pressed",
  idle: "No key pressed",
  "idle-key": "Still there? key pressed",
  "disconnect-key": "Still there? key pressed",
  instructions: "Instructions menu",
  learn: "Learn about our rentals",
  attraction: "Heard about a rental",
  "attraction-choice": "Picked a rental to hear",
  "attraction-options": "After the rental description",
  "attraction-after": "After the rental description",
  book: "Bookings menu",
  "book-choice": "Bookings menu",
  cats: "Categories menu",
  "cats-choice": "Categories menu",
  category: "Category menu",
  "category-choice": "Category menu",
  product: "Item menu",
  "product-choice": "Item menu",
  balloon: "Bounce house menu",
  balloons: "Bounce house list",
  "balloon-choice": "Bounce house menu",
  "balloon-key": "Picked a bounce house",
  "balloon-key2": "Bounce house number, second digit",
  "balloon-pick": "Picked a bounce house",
  packs: "Laser gun packs",
  "packs-choice": "Laser gun packs",
  ocean: "Ocean balls offer",
  "ocean-choice": "Ocean balls offer",
  date: "Asked for the date",
  "date-heard": "Date entered",
  "date-ask": "Date read back",
  "date-confirm": "Date confirmed",
  "box18-choice": "One day or two days",
  "closed-key": "Closed day",
  "closed-offer": "Closed day offer played",
  "closed-offer-choice": "Closed day offer",
  "nearest-date": "Nearest free date offered",
  "nearest-choice": "Nearest free date offered",
  altdates: "Other dates offered",
  another: "Another date",
  booked: "Item already booked",
  "booked-closest": "Closest free date offered",
  "booked-near": "Near dates offered",
  "booked-same": "Same day, other item",
  "soldout-choice": "Sold out menu",
  "taken-choice": "Item taken menu",
  "taken-size": "Other size offered",
  "taken-size-choice": "Other size offered",
  "second-choice": "Second item offer",
  qty: "How many",
  ext: "Added extension",
  "cats-more": "More categories",
  "cats-more-choice": "Chose a category",
  "qty-ask": "Asked how many",
  "qty-choice": "Chose how many",
  add: "Added to cart",
  "added-menu": "After adding to cart",
  "added-rest": "Rest of the cart added",
  "added-second": "Second item added",
  "after-add": "After adding to cart",
  cart: "Shopping cart",
  "cart-choice": "Shopping cart",
  "cart-hold-key": "Cart hold: still there?",
  "cart-hold-release": "Cart hold ran out",
  remove: "Remove from cart",
  "remove-choice": "Remove from cart",
  "remove-qty": "How many to remove",
  "remove-qty-choice": "How many to remove",
  resume: "Welcome back: earlier cart",
  "resume-choice": "Welcome back: earlier cart",
  "resume-items": "Welcome back: cart items",
  "resume-pick": "Welcome back: picked items",
  "resume-added": "Welcome back: items added",
  "resume-added-choice": "Welcome back: items added",
  "staff-hold": "Waiting for staff",
  ask: "Asked for details",
  type: "Switched to keypad typing",
  typed: "Typed on the keypad",
  heard: "Answered by voice",
  "speech-partial": "Answered by voice",
  "stt-check": "Voice answer checked",
  "stt-recorded": "Voice answer recorded",
  confirm: "Answer confirmed",
  readback: "Details read back",
  name: "Name",
  street: "Street",
  unit: "Apartment or unit",
  email: "Email address",
  address: "Address",
  directions: "Delivery instructions",
  "directions-choice": "Delivery instructions",
  "directions-setup": "Setup added",
  "closing-key": "Shabbos closing line key",
  callback: "Welcome back after Shabbos",
  "callback-choice": "Welcome back after Shabbos: key",
  "callback-verify": "Welcome back: identity check",
  "callback-verify-check": "Welcome back: identity answer",
  "site-surface": "Site question: surface",
  "site-surface-choice": "Site question: surface answer",
  "site-power": "Site question: power",
  "site-power-choice": "Site question: power answer",
  "site-done": "Site questions: saved on the order",
  "paylink-staff": "Waits for staff call back",
  "email-failed-pay": "Pay now after email failed",
  "directions-setup-choice": "After setup: instructions",
  "directions-record": "Recording delivery instructions",
  "directions-recorded": "Delivery instructions recorded",
  "directions-rec-status": "Delivery instructions recorded",
  addr: "Address",
  "addr-check": "Address checked",
  "addr-found": "Address found",
  "addr-found-choice": "Address found",
  "addr-house": "House number",
  "addr-house-heard": "House number",
  "addr-lookup": "Address lookup",
  "addr-lookup-choice": "Address lookup",
  "addr-outside": "Address outside our area",
  "addr-outside-choice": "Address outside our area",
  "addr-phone": "Address phone number",
  "addr-phone-heard": "Address phone number",
  "addr-price": "Delivery price",
  "addr-readback": "Address read back",
  "addr-readback-choice": "Address read back",
  "addr-street": "Street",
  "addr-street-choice": "Street",
  "addr-street-keys": "Street typed",
  "addr-street-none": "Street not found",
  "addr-street-none-choice": "Street not found",
  "addr-street-pick": "Pick the street",
  "addr-street-pick-choice": "Pick the street",
  "addr-street-rb": "Street read back",
  "addr-street-rb-choice": "Street read back",
  "addr-street-typed": "Street typed",
  "addr-unit": "Apartment or unit",
  "addr-unit-ask": "Apartment or unit question",
  "addr-unit-ask-choice": "Apartment or unit question",
  "addr-unit-heard": "Apartment or unit",
  "addr-zip": "Zip code",
  "addr-zip-choice": "Zip code",
  "addr-zip-enter": "Zip code",
  "addr-zip-heard": "Zip code",
  terms: "Rental terms",
  "terms-answer": "Rental terms",
  phone: "Phone number",
  "phone-choice": "Phone number",
  "phone-enter": "Phone number typed",
  "phone-heard": "Phone number",
  "phone-confirm": "Phone number confirmed",
  "sms-consent": "Order texts question",
  "sms-consent-answer": "Order texts question",
  "promo-consent": "Promo texts question",
  "promo-consent-answer": "Promo texts question",
  "promo-which": "Promo texts: which number",
  "promo-which-answer": "Promo texts: which number",
  "promo-enter": "Promo texts: number typed",
  "promo-heard": "Promo texts: number read back",
  "promo-confirm": "Promo texts: number confirmed",
  finalize: "Checkout",
  "receipt-email": "Receipt by email",
  "receipt-email-choice": "Receipt by email",
  "pay-choice": "How to pay",
  "pay-choice-answer": "How to pay",
  "pay-consent": "Payment question",
  "pay-consent-answer": "Payment question",
  "pay-confirm-how": "Payment confirmation",
  "pay-confirm-how-choice": "Payment confirmation",
  "pay-keypad": "Card typed on keypad",
  "pay-leg": "Card payment line",
  "pay-digits": "Card payment code tones",
  "pay-leg-joined": "Card payment line joined",
  "pay-leg-status": "Card payment line ended",
  "pay-leg-wait": "Waiting for the payment line",
  "key8-menu": "Key 8 menu",
  "ext-pick": "Added extensions menu",
  "ext-pick-choice": "Added extensions choice",
  "hall-find": "Hall lookup (key 4)",
  "hall-heard": "Hall lookup: name heard",
  "hall-pick": "Hall lookup: the hall found",
  "dir-same": "Two households at one address",
  "dir-same-choice": "Two households choice",
  "hall-pick-choice": "Hall lookup choice",
  "balloon-extra-info": "Added balloon screen",
  "balloon-extra-choice": "Added balloon choice",
  "cart-clear": "Clear the cart?",
  "cart-clear-choice": "Clear the cart answer",
  "coupon-enter": "Type a coupon code", // A175
  "coupon-entered": "Coupon code typed",
  "key8-choice": "Key 8 menu choice",
  "pay-unconfirmed": "Card payment not confirmed",
  "pay-unconfirmed-key": "Card not confirmed: key pressed",
  "pay-wait": "Card payment: waiting for Sola",
  "pay-wait-done": "Card payment: after waiting",
  "pay-done": "Card payment finished",
  "pay-approved": "Payment approved",
  "pay-approved-choice": "Payment approved",
  "pay-approved-text": "Payment approved text",
  "pay-approved-text-choice": "Payment approved text",
  paylink: "Payment link",
  "paylink-choice": "Payment link",
  "phonepay-option": "Card payment by phone",
  "phonepay-go": "Card payment started",
  "phonepay-done": "Card payment finished",
  "phonepay-retry": "Card payment: try again?",
  "phonepay-retry-answer": "Card payment: try again?",
  catalog: "Catalog menu",
  "catalog-choice": "Catalog menu",
  "catalog-key": "Catalog menu",
  "catalog-text": "Catalog by text",
  "catalog-email": "Catalog by email",
  "catalog-part": "Catalog email address",
  "catalog-said": "Catalog email address",
  "catalog-type": "Catalog email typing help",
  "catalog-typed": "Catalog email typed",
  "catalog-got": "Catalog email so far",
  "catalog-got-choice": "Catalog email so far",
  "catalog-ending": "Catalog email ending",
  "catalog-ending-choice": "Catalog email ending",
  "catalog-final": "Catalog email read back",
  "catalog-final-choice": "Catalog email read back",
  "catalog-save": "Save the catalog email?",
  "catalog-save-choice": "Save the catalog email?",
  "catalog-send": "Catalog email sent",
  "catalog-done": "Catalog sent",
  "catalog-stt-check": "Catalog email checked",
  "catalog-stt-recorded": "Catalog email recorded",
  "tx-which": "Catalog text: which number",
  "tx-which-choice": "Catalog text: which number",
  "tx-enter": "Catalog text: number typed",
  "tx-heard": "Catalog text: number read back",
  "tx-heard-again": "Catalog text: number read back",
  "tx-confirm": "Catalog text: number confirmed",
  "cs-closed": "Customer service closed",
  "cs-closed-key": "Customer service closed",
  hours: "Hours of operation",
  "own-screen": "Own screen (set in Admin)",
  "own-screen-choice": "Own screen: key pressed",
  ring: "Ringing staff",
  operator: "Asked for a person",
  "operator-done": "Staff did not answer",
  "staff-leg": "Ringing a staff member",
  "staff-leg-accept": "Staff member answered",
  "staff-leg-status": "Staff ringing ended",
  "staff-queue-exit": "Left the waiting line",
  "forward-done": "Forwarded call ended",
  music: "Waiting music",
  "voicemail-offer": "Voicemail offered",
  voicemail: "Voicemail",
  "voicemail-done": "Left a voicemail",
  "vm-option": "Voicemail options",
  "vm-options": "Voicemail options",
  "vm-none": "No voicemail box",
  "vm-none-choice": "No voicemail box",
  "vm-recorded": "Voicemail recorded",
  "vm-greeting-key": "Voicemail greeting",
  "vma-pin": "Staff voicemail: PIN",
  "vma-pin-check": "Staff voicemail: PIN checked",
  "vma-box": "Staff voicemail: choose box",
  "vma-box-choice": "Staff voicemail: choose box",
  "vma-choice": "Staff voicemail menu",
  "vma-options": "Staff voicemail options",
  "vma-play": "Staff voicemail: message played",
  "vma-newpin": "Staff voicemail: new PIN",
  "vma-newpin-again": "Staff voicemail: new PIN again",
  "vma-newpin-save": "Staff voicemail: new PIN saved",
  "vma-out": "Staff voicemail: call out",
  "vma-out-dial": "Staff voicemail: dialing out",
  "vma-charge": "Staff voicemail: charge a card",
  "vma-charge-amount": "Staff voicemail: charge amount",
  "vma-charge-confirm": "Staff voicemail: confirm charge",
  "vma-charge-go": "Staff voicemail: charging",
  "vma-charge-done": "Staff voicemail: charge done",
  goodbye: "Goodbye",
  tz: "Time zone question",
  // Voicemail by phone (star 7 4, src/lib/ivr/vmail.ts)
  "vm-start": "Voicemail by phone: start",
  "vm-num": "Voicemail by phone: box number",
  "vm-num-heard": "Voicemail by phone: box number",
  "vm-pass": "Voicemail by phone: password",
  "vm-pass-heard": "Voicemail by phone: password",
  "vm-bye": "Voicemail by phone: goodbye",
  "vm-main": "Voicemail by phone: main menu",
  "vm-main-key": "Voicemail by phone: main menu",
  "vm-shared": "Voicemail by phone: shared boxes",
  "vm-shared-key": "Voicemail by phone: shared boxes",
  "vm-sbox": "Voicemail by phone: shared box",
  "vm-sbox-key": "Voicemail by phone: shared box",
  "vm-list": "Voicemail by phone: message list",
  "vm-msg": "Voicemail by phone: message played",
  "vm-piece": "Voicemail by phone: message played",
  "vm-pkey": "Voicemail by phone: while playing",
  "vm-pause": "Voicemail by phone: paused",
  "vm-pause-key": "Voicemail by phone: paused",
  "vm-after": "Voicemail by phone: after message",
  "vm-act": "Voicemail by phone: after message",
  "vm-erase": "Voicemail by phone: erase message",
  "vm-erase-key": "Voicemail by phone: erase message",
  "vm-fwd": "Voicemail by phone: forward message",
  "vm-fwd-key": "Voicemail by phone: forward message",
  "vm-fwd-list": "Voicemail by phone: forward to",
  "vm-fwd-pick": "Voicemail by phone: forward to",
  "vm-note": "Voicemail by phone: add a note",
  "vm-note-key": "Voicemail by phone: add a note",
  "vm-note-done": "Voicemail by phone: note recorded",
  "vm-fwd-do": "Voicemail by phone: forwarded",
  "vm-reply": "Voicemail by phone: reply",
  "vm-reply-key": "Voicemail by phone: reply",
  "vm-send": "Voicemail by phone: send",
  "vm-send-key": "Voicemail by phone: send",
  "vm-rec-done": "Voicemail by phone: message recorded",
  "vm-rec-review": "Voicemail by phone: review recording",
  "vm-rec-key": "Voicemail by phone: review recording",
  "vm-greet": "Voicemail by phone: greeting",
  "vm-greet-key": "Voicemail by phone: greeting",
  "vm-grec-done": "Voicemail by phone: greeting recorded",
  "vm-grev": "Voicemail by phone: review greeting",
  "vm-grev-key": "Voicemail by phone: review greeting",
  "vm-opts": "Voicemail by phone: options",
  "vm-opts-key": "Voicemail by phone: options",
  "vm-np": "Voicemail by phone: new password",
  "vm-np2": "Voicemail by phone: new password again",
  "vm-np-save": "Voicemail by phone: password saved",
  // Twilio callbacks (not shown as caller steps, labelled in case one is saved)
  "call-recording": "Call recording saved",
  "vm-recording": "Voicemail recording saved",
  "vm-transcription": "Voicemail written out",
  whisper: "Staff heard who is calling",
  "whisper-accept": "Staff accepted the call",
};

/** The main menu keys, short. */
const MAIN_KEYS: Record<string, string> = {
  "1": "Book a rental",
  "2": "Instructions",
  "3": "Customer service",
  "4": "Problem during a rental",
  "5": "Delivery and pickup",
  "6": "Learn about our rentals",
  "7": "Hours",
  "8": "Catalog",
  "9": "Voicemail",
  "0": "Speak to someone",
  "*": "Repeat",
};

/** A few spoken lines whose short name reads better than the one made from the catalog label. */
const SHORT_SLOT: Record<string, string> = {
  box154: "Item details",
  closed_day_intro: "Closed day offer",
  closed_day_get: "Closed day offer",
  fri_mutze_price: "Friday plus Mutze price",
};

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
export const wordCount = (s: string) => words(s).length;
const cap = (s: string, n = MAX_WORDS) => {
  const w = words(s);
  return w.length <= n ? w.join(" ") : `${w.slice(0, n).join(" ")}…`;
};
const upper = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Takes out box numbers, slot names, braces, quotes and brackets: plain words only. */
export function plainWords(s: string): string {
  return s
    .replace(/\bbox\s*\d+[a-z]?\b[:,]?/gi, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/["“”']/g, "")
    .replace(/\b[a-z]+(?:[_-][a-z0-9]+)+\b/g, "") // slot names like closed_day_get or balloon-key
    .replace(/\s+([:,.])/g, "$1")
    .replace(/^[\s:,.–-]+|[\s:,–-]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A step label made from its name when it has none above (never empty). */
export function stepLabel(step: string | null | undefined): string {
  if (!step) return "Step";
  if (SHORT_STEP[step]) return SHORT_STEP[step];
  const long = STEP_LABELS[step];
  if (long) return cap(plainWords(long));
  return cap(upper(step.replace(/-(choice|answer|key)$/, "").replace(/-/g, " ")));
}

/** The short name of a spoken line (slot), from its catalog label: "Box 154: jumping balloon chosen" → "Jumping balloon chosen". */
export function slotLabel(key: string, catalogLabel?: string): string {
  if (SHORT_SLOT[key]) return SHORT_SLOT[key];
  const base = plainWords(catalogLabel ?? "") || upper(key.replace(/[_#].*$/, "").replace(/[-_]/g, " "));
  return cap(upper(base), MAX_WORDS - 1);
}

/** "1205" or "12/05" → "Saturday, December 5" (the next such date on or after the call). */
export function spokenTypedDate(v: string, callDate: Date): string | null {
  const m = /^(\d{1,2})\D?(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const callIso = callDate.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  let year = Number(callIso.slice(0, 4));
  const iso = (y: number) => `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (iso(year) < callIso) year += 1;
  const d = new Date(`${iso(year)}T12:00:00Z`);
  if (d.getUTCDate() !== day) return null;
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

/**
 * Short names for the phone's own free-text lines that would otherwise be cut off (board, Admin column item 4, Nov 29,
 * 2026: the card payment not confirmed steps and the staff alert).
 */
const FREE_LINES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Card payment not confirmed: staff alerted/i, () => "Staff alerted to call back"],
  [/^Payment line and backup did not answer/i, () => "Payment line did not answer"],
  [/^Card payment try \d+, second look in Sola: (\w+)/i, (m) => `Second Sola check: ${m[1]}`],
  [/^Card payment try (\d+) of \d+ started/i, (m) => `Card payment try ${m[1]} started`],
  [/^Payment link (sent|could not be sent)/i, (m) => (m[1] === "sent" ? "Payment link sent" : "Payment link not sent")],
];
export function freeLine(label: string): string | null {
  for (const [re, f] of FREE_LINES) {
    const m = re.exec(label);
    if (m) return f(m);
  }
  return null;
}

export type JourneyLine = { id: number; at: Date; kind: string; text: string; details: string[] };

/** Voice lines ("Voice: box154: 8 recorded, live voice: "Rising Joy"") → "Item details played: Rising Joy". */
function voiceLine(label: string, catalog: Record<string, string>): string {
  const parts = label.replace(/^Voice:\s*/, "").split(" | ");
  const first = parts[0] ?? "";
  const key = first.split(":")[0].trim();
  const live = [...first.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim());
  const name = slotLabel(key, catalog[key.replace(/#\d+$/, "")]);
  const value = live.length === 1 && wordCount(live[0]) <= 4 && !/\d{3,}/.test(live[0]) ? live[0] : "";
  return value ? `${name} played: ${value}` : `${name} played`;
}

/**
 * The call log Journey lines: one short line per menu or step, with the key or value, and the full saved text in
 * `details` (shown to the Owner behind "Details"). The same step logged twice in a row is one line.
 */
export function journeyLines(events: JourneyEvent[], catalog: Record<string, string> = {}, names: Record<string, string> = {}): JourneyLine[] {
  // Q54 (Abraham, Dec 1, 2026): each menu shown at its current name (Admin > Phone System > Menu Names), by step ID
  const label = (st: string) => names[st] ?? stepLabel(st);
  const out: JourneyLine[] = [];
  for (const e of events) {
    const d = (e.detail ?? {}) as Record<string, unknown>;
    const raw = [e.label, Object.keys(d).length ? JSON.stringify(d) : ""].filter(Boolean).join(" · ");
    let text: string;
    if (e.kind === "step" && /^Voice:/.test(e.label)) text = voiceLine(e.label, catalog);
    else if (e.kind === "step") {
      const key = typeof d.key === "string" ? d.key : null;
      const said = typeof d.said === "string" ? d.said : null;
      const step = e.step ?? null;
      const menuKey = step === "menu-choice" ? (key ?? /^Main menu key (\S+)/.exec(e.label)?.[1] ?? null) : null;
      if (menuKey) text = `${names.menu ?? "Main menu"}: ${MAIN_KEYS[menuKey] ?? "not a menu choice"} (${menuKey})`;
      else if (step === "date-heard" && key && spokenTypedDate(key, new Date(e.at))) text = `Date entered: ${spokenTypedDate(key, new Date(e.at))}`;
      else if (step === "idle" || step === "no-key") text = "No key pressed";
      else if (step) text = (key || said ? label(step).replace(/: key pressed$/, "") : label(step)) + (key ? `: ${key}` : said ? `: ${cap(said, 5)}` : "");
      else if (/^[a-z0-9-]+$/.test(e.label)) text = label(e.label) + (key ? `: ${key}` : "");
      else text = freeLine(e.label) ?? (cap(upper(plainWords(e.label))) || "Step");
    } else text = cap(upper(plainWords(e.label)), MAX_WORDS + 3) || e.label; // items and dates keep their name
    const prev = out[out.length - 1];
    // one line per step: the same text (or the same menu reached again by a second record) is merged
    if (prev && prev.text === text) {
      prev.details.push(raw);
      continue;
    }
    out.push({ id: e.id, at: new Date(e.at), kind: e.kind, text, details: [raw] });
  }
  return out;
}

/** The call log help: what each short label means (plain English, Abraham's rule). */
export function stepHelp(): { label: string; meaning: string }[] {
  const seen = new Map<string, string>();
  for (const [step, label] of Object.entries(SHORT_STEP)) {
    if (seen.has(label)) continue;
    const long = STEP_LABELS[step];
    seen.set(label, long && long !== label ? long : `The caller reached this step of the call (${label.toLowerCase()}).`);
  }
  seen.set("… played", "A spoken line the caller heard, named in short (for example, Item details played: Rising Joy). The Owner can open Details to see which recordings played.");
  seen.set("No key pressed", "The caller did not press a key in time, so the line was repeated or the call moved on.");
  return [...seen.entries()].map(([label, meaning]) => ({ label, meaning }));
}
