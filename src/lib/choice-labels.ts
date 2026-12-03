/*
 * Deep check addenda 2 and 3 (Abraham, Dec 2, 2026, 10:49 and 10:50 PM): every choice of every selector shows in Admin
 * with a plain-English label and a one-line note of what it does; the page marks the choice on now and the default.
 * One entry per choice setting in the settings registry (tests/choice-labels.test.ts checks none is missing).
 * Main shows these on All settings through its shared choice-info list; the phone entries move there when it is live.
 * Labels are Title Case; notes are plain sentences with no code words.
 */
export type ChoiceLabel = { label: string; note: string };

const END: Record<string, ChoiceLabel> = {
  hangup: { label: "Say Goodbye and Hang Up", note: "The goodbye line plays and the call ends." },
  operator: { label: "Ring the Operator", note: "The caller is put through to the operator's ring list." },
  voicemail: { label: "Go to Voicemail", note: "The caller can leave a message in the voicemail box chosen below." },
  menu: { label: "Back to the Main Menu", note: "The main menu plays again." },
};
const BOX: Record<string, ChoiceLabel> = {
  main: { label: "The General Voicemail", note: "The main voicemail box." },
  "2": { label: "Line 2 (Instructions)", note: "The voicemail box of the instructions line." },
  "4": { label: "Line 4 (Customer Service)", note: "The voicemail box of customer service." },
  "5": { label: "Line 5 (Issues During Your Rental)", note: "The voicemail box of the rental issues line." },
  "6": { label: "Line 6 (Delivery and Pickup)", note: "The voicemail box of the delivery and pickup line." },
  "8": { label: "Line 8 (Schools and Organizations)", note: "The voicemail box of the schools, corporate events and organizations line." },
  "9": { label: "Box 9 (Feedback)", note: "The feedback and comments box." },
};
const STAR: Record<string, ChoiceLabel> = {
  default: { label: "As Set by the Older Switch", note: "Follows the existing star switch for the house number and unit screens (today)." },
  pound: { label: "Star Goes Back, Pound Finishes", note: "Star goes back one step; the number is finished with pound." },
  star: { label: "Star Finishes the Number", note: "Star works like pound and finishes the number." },
  star_clears: { label: "Star Clears and Starts Again", note: "Star erases what was typed so the caller can type again." },
};

