import { SCREENS } from "@/lib/ivr/screens";
import type { PHONE_TIMERS } from "@/lib/ivr/timers";

/**
 * Building blocks (Abraham's new plan, Dec 2, 2026, section 3E): every kind of step that exists on the phone line
 * today, in plain words, with the settings it uses (their values come from Phone timing / All settings) and the
 * screens that use it. Admin only: this page explains; nothing here changes the phone line.
 */
type TimerKey = (typeof PHONE_TIMERS)[number]["key"];

export type Block = { name: string; what: string; timers: readonly TimerKey[]; other?: string; screens: (ids: string[]) => string[] };

const only = (...ids: string[]) => (all: string[]) => all.filter((x) => ids.includes(x));
const PAY = ["paylink", "pay-choice", "phonepay-go", "pay-approved", "pay-approved-text", "pay-confirm-how", "pay-unconfirmed", "phonepay-retry", "pay-consent"];

export const BLOCKS: readonly Block[] = [
  { name: "Play lines", what: "Plays one or more lines in order, each from its recording or read by the Google voice from its text.", timers: [], other: "The lines, their order and pauses are set on each screen.", screens: (all) => all.filter((x) => SCREENS[x].lines.length > 0) },
  { name: "Combined recording", what: "Plays one recording of a whole screen instead of its separate lines, only while it still matches them.", timers: [], other: "Chosen on each screen that has a combined slot.", screens: (all) => all.filter((x) => SCREENS[x].combos.length > 0) },
  { name: "Wait for one key", what: "Waits for one key after the last line and does what that key is set to do.", timers: ["timerMenuWait", "timerNoKey", "timerNoKeyEnd", "timerMenuPlays", "timerMenuMinSeconds"], screens: (all) => all.filter((x) => SCREENS[x].keys.length > 0) },
  { name: "Take keypad digits", what: "Takes numbers typed on the keypad: a date, house number, unit, zip code, phone number, quantity or password.", timers: ["timerDateDigits", "timerAddressDigits", "timerPhoneDigits", "timerTwoDigit", "timerBalloonDigit", "timerStaffDigits"], screens: only("date", "date-ask", "addr-house", "addr-unit", "addr-zip-enter", "phone-enter", "tx-enter", "remove-qty", "vma-charge", "balloon-key") },
  { name: "Take keypad typing (letters)", what: "The one shared typing method: press 9 to type, the approved multi-tap letters, pound finishes. Names and streets in title case, emails in lowercase with no spaces.", timers: ["timerSpelling", "timerEmailSpelling"], screens: only("typed", "addr-street-keys", "catalog-part", "catalog-type") },
  { name: "Take spoken words", what: "Asks for a name, a street or part of an email, and listens after the tone.", timers: ["timerSpeechWait", "timerSpokenSilence", "timerSpokenMax", "timerHeardKey", "timerCatalogSpeech", "timerCatalogRecordMax", "timerCatalogRecordSilence"], screens: only("ask", "addr-street", "catalog-part", "catalog-got") },
  { name: "Read back and confirm", what: "Says \"I heard\" or \"You typed\" with the answer, then \"If that is correct, press 1. To try again, press 2.\"", timers: ["timerNoKey"], screens: only("heard", "typed", "readback", "addr-readback", "addr-street-rb", "tx-heard-again", "phone-heard") },
  { name: "Look something up", what: "Checks an item and its stock on a date, whether a date is open, the nearest free date, an address by phone number or on the price map, a street list, a hall, an order, a customer or a saved email.", timers: [], screens: only("date", "nearest-date", "taken-size", "addr-lookup", "addr-phone", "addr-found", "addr-zip", "resume") },
  { name: "Cart actions", what: "Adds an item with its rental and pickup day, a second day or an add-on, removes an item or part of a quantity, empties the cart, and holds the cart (renewed with each key).", timers: ["timerCartHoldCheck", "timerSecondOffer", "timerSecondOfferAgain"], screens: only("booked", "added-second", "added-menu", "ocean", "remove", "remove-qty", "resume-added") },
  { name: "Read the cart and total", what: "Reads each rental day, its items and the subtotal before sales tax.", timers: [], screens: only("cart") },
  { name: "Checkout", what: "Name, address steps, delivery price, delivery instructions, order number, and the total with delivery and tax (box 56).", timers: ["timerCheckoutAnswer", "timerDirectionsMax", "timerDirectionsSilence"], screens: only("terms", "sms-consent", "phone", "directions", "directions-setup", "addr-outside") },
  { name: "Take payment", what: "The Sola card call with its hold line and music, a retry, an unclear result, a payment link by text or email, and the keypad payment for the Owner's test. Amounts, the PIN and the card logic stay locked in code.", timers: ["timerPhonePayOption", "timerPhonePayRetry", "timerCardNotConfirmedKey", "timerPaidWait", "timerPaidLine5"], screens: only(...PAY) },
  { name: "Send a text or picture text", what: "The catalog text, a payment link, the Terms link, a confirmation or the promotional text request. STOP and consent rules always apply.", timers: ["timerPromoSteps"], screens: only("tx-which", "tx-enter", "tx-heard-again", "promo-consent", "promo-which", "promo-enter", "promo-heard", "catalog") },
  { name: "Send an email", what: "The catalog email, a payment link email or the receipt email.", timers: [], screens: only("catalog-part", "catalog-type", "catalog-got", "catalog-ending", "catalog-final", "catalog-save", "receipt-email") },
  { name: "Ring a person or extension", what: "Rings the extension's ring list (one by one or all at once) with its hours and after-hours rules; staff press 1 to accept; voicemail when nobody answers.", timers: ["timerStaffAccept", "timerStaffAcceptAgain", "timerCallbackRing"], screens: only("cs-closed") },
  { name: "Voicemail", what: "Plays the box greeting and the tone, records the message, ends on silence, then offers send, listen or record again.", timers: ["timerVoicemailSilence", "timerVoicemailOptions", "timerVmNoKey", "timerVmPlaybackKey", "timerVmPauseKey", "timerVmNoteKey", "timerVmGreetingMax", "timerStaffMenus"], screens: only("vma-out", "vm-options", "vm-none", "vma-charge") },
  { name: "Conditions", what: "Decides when a line plays or where a key goes: office open or closed, a line's own hours, the Shabbos or Yom Tov lock, Chanukah or Chol Hamoed, Friday, first time on a screen, cart empty or not, a balloon in the cart, a maze that day, an offer switch, text consent, a blocked caller, the Owner or a test number, terms, speech-to-text, address steps, directory lookup.", timers: ["timerClosedKey", "timerCsClosedKey", "timerClosingPause"], screens: () => [] },
  { name: "Go to another screen", what: "Sends the caller to another screen.", timers: [], screens: (all) => all.filter((x) => SCREENS[x].keys.length > 0) },
  { name: "Go back or skip", what: "Star goes back one step (on the main menu and after a payment it repeats); pound skips where a skip is allowed or ends a typed entry. Both stay as built.", timers: [], screens: (all) => all.filter((x) => SCREENS[x].lines.includes("book_back")) },
  { name: "Hang up", what: "Ends the call, with or without a goodbye line.", timers: ["timerNoKeyEnd"], screens: only("menu", "vm-none") },
  { name: "Hours reading (key 7)", what: "Reads the Hours page lines word by word from recordings, or plays the Key 7 recording when one is on.", timers: [], screens: only("hours") },
];
