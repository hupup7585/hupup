import { CHOICE_NOTES } from "@/lib/choice-notes";
/**
 * Addendum 2 and 3 (Abraham, Dec 2, 2026, 10:49-10:50 PM ET): every choice of every selector shows in Admin with a
 * plain-English label and a one-line note of what it does, with the one on now and the default marked. Every choice
 * setting in the registry must have an entry here for each of its choices (tests/addendum2-every-choice-shown.test.ts).
 * The words are Admin labels only (never customer or phone words); the saved values never change.
 */
export type ChoiceInfo = { label: string; note: string };

const END = {
  hangup: { label: "End the Call", note: "The call ends." },
  operator: { label: "Ring Staff", note: "Rings key 0's ring list." },
  voicemail: { label: "Voicemail", note: "Goes to the voicemail box chosen in the setting for that." },
  menu: { label: "Main Menu", note: "Goes back to the main menu." },
};

/* Phone Line shared choices (moved from choice-labels.ts). */
const PHONE_END: Record<string, ChoiceInfo> = {
  hangup: { label: "Say Goodbye and Hang Up", note: "The goodbye line plays and the call ends." },
  operator: { label: "Ring the Operator", note: "The caller is put through to the operator's ring list." },
  voicemail: { label: "Go to Voicemail", note: "The caller can leave a message in the voicemail box chosen below." },
  menu: { label: "Back to the Main Menu", note: "The main menu plays again." },
};
const BOX: Record<string, ChoiceInfo> = {
  main: { label: "The General Voicemail", note: "The main voicemail box." },
  "2": { label: "Line 2 (Instructions)", note: "The voicemail box of the instructions line." },
  "4": { label: "Line 4 (Customer Service)", note: "The voicemail box of customer service." },
  "5": { label: "Line 5 (Issues During Your Rental)", note: "The voicemail box of the rental issues line." },
  "6": { label: "Line 6 (Delivery and Pickup)", note: "The voicemail box of the delivery and pickup line." },
  "8": { label: "Line 8 (Schools and Organizations)", note: "The voicemail box of the schools, corporate events and organizations line." },
  "9": { label: "Box 9 (Feedback)", note: "The feedback and comments box." },
};
const STAR: Record<string, ChoiceInfo> = {
  default: { label: "As Set by the Older Switch", note: "Follows the existing star switch for the house number and unit screens (today)." },
  pound: { label: "Star Goes Back, Pound Finishes", note: "Star goes back one step; the number is finished with pound." },
  star: { label: "Star Finishes the Number", note: "Star works like pound and finishes the number." },
  star_clears: { label: "Star Clears and Starts Again", note: "Star erases what was typed so the caller can type again." },
};