export const CHOICE_LABELS: Record<string, Record<string, ChoiceLabel>> = {
  posAvailableSize: {
    large: { label: "Large", note: "The available number shows large, as today." },
    medium: { label: "Medium", note: "A smaller number, so the item list is shorter on a phone." },
    small: { label: "Small", note: "The smallest number, for the shortest list." },
  },
  closingLinkZman: {
    rabbeinu_tam: { label: "Rabbeinu Tam", note: "The payment link opens at the reopen time, 72 minutes after shkiah." },
    tzeis: { label: "Tzeis (Nightfall)", note: "The payment link opens at the regular Mutze Shabbos time." },
  },
  phoneMenuNoKeyEnd: { hangup: END.hangup, operator: END.operator, voicemail: END.voicemail },
  phoneNoKeyEnd: END,
  phoneNoKeyVoicemailBox: BOX,
  phoneWrongKeyEnd: END,
  phoneSmsConsentNoKey: {
    no: { label: "No Texts", note: "No key counts as no; nothing is texted." },
    repeat: { label: "Ask Once More", note: "The question plays once more; no key never counts as yes." },
  },
  phoneCardOptionNoKey: {
    card: { label: "Pay by Card Now", note: "No key goes to paying by card on the call." },
    link: { label: "Send the Payment Link", note: "No key sends the payment link instead." },
  },
  phonePayChoiceNoKey: {
    link: { label: "Send the Payment Link", note: "No key sends the payment link." },
    card: { label: "Pay by Card Now", note: "No key goes to paying by card on the call." },
  },
  closedDayOfferOn: {
    yes: { label: "Yes, Offer It", note: "Callers and staff can keep an item from the day before a closed day to the day after." },
    no: { label: "No", note: "A closed day is simply not bookable; nothing else is offered." },
  },
  editDeliveredOrders: {
    yes: { label: "Yes, Show Edit Order", note: "The Owner and the Secretary can add items to a delivered or picked-up order." },
    no: { label: "No, Hide It", note: "Edit Order is hidden on delivered and picked-up orders." },
  },
  offersStacking: {
    best: { label: "Only the Biggest Saving", note: "When an order qualifies for more than one saving, only the biggest one applies." },
    add: { label: "Add the Savings Together", note: "The savings add up, never more than the rentals cost." },
  },
  staffPromoMode: {
    owner_preview: { label: "Show the Preview Mark", note: "The promo sign-up box on order pages shows a Preview mark while you review it." },
    live: { label: "Live, No Mark", note: "The Preview mark is removed; the box stays the same." },
  },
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
    now: { label: "Clear Right Away", note: "The warning plays and the cart is cleared at once, as today." },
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
  payEmailFailed: {
    today: { label: "As Today", note: "The lines waiting for your words play once approved; until then nothing is said." },
    silent: { label: "Say Nothing", note: "No line about the failed email." },
    text: { label: "Offer a Text Instead", note: "The link is offered by text instead." },
    operator: { label: "Ring Customer Service", note: "The caller is put through to customer service." },
    retry: { label: "Ask for the Email Again", note: "The caller is asked for the email address once more." },
  },
  phoneStarHouseMode: STAR,
  phoneStarUnitMode: STAR,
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
  staffDndWho: {
    owner: { label: "Owner Only", note: "Only the Owner changes the list." },
    staff: { label: "Each Staff Member", note: "Staff can turn it on and off for their own phone." },
  },
  payYomTovIntoShabbosNotice: {
    yomtov: { label: "Yom Tov", note: "The notice names Yom Tov, as today." },
    shabbos: { label: "Shabbos", note: "The notice names Shabbos." },
  },
  payLinkReopenRule: {
    q21: { label: "Right After the Closed Days End", note: "The link opens again right after Shabbos or Yom Tov, as today." },
    next_working_day: { label: "Next Working Day", note: "The link opens at business hours on the first open day." },
  },
  phoneScreensEditorScope: {
    new: { label: "Only the New Controls", note: "The switch covers only the new controls, as today." },
    all: { label: "Every Phone Screens Change", note: "The switch covers every change on Phone screens." },
    split: { label: "Two Switches", note: "The new controls and other changes each get their own switch." },
  },
  key7HoursSource: {
    recording: { label: "Customer Service Hours Recording", note: "Key 7 plays the recording, as today." },
    cs_read: { label: "Customer Service Hours From the Hours Page", note: "The hours are read from the Hours page." },
    office: { label: "Office Hours", note: "Key 7 says the office hours." },
    both: { label: "Customer Service Then Office Hours", note: "Both sets of hours are said." },
  },
  combinedUploadApproval: {
    each: { label: "Each File", note: "One approval per file, as today." },
    batch: { label: "One Batch", note: "One approval for a listed batch of files." },
  },
  attractionMenuWordsMode: {
    as_today: { label: "Once the Menu Words Say It", note: "An added attraction is offered once the menu words say it, as today." },
    none: { label: "Never Offered", note: "Added attractions are never offered in the menu." },
    draft_voice: { label: "Suggested Words in the Computer Voice", note: "The suggested words play in the computer voice until recorded." },
    approved_only: { label: "Only Once Recorded", note: "An added attraction is offered only once its words are recorded." },
  },
  takenOldSlots: {
    as_today: { label: "Older Lines Play", note: "The older nearest-day lines play, as today." },
    retire: { label: "Retire the Older Lines", note: "The older lines never play; the newer lines play." },
    fallback: { label: "Newer Line Once Recorded", note: "The newer line plays when it has a recording." },
  },
  screenSafetyMode: {
    block: { label: "Refuse Every Problem", note: "Make Live refuses any unsafe change, as today." },
    block_critical: { label: "Refuse Only Critical Problems", note: "Only loops, no way out and keys to a missing screen are refused." },
    warn: { label: "Warn Only", note: "Problems are shown as warnings; Make Live still works." },
  },
  voiceSwitchMode: {
    puck_until_all: { label: "Puck Until All Are Recorded", note: "As today." },
    achird_fixed_puck_live: { label: "Recordings for Fixed Lines, Puck for Changing Parts", note: "Fixed lines use recordings; changing parts use Puck." },
    achird_everywhere: { label: "Achird Everywhere", note: "Needs the paid Google voice already on." },
  },
  emailAutoReplyWho: {
    real: { label: "Real Senders", note: "As today." },
    signed: { label: "Signed Senders", note: "Only senders whose email passes the sign-in checks." },
    customers: { label: "Customers Only", note: "Only addresses of known customers." },
    list: { label: "Trusted List", note: "Only the addresses and domains on the trusted list." },
    off: { label: "Nobody", note: "No email auto-replies." },
  },
  schedulerCron: {
    "*/5 * * * *": { label: "Every 5 Minutes", note: "As today." },
    "0 */3 * * *": { label: "Every 3 Hours", note: "Applied at the next live build." },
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
    "en-US-Chirp3-HD-Achird": { label: "Achird", note: "Another Google voice for names and live lines." },
  },
  payLegJoinMode: {
    poll: { label: "Check Every Second", note: "The card payment call checks every second whether the hold line ended." },
    push: { label: "Our Server Tells It Right Away", note: "Far fewer requests; at most 5 more seconds of music if a message is lost." },
  },
  phoneCardProvider: {
    sola: { label: "Sola", note: "Sola takes card payments on the phone." },
    stripe: { label: "Stripe", note: "Stripe takes card payments; test numbers only until approved." },
  },
};

/** The label for one choice (the stored value itself when none is written). */
export function choiceLabel(key: string, value: string): ChoiceLabel {
  return CHOICE_LABELS[key]?.[value] ?? { label: value, note: "" };
}
