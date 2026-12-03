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

export const CHOICE_INFO: Record<string, Record<string, ChoiceInfo>> = {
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
    achird_everywhere: { label: "Achird Everywhere", note: "Needs the paid Google voice already on; refused otherwise." },
  },
  payYomTovIntoShabbosNotice: {
    yomtov: { label: "Yom Tov Notice", note: "The Yom Tov closed notice (today)." },
    shabbos: { label: "Shabbos Notice with Times", note: "Abraham's Shabbos notice with its start and end times." },
  },
  closingLinkZman: {
    rabbeinu_tam: { label: "Rabbeinu Tam", note: "The link opens after the Rabbeinu Tam time, 72 minutes after shkiah (today)." },
    tzeis: { label: "Tzeis", note: "The link opens after nightfall, the regular Mutze Shabbos time." },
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
};

/** The label and note for one choice; a choice with no entry shows its saved value (the test keeps this from happening). */
export function choiceInfo(key: string, choice: string): ChoiceInfo {
  return CHOICE_INFO[key]?.[choice] ?? { label: choice, note: "" };
}