export const CHOICE_INFO: Record<string, Record<string, ChoiceInfo>> = {
  // Main proof CR-B47 / D-1 (Dec 3, 2026): who may put a quote's items on hold
  quoteHoldMode: {
    never: { label: "Never", note: "A quote never holds stock (today)." },
    staff_explicit: { label: "Staff, One Quote at a Time", note: "Website-First: staff press Hold on one quote, with an end time." },
    owner_only: { label: "Owner Only", note: "Complete Rental: only the Owner can put a quote's items on hold." },
  },
  // new plan A455 (Dec 3, 2026): picture size on the pull sheet
  pullSheetImageSize: {
    none: { label: "No Pictures", note: "The pull sheet shows names and counts only (today)." },
    small: { label: "Small Pictures", note: "A small picture next to each line." },
    large: { label: "Large Pictures", note: "A bigger picture next to each line, easier to see in the warehouse." },
  },
  // new plan A421 (Dec 3, 2026): where a quote's open days are counted from
  quoteExpiryFrom: {
    first: { label: "The First Send", note: "The days count from the first time the quote was sent." },
    latest: { label: "The Latest Send", note: "The days count again from each new send." },
  },
  // Payments decided items Y1-Y49 and Website-First offline payments (Payments session, Dec 3, 2026)
  paymentReminderBeforeDeposit: {
    balance: { label: "The Whole Balance", note: "As today: the reminder names the whole balance due." },
    deposit: { label: "The Deposit Still Missing", note: "The reminder names the deposit the payment link asks for." },
  },
  payTipMode: {
    percent: { label: "Percents", note: "Each choice is a percent of the amount chosen below (for example 10, 15, 20)." },
    dollars: { label: "Dollar Amounts", note: "Each choice is a fixed dollar amount (for example 10, 20, 30)." },
  },
  payTipBase: {
    rentals: { label: "The Rentals", note: "A percent tip is worked out on the rentals amount." },
    total: { label: "The Order Total", note: "A percent tip is worked out on the whole order total." },
  },
  payTipGoesTo: {
    deliveryStaff: { label: "The Delivery Staff", note: "The tips report gives each tip to the order's delivery driver." },
    bothStaff: { label: "Delivery and Pickup Staff", note: "Split evenly between the delivery and pickup drivers (a leftover cent to the first)." },
    business: { label: "The Business", note: "The business keeps the tip; the report shows no staff." },
  },
  cardHoldRelease: {
    pickup: { label: "After Pickup", note: "The hold is released once the order is picked up (the daily check)." },
    days: { label: "Days After the Event", note: "Released the set number of days after the event." },
    ownerClick: { label: "Only When the Owner Clicks", note: "Never released by itself; the Owner clicks Release Hold." },
  },
  securityDepositMethod: {
    fixed: { label: "A Set Dollar Amount", note: "The Security Deposit Amount, in dollars, on every order." },
    percentOrder: { label: "Percent of the Order", note: "A percent of the order total." },
    percentItemValue: { label: "Percent of the Items' Value", note: "A percent of the items' replacement value (or price)." },
  },
  depositSplitRule: {
    firstDay: { label: "On the First Day", note: "A leftover cent goes on the first day (Books' recommendation)." },
    largestRemainder: { label: "On the Closest Day", note: "A leftover cent goes on the day closest to the next cent." },
  },
  deliveryPriceBase: {
    flat: { label: "Flat by Item Kind", note: "One delivery charge by the kind of item (today)." },
    map: { label: "Map Zone Price", note: "The zone price from the delivery map." },
  },
  deliveryChargeDays: {
    perOrder: { label: "Once per Booking", note: "One delivery charge for the whole booking (today)." },
    perDay: { label: "Every Day", note: "A delivery charge on each day of the booking." },
  },
  zoneLinePrice: {
    lower: { label: "Lower Price", note: "A house on the line between two zones pays the lower price (today)." },
    higher: { label: "Higher Price", note: "A house on the line between two zones pays the higher price." },
  },
  fourthSundayReward: {
    free: { label: "Free Rental", note: "The 4th Sunday's rental is free (today)." },
    percent: { label: "Percent Off", note: "The 4th Sunday gets the percent off set in Offers." },
  },
  dollarDiscountDays: {
    perDay: { label: "Every Day", note: "A dollar customer discount comes off each day of the booking (today)." },
    perBooking: { label: "Once per Booking", note: "A dollar customer discount comes off once, on the first day." },
  },
  laserPackCount: {
    perGroup: { label: "Each Kind on Its Own", note: "Gun sets and full sets are each counted on their own (today)." },
    wholeOrder: { label: "All Together", note: "All laser packs on the order are counted together." },
  },
  oceanSecondDay: {
    halfOff: { label: "Half Off", note: "Ocean balls on the second day are half off (today)." },
    fullPrice: { label: "Full Price", note: "Ocean balls on the second day are full price." },
    oneDay: { label: "One Day Only", note: "Ocean balls are charged for one day only." },
  },
  twoDayAddons: {
    fullDays: { label: "Two Full Days", note: "Every item is charged for two days (today)." },
    addonsHalf: { label: "Add-Ons at One and a Half", note: "Add-ons are charged one and a half days." },
  },
  payRefusedShabbesOrder: {
    payAfter: { label: "Pay After Shabbos", note: "The order waits and can be paid after Shabbos (today)." },
    cancel: { label: "Cancel", note: "The order is cancelled and the items are freed." },
  },
  payLinkBillingBox: {
    unchecked: { label: "Shown, Not Ticked", note: "The billing address box shows, not ticked (today)." },
    prechecked: { label: "Shown, Ticked", note: "The box shows already ticked; the customer can untick it." },
    hidden: { label: "Hidden", note: "No box; Sola asks for the billing address." },
  },
  docAccentColor: {
    today: { label: "Navy (Today)", note: "The navy title and lines of today." },
    teal: { label: "Teal", note: "The title and the two dividing lines in teal." },
    purple: { label: "Purple", note: "The title and the two dividing lines in purple." },
    green: { label: "Green", note: "The title and the two dividing lines in green." },
    red: { label: "Red", note: "The title and the two dividing lines in red." },
  },
  docFontSize: {
    normal: { label: "Normal (Today)", note: "The print size of today." },
    large: { label: "Large", note: "The small print is a step bigger, easier to read." },
  },
  docLanguage: {
    english: { label: "English (Today)", note: "The headings in English, as today." },
    spanish: { label: "Spanish (Draft)", note: "Draft Spanish headings, shown in Admin only until Abraham approves them." },
    french: { label: "French (Draft)", note: "Draft French headings, shown in Admin only until Abraham approves them." },
  },
  invoiceAfterChangeStyle: {
    today: { label: "One Invoice", note: "One invoice with the paid lines, then the total due (today)." },
    creditNote: { label: "Credit Note Line", note: "Adds a credit note line, once its draft words are approved." },
  },
  offlineReferenceRequired: {
    never: { label: "Never", note: "No reference number is asked for (today)." },
    checkAndBank: { label: "Check and Bank Transfer", note: "A check or bank transfer needs its reference number." },
    allOffline: { label: "Every Offline Payment", note: "Cash, check, Zelle, bank transfer and other all need a reference." },
  },
  emailAutoReplyWho: {
    real: { label: "Real Senders", note: "Anyone whose email is really from them (today)." },
    signed: { label: "Signed Senders Only", note: "Only senders whose email server signs their emails." },
    customers: { label: "Customers Only", note: "Only email addresses of our customers." },
    list: { label: "My List Only", note: "Only the addresses and domains on your list." },
    off: { label: "Nobody", note: "No automatic replies are sent." },
  },
  schedulerCron: {
    "*/5 * * * *": { label: "Every 5 Minutes", note: "Held texts, hang-up checks and the Sola watch run on time (today)." },
    "0 */3 * * *": { label: "Every 3 Hours", note: "Fewer calls; the 5-minute jobs then wait up to 3 hours." },
  },
  payLinkReopenRule: {
    q21: { label: "Right After the Closed Days", note: "The link opens again when Shabbos or Yom Tov ends, for the reopen window (today)." },
    next_working_day: { label: "Next Business Morning", note: "The link opens when business hours start on the first open day (locked until the phone line for it is approved)." },
  },
  phoneScreensEditorScope: {
    new: { label: "New Controls Only", note: "The switch covers only the new controls; older Phone screens changes play either way (today)." },
    all: { label: "Every Change", note: "The switch covers every Phone screens change; off means the phone exactly as built." },
    split: { label: "Two Switches", note: "Older changes and new controls each follow their own switch." },
  },
  key7HoursSource: {
    recording: { label: "Customer Service Hours Recording", note: "Plays the approved customer service hours recording (today)." },
    cs_read: { label: "Read Customer Service Hours", note: "Reads the customer service hours from the Hours page." },
    office: { label: "Read Office Hours", note: "Reads the office hours from the Hours page." },
    both: { label: "Both, Customer Service First", note: "Customer service hours, then office hours." },
    today_next: { label: "Today and Next Open Day", note: "Today's hours and the next open day, from the Hours page (lines waiting for Abraham's words; until approved: the recording)." },
    today_next_full: { label: "Today, Next Open Day, Then All Hours", note: "Today's hours and the next open day, then the weekly hours as Read Customer Service Hours or Read Office Hours says them." },
  },
  phoneSpeakKeys: {
    off: { label: "Off", note: "Keys only, as Abraham decided (today)." },
    main_menu: { label: "Main Menu Only", note: "On the main menu the caller may also say the key (about $0.02 for each 15 seconds of listening)." },
    every_menu: { label: "Every Menu", note: "On every one-key menu the caller may also say the key (about $0.02 for each 15 seconds of listening)." },
  },
  phoneRepeatKey: {
    off: { label: "Off", note: "No repeat key (today)." },
    "#": { label: "Pound", note: "Pound plays the screen again, on screens that do not use pound." },
    "0": { label: "Key 0", note: "Key 0 plays the screen again, on screens that do not use 0." },
    "7": { label: "Key 7", note: "Key 7 plays the screen again, on screens that do not use 7." },
    "8": { label: "Key 8", note: "Key 8 plays the screen again, on screens that do not use 8." },
    "9": { label: "Key 9", note: "Key 9 plays the screen again, on screens that do not use 9." },
  },
  phoneRepeatHint: {
    off: { label: "Off", note: "No hint line (today)." },
    menu: { label: "After the Main Menu", note: "The main menu says the repeat key hint (draft words, waiting for Abraham)." },
  },
  phoneReschedule: {
    off: { label: "Off", note: "Orders are moved by staff only (today)." },
    request: { label: "Request to Staff", note: "Needs Abraham's approval. The caller picks a free date; nothing on the order changes; staff confirm with the caller." },
    move: { label: "Move Now", note: "Needs Abraham's approval. The order moves to the free date at once; prices stay as booked; staff are told." },
  },
  phoneRescheduleAlert: {
    email: { label: "Email", note: "An email to the Owner (free)." },
    text: { label: "Text", note: "A text to the Owner (about $0.0083 a text)." },
    both: { label: "Text and Email", note: "Both a text and an email to the Owner." },
  },
  phoneAddToOrder: {
    off: { label: "Off", note: "Items are added by staff only (today)." },
    customer_service: { label: "Key 7, Then Customer Service", note: "Needs Abraham's approval. The order is noted on the call, staff are told, and customer service is rung to add the item." },
  },
  phoneAddToOrderAlert: {
    email: { label: "Email", note: "An email to the Owner (free)." },
    text: { label: "Text", note: "A text to the Owner (about $0.0083 a text)." },
    both: { label: "Text and Email", note: "Both a text and an email to the Owner." },
  },
  phonePayBalance: {
    off: { label: "Off", note: "The order status only reads the amount owed (today)." },
    order_status: { label: "Key 4 in the Order Status", note: "An order still waiting for payment can be paid now with the usual card steps (Sola's fee per payment; key 0 there gets the payment link)." },
  },
  phoneTestCallMode: {
    off: { label: "Off", note: "Every call as today." },
    on: { label: "On for Test Numbers", note: "Calls from the test numbers never place an order or charge, and send no alerts or texts." },
  },
  phoneTestCallRing: {
    ring: { label: "Ring Staff", note: "A test call rings staff as usual." },
    skip: { label: "Skip Ringing", note: "A test call hears which line would ring, then the main menu." },
  },
  phoneTestCallAnnounce: {
    off: { label: "Off", note: "No line at the start." },
    start: { label: "At the Start", note: "A test call hears that it is a test call." },
  },
  phoneCallSummary: {
    off: { label: "Off", note: "No call summary (today)." },
    text: { label: "Text", note: "A text to staff after each chosen call (about $0.0083 a text plus carrier fees)." },
    email: { label: "Email", note: "An email to staff after each chosen call (free)." },
    both: { label: "Text and Email", note: "Both a text and an email." },
  },
  phoneCallSummaryWhen: {
    all: { label: "Every Call", note: "A summary after every call." },
    booked: { label: "Booked Calls", note: "Only calls that ended with a booking." },
    not_booked: { label: "Calls with No Booking", note: "Only calls that did not book." },
    missed: { label: "Missed Calls", note: "Hung up before a choice or while ringing, or reached voicemail without a message." },
  },
  phoneCallSummaryTo: {
    owner: { label: "The Owner", note: "The Owner's phone and email (as the other staff alerts)." },
    list: { label: "Staff List", note: "The staff numbers and emails listed below." },
  },
  phoneHolidayGreeting: {
    off: { label: "Off", note: "The greeting as today." },
    after_greeting: { label: "After the Greeting", note: "On Chanukah, Chol Hamoed, Purim, Lag BaOmer, Erev Yom Tov and Erev Shabbos, a short wish after the greeting (lines waiting for Abraham's words)." },
  },
  phoneVipAction: {
    off: { label: "Off", note: "VIP callers hear the main menu like everyone (today)." },
    ring: { label: "Straight to Staff", note: "A listed number rings the chosen staff line at once, with no greeting." },
    greeting_ring: { label: "Greeting, Then Staff", note: "A listed number hears the greeting, then rings the chosen staff line." },
  },
  phoneVipLine: {
    "0": { label: "Operator (Key 0)", note: "Rings the operator line." },
    "2": { label: "Office (Key 2)", note: "Rings the office line." },
    "4": { label: "Customer Service (Key 4)", note: "Rings customer service." },
    "5": { label: "Problems (Key 5)", note: "Rings the problems line." },
    "6": { label: "Delivery (Key 6)", note: "Rings the delivery line." },
    "8": { label: "Schools (Key 8)", note: "Rings the schools and organizations line." },
  },
  phoneVipWhenClosed: {
    menu: { label: "Main Menu as Usual", note: "When that line is closed, a VIP caller hears the main menu like everyone." },
    ring: { label: "Ring Anyway", note: "The ring step's own closed rules apply (for example its voicemail)." },
  },
  phoneZipCheck: {
    off: { label: "Off", note: "No ZIP code check (today)." },
    key7: { label: "After the Key 7 Hours", note: "After the hours, key 1 checks a ZIP code (lines waiting for Abraham's words)." },
  },
  phoneZipCheckFee: {
    say: { label: "Say the Charge", note: "Says whether we deliver and the delivery charge from Delivery settings." },
    none: { label: "Only Yes or No", note: "Says only whether we deliver there." },
  },
  phoneHoursTodayLine: {
    cs: { label: "Customer Service", note: "The customer service hours (the hours customer service phones ring)." },
    office: { label: "Office", note: "The office hours." },
  },
  phoneHoursNextWhen: {
    always: { label: "Always", note: "The next open day is said every time." },
    when_closed: { label: "Only When Closed", note: "Only when the line is closed for the rest of today." },
  },
  combinedUploadApproval: {
    each: { label: "One Y per File", note: "Abraham approves each combined recording upload on its own (today)." },
    batch: { label: "One Y per Batch", note: "One approval covers a listed batch (file name and screen shown)." },
  },
  attractionMenuWordsMode: {
    as_today: { label: "As Today", note: "An added attraction is offered once the menu's approved words name it." },
    none: { label: "Never Offer Added Ones", note: "Keys 2 and 6 offer only the built attractions." },
    draft_voice: { label: "Suggested Words in Computer Voice", note: "Reads unapproved suggested words until recorded (needs Abraham's OK)." },
    approved_only: { label: "Only Once Recorded", note: "Offered only after the words are approved and recorded." },
  },
  takenOldSlots: {
    as_today: { label: "As Today", note: "The older nearest-day lines play." },
    retire: { label: "Retire the Older Lines", note: "Never played; the newer lines play (locked until each has a newer line)." },
    fallback: { label: "Newer Line When Recorded", note: "The newer line plays when it has a recording, else the older one." },
  },
  screenSafetyMode: {
    block: { label: "Refuse Every Problem", note: "Make Live refuses every stuck-caller problem and broken key (today)." },
    block_critical: { label: "Refuse Only Serious Problems", note: "Refuses loops, no way out and keys to a missing screen; warns for the rest." },
    warn: { label: "Warn Only", note: "Warns, and lets you make it live anyway (broken keys are still refused)." },
  },
  missingClipMode: {
    computer_word: { label: "Computer Voice for the Missing Word", note: "Recorded words play; only the missing word is said by the computer voice (today)." },
    skip_word: { label: "Skip the Missing Word", note: "The missing word is left out; the recorded words play." },
    whole_line: { label: "Whole Line in Computer Voice", note: "The whole line is said the usual way while any word is missing." },
  },
  voiceSwitchMode: {
    puck_until_all: { label: "Puck Until All Recorded", note: "As today: Puck for anything not yet recorded." },
    achird_fixed_puck_live: { label: "Recordings, Puck for Changing Parts", note: "Recordings for fixed lines; Puck says names, prices, dates." },
    achird_everywhere: { label: "Achird: Not Used (Abraham, Dec 3)", note: "The hotline voice is Puck forever; this answer is refused." },
  },
  payYomTovIntoShabbosNotice: {
    yomtov: { label: "Yom Tov Notice", note: "The Yom Tov closed notice (today)." },
    shabbos: { label: "Shabbos Notice with Times", note: "Abraham's Shabbos notice with its start and end times." },
  },
  pciReminderMonth: {
    "": { label: "No Reminder", note: "No yearly card security reminder is sent." },
    "1": { label: "January", note: "The yearly reminder comes in January." },
    "2": { label: "February", note: "The yearly reminder comes in February." },
    "3": { label: "March", note: "The yearly reminder comes in March." },
    "4": { label: "April", note: "The yearly reminder comes in April." },
    "5": { label: "May", note: "The yearly reminder comes in May." },
    "6": { label: "June", note: "The yearly reminder comes in June." },
    "7": { label: "July", note: "The yearly reminder comes in July." },
    "8": { label: "August", note: "The yearly reminder comes in August." },
    "9": { label: "September", note: "The yearly reminder comes in September." },
    "10": { label: "October", note: "The yearly reminder comes in October." },
    "11": { label: "November", note: "The yearly reminder comes in November." },
    "12": { label: "December", note: "The yearly reminder comes in December." },
  },
  // Payments (session report, Dec 3, 2026, 03:58 UTC): today's choice listed first in each
  paymentReceivedTextOnShabbos: {
    send: { label: "Send at Once", note: "The paid text goes out at once, as today." },
    afterShabbos: { label: "After Shabbos", note: "Held and sent when the hotline opens again." },
    nextMorning: { label: "Next Morning", note: "Held until 9:00 AM the next morning that is not Shabbos or Yom Tov." },
    none: { label: "No Text", note: "No text; the email and the paid page only." },
  },
  switchStyle: {
    pill: { label: "Two-Button Pill", note: "On | Off side by side (today)." },
    toggle: { label: "Sliding Switch", note: "A sliding switch with On or Off written beside it." },
  },
  infoTextMode: {
    each: { label: "Each Email", note: "A text right away for every info@ email (today)." },
    digest: { label: "Digest Every 3 Hours", note: "One text every 3 hours listing the new emails (who from and the subject)." },
    daily: { label: "Once a Day", note: "One text a day listing the new emails since the last one." },
  },
  guardConfirmMode: {
    both: { label: "Code and Typed Words", note: "A code sent to your phone and the typed words (today)." },
    code: { label: "Code Only", note: "Only the code sent to your phone; no typed words. Money switches still ask for both." },
    typed: { label: "Typed Words Only", note: "Only the typed words; no code. Money switches still ask for both." },
  },
  posPickerStyle: {
    full: { label: "Full", note: "Photo, \"Category - Item\", price and how many are owned (today)." },
    nameOnly: { label: "Name Only", note: "The item's own name without its category; photo and price stay." },
    list: { label: "Short List", note: "One line per item: its name, how many are available and the buttons; no photo." },
  },
  editOrderAddedCollect: {
    link: { label: "New Payment Link", note: "The customer gets a new payment link for the added amount only (today). Owner only." },
    chargeNow: { label: "Charge Card Now", note: "No link; staff press Charge Card Now and type the card on Sola's secure page." },
    savedCard: { label: "Saved Card", note: "Charges the card saved on the booking when allowed, otherwise sends the link." },
    balanceDue: { label: "Balance Due", note: "Nothing is sent; the balance shows on the order to collect later." },
  },
  phonePaySameAmountRoute: {
    today: { label: "As Today", note: "With songs set, every try uses the music path." },
    musicOnce: { label: "Music Once per Amount", note: "A later try of the same amount on a call goes the direct way." },
    directOpen: { label: "Direct While Another Pays", note: "Goes the direct way while another caller pays the same amount." },
  },
  cardApprovedShowPaidWho: {
    everyone: { label: "Everyone", note: "Every staff member who sees the payment line (today)." },
    owner: { label: "Owner Only", note: "Others keep seeing Card Approved, waiting for Sola." },
  },
  declinedLineStyle: {
    today: { label: "As Today", note: "Shows \"Not paid, card declined\"." },
    zero: { label: "Paid $0", note: "Shows \"Paid $0 · card declined\"." },
  },
  oldSolaSalesMode: {
    list: { label: "List Only", note: "Listed for the Owner or Hark to record by hand (today). Owner only." },
    auto: { label: "Record by Itself", note: "The hourly check records them on their order, like newer sales." },
    button: { label: "Record Button", note: "Listed, each with an Owner button to record it on its order." },
  },
  liveRefundsWho: {
    permitted: { label: "Owner and Can Refund Staff", note: "The Owner and staff allowed to refund (today). Owner only setting." },
    owner: { label: "Owner Only", note: "Staff see the reason and nothing is refunded." },
  },
  payWindowEndRule: {
    end: { label: "End Time Wins", note: "No extra minutes past the end time (today)." },
    startOnce: { label: "Start-Paying Minutes May Run Past", note: "Once per link." },
    addPast: { label: "Add-Minutes Button May Run Past", note: "The start-paying and declined-card minutes may not." },
  },
  payLinkCutoffMode: {
    atCutoff: { label: "At the Cut-off", note: "The link works until the cut-off, then shows the closed notice (today)." },
    phoneMinutes: { label: "Same as the Phone", note: "Closes as many minutes before the cut-off as the phone card stop." },
    ownMinutes: { label: "Own Minutes", note: "Closes the minutes set below before the cut-off." },
  },
  afterLastTry: {
    end: { label: "End the Call", note: "The usual closing line; items go back to the cart (today)." },
    paylink: { label: "Payment Link Menu", note: "Goes to the text or email link menu; never when the last try was not confirmed." },
  },
  cardRetryNoKey: {
    end: { label: "End the Call", note: "The call ends (today)." },
    paylink: { label: "Payment Link Menu", note: "Goes to the text or email link menu." },
    operator: { label: "Ring the Operator", note: "Rings key 0's ring list." },
  },
  // Main proof 3 (Dec 3, 2026)
  minOrderMeasure: {
    rentals: { label: "The Rentals", note: "The item prices are measured (today)." },
    total: { label: "The Whole Total", note: "With delivery and sales tax." },
  },
  deliveryRuleOrder: {
    written: { label: "As Written", note: "The first rule that fits wins (today)." },
    "zip-distance-state-mile": { label: "ZIP, Distance, State, Mile Rate", note: "The checklist's order." },
  },
  taxBasis: {
    destination: { label: "Event Address", note: "The zone or county rate of the event (today)." },
    origin: { label: "Business Address", note: "The main sales tax rate on every booking." },
  },
  priceTaxDisplay: {
    added: { label: "Tax Added", note: "Prices before tax, the tax on its own line (today)." },
    included: { label: "Tax Included", note: "Staff price checks show the price with the tax in it." },
  },
  taxRounding: {
    perDay: { label: "Each Day Rounded", note: "Tax is rounded for each day (today)." },
    perBooking: { label: "Rounded Once per Booking", note: "Rounded once; the last day takes the cent." },
  },
  phoneDiscountSay: {
    always: { label: "Always", note: "The phone says the discount, as today." },
    percentOnly: { label: "Percent Discounts Only", note: "A dollar discount is still taken off but not said." },
    adminOnly: { label: "Never on the Phone", note: "The caller hears the new total only." },
  },
  offerWordsOnNumberChange: {
    fixed: { label: "Words Stay", note: "The words stay as written (today)." },
    fromNumber: { label: "Draft Words From the Number", note: "New draft words are made from the number, Admin only." },
    warn: { label: "Save and Warn", note: "Saves, with a warning that the words still say the old number." },
    refuse: { label: "Refuse", note: "Nothing saves while the words still say the old number." },
  },
  laserPackMultiDay: {
    kept: { label: "Every Day Keeps It", note: "Each day keeps the pack price (today)." },
    lost: { label: "No Pack Price", note: "A booking of several days has no pack price." },
    perDay: { label: "Saving per Day", note: "The saving counts per day; a half day counts as a day." },
    oneDayValue: { label: "Saving Once", note: "Extra days pay the full pack price." },
  },
  phoneSaysWhichDiscount: {
    nothing: { label: "Says Nothing", note: "The phone does not name the discount (today)." },
    applied: { label: "Names the Discount Used", note: "Draft line; plays only after Abraham approves it." },
    appliedAndLeftOut: { label: "Used and Left Out", note: "Draft line; also says when another discount could not be added." },
  },
  laserPackOldSwitch: {
    today: { label: "As Today", note: "The switch turns it on or off; the numbers decide the pack and price." },
    ruleOnly: { label: "Numbers Always Apply", note: "The numbers apply whatever the switch says." },
    oldFixed: { label: "Old Fixed", note: "Every 3rd pack at half price, ignoring the numbers." },
  },
  paddleBoatPriceMode: {
    today: { label: "As Today", note: "The All Settings price, or the catalog price when empty." },
    fixed60: { label: "Fixed $60", note: "Always $60, whatever the catalog says." },
  },
  discountEndRule: {
    drop: { label: "Comes Off", note: "An ended discount comes off unpaid orders (today)." },
    byBookingDate: { label: "By Booking Date", note: "Stays when the order was made by the end date." },
    keepUntilPaid: { label: "Kept Until Paid", note: "Stays on the order until it is paid." },
  },
  mutzeOverHundredScope: {
    rentals: { label: "Rentals Only", note: "Only rentals count toward the amount (today)." },
    everyItem: { label: "Every Item", note: "Ocean balls and extras count too." },
  },
  holidayDeliveryPromo: {
    allowed: { label: "Runs Those Weeks", note: "The delivery promo runs in holiday weeks (today)." },
    followNoPromos: { label: "Follows the No Promos Switch", note: "Runs only when the no promos switch allows it." },
    blocked: { label: "Never Those Weeks", note: "The delivery promo never runs in holiday weeks." },
  },
  deliveryOtherPrice: {
    bounce: { label: "Bounce House Price", note: "Other items are delivered at the bounce house price (today)." },
    own: { label: "Own Price", note: "Uses the two price boxes below." },
    none: { label: "No Delivery Charge", note: "Like ocean balls, no delivery charge." },
  },
  deliveryLaserPackExtra: {
    each: { label: "Each Set Counts", note: "Each laser set counts for delivery (today)." },
    laserAsOne: { label: "All Laser Counts as One", note: "All laser sets count as one delivery item." },
  },
  setupCountRule: {
    all: { label: "Every Item", note: "Every item counts for the setup price (today)." },
    rentalsOnly: { label: "Rentals Only", note: "Only rentals count." },
    perItemTick: { label: "Ticked Items Only", note: "Only ticked items count (the ticking screen is not built yet)." },
  },
  setupDaysRule: {
    firstUnpaidDay: { label: "First Unpaid Day", note: "Setup is charged on the first unpaid day (today)." },
    perDay: { label: "Every Unpaid Day", note: "Setup is charged on each unpaid day." },
    perOrder: { label: "Once per Order", note: "Once, counting every day's items." },
  },
  addedFeesAutomatic: {
    waiting: { label: "Waiting", note: "Never charged by themselves (today). Owner only." },
    off: { label: "Off for Good", note: "Staff add them by hand." },
  },
  secondDayLineDate: {
    today: { label: "As Today", note: "Thursday to Sunday shows the Sunday; never a Shabbos or Yom Tov date." },
    fridayDate: { label: "Friday Date", note: "Shows the Friday date." },
    mutzeShabbosSaturday: { label: "Saturday Date", note: "Shows the Saturday (Mutze Shabbos) date." },
    labelOnly: { label: "No Date", note: "Shows the label without a date." },
  },
  friMutzeFactorWords: {
    fixed: { label: "Words Stay", note: "The words stay as written (today)." },
    fromFactor: { label: "Draft Words with the Real Days", note: "Draft words with the real number of days." },
    noDayCount: { label: "No Day Count", note: "The words leave out the number of days." },
    "refuseNon1.5": { label: "Refuse Other Numbers", note: "Only one and a half saves." },
  },
  mutzeDeliveryLabel: {
    today: { label: "As Today", note: "Shows \"Mutze Shabbos, delivery from\" the time." },
    draftB: { label: "Draft Words", note: "The words in the box below (draft until approved)." },
    spokenPattern: { label: "Like the Phone", note: "Shows \"Mutze Shabbos, starting at\" the time." },
  },
  // Website (session report, Dec 3, 2026, 04:28 UTC; the same words as its CHOICE_NOTES)
  seasonalJoinConfirmScope: {
    "asBuilt": { label: "As Built", note: "Website sign-ups always get the confirmation; JOIN and START replies and the phone line as built (today)." },
    "all": { label: "Everywhere", note: "The confirmation switch covers website, JOIN and START replies and the phone line alike." },
  },
  startReplyMode: {
    "console": { label: "Twilio Console Reply", note: "The reply set in Twilio stays as it is (today)." },
    "approved": { label: "Approved Confirmation", note: "Uses Abraham's approved sign-up confirmation as the reply." },
    "short": { label: "Shorter Draft", note: "Uses the shorter draft reply (waits for approval before it is used)." },
    "app": { label: "Our App Replies", note: "Twilio's own reply is turned off and our app sends the reply." },
  },
  unprovenSignupMode: {
    "leave": { label: "Leave", note: "Unproven website sign-ups stay as they are (today)." },
    "ask": { label: "Ask Once", note: "The Owner can send one keep-offers text; YES keeps them." },
    "exclude": { label: "Exclude", note: "Unproven sign-ups get no promotions." },
  },
  firstTextEndingMode: {
    "today": { label: "As Today", note: "Short ending for brand-new numbers, long footer after consent." },
    "long": { label: "Long Always", note: "The long footer on every first text." },
    "short": { label: "Short Always", note: "The short ending on every first text." },
  },
  siteAreaCardStyle: {
    "today": { label: "As Today (Style C)", note: "Service Area cards in today's hero style." },
    "A": { label: "Style A", note: "Service Area cards in the lighter style A." },
    "B": { label: "Style B", note: "Service Area cards in the bordered style B." },
  },
  signupCodeMode: {
    "today": { label: "As Today", note: "Live site: open sign-up with no code until the code box words are approved; the preview checks with a code." },
    "draft": { label: "Code with Draft Words", note: "Live site checks the phone with a 6-digit code, using the draft words." },
    "own": { label: "Code with Your Words", note: "Live site checks with a code, using your own words for the box." },
    "off": { label: "Homepage Box Off", note: "The homepage sign-up box is hidden on the live site until the words are approved." },
  },
  siteLogoSource: {
    "url": { label: "Link", note: "The logo link box; empty = today's logo." },
    "upload": { label: "Upload", note: "The picture uploaded at Admin > Website; none = today's logo." },
    "both": { label: "Upload, Then Link", note: "The uploaded picture when there is one, else the link." },
  },
  siteCatalogTextMode: {
    "today": { label: "Ticked Box", note: "The customer ticks the box and the catalog texts go out (today)." },
    "code": { label: "Code First", note: "A 6-digit code is texted first; the right code sends the catalog." },
    "email": { label: "Email Only", note: "The catalog card offers email only, no text." },
    "reply": { label: "Reply to Get It", note: "One text asks the customer to reply with the word catalog; the reply sends it." },
  },
  guardPhraseStyle: {
    "caps": { label: "Capitals", note: "Safety words shown in capital letters (today)." },
    "title": { label: "Title Case", note: "Safety words in Title Case; any case is accepted when typed." },
  },
  siteFormDownLine: {
    "today": { label: "As Today", note: "When a form fails, the error page shows (today)." },
    "draft": { label: "Draft Line", note: "A short draft line on the form itself (waits for approval)." },
    "own": { label: "Your Line", note: "Your own line (below) on the form." },
    "errorpage": { label: "Error Page", note: "Always the error page." },
  },
  siteGoogleFriday: {
    "out": { label: "Left Out", note: "Friday is not in Google's hours (today)." },
    "earliest": { label: "Earliest Close", note: "Friday closes at the year's earliest chatzos." },
    "weekly": { label: "This Week's Close", note: "Friday closes at this week's time, updated weekly." },
  },
  siteAreaLineMode: {
    "kept": { label: "Kept", note: "Today's line under the Service Area towns." },
    "removed": { label: "Removed", note: "No line under the towns." },
    "own": { label: "Your Line", note: "Your own line (below) under the towns." },
  },
  receiptLastLine: {
    "due": { label: "Total Due", note: "Receipt email ends with Total due (today)." },
    "paid": { label: "Paid", note: "Receipt email ends with the amount paid." },
    "both": { label: "Both", note: "Receipt email shows the amount paid and Total due." },
  },
  siteInvoiceTitleStyle: {
    "dot": { label: "Dot", note: "Invoice page title with a dot between the parts (today)." },
    "bar": { label: "Bar", note: "Invoice page title with a bar between the parts." },
    "number": { label: "Number First", note: "Invoice page title starts with the order number." },
  },
  siteBookPathTarget: {
    "unavailable": { label: "Not Available Page", note: "Booking addresses show that online booking is not available (today)." },
    "home": { label: "Home Page", note: "They go to the home page." },
    "contact": { label: "Contact", note: "They go to the contact section." },
    "rentals": { label: "Our Rentals", note: "They go to Our Rentals." },
  },
  siteOnlineBooking: {
    "off": { label: "Off", note: "No online booking anywhere (today)." },
    "preview": { label: "Owner Preview", note: "Only the Owner can try booking in Admin; nothing is saved and customers see nothing." },
  },
  websiteHoldMode: {
    "phone": { label: "Phone Link (10 Minutes)", note: "Website orders hold items like a phone-line link, 10 minutes (today)." },
    "admin": { label: "Admin Link (25 Minutes)", note: "Website orders hold items like an Admin link, 25 minutes." },
    "own": { label: "Your Minutes", note: "Website orders hold items for the minutes you set below." },
    "continue": { label: "From Continue Only", note: "Items are held only once the customer presses Continue." },
  },
  termsSwitchScope: {
    "website": { label: "Website Only", note: "The Terms switch covers the website only (today)." },
    "all": { label: "All Four Places", note: "One switch covers website, pay page, booking and phone line." },
    "separate": { label: "Separate Switches", note: "Each place has its own switch (below)." },
  },
  payReviewPageMode: {
    "direct": { label: "Straight to Card Page", note: "With no Terms box or address to confirm, the link opens the card page (today)." },
    "review": { label: "Review Page First", note: "The link always opens our review page first." },
  },
  smsTermsLock: {
    "editable": { label: "Editable", note: "The texting terms page is edited with versions (today)." },
    "locked": { label: "Locked", note: "No draft, publish, Undo or Reset on the texting terms." },
    "confirm": { label: "Typed Confirmation", note: "Changes need the typed phrase Change the texting terms." },
  },
  // Admin deep check (Dec 3, 2026): written from Admin's setting labels
  deliveryBalanceDueOk: {
    yes: { label: "Allowed", note: "Drivers may mark Delivered while a balance is still due." },
    no: { label: "Not Allowed", note: "Drivers cannot mark Delivered until the balance is paid." },
  },
  deliveryPhotoStops: {
    both: { label: "Delivery and Pickup", note: "When photos are needed, both stops need one." },
    delivery: { label: "Delivery Only", note: "When photos are needed, only the delivery stop needs one." },
    pickup: { label: "Pickup Only", note: "When photos are needed, only the pickup stop needs one." },
  },
  fullJobsEveryHours: {
    "1": { label: "Every 1 Hour", note: "The full set of jobs runs every 1 hour." },
    "2": { label: "Every 2 Hours", note: "The full set of jobs runs every 2 hours." },
    "3": { label: "Every 3 Hours", note: "The full set of jobs runs every 3 hours (today)." },
    "4": { label: "Every 4 Hours", note: "The full set of jobs runs every 4 hours." },
    "6": { label: "Every 6 Hours", note: "The full set of jobs runs every 6 hours." },
    "8": { label: "Every 8 Hours", note: "The full set of jobs runs every 8 hours." },
    "12": { label: "Every 12 Hours", note: "The full set of jobs runs every 12 hours." },
    "24": { label: "Every 24 Hours", note: "The full set of jobs runs every 24 hours." },
  },
  catalogPhotoCrop: {
    off: { label: "Off", note: "New photos keep their own shape (today)." },
    "4:3": { label: "4:3", note: "Cut to the website card shape, from the middle." },
    "1:1": { label: "1:1 Square", note: "Cut to a square, from the middle." },
    "16:9": { label: "16:9 Wide", note: "Cut to a wide shape, from the middle." },
  },
  setupPriceMode: {
    tiered: { label: "Tiered", note: "A price for the first item, then a price for each additional item." },
    flat: { label: "Flat", note: "One setup price whatever the item count." },
  },
  mergeConsentRecords: {
    keep: { label: "Keep Where Written", note: "Consent and Terms records stay on the record they were written on." },
    show: { label: "Also Show a Copy", note: "They stay, and a read-only copy shows on the kept record." },
    refuse: { label: "Do Not Merge", note: "Customers with such records are not merged." },
  },
  staffPageVersion: {
    full: { label: "Full Page", note: "The full Staff page." },
    simple: { label: "Simple Page", note: "The simpler page with Lift Sign-In Lock and Can Refund." },
    per_person: { label: "Per Person", note: "Each staff member's own page." },
  },
  overbookingMode: {
    never: { label: "Never", note: "A booking can never take more units than the item has (today)." },
    owner: { label: "Owner Only", note: "The Owner may book the listed items beyond stock on New Booking, up to their extra units, to sub-rent." },
    staff: { label: "Owner or Secretary", note: "The Owner or the Secretary may book the listed items beyond stock on New Booking, with a warning." },
  },
  signatureAtDelivery: {
    off: { label: "Off", note: "No customer signature on the driver's phone." },
    optional: { label: "Optional", note: "The driver may ask for a signature." },
    required: { label: "Required", note: "A signature is needed before Delivered." },
  },
  reviewChannel: {
    text: { label: "Text", note: "The review request goes by text." },
    email: { label: "Email", note: "The review request goes by email." },
    both: { label: "Both", note: "The review request goes by text and email." },
  },
  afterSaleSurveyChannel: {
    email: { label: "Email", note: "The survey message goes by email." },
    text: { label: "Text", note: "The survey message goes by text." },
    both: { label: "Both", note: "The survey message goes by email and text." },
  },
  afterSaleUpsellChannel: {
    email: { label: "Email", note: "The add-on suggestion goes by email." },
    text: { label: "Text", note: "The add-on suggestion goes by text." },
    both: { label: "Both", note: "The add-on suggestion goes by email and text." },
  },
  afterSaleReferralChannel: {
    email: { label: "Email", note: "The referral invitation goes by email." },
    text: { label: "Text", note: "The referral invitation goes by text." },
    both: { label: "Both", note: "The referral invitation goes by email and text." },
  },
  closeAreasField: {
    show: { label: "Show", note: "The unused Close-by Areas box shows, labelled Not used now." },
    hide: { label: "Hide", note: "The unused box is hidden." },
  },
  orderPrefixShow: {
    none: { label: "Nowhere", note: "The order number prefix is not shown." },
    admin: { label: "Admin Only", note: "The prefix shows on Admin screens only." },
  },
  closingLinkZman: {
    rabbeinu_tam: { label: "Rabbeinu Tam", note: "The link opens after the Rabbeinu Tam time, 72 minutes after shkiah (today)." },
    tzeis: { label: "Tzeis", note: "The link opens after nightfall, the regular Mutze Shabbos time." },
    phone_reopen: { label: "When the Phone Reopens", note: "Rabbeinu Tam plus the phone's 2 extra minutes, the same moment the phone reopens." },
  },
  phoneMenuNoKeyEnd: { hangup: { ...END.hangup, note: "The call ends (today)." }, operator: END.operator, voicemail: END.voicemail },
  phoneNoKeyEnd: { ...END },
  phoneWrongKeyEnd: { ...END },
  phoneNoKeyVoicemailBox: {
    main: { label: "Main Box", note: "The main voicemail box." },
    "2": { label: "Key 2 Box", note: "The box of extension 2." },
    "4": { label: "Key 4 Box", note: "The box of extension 4." },
    "5": { label: "Key 5 Box", note: "The box of extension 5." },
    "6": { label: "Key 6 Box", note: "The box of extension 6." },
    "8": { label: "Key 8 Box", note: "The box of extension 8." },
    "9": { label: "Key 9 Box (Comments)", note: "The comments box." },
  },
  phoneSmsConsentNoKey: {
    no: { label: "No Texts", note: "No key means no order texts; checkout goes on (today)." },
    repeat: { label: "Ask Once More", note: "The question again once, then no. Never yes without a key press." },
  },
  phoneCardOptionNoKey: {
    card: { label: "Card Payment", note: "No key goes on to the card payment line (today)." },
    link: { label: "Payment Link", note: "No key goes to the payment link steps." },
  },
  phonePayChoiceNoKey: {
    link: { label: "Payment Link", note: "No key means the payment link (today)." },
    card: { label: "Card Payment", note: "No key means paying by card on the call." },
  },
  closedDayOfferOn: {
    yes: { label: "Offer It", note: "Callers and staff are offered keeping an item over a closed day (today)." },
    no: { label: "Do Not Offer", note: "The keep-over offer is not made." },
  },
  editDeliveredOrders: {
    yes: { label: "Show Edit Order", note: "Owner and Secretary can add items to Delivered or Picked-up orders (today)." },
    no: { label: "Hide Edit Order", note: "Delivered and Picked-up orders cannot be edited." },
    full: { label: "Full Edit for the Owner", note: "Add items; the Owner may also take items off and change the date and customer." },
    owner: { label: "Owner Only Adds Items", note: "Only the Owner may add items to Delivered and Picked-up orders." },
  },
  offersStacking: {
    best: { label: "Biggest Saving Only", note: "Only the biggest saving applies (today)." },
    add: { label: "Add Savings Together", note: "Both savings apply, never more than the rentals cost." },
  },
  staffPromoMode: {
    owner_preview: { label: "Show Preview Mark", note: "The box shows a Preview mark while Abraham reviews it." },
    live: { label: "No Preview Mark", note: "The box shows without the mark." },
  },
  posAvailableSize: {
    large: { label: "Large", note: "As today." },
    medium: { label: "Medium", note: "A smaller number, a shorter list on a phone." },
    small: { label: "Small", note: "The smallest number, the shortest list." },
  },
  phoneCardProvider: {
    sola: { label: "Sola", note: "Card payments on the phone go through Sola." },
    stripe: { label: "Stripe", note: "Card payments go through Stripe (test numbers only until approved)." },
  },
  // Other section (moved from choice-notes.ts, Dec 3, 2026)
  catalogTextMode: {
    series: { label: "One by One", note: "The first text alone, then each catalog picture as its own text with its words (today)." },
    one_message: { label: "One Picture Text", note: "The first text with as many pictures as fit in one picture text (10 pictures, 5 MB); the rest follow one by one." },
    first_two: { label: "First Two Pictures", note: "The first text, then only the first two pictures." },
    first_text_only: { label: "First Text Only", note: "Only the first text, with no pictures." },
    pictures_only: { label: "Pictures Only", note: "Only the pictures with their words, without the first text." },
    link: { label: "Link to the Catalog File", note: "One text: the first text with the link to the catalog PDF, no pictures (as today while no PDF is uploaded)." },
  },
  catalogJoinInvite: {
    none: { label: "No Invite", note: "No JOIN invite with the catalog (today)." },
    appended: { label: "At the End of the First Text", note: "The invite words at the end of the first catalog text, once per number." },
    separate: { label: "Its Own Text", note: "The invite as its own text after the catalog, once per number." },
    appended_and_order: { label: "At the End, and After an Order", note: "At the end of the first catalog text, and also the JOIN invitation after an order." },
    separate_and_order: { label: "Its Own Text, and After an Order", note: "As its own text after the catalog, and also the JOIN invitation after an order." },
    after_order: { label: "Only After an Order", note: "Nothing with the catalog; only the JOIN invitation after an order (Campaigns switch)." },
  },
  payBreakdownPickupLine: {
    kept: { label: "Pickup Date Shown", note: "Each rental day shows its pickup date in brackets (today)." },
    removed: { label: "Pickup Date Removed", note: "Only the rental day is shown; the pickup sentence at the end stays." },
    custom: { label: "My Own Words", note: "Your own words with {date} after each day (the words below, once approved)." },
  },
  startJoinMode: {
    instant: { label: "Sign up Right Away", note: "START and JOIN sign the number up right away (today, Abraham's decision)." },
    yes_confirm: { label: "Ask for Yes First", note: "START and JOIN first ask the customer to reply YES." },
  },
  joinConfirmWhen: {
    first_time: { label: "First Time Only", note: "The sign-up confirmation text only the first time ever (today)." },
    every_join: { label: "Every Sign-up", note: "The confirmation text each time the number signs up again." },
  },
  restTextHold: {
    promos_only: { label: "Promotions Only", note: "On Shabbos and Yom Tov only promotions wait; asked-for texts go right away (today)." },
    all: { label: "Every Text", note: "Every text waits until after Shabbos or Yom Tov, except sign-in codes." },
  },
  stopFooterEvery: {
    first_text: { label: "First Text Only", note: "The STOP and HELP line on the first text a number gets (today)." },
    every_text: { label: "Every Text", note: "The STOP and HELP line on every catalog, order and payment link text." },
  },
  emailTagline: {
    slogan: { label: "Slogan", note: "Bringing Something Special to Every Occasion (today)." },
    invoice: { label: "Invoice Line", note: "The Rental For All Your Occasions (the invoice line)." },
    none: { label: "No Tagline", note: "No tagline under the name." },
  },
  geoOrder: {
    google_census_osm: { label: "Google, Census, Open Street Map", note: "Google (if on), then US Census, then Open Street Map (today)." },
    google_osm_census: { label: "Google, Open Street Map, Census", note: "Google (if on), then Open Street Map, then US Census." },
    census_osm_google: { label: "Census, Open Street Map, Google", note: "US Census, then Open Street Map, then Google (if on)." },
    osm_census_google: { label: "Open Street Map, Census, Google", note: "Open Street Map, then US Census, then Google (if on)." },
  },
  backupHowOften: {
    weekly: { label: "Weekly", note: "Once a week, on your backup day (today, your decision)." },
    daily: { label: "Daily", note: "Every day that is not Shabbos or Yom Tov." },
  },
  autoReplyTestWindow: {
    test: { label: "Test Numbers Only", note: "While texts go to test numbers only, auto-replies go to test numbers only (today)." },
    send: { label: "Everyone", note: "Auto-replies go to everyone who texted the keyword, even in the test window." },
  },
  zoneSameChargeEmail: {
    send: { label: "Send the Email", note: "Email the Owner about another delivery zone even when the charge is the same (today)." },
    skip: { label: "Skip the Email", note: "No email when the right charge is the same; the order is still marked for staff." },
  },
  // Phone Line choices (moved from choice-labels.ts, Dec 3, 2026)
  reopenNameAfterYomTov: {
    weekday: { label: "The Weekday Name", note: "The closed greeting names the evening by its weekday." },
    mutzeYomTov: { label: "Mutze Yom Tov", note: "The closed greeting calls it Mutze Yom Tov." },
  },
  closedGreetingFallback: {
    menu: { label: "The Main Menu", note: "While the closed greeting waits for your approval, callers get the main menu." },
    voicemail: { label: "Voicemail", note: "While it waits, callers go straight to voicemail." },
  },
  mainKey8Action: {
    catalog: { label: "Our Catalog by Text or Email", note: "Key 8 sends the catalog." },
    schools: { label: "Schools, Corporate Events and Organizations", note: "Key 8 rings the schools line, once its menu line is approved." },
    submenu: { label: "A Small Menu: Catalog or Schools", note: "Key 8 plays a short menu with both, once its line is approved." },
    operator: { label: "Catalog, and the Schools Staff Ring with Key 0", note: "Key 8 stays the catalog; the schools staff are added to the operator's ring list." },
  },
  cartKey4Mode: {
    confirm_existing: { label: "Ask First with the Recorded Warning", note: "Key 4 plays the recorded warning; 1 clears the cart, any other key, star or no key keeps it (Abraham, Dec 3, 2026)." },
    now: { label: "Clear Right Away", note: "The warning plays and the cart is cleared at once (before Dec 3, 2026)." },
    confirm: { label: "Ask First", note: "Key 4 asks the caller to press 1 to confirm, once the line is approved." },
    confirm_timed: { label: "Ask First, with a Time Limit", note: "As Ask First; with no key in the seconds set below, the cart is kept." },
    remove_list: { label: "Show the Remove List", note: "Key 4 opens the list to remove one item, with a remove-all choice." },
  },
  smsConsentWrongThen: {
    no_texts: { label: "No Texts", note: "After too many wrong keys, the order is not texted." },
    operator: { label: "Ring Customer Service", note: "After too many wrong keys, customer service is rung and the cart stays held." },
    no_choice_once: { label: "Ask Once More", note: "The no choice line and the question play once more, then no texts." },
  },
  resumeTakenMeanwhile: {
    skip: { label: "Leave Them Out", note: "Old items that were booked meanwhile are left out silently." },
    name: { label: "Name Each One", note: "The approved \"someone just grabbed the last\" line names each one." },
    one_line: { label: "One Line for All", note: "One line lists the items no longer free, once approved." },
    offer: { label: "Offer Other Sizes or Days", note: "The item taken menu (other sizes or nearest days) plays for the first one." },
  },
  laserOfferMode: {
    name: { label: "By the Gun Count in the Name", note: "A guns-only set gets the key 9 offer; any other gets \"To add another, press 1\", as today." },
    item_type: { label: "By Item Type", note: "Every laser tag item gets the key 9 offer (the free size that day, six first)." },
    per_item: { label: "Chosen per Item", note: "Each item's offer is set in the list below." },
    warn: { label: "As Today, and Warn Me", note: "As today, and System Status lists the laser items with no gun count." },
  },
  payNowNoCardGo: {
    today: { label: "As Today", note: "The line as it is now; the order stays on hold and someone calls back." },
    operator: { label: "Ring Customer Service", note: "The caller is put through to customer service; the order stays on hold." },
    text: { label: "Offer a Text Instead", note: "The payment link is offered by text instead." },
  },
  phoneOrderStatusKey: {
    "5": { label: "Key 5", note: "A caller with an order hears the order status on key 5; a caller with no order gets key 5 as today." },
    "#": { label: "Pound", note: "The pound key, only while no added extensions use it; otherwise the offer is not played." },
  },
  phonePhotoScreens: {
    both: { label: "Both Item Screens", note: "The jumping balloon details screen and the other item screens." },
    balloon: { label: "Jumping Balloons Only", note: "Only the jumping balloon details screen." },
    product: { label: "Other Items Only", note: "Only the other item screens." },
  },
  phonePhotoKey: {
    "3": { label: "Key 3", note: "Key 3 on the item screen offers the photo by text, only while the screen does not use key 3." },
    "4": { label: "Key 4", note: "Key 4 on the item screen offers the photo by text, only while the screen does not use key 4." },
    "5": { label: "Key 5", note: "Key 5 on the item screen offers the photo by text, only while the screen does not use key 5." },
    "6": { label: "Key 6", note: "Key 6 on the item screen offers the photo by text, only while the screen does not use key 6." },
    "7": { label: "Key 7", note: "Key 7 on the item screen offers the photo by text, only while the screen does not use key 7." },
    "8": { label: "Key 8", note: "Key 8 on the item screen offers the photo by text, only while the screen does not use key 8." },
    "9": { label: "Key 9", note: "Key 9 on the item screen offers the photo by text, only while the screen does not use key 9." },
  },
  phoneMissedCallTextWhen: {
    both: { label: "Both", note: "A caller who hung up before choosing, and a call while the office was closed." },
    hangup: { label: "Hung up Before Choosing", note: "Only a caller who hung up before choosing anything in the main menu." },
    after_hours: { label: "Office Closed", note: "Only a call that came in while the office was closed." },
  },
  phoneMissedCallTextLink: {
    book: { label: "Booking Page", note: "The link opens the booking page." },
    home: { label: "Home Page", note: "The link opens the home page." },
  },
  termsLinkFailGo: {
    menu: { label: "Main Menu, as Today", note: "The went wrong line, then the main menu." },
    terms: { label: "Back to the Terms Step", note: "The went wrong, please try again line (waiting for words), then the Terms step again. Until the line is approved: the main menu." },
  },
  payEmailFailed: {
    pay_now: { label: "Order on Hold, Pay Now", note: "Abraham's approved line: the order is saved and on hold; key 1 pays now with the automated payment system." },
    today: { label: "As Today", note: "The lines waiting for your words play once approved; until then nothing is said." },
    silent: { label: "Say Nothing", note: "No line about the failed email." },
    text: { label: "Offer a Text Instead", note: "The link is offered by text instead." },
    operator: { label: "Ring Customer Service", note: "The caller is put through to customer service." },
    retry: { label: "Ask for the Email Again", note: "The caller is asked for the email address once more." },
  },
  extraBalloonsMode: {
    list: { label: "List Them", note: "Balloons past the 12 recorded are read out in the list, as today." },
    off: { label: "Leave Them Out", note: "Only the 12 recorded balloons are offered by phone." },
    describe: { label: "A Short Screen", note: "One line says more balloons are available, once approved." },
    free_list: { label: "Only in the Free-on-Your-Date List", note: "They show only when listing what is free on the date." },
  },
  phoneCatsMoreKey: {
    "9": { label: "Key 9", note: "More categories is on key 9, as today." },
    "8": { label: "Key 8", note: "More categories is on key 8, once its line is approved." },
  },
  newExtReach: {
    operator: { label: "Operator Only", note: "Callers ask the operator, who transfers them. The main menu is unchanged, as today." },
    menu_key: { label: "New Main-Menu Key for Extensions", note: "Blocked: needs approved main-menu words." },
    typed: { label: "Caller Types the Extension Number", note: "Blocked: needs approved main-menu words." },
  },
  extReachedBy: {
    none: { label: "Not Reachable", note: "Added extensions are not on any menu, as today." },
    key: { label: "Pound, Then the Extension Number", note: "Callers press pound on the main menu and type the number, once the lines are approved." },
    operator: { label: "Staff Transfers Only", note: "Only a staff transfer or forwarding rule reaches them." },
    submenu: { label: "A Small Menu", note: "Pound plays one key for each added extension, once the lines are approved." },
  },
  checkoutOrderMode: {
    fixed: { label: "Fixed Order", note: "Delivery instructions, then order texts, as today." },
    movable: { label: "Delivery Instructions and Order Texts Can Move", note: "Those two questions follow your order below." },
    full: { label: "Those Two and the Terms Can Move", note: "The Terms move too; they always stay before payment." },
  },
  unpaidExitGoodbye: {
    thanks_bye: { label: "Thank You and Bye for Now", note: "The thank you for calling line, a short pause and the shared bye for now line, as today." },
    silent: { label: "Silent", note: "The call ends with no line." },
    disconnect: { label: "The Paid Goodbye", note: "The approved line that ends a paid call (we look forward to serving you again)." },
    offer_link: { label: "Offer the Payment Link First", note: "The approved payment link steps once, then today's goodbye." },
  },
  catalogGotKeys: {
    today: { label: "Pound, 1 and 2", note: "Pound continues, 1 starts over and 2 adds more, as today." },
    confirm_ending: { label: "The Shared Confirm Ending", note: "Key 1 is correct, 2 tries again and 3 adds more, once its two lines are approved." },
    custom: { label: "Your Own Words", note: "The keys follow the words you write for this line on Hotline Prompts." },
  },
  wentWrongMode: {
    today: { label: "As Today", note: "The line plays as it is, whatever the error action." },
    menu: { label: "Go to the Main Menu", note: "The call goes to the main menu, as the line says." },
    plain: { label: "Plain Words", note: "A shorter line with no word of the main menu plays, once approved." },
  },
  vmAfterHoursLine: {
    today: { label: "As Today", note: "The after-hours greeting of November 13 plays." },
    after_hours: { label: "The After-Hours Greeting", note: "Always the after-hours greeting of November 13." },
    closed: { label: "The Closed Greeting", note: "The shorter office-closed greeting plays instead." },
  },
  zeroDeliveryWords: {
    today: { label: "Zero Dollars", note: "The line says the delivery is 0 dollars, as today." },
    free: { label: "Free", note: "The line says the delivery is free, once its words are approved." },
    skip: { label: "Leave Out the Price", note: "Only the approved address saved line plays." },
  },
  oceanTakenThen: {
    next: { label: "Go On", note: "After the just booked line, the call goes on to the next step, as today." },
    offer: { label: "Offer the Other Sizes", note: "The ocean balls menu plays again with the sizes still free that day." },
  },
  staffWhisperCaller: {
    off: { label: "Off", note: "Staff hear only the extension, as today." },
    number: { label: "The Caller's Number", note: "Staff hear the caller's number first, once the words are approved." },
    name_number: { label: "The Caller's Name and Number", note: "Staff hear the name the caller gave and the number, once the words are approved." },
  },
  cutoffRules: {
    one: { label: "One Rule, the Closing Line", note: "Bookings and payments close with the closing line, as today." },
    both: { label: "Two Rules", note: "Payments and pay links also close at the older cut-off before candle lighting, whichever is first." },
  },
  yomTovCutoffLine: {
    closing: { label: "Closing Line (Today)", note: "The Yom Tov closing line: reserved until two hours after Yom Tov, key 1 for a payment link." },
    saved: { label: "Items Saved (Real Weekday and Time)", note: "The Yom Tov cut-off line approved Dec 3: saved until one hour after Yom Tov, with the real weekday and time; the call ends." },
  },
  speechRecognition: {
    twilio: { label: "Twilio (Today)", note: "Twilio types up what the caller says, as today." },
    google: { label: "Google Only", note: "Google types up every speaking step; Twilio's words are the backup if Google fails." },
    google_then_twilio: { label: "Google, Then Twilio", note: "Google until this month's free minutes are used, then Twilio for the rest of the month." },
  },
  hallLetterMethod: {
    one_press: { label: "One Press per Letter", note: "Key 2 is A, B or C; a second key narrows the list." },
    multi_tap: { label: "Multi-Tap", note: "Key 2 once is A, twice is B, three times is C." },
  },
  callerIdCheck: {
    none: { label: "None", note: "Key 5 plays the caller's order as today." },
    house: { label: "House Number Check", note: "The caller types the house number first; from another phone, the order phone number or the house number. Waits for approved words." },
  },
  lookupHallKey: {
    off: { label: "Off", note: "Key 4 is not on the lookup menu, as today." },
    speech: { label: "Say the Hall Name", note: "The caller says the name, hears it read back and presses 1, once the words are approved." },
    list: { label: "List the Halls", note: "Each hall is read with its own key, once the words are approved." },
    letters: { label: "Type the First Letters", note: "The caller types the start of the name, like the street search, once the words are approved." },
    cs: { label: "Customer Service", note: "Key 4 rings customer service. No new words." },
  },
  dirSameAddress: {
    none: { label: "No Match", note: "The caller's own name is used, as today." },
    ask: { label: "Ask the Caller", note: "Each household is read with its own key, once the last line is approved." },
    newest: { label: "The Newest Entry", note: "The household added last is used." },
  },
  dirUnitAsk: {
    today: { label: "As Today", note: "One-family houses are not asked; the unit question otherwise." },
    never: { label: "Not Where an Entry Has No Unit", note: "Only houses where every entry has a unit ask for one." },
    multi: { label: "Only Buildings with Two or More Units", note: "A house with some entries without a unit is asked only with two or more units listed." },
  },
  errorAfterPaid: {
    today: { label: "As Today", note: "The technical problem line and the before-payment goodbye." },
    approved: { label: "Payment Approved Line", note: "The approved payment line with the order number, then Bye for now." },
    own_words: { label: "Its Own Line", note: "A separate line for this case, once it is approved." },
  },
  spokenDateYear: {
    never: { label: "No Year", note: "Weekday, month and day, as decided." },
    next_year: { label: "The Year for a Date Next Year", note: "The year is said after the day when it is a later year." },
  },
  threeDigitDate: {
    mdd: { label: "Month and Day", note: "Typing 105 means January 5th, as decided." },
    reject: { label: "Not Taken", note: "Three digits are not a date; the caller types it again." },
  },
  receiptKnownEmail: {
    ask: { label: "Ask", note: "The receipt question plays, as decided." },
    send: { label: "Send to the Email on File", note: "A customer with an email gets the receipt with no question." },
  },
  phonePromoJoinMode: {
    keypad: { label: "At Once", note: "Key 1 signs up the number calling, as decided." },
    yes_text: { label: "Reply Yes Within 24 Hours", note: "Key 1 texts the request to reply yes; signed up only on a yes reply, as the specification says." },
  },
  callbackVerify: {
    none: { label: "No Check", note: "The saved order is used at once, as today." },
    order: { label: "Last Four Digits of the Order Number", note: "The caller types them first; plays once its words are approved." },
    house: { label: "House Number", note: "The caller types the house number first; plays once its words are approved." },
  },
  phoneCouponKey: {
    "5": { label: "Key 5", note: "Free in the cart." },
    "6": { label: "Key 6", note: "Free in the cart." },
    "7": { label: "Key 7", note: "To start." },
    "8": { label: "Key 8", note: "Free in the cart." },
    "0": { label: "Key 0", note: "Free in the cart." },
  },
  clickToCallWho: {
    owner: { label: "Owner Only", note: "Only the Owner sees the Call form (to start)." },
    owner_secretary: { label: "Owner and Secretary", note: "The secretary can also place calls that show the business number; each call costs money." },
  },
  staffDndWho: {
    owner: { label: "Owner Only", note: "Only the Owner changes the list." },
    staff: { label: "Each Staff Member", note: "Staff can turn it on and off for their own phone." },
  },
  smsConsentAsk: {
    not_opted: { label: "Callers Not Signed Up", note: "Callers already signed up skip it, as decided." },
    always: { label: "Every Caller", note: "Everyone is asked, also those already signed up." },
    never: { label: "Never on the Phone", note: "The question is not asked on the phone." },
  },
  assignedStaffRoute: {
    off: { label: "Off", note: "Every line rings its own list, as today." },
    last_staff: { label: "Last Staff Member", note: "The staff member who placed the customer's latest order rings first." },
    by_hand: { label: "Set by Hand", note: "The staff phone in the list for that customer rings first." },
  },
  eventDayDriverRoute: {
    off: { label: "Off", note: "As today." },
    delivery_key: { label: "Delivery Key Only (Key 5)", note: "On the delivery or pickup day, the driver rings first on key 5." },
    all_keys: { label: "Every Line", note: "On the delivery or pickup day, the driver rings first on every line." },
  },
  phoneKey9Mode: {
    voicemail: { label: "Feedback Voicemail", note: "Key 9 always goes to the feedback and comments voicemail, as today." },
    ring_in_hours: { label: "Ring Staff While Open", note: "While the office is open key 9 rings customer service; closed, the feedback voicemail." },
  },
  phonePayLinkMode: {
    send: { label: "Payment Link", note: "The caller gets a payment link by text or email, as today." },
    staff_confirm: { label: "Staff Call Back First", note: "No link on the call; staff are alerted to call back." },
  },
  ttsFallbackVoice: {
    none: { label: "The Hotline Voice", note: "When Google is down, names are said in the hotline voice, as today." },
    "Polly.Matthew": { label: "Amazon Voice Matthew", note: "A male Amazon voice says the names." },
    "Polly.Joanna": { label: "Amazon Voice Joanna", note: "A female Amazon voice says the names." },
    "Google.en-US-Standard-D": { label: "Google Standard Voice", note: "Twilio's own Google voice says the names." },
  },
  stopInSentence: {
    promo: { label: "Promotional Texts Only", note: "STOP inside a sentence stops promotional texts only." },
    all: { label: "All Texts", note: "STOP inside a sentence is a full stop of every text." },
  },
  nameVoice: {
    "en-US-Chirp3-HD-Puck": { label: "Puck", note: "The hotline's voice for names and live lines." },
    "en-US-Chirp3-HD-Achird": { label: "Achird: Not Used (Abraham, Dec 3)", note: "The hotline voice is Puck forever; a saved Achird plays as Puck." },
  },
  payLegJoinMode: {
    poll: { label: "Check Every Second", note: "The card payment call checks every second whether the hold line ended." },
    push: { label: "Our Server Tells It Right Away", note: "Far fewer requests; at most 5 more seconds of music if a message is lost." },
  },
  phoneStarHouseMode: STAR,
  phoneStarUnitMode: STAR,
  // Delivery ideas #2, #4, #5 and #7 (Abraham's ideas list, Dec 4, 2026, 11:05 AM ET; all Off to start)
  runningLateChannel: {
    text: { label: "Text", note: "A text; an email only when the customer has no text consent (like the other driver texts)." },
    email: { label: "Email Only", note: "The Running Late message goes by email only." },
    both: { label: "Text and Email", note: "A text and an email, each when the customer allows it." },
  },
  runningLateMaxPerStop: Object.fromEntries(["1", "2", "3", "4", "5"].map((n) => [n, { label: n === "1" ? "Once per Stop" : `Up to ${n} Times per Stop`, note: `The Running Late message can go ${n === "1" ? "once" : `${n} times`} for one stop${n === "2" ? " (to start)" : ""}.` }])),
  runningLateWho: {
    all: { label: "Driver and Office", note: "The driver of the stop, the Owner and the Secretary see the button." },
    office: { label: "Office Only", note: "Only the Owner and the Secretary see the button." },
  },
  driverMileageMode: {
    off: { label: "Off", note: "Miles are entered in Bookkeeping, Mileage only (today)." },
    miles: { label: "Type the Miles", note: "Drivers and the office type the miles driven on the Delivery screen." },
    odometer: { label: "Odometer Readings", note: "They type the start and end readings; the miles are worked out." },
  },
  driverMileageDays: Object.fromEntries(["0", "1", "2", "3", "4", "5", "6", "7"].map((n) => [n, { label: n === "0" ? "Today Only" : `Up to ${n} Day${n === "1" ? "" : "s"} Back`, note: n === "0" ? "A trip can be dated today only." : `A trip can be dated today or up to ${n} day${n === "1" ? "" : "s"} back${n === "1" ? " (to start)" : ""}.` }])),
  problemAlertPhotos: {
    off: { label: "Off", note: "The problem email has the note and the order's link (today)." },
    links: { label: "Photo Links", note: "Links to the stop's newest photos, good for 7 days." },
    attach: { label: "Photos Attached", note: "Up to 5 photos attached (15 MB); the rest as links." },
  },
  problemAlertPhotoKinds: {
    all: { label: "All Photos", note: "Every photo of that stop (to start)." },
    damage: { label: "Damage Photos Only", note: "Only photos marked Damage; needs Photo Types on." },
  },
  deliveryPhotoRequiredKind: {
    any: { label: "Any Photo", note: "With Photo Required on, any photo of the stop is enough (today)." },
    typed: { label: "By Type", note: "A Setup photo at delivery, a Condition or Damage photo at pickup; needs Photo Types on." },
  },
  // Admin idea #12 (Dec 4, 2026)
  excelBackupVia: {
    download: { label: "Download", note: "The workbook downloads in the browser (to start; up to about 4.4 MB)." },
    email: { label: "Email", note: "The workbook is emailed to the Owner's own address." },
  },
  // Admin idea #9 (Dec 4, 2026)
  bulkPriceRound: {
    none: { label: "No Rounding", note: "The new price is kept to the cent (the starting value)." },
    dollar: { label: "Whole Dollar", note: "Each new price is rounded to the nearest whole dollar." },
    five: { label: "Nearest $5", note: "Each new price is rounded to the nearest five dollars." },
  },
  // Admin idea #6 (Dec 4, 2026)
  routeMapVia: {
    grid: { label: "Plain Grid", note: "The plain grid of pins, no map service (as today)." },
    link: { label: "Google Maps Link", note: "An Open in Google Maps link for each route; free, no key." },
    embed: { label: "Google Map on the Page", note: "A Google map of each route on the page; needs a browser key, else the link shows." },
  },
};

/** The label and note for one choice; a choice with no entry shows its saved value (the test keeps this from happening). */
// One source of words (Website session, Dec 3, 2026): every selector with website choice notes and no entry above takes
// those notes (Title Case labels, one-line notes), so Admin and this list never disagree. On/off switches are left out.
for (const [k, m] of Object.entries(CHOICE_NOTES)) {
  const keys = Object.keys(m).sort().join(",");
  if (keys === "off,on") continue;
  CHOICE_INFO[k] = { ...(m as Record<string, ChoiceInfo>), ...(CHOICE_INFO[k] ?? {}) }; // an entry above wins; new choices are added
}

export function choiceInfo(key: string, choice: string): ChoiceInfo {
  // one source: the website choice notes fill any choice not listed here (Website session, Dec 3, 2026)
  return CHOICE_INFO[key]?.[choice] ?? CHOICE_NOTES[key]?.[choice] ?? { label: choice, note: "" };
}
