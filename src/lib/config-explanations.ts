import { PHONE_TIMERS } from "@/lib/ivr/timers";

/**
 * Plain-English explanation of every Admin setting (Abraham, Nov 26, 2026, 3:19 AM build rule): what it does, where the
 * caller or customer meets it, and what happens if it is changed. The current value is shown beside it on the page.
 * Bookkeeping settings (3:20 AM rule) also say where the number comes from, how it is calculated and a worked example
 * with dollar amounts; anything about tax says to ask the accountant. These are Admin explanations only: they do not
 * approve any customer wording or recording.
 */
export type Explanation = {
  /** What it does. */
  what: string;
  /** Where the caller, customer or staff member meets it. */
  where: string;
  /** What happens if it is changed. */
  ifChanged: string;
  /** Bookkeeping: where the number comes from. */
  source?: string;
  /** Bookkeeping: how it is calculated. */
  calculation?: string;
  /** A short worked example (dollar amounts for money settings). */
  example?: string;
  /** Tax question: ask the accountant; this is not tax advice. */
  askAccountant?: boolean;
};

const TIMERS: Record<string, Explanation> = Object.fromEntries(PHONE_TIMERS.map((t) => [t.key, { what: t.what, where: t.where, ifChanged: `${t.ifChanged} Allowed from ${t.min} to ${t.max}; the starting value was ${t.default}.` }]));

const ACCOUNTANT = "This is a tax and bookkeeping question: ask your accountant before changing it. This page does not give tax advice.";

/* ---------- Ring lists (main-menu keys 0, 2, 4, 5, 6 and 8) ---------- */
const LINE_NAMES: Record<string, string> = {
  "0": "the Operator line (extension 0)",
  "2": "the Equipment Instructions and Guidance line (extension 2)",
  "4": "the Customer Service line (extension 3)",
  "5": "the Rental Issues line (extension 4)",
  "6": "the Delivery and Pickup line (extension 5)",
  "8": "the Schools, Corporate Events and Organizations line",
};
/** Who reaches each line (Hark's review M3, Nov 26, 2026: the keys callers really press, from the call flow). */
const REACHED_BY: Record<string, string> = {
  "0": "A caller who presses 0 on the main menu",
  "2": "A caller sent here by a key set in Admin (no built-in key rings this line now; main-menu key 2 plays the instructions menu)",
  "4": "A caller who presses 3 on the main menu, or 0 on the bookings menu during customer service hours",
  "5": "A caller who presses 4 on the main menu",
  "6": "A caller who presses 5 on the main menu",
  "8": "A caller who presses 9 on the bookings menu",
};

function ringFamily(k: string): Record<string, Explanation> {
  const line = LINE_NAMES[k];
  const caller = REACHED_BY[k];
  const out: Record<string, Explanation> = {
    [`ringAttempts${k}`]: {
      what: `How many times the phone line goes through the whole ring list for ${line} before the caller is sent to that line's voicemail.`,
      where: `${caller} hears hold music while staff phones ring. Each round rings every number on the list for its own ring time (usually 25 seconds).`,
      ifChanged: "A higher number keeps the caller waiting longer before voicemail but gives staff more chances to answer. A lower number sends callers to voicemail sooner. For example, 3 rounds of one phone at 25 seconds is about 75 seconds of ringing.",
    },
    [`ringAfterHours${k}`]: {
      what: `Whether ${line} still rings staff phones outside office hours. Off means after-hours callers go straight to voicemail.`,
      where: `${caller} after the office has closed. On Shabbos and Yom Tov nothing rings, whatever this says.`,
      ifChanged: "On: staff phones ring after hours, within the after-hours window below if one is set. Off: after-hours callers hear the closed message and can leave a voicemail.",
    },
    [`ringAfterFrom${k}`]: {
      what: `The earliest time of day (Eastern time, 24-hour clock, for example 08:00) that ${line} rings after hours. Blank means no limit.`,
      where: `Used only when "rings after hours" is on for this line. ${caller}, outside office hours.`,
      ifChanged: "A call before this time goes to voicemail instead of ringing staff. Leave it blank to ring at any after-hours time.",
    },
    [`ringAfterTo${k}`]: {
      what: `The latest time of day (Eastern time, 24-hour clock, for example 22:30) that ${line} rings after hours. Blank means no limit.`,
      where: `Used only when "rings after hours" is on for this line. ${caller}, late in the evening.`,
      ifChanged: "A call after this time goes to voicemail instead of ringing staff.",
    },
    [`ringErevTo${k}`]: {
      what: `In winter (no daylight saving time), on Friday and Erev Yom Tov, the latest time of day (Eastern time, 24-hour clock) that ${line} rings. Blank means only the candle lighting rule.`,
      where: `${caller}, on a Friday or Erev Yom Tov afternoon in winter.`,
      ifChanged: "The line stops at whichever comes first: this time or the minutes before candle lighting below (Abraham, Nov 26, 2026). It never rings after candle lighting. After that, callers go to voicemail.",
    },
    [`ringErevToSummer${k}`]: {
      what: `In summer (daylight saving time), on Friday and Erev Yom Tov, the latest time of day (Eastern time, 24-hour clock) that ${line} rings. Blank means the winter time is used all year.`,
      where: `${caller}, on a Friday or Erev Yom Tov afternoon in summer.`,
      ifChanged: "The line stops at whichever comes first: this time or the minutes before candle lighting below. It never rings after candle lighting.",
    },
    [`ringErevBefore${k}`]: {
      what: `On Friday and Erev Yom Tov, how many minutes before candle lighting ${line} stops ringing. 0 means no extra limit.`,
      where: `${caller}, close to Shabbos or Yom Tov.`,
      ifChanged: "A bigger number stops ringing earlier in the afternoon. For example, 90 stops ringing an hour and a half before candle lighting, if that is earlier than the Friday time above.",
    },
    [`ringAnnounce${k}`]: {
      what: `The words a staff member hears when they pick up a call forwarded from ${line}, before they accept it. Blank uses the standard announcement.`,
      where: "Staff only: customers never hear this. It plays on the staff member's phone when they answer.",
      ifChanged: "Staff hear the new words on the next forwarded call. It does not change anything the caller hears.",
    },
    [`ringName${k}`]: {
      what: `The name of ${line} that staff hear in the call announcement and see in missed-call and voicemail alerts. Blank uses the standard name.`,
      where: "Staff only: in the announcement when answering, in alert texts and emails, and in the Admin call log.",
      ifChanged: "The new name shows on the next call and alert. Callers do not hear it.",
    },
    // New plan 9C item 21 (Abraham, Dec 2, 2026)
    [`ringNumber${k}`]: {
      what: `The extension number of ${line} that staff hear in the call announcement and see in alerts and on its voicemail box. Blank means no number. The key callers press is set on Phone screens.`,
      where: "Staff only: the announcement when answering, alert texts and emails, the voicemail box name and Admin.",
      ifChanged: "The next call and alert use the new number. Callers do not hear it. Two lines cannot have the same number.",
    },
    [`ringOn${k}`]: {
      what: `Whether ${line} rings staff phones at all. Off means callers go straight to its voicemail.`,
      where: `${caller}.`,
      ifChanged: "Off: no staff phone rings for this line; callers hear the voicemail greeting and can leave a message.",
    },
    [`ringShowHotline${k}`]: {
      what: `Which number staff phones show when ${line} rings them: off shows the caller's own number (today); on shows the hotline number. With hold music, or several phones at once, it is always the hotline number.`,
      where: "Staff only: the number on the staff phone's screen while it rings.",
      ifChanged: "Staff see the hotline number (they know it is a business call) or the caller's number (they can see who is calling).",
    },
  };
  if (k !== "0") {
    Object.assign(out, {
      [`ringFallback${k}`]: {
        what: `What happens when the ${line} list has no numbers: ring the Operator list (key 0, today) or go straight to the line's voicemail.`,
        where: `${caller}, only while this line's own list is empty.`,
        ifChanged: "Voicemail: callers never reach the operator through this line while its list is empty.",
      },
      [`ringTargets${k}`]: {
        what: `The staff phones that ring for ${line}, one per line, written as "Name | phone number | ring seconds". Blank means it rings the Operator list (key 0) instead.`,
        where: `${caller} during ringing hours. Edited on the Phone settings page.`,
        ifChanged: "The next call rings the new list. A wrong number means a staff phone will not ring, so test a call after changing it.",
      },
      [`ringMode${k}`]: {
        what: `How the phones on the ${line} list ring: "sequential" rings them one after another in order; "simultaneous" rings them all at once and the first to accept gets the call.`,
        where: `${caller} hears hold music either way.`,
        ifChanged: "Simultaneous reaches someone faster but rings everyone; sequential lets the first person on the list answer first.",
      },
      [`ringAccept${k}`]: {
        what: `Whether the staff member must press 1 to accept a call from ${line}. This stops a personal voicemail from picking up the customer's call.`,
        where: "Staff only: the staff member hears the announcement and presses 1. The caller keeps hearing hold music until then.",
        ifChanged: "Off: the call connects as soon as the staff phone answers, even if it is a personal voicemail. Keep it on unless there is a reason.",
      },
    });
  }
  return out;
}

const RING: Record<string, Explanation> = Object.assign({}, ...["0", "2", "4", "5", "6", "8"].map(ringFamily), {
  phoneStreetMatchesMax: {
    what: "After a caller types the first letters of the street on the keypad, the most streets the phone reads, each with its key (1 to 9; default 9). More matches than this: only the first ones are read, in A to Z order.",
    where: "Callers giving a delivery address by phone, keypad street search.",
    ifChanged: "Fewer or more streets are read to choose from.",
  },
  phoneAttractionLines: {
    what: "Which recordings play for each attraction (jumping balloons, laser tag, paddle boats): the instruction lines on main-menu key 2 and the line about it on key 6. Blank means today's lines. Only recording slots can be chosen, so the words keep the draft, approve and version history in Hotline prompts.",
    where: "Callers on main-menu key 2 (instructions) and key 6 (learn about our rentals).",
    ifChanged: "Callers hear the chosen recordings for that attraction.",
  },
  phoneWelcomeBackOn: {
    what: "On (default): a caller whose earlier call ended with items still in the cart is offered them again (welcome back). Off: never offered; the items go back to stock as their holds end.",
    where: "Callers who hung up with items in the cart and call again.",
    ifChanged: "Returning callers hear the welcome back or not.",
  },
  phoneWelcomeBackCalls: {
    what: "How many of this number's earlier calls count for welcome back (1 to 10; default 1: only the last call, as today). With more, the items left in each of those calls are offered together, each item and date once.",
    where: "Callers who hung up with items in the cart and call again.",
    ifChanged: "Items left on older calls are offered too, or only the last call's.",
  },
  phoneWelcomeBackDays: {
    what: "How many days back an earlier call may be for welcome back (0 to 365; default 0: no limit, as today). Items whose dates have passed are never offered.",
    where: "Callers who hung up with items in the cart and call again.",
    ifChanged: "Older carts are offered or not.",
  },
  phoneCheckoutDirectionsOn: {
    what: "On (default): checkout asks for special delivery instructions (box 34). Off: the question is skipped, as when no key is pressed. While box 34 offers the Setup service it always plays.",
    where: "Callers checking out by phone.",
    ifChanged: "Callers are asked for delivery instructions or not.",
  },
  phoneCheckoutBreakdownOn: {
    what: "On (default): after the total, the phone reads the breakdown of the total (box 56: \"That includes ...\", each rental type and delivery). Off: the total only. It changes what is read, never an amount.",
    where: "Callers checking out by phone.",
    ifChanged: "Callers hear the breakdown or the total only.",
  },
  phoneCheckoutSmsFirst: {
    what: "Off (default, today): the delivery instructions question (Box 34) comes first, then the order texts question (Box 49). On: the order texts question comes first. The words do not change; star and silence follow the order in use. Which other steps may move is a question for Abraham.",
    where: "Checkout on the phone, after the address is saved.",
    ifChanged: "Callers are asked about order texts before the delivery instructions.",
  },
  phoneUnitRequiredOn: {
    what: "On (default, today): an address that the directory lists with units must type a unit number. Off: it gets the approved question instead (if this address has a unit number, press 1; if not, press 2), and no unit marks the order Unit not verified.",
    where: "Checkout on the phone, the address steps.",
    ifChanged: "Callers at those addresses can go on without a unit; staff see Unit not verified.",
  },
  phoneAddressLookupOn: {
    what: "On (default): where the directory lookup may run, checkout first looks up the address by the caller's phone number. Off: the address steps start with the house number.",
    where: "Callers checking out by phone.",
    ifChanged: "Callers are offered their address from the directory or not.",
  },
  phoneErrorLine: {
    what: "The recording slot said when a phone step fails on our side (a database or server problem). Default tech_error, today's line.",
    where: "Any call where a step fails.",
    ifChanged: "Callers hear the chosen line instead of today's technical problem line.",
  },
  phoneErrorAction: {
    what: "What the phone does after that line: hang up (default, after the goodbye lines), ring the operator, voicemail or the main menu. If the next step fails again in the same call, the call ends.",
    where: "Any call where a step fails.",
    ifChanged: "Callers are sent to the chosen place instead of being hung up on.",
  },
  phoneUnknownStepLine: {
    what: "The recording slot said when the phone is asked for a step that does not exist (for example an old link after a change). Default went_wrong, today's line.",
    where: "Rare: calls that reach a step that no longer exists.",
    ifChanged: "Callers hear the chosen line instead.",
  },
  phoneUnknownStepAction: {
    what: "Where the phone goes after an unknown step: the main menu (default), the operator, voicemail or hang up.",
    where: "Rare: calls that reach a step that no longer exists.",
    ifChanged: "Callers go to the chosen place instead of the main menu.",
  },
  hotlineVoiceRate: {
    what: "How fast the computer voice says lines that have no recording: 1 is normal (today), 0.75 is a quarter slower, 1.5 is half again as fast. Recorded lines and household names (their own speed) are not changed.",
    where: "Every call: lines not yet recorded, and the parts said live.",
    ifChanged: "Callers hear those lines faster or slower.",
  },
  hotlineVoice: {
    what: "The computer voice that says every line with no recording on the hotline (one of the Chirp3 HD voices Twilio accepts, the same kind as Puck). Blank means today's voice, Puck. Recorded lines keep their recordings.",
    where: "Every call: lines not yet recorded, and the parts said live.",
    ifChanged: "Callers hear another voice for lines that have no recording, next to the recordings made in Puck.",
  },
  phoneBalloonList: {
    what: "The order of the 12 recorded jumping balloons on the phone list and which of them are read. Each balloon keeps its own name and item number; its key follows its place in the order. Blank means the list as recorded (Soft Hop is 1 and so on to Bounce Blast 12).",
    where: "Callers on the jumping balloons list (bookings).",
    ifChanged: "Callers hear the balloons in the new order and press the new keys; a balloon that is off is not read.",
  },
  ringExtraRoutes: {
    what: "For each added extension, which line's phones it rings (the same ring list, ring times and voicemail box as that line). Not set (default): not connected. How callers reach an added extension is a question waiting for Abraham, so no caller reaches one yet.",
    where: "The phone, once Abraham chooses how callers reach added extensions.",
    ifChanged: "Once callers can reach it, the extension rings that line's phones.",
  },
  ringExtraLines: {
    what: "Extensions the Owner added on Phone settings, one per line as number | name. They need Claude to connect them (their ring list, the key callers press and their voicemail box) before they ring.",
    where: "Phone settings > Add an Extension. Not used on calls yet.",
    ifChanged: "The list on Phone settings changes; calls do not change until Claude connects the new extension.",
  },
  ringName9: {
    what: "The name of the key 9 voicemail box (feedback and comments) shown in alerts. Blank uses \"Feedback and Comments\".",
    where: "Staff only: in voicemail alert texts and emails and in the Admin voicemail list.",
    ifChanged: "New alerts show the new name. Callers do not hear it.",
  },
});

/* ---------- Bookkeeping (deeper explanations) ---------- */
const BOOKS: Record<string, Explanation> = {
  solaFeePercent: {
    what: "The percent Sola (the card processor) keeps from each card payment. It is used only to estimate the fee and the amount that lands in the bank.",
    where: "Staff only: Bookkeeping, Payment fees and payouts, and the bank-match step. Customers never see it and are never charged it.",
    source: "Copy it from your monthly Sola statement (the processing rate line).",
    calculation: "Estimated fee = payment × this percent ÷ 100, plus the fixed fee per payment below. Estimated deposit = payment minus the estimated fee.",
    example: "A $300.00 payment at 2.9 percent plus 30 cents: 300 × 2.9 ÷ 100 = $8.70, plus $0.30 = $9.00 fee, so about $291.00 is expected in the bank.",
    ifChanged: "Fee estimates and expected deposits are worked out with the new rate from then on, so the bank match looks for different amounts. Payments already taken are not changed.",
  },
  solaFeeCents: {
    what: "The fixed fee in cents that Sola keeps from each card payment, on top of the percent. 30 means 30 cents.",
    where: "Staff only: Bookkeeping, Payment fees and payouts, and the bank-match step.",
    source: "Copy it from your Sola statement (the per-transaction fee).",
    calculation: "Added once to every payment's estimated fee: payment × percent ÷ 100 + this amount.",
    example: "Ten payments of $100.00 at 2.9 percent plus 30 cents: each fee is $2.90 + $0.30 = $3.20, so $32.00 in fees and $968.00 expected in the bank.",
    ifChanged: "Changes the estimated fee and expected deposit for each payment from then on. Nothing is charged to anyone.",
  },
  bookReminderDays: {
    what: "How many days before a due date (a bill, a sales tax filing or an estimated tax payment) the reminder shows on the Bookkeeping overview.",
    where: "Staff only: Bookkeeping overview, Reminders list.",
    source: "Your own choice. 7 means one week ahead.",
    calculation: "A reminder shows when today is on or after the due date minus this many days.",
    example: "With 7, a $450.00 insurance bill due March 15 shows under Reminders from March 8.",
    ifChanged: "A bigger number shows reminders earlier; a smaller number shows them later. Due dates themselves do not change.",
    askAccountant: true,
  },
  bookOpeningCashCents: {
    what: "The money in the business bank account on the day the books start, in cents. 1250000 means $12,500.00.",
    where: "Staff only: the balance sheet and cash reports in Bookkeeping.",
    source: "The bank statement balance on the opening date below.",
    calculation: "Cash on any later day = this opening amount + money received − money paid out since the opening date.",
    example: "Opening cash $12,500.00, then $3,000.00 of rentals paid and $800.00 of bills paid: the balance sheet shows $14,700.00 cash.",
    ifChanged: "Every balance sheet and cash figure moves by the same difference. Set it once, from the bank statement, and ask your accountant before changing it later.",
    askAccountant: true,
  },
  bookOpeningDate: {
    what: "The day the books start. Money before this date is not counted; the opening cash above is the balance on this day.",
    where: "Staff only: the balance sheet and cash reports in Bookkeeping.",
    source: "Usually the first day of the month or year you start keeping the books here, matching a bank statement.",
    calculation: "Reports add up money received and paid from this date onward.",
    example: "Opening date January 1 with $12,500.00: a $200.00 payment on December 30 is not counted; one on January 2 is.",
    ifChanged: "Moving the date adds or removes earlier money from every report, so the opening cash must match the new date. Ask your accountant first.",
    askAccountant: true,
  },
  glChartApprovedBy: {
    what: "The name of the accountant who approved the list of bookkeeping accounts (the chart of accounts: income, expenses, bank, and so on).",
    where: "Staff only: Bookkeeping, General ledger (the full record of every bookkeeping entry). The ledger stays in set-up mode until this and the date are filled in.",
    source: "Your accountant, after reviewing the account list.",
    calculation: "Not a number. The ledger only checks that it is filled in.",
    example: "Example: \"Approved by Jane Cohen, Certified Public Accountant\". Until then, entries can be drafted but the ledger shows that it is not set up.",
    ifChanged: "Clearing it puts the ledger back into set-up mode. It does not erase entries.",
    askAccountant: true,
  },
  glChartApprovedOn: {
    what: "The date the accountant approved the list of bookkeeping accounts.",
    where: "Staff only: Bookkeeping, General ledger.",
    source: "The date on your accountant's approval.",
    calculation: "Not a number. The ledger only checks that it is filled in.",
    example: "Example: 2027-01-05. Kept with the approval name for your records.",
    ifChanged: "Clearing it puts the ledger back into set-up mode.",
    askAccountant: true,
  },
  glFiscalYearStartMonth: {
    what: "The month the business's bookkeeping year starts (1 = January). Yearly reports and year-end closing use it.",
    where: "Staff only: Bookkeeping reports for \"this year\" and the year-end close.",
    source: "Your accountant or your tax return (most small businesses use January).",
    calculation: "\"This year\" runs from the first day of this month to the day before it comes round again.",
    example: "With 1, the 2027 year is January 1 to December 31, 2027: a $5,000.00 profit in December counts in 2027. With 7, the same December falls in the year July 2027 to June 2028.",
    ifChanged: "Every yearly total is regrouped. Never change it after a year has been closed without your accountant.",
    askAccountant: true,
  },
  glAccountingMethod: {
    what: "Cash or accrual. Cash counts money when it is actually received or paid; accrual counts it when it is earned or owed.",
    where: "Staff only: profit and loss and the other Bookkeeping reports.",
    source: "Your accountant decides, to match how the business files taxes.",
    calculation: "Cash: a rental counts on the day payment comes in. Accrual: it counts on the rental day, even if unpaid.",
    example: "A $500.00 rental on December 30, paid January 3: cash method puts $500.00 in January; accrual puts it in December.",
    ifChanged: "Reports move income and expenses between months and years. Change it only with your accountant.",
    askAccountant: true,
  },
  glBaseCurrency: {
    what: "The currency every amount in the books is kept in. US dollars.",
    where: "Staff only: every Bookkeeping amount.",
    source: "Fixed: the business works in US dollars.",
    calculation: "No conversion is done.",
    example: "$1,000.00 is stored as 100000 cents in US dollars.",
    ifChanged: "Do not change it. Amounts are not converted.",
  },
  glApprovalThresholdCents: {
    what: "Manual bookkeeping entries at or above this amount, in cents, need a second person to approve them before they count. Blank means every entry needs approval.",
    where: "Staff only: Bookkeeping, General ledger, when someone adds a manual entry.",
    source: "Your own choice, with your accountant's advice.",
    calculation: "An entry needs approval when its total is equal to or more than this amount.",
    example: "With 50000 ($500.00): a $120.00 correction posts at once; a $750.00 correction waits for a second person.",
    ifChanged: "A lower amount means more entries wait for approval; a higher amount lets bigger entries post without a second look.",
    askAccountant: true,
  },
};

/* ---------- Everything else ---------- */
const OTHER: Record<string, Explanation> = {
  smsForwardEnabled: {
    what: "Sends the Owner a copy of every text message a customer sends to the hotline.",
    where: "Staff only: the copy goes to the forwarding phone below. Customers notice nothing.",
    ifChanged: "Off: incoming texts are still saved in Admin, Messages, but no copy is sent.",
  },
  smsForwardPhone: {
    what: "The phone number that gets the copies of incoming customer texts. Blank uses the Owner's phone.",
    where: "Staff only: customers never see this number or know a copy was sent.",
    ifChanged: "Copies go to the new number from the next incoming text.",
  },
  vmBoxRules: {
    what: "Voicemail box choices made on the Voicemail Boxes page: which box each key uses, each box's greeting for open, after hours, Shabbos and Yom Tov, its seconds of silence, whether the MP3 goes with its alert emails and texts, and boxes removed from the list (their messages are kept). Blank means today's rules.",
    where: "Callers leaving a voicemail, and the new-message alerts.",
    ifChanged: "Edited on Phone > Voicemail Boxes. The next caller and the next alert follow the new choices.",
  },
  voicemailMms: {
    what: "Attaches the voicemail recording as a sound file to the voicemail alert text (a picture message), so it can be played from the phone.",
    where: "Staff only: in voicemail alert texts.",
    ifChanged: "Off: the alert text has only the details and a link to listen in Admin.",
  },
  keepSignedInOwner: {
    what: "Lets the Owner tick \"Keep this device signed in\" when signing in, so that computer or phone stays signed in until it is signed out or removed.",
    where: "Staff only: the Admin sign-in screen, and Staff > Sign-ins and devices.",
    ifChanged: "Off: the box does nothing for the Owner; each sign-in lasts the normal 12 hours.",
  },
  keepSignedInOffice: {
    what: "Lets the Secretary tick \"Keep this device signed in\" when signing in, so that device stays signed in until it is signed out or removed.",
    where: "Staff only: the Admin sign-in screen, and Staff > Sign-ins and devices.",
    ifChanged: "Off: the box does nothing for the Secretary; each sign-in lasts the normal 12 hours.",
  },
  signInPassTries: {
    what: "How many wrong passwords in a row lock a staff member's password sign-in for 15 minutes. 5 to start. A lower number locks out real staff sooner; a higher one makes guessing easier.",
    where: "Staff only: the Admin sign-in screen. The Owner (or someone the Owner allowed) can lift a lock at once with Lift Sign-In Lock in Staff.",
    ifChanged: "The next wrong password counts against the new number. Locks already running stay until they end or are lifted.",
  },
  depositOn: {
    what: "Whether a deposit confirms an order, with the rest due later. No to start: orders are paid as today.",
    where: "Settings > Deposit. Waits for Claude to connect it to payments.",
    ifChanged: "Yes: once connected, an order is confirmed when the deposit is paid.",
  },
  depositKind: {
    what: "Whether the deposit is a percent of the order total or a set amount.",
    where: "Settings > Deposit. Waits for Claude to connect it to payments.",
    ifChanged: "The deposit is worked out the other way.",
  },
  depositValue: {
    what: "The deposit: a percent of the order total (50 to start) or an amount. Never more than the order total.",
    where: "Settings > Deposit. Waits for Claude to connect it to payments.",
    ifChanged: "Customers pay more or less up front.",
  },
  depositBalanceDaysBefore: {
    what: "How many days before the delivery day the rest is due (0 = on the day).",
    where: "Settings > Deposit. Waits for Claude to connect it to payments.",
    ifChanged: "The rest is due earlier or later.",
  },
  jobsOff: {
    what: "Scheduled jobs the Owner turned off. Jobs that protect money or bookings always run.",
    where: "System status > Jobs.",
    ifChanged: "A job turned off stops running until it is turned on again.",
  },
  backupWeekday: {
    what: "The day the weekly backup is emailed. Sunday to start.",
    where: "The backup email (System status > Jobs).",
    ifChanged: "The backup comes on the new day.",
  },
  voicemailKeepDays: {
    what: "How many days deleted voicemails are kept before they are erased for good. 30 to start (7 to 365).",
    where: "Deleted voicemails (System status > Jobs).",
    ifChanged: "Deleted voicemails are erased sooner or later.",
  },
  jobFailureEmails: {
    what: "Who is emailed when a scheduled job fails three times. Blank: the Owner's email.",
    where: "Job failure emails (System status > Jobs).",
    ifChanged: "Failure emails go to the new addresses.",
  },
  businessHotline: {
    what: "The hotline number customers call. Blank uses (845) 777-7585.",
    where: "Settings > Business numbers. Where customers see it changes only once Claude connects it and Abraham approves.",
    ifChanged: "Nothing changes for customers until it is connected.",
  },
  infoAlertPhone: {
    what: "The old field for the cell phone that gets a text for each info@ email. It moved to Messages and Triggers, Owner Alerts, and this field is no longer used.",
    where: "Nowhere now (Owner Alerts has the number).",
    ifChanged: "Nothing. Change the number on Messages and Triggers, Owner Alerts.",
  },
  callbackCallerId: {
    what: "The number customers see when they are called back from the voicemail menu. Blank uses (845) 777-7585.",
    where: "Call-backs from the voicemail menu (off until approved). Waits for Claude to connect it.",
    ifChanged: "Customers see the new number on those calls.",
  },
  sharedNumbers: {
    what: "Other numbers the team shares, each with a name, kept in one list.",
    where: "Settings > Business numbers.",
    ifChanged: "The list changes; nothing is dialed or texted from it.",
  },
  orderNumberPrefix: {
    what: "Letters shown before every order number, like HU. None to start. The next order number is set on the same page and can only go up.",
    where: "Settings > Order number. Shown to customers only once Claude connects it and Abraham approves it.",
    ifChanged: "Nothing changes for customers until it is connected.",
  },
  rentalDeliveryWindow: {
    what: "The delivery window for whole rental days, like 9:00 AM – 12:00 PM. Blank uses 9:00 AM – 12:00 PM.",
    where: "Delivery and pickup lists, New booking, the order page and the paid order summary.",
    ifChanged: "Those places show the new window. Wording around it does not change.",
  },
  rentalPickupBy: {
    what: "The time the rental must be ready outside on the pickup day, like 9:00 AM. Blank uses 9:00 AM.",
    where: "Delivery and pickup lists, New booking, the order page and the paid order summary.",
    ifChanged: "Those places show the new time. Mutze Shabbos pickups keep their own time.",
  },
  rentalSameDayReuse: {
    what: "Whether a unit picked up in the morning can go out again the same day (Yes, as today).",
    where: "Stock for every booking. Waits for Claude to connect it.",
    ifChanged: "No: a unit is held through its pickup day too, so fewer are free that day.",
  },
  rentalPickupRules: {
    what: "For each weekday of delivery, when pickup is: the next open day (as today), the same day, or two open days later.",
    where: "Pickup dates on new bookings. Waits for Claude to connect it.",
    ifChanged: "New bookings delivered on that weekday get the chosen pickup day.",
  },
  rentalTypeTimes: {
    what: "An item type's own delivery window and pickup time. Blank uses the general times.",
    where: "Bookings of that item type. Waits for Claude to connect it.",
    ifChanged: "Bookings of that type show its own times.",
  },
  phoneBookAheadMonths: {
    what: "How many months ahead a caller can book by phone. 3 to start (1 to 24). Staff in Admin have no limit.",
    where: "Callers choosing a date on the phone (Catalog > Item types).",
    ifChanged: "Callers can pick dates further ahead or not as far. Waits for the phone line to be connected to it.",
  },
  phoneBookAheadDays: {
    what: "A number of days ahead to use instead of the months (blank uses the months; 1 to 730).",
    where: "Callers choosing a date on the phone (Catalog > Item types).",
    ifChanged: "The last day callers can book is that many days from today. Waits for the phone line to be connected to it.",
  },
  phoneBookEarliestDays: {
    what: "The earliest day a caller can book by phone, in days from today. 0 to start (today, as now; 0 to 60).",
    where: "Callers choosing a date on the phone (Catalog > Item types).",
    ifChanged: "Callers can't book closer than that many days. Waits for the phone line to be connected to it.",
  },
  phoneBookWindowByCategory: {
    what: "Each category's own booking window on the phone: months or days ahead and the earliest day. Blank uses the general numbers.",
    where: "Callers choosing a date for that category (Catalog > Item types).",
    ifChanged: "That category's dates on the phone follow its own numbers. Waits for the phone line to be connected to it.",
  },
  signInCodeTriesPerDay: {
    what: "How many wrong sign-in codes (texted or emailed) in 24 hours lock a staff member's code sign-in for 24 hours. 20 to start. Drivers sign in by code only.",
    where: "Staff only: the Admin sign-in screen. The Owner (or someone the Owner allowed) can lift a lock at once with Lift Sign-In Lock in Staff.",
    ifChanged: "The next wrong code counts against the new number. Locks already running stay until they end or are lifted.",
  },
  customReports: {
    what: "Reports the Owner made on the Reports page: each starts from a built-in report, with chosen columns in a chosen order, a status filter, and who may download it. The Owner may always download every report.",
    where: "Staff only: the Reports page and the Excel or CSV downloads.",
    ifChanged: "The Reports page lists the reports at once; a report turned off cannot be downloaded.",
  },
  depositWordsDraft: {
    what: "The Owner's draft of the words customers read about a deposit and the balance due. Customers never see a draft.",
    where: "Staff only: Settings, Deposit.",
    ifChanged: "Nothing changes for customers until Abraham approves the words and the deposit is connected.",
  },
  depositWords: {
    what: "The approved deposit words (the draft after Abraham's OK). Empty to start.",
    where: "Customers: the payment page and the receipt, once the deposit is connected. Set in Settings, Deposit.",
    ifChanged: "Once the deposit is connected, customers read the new words.",
  },
  orderPrefixWordsDraft: {
    what: "The Owner's draft of how customers see the order number with its prefix. Customers never see a draft.",
    where: "Staff only: Settings, Order Number.",
    ifChanged: "Nothing changes for customers until Abraham approves the words and the prefix is connected.",
  },
  orderPrefixWords: {
    what: "The approved words for how customers see the order number (the draft after Abraham's OK). Empty to start.",
    where: "Customers: texts, emails, the payment page and receipts, once the prefix is connected. Set in Settings, Order Number.",
    ifChanged: "Once the prefix is connected, customers see the order number this way.",
  },
  customBookReports: {
    what: "Bookkeeping reports the Owner made on Bookkeeping, Reports: each starts from a built-in bookkeeping report, with chosen columns in a chosen order.",
    where: "Staff only: Bookkeeping, Reports, and the Excel or CSV downloads. Whoever may use Bookkeeping may download them.",
    ifChanged: "The list shows at once; a report turned off cannot be downloaded.",
  },
  booksAgingDays: {
    what: "Where each \"days late\" group ends in the aging reports. Empty = today's 30, 60, 90 (1-30, 31-60, 61-90, 90+).",
    where: "Staff only: Bookkeeping, Invoices, Bills I owe and the aging report. Set in Bookkeeping, Settings.",
    ifChanged: "The aging groups show with the new days at once. No entry changes.",
  },
  booksCountyTowns: {
    what: "Towns added to the list the sales tax report uses to find the county of a delivery, one county per line (\"Rockland: Hillcrest, Pomona\"). Empty = the built-in list only; a town on no list shows as \"Orange (check)\".",
    where: "Staff only: Bookkeeping, Sales tax report and the county on booking payments. Set in Bookkeeping, Settings.",
    ifChanged: "New payments get the county at once, and the sales tax report puts earlier \"Orange (check)\" payments from those towns in their county.",
    askAccountant: true,
  },
  booksOptionsAccountantOk: {
    what: "The Books options the Owner ticked that the accountant said OK for. An option that changes how tax is counted works only with its tick.",
    where: "Staff only: Bookkeeping, Settings, Books Options.",
    ifChanged: "Untick: that option goes back to today's behavior.",
    askAccountant: true,
  },
  booksCancelFeeTax: {
    what: "A cancelled booking whose card money is kept as a cancellation fee: its sales tax stays counted as collected (today), or comes out of the tax collected (with the accountant's OK).",
    where: "Staff only: Bookkeeping, the sales tax report and the books of a cancelled booking. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "Only cancellation fees kept after the change; earlier ones stay as booked.",
    askAccountant: true,
  },
  booksEstimatedTax: {
    what: "The estimated income tax reminders: a person's dates (Apr, Jun, Sep 15 and Jan 15, today), a C-Corporation's (Apr, Jun, Sep, Dec 15) or none. Needs the accountant's OK.",
    where: "Staff only: Bookkeeping, Overview reminders. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The reminders show the new dates at once.",
    askAccountant: true,
  },
  booksMoveDueDates: {
    what: "A sales tax or estimated tax due date on a Saturday, Sunday or a listed government holiday moves to the next business day in the reminders. Off to start.",
    where: "Staff only: Bookkeeping, Overview reminders. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The reminders show the moved date and say why.",
    askAccountant: true,
  },
  booksGovHolidays: {
    what: "Government holidays, one per line (2027-07-05 Independence Day (observed)). Used only when due dates move off weekends and holidays.",
    where: "Staff only: Bookkeeping, Overview reminders. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "A due date on one of these days moves to the next business day.",
  },
  booksCountyTownsAll: {
    what: "Every town the sales tax report knows, one county per line, edited by the Owner (add, remove or move a town). Empty = the original built-in list.",
    where: "Staff only: Bookkeeping, the sales tax report and the county on booking payments. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "New payments get the county at once, and the sales tax report reads every booking's county again from its address.",
    askAccountant: true,
  },
  salesTaxByCounty: {
    what: "Off (today): the delivery zone's rate, else the business-wide rate. On: an order with no zone rate pays its delivery county's sales tax rate from the Owner's list. Needs the accountant's OK.",
    where: "Customers: the sales tax on every new price (phone, New Booking, payment link, invoice). Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "New prices only; orders already priced keep their tax.",
    askAccountant: true,
  },
  salesTaxCountyRates: {
    what: "Each county's sales tax percent (and its New York reporting code), one per line, like Rockland: 8.375. Used only when sales tax by the delivery county is on.",
    where: "Customers: the sales tax on new prices outside a zone with its own rate. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "New prices only.",
    askAccountant: true,
  },
  booksFilesBackup: {
    what: "Off (today): receipts, bills and tax-exempt certificates are not in the weekly backup (download them any time in Bookkeeping, Settings). Weekly: the backup email carries a zip of them, or a link when it is too big.",
    where: "Staff only: the Owner's weekly backup email. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The next weekly backup carries the files.",
    askAccountant: true,
  },
  booksReuseExemptCert: {
    what: "Off (today): each tax exempt booking needs its own certificate. Same number: the customer's certificate with the same exempt number is attached. Any: the customer's latest certificate. Needs the accountant's OK.",
    where: "Staff: the order's tax exempt box, the delivery block and the certificate form sent to the customer. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "Only bookings marked tax exempt after the change.",
    askAccountant: true,
  },
  booksSolaFees: {
    what: "Estimate only (today): Sola fees are estimated from the rate; real fees typed by hand. Monthly: a form on the Sola fees tab adds each month's total from the statement, once a month.",
    where: "Staff only: Bookkeeping, Sola fees tab. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The monthly form shows or hides; entries already made stay.",
  },
  booksSolaMatchTolerance: {
    what: "Empty or 0 (today): a Sola deposit matches only at the exact estimate. An amount like 1.00: it matches within that amount; the difference is offered as a Sola fee.",
    where: "Staff only: Bookkeeping, Bank and card matching. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The next match (statement upload or Match Again) uses it; lines already matched stay.",
  },
  booksSolaBatchDays: {
    what: "1 (today): a Sola deposit is matched to one day's card payments. 2 or 3: to the payments of up to that many days in a row, with their refunds.",
    where: "Staff only: Bookkeeping, Bank and card matching. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The next match uses it; lines already matched stay.",
  },
  booksQuickbooksAccounts: {
    what: "The account each part goes to in the QuickBooks files (Desktop IIF and the Online journal). Empty (today): Checking, Rental Income for rentals, delivery, services and tips, and the entry type for the rest.",
    where: "Staff only: the QuickBooks downloads in Bookkeeping, Reports. Set in Bookkeeping, Settings, Books Options.",
    ifChanged: "The next QuickBooks download uses the new names.",
  },
  booksBankMatchDays: {
    what: "How many days apart a bank line and a booked entry of the same amount can be and still match. 5 to start (1 to 30).",
    where: "Staff only: Bookkeeping, Bank and card, Match. Set in Bookkeeping, Settings.",
    ifChanged: "The next match uses the new days. Lines already matched stay matched.",
  },
  books1099Cents: {
    what: "The yearly amount paid to a person from which a 1099 is needed. Empty = the law's amount ($600 through 2025, $2,000 from 2026). Used only when the accountant's OK is ticked.",
    where: "Staff only: Bookkeeping, Staff and 1099, and the 1099 report. Set in Bookkeeping, Settings.",
    ifChanged: "The 1099 list marks people by the new amount.",
    askAccountant: true,
  },
  books1099AccountantOk: {
    what: "Shows the accountant said OK to the Owner's 1099 amount. Without it the law's amount is used.",
    where: "Staff only: Bookkeeping, Settings.",
    ifChanged: "Off: the law's 1099 amount is used again.",
    askAccountant: true,
  },
  booksSalesTaxFrequency: {
    what: "How often sales tax is filed: every quarter (New York's periods, today) or once a year (only when New York State assigned it). Once a year needs the accountant's OK.",
    where: "Staff only: Bookkeeping, Sales Tax tab, the reports and the reminders. Set in Bookkeeping, Settings.",
    ifChanged: "The Sales Tax tab, the reports and the reminders show one period from March to February, due March 20.",
    askAccountant: true,
  },
  booksTaxAccountantOk: {
    what: "Shows the accountant said OK to filing sales tax once a year. Without it the quarterly periods are used.",
    where: "Staff only: Bookkeeping, Settings.",
    ifChanged: "Off: the quarterly periods are used again.",
    askAccountant: true,
  },
  pronunciations: {
    what: "Words the live voice says differently from how they are written, for example Chanukah said \"Hanukkah\" and Chol Hamoed said \"Hola moed\" (today's two).",
    where: "Callers: the live voice on the phone line, once Claude connects the list. Set in Phone, Pronunciation.",
    ifChanged: "Once connected, the live voice says each word that is on the new way. Recordings do not change.",
  },
  statusLists: {
    what: "The order of the order statuses, delivery stages, unit statuses and unit conditions, which are turned off, and entries added by the Owner. Statuses the system sets stay on.",
    where: "Staff only: the Orders filter, the driver's buttons on Deliveries, and Equipment units. Set in Settings, Statuses.",
    ifChanged: "The lists show in the new order at once. A stage turned off hides its button; an added entry waits until Claude connects it.",
  },
  signInLockMinutes: {
    what: "How many minutes a staff member's password sign-in stays locked after too many wrong passwords in a row. 15 to start (5 to 120).",
    where: "Staff only: the Admin sign-in screen. Set on the Staff page, Sign-In Rules.",
    ifChanged: "Locks that start after the change last the new number of minutes. Locks already running stay as they are.",
  },
  signInCodeMinutes: {
    what: "How many minutes a texted or emailed sign-in code works. 10 to start (5 to 30).",
    where: "Staff only: the sign-in code text or email says how long it works. Set on the Staff page, Sign-In Rules.",
    ifChanged: "Codes sent after the change work for the new number of minutes.",
  },
  signInCodeTries: {
    what: "How many wrong tries one sign-in code allows before a new code is needed. 5 to start (3 to 10).",
    where: "Staff only: the Admin sign-in screen. Set on the Staff page, Sign-In Rules.",
    ifChanged: "The next try on any code counts against the new number.",
  },
  signInSessionHours: {
    what: "How many hours a normal Admin sign-in lasts before signing in again. 12 to start (1 to 24). A device kept signed in is not affected.",
    where: "Staff only: every Admin screen. Set on the Staff page, Sign-In Rules.",
    ifChanged: "Sign-ins after the change last the new number of hours. Turning off Keep signed in for a role shortens its kept sign-ins to this number.",
  },
  signInCodeSends: {
    what: "How many sign-in codes (texted or emailed) one person can ask for in 10 minutes. 5 to start (3 to 10).",
    where: "Staff only: the Admin sign-in screen. Set on the Staff page, Sign-in Rules.",
    ifChanged: "The next code asked for counts against the new number.",
  },
  signInWays: {
    what: "Which ways each role may sign in: password, emailed code, texted code. To start: the Secretary all three, delivery drivers texted code only. Locked: the Owner may always use every way.",
    where: "Staff only: the Admin sign-in screen. Set on the Staff page, Sign-In Rules.",
    ifChanged: "A way taken from a role stops working for it at the next sign-in. People already signed in stay signed in.",
  },
  keepSignedInDriver: {
    what: "Lets delivery drivers tick \"Keep this device signed in\" when signing in, so their phone stays signed in until it is signed out or removed.",
    where: "Staff only: the Admin sign-in screen, and Staff > Sign-ins and devices.",
    ifChanged: "Off: the box does nothing for drivers; each sign-in lasts the normal 12 hours.",
  },
  newDeviceAlertOn: {
    what: "Sends the Owner an alert when anyone signs in to Admin from a computer or phone that never signed in before: who, when, the device and about where.",
    where: "Staff only: an alert email (and text once texting is approved). On Shabbos and Yom Tov it waits until they end.",
    ifChanged: "Off: no alert; every sign-in is still listed in Staff > Sign-ins and devices.",
  },
  missedCallAlerts: {
    what: "Sends the Owner an alert when a caller hangs up or is sent to voicemail without reaching anyone.",
    where: "Staff only: an alert text or email.",
    ifChanged: "Off: missed calls are still in the Admin call log, but no alert is sent.",
  },
  incomingTextEmail: {
    what: "Sends an email copy of every text message a customer sends to the hotline.",
    where: "Staff only: the Owner's email inbox.",
    ifChanged: "Off: no email copies; texts stay in Admin, Messages.",
  },
  smsHelpReplyEnabled: {
    what: "Kept from an earlier set-up and not in use now. The automatic answer to a customer who texts HELP is always sent, with the approved words.",
    where: "Nowhere at the moment: nothing reads this switch.",
    ifChanged: "No effect. The HELP answer keeps going out, as phone carriers require.",
  },
  smsHelpText: {
    what: "Kept from an earlier set-up and not in use now. The words of the HELP answer come from the approved texting wording, not from here.",
    where: "Nowhere at the moment: nothing reads this text.",
    ifChanged: "No effect. To change the HELP answer, ask for it to be changed with the Owner's approval of the exact words.",
  },
  supportPhone: {
    what: "A support phone number kept for customer messages. Blank uses the standard hotline and office numbers.",
    where: "Not shown to customers at the moment.",
    ifChanged: "No effect until a message is set up to use it.",
  },
  deliveryFeeKjCents: {
    what: "The delivery fee for Kiryas Joel, in cents. 1000 means $10.00.",
    where: "Customers booking a Kiryas Joel address: on the phone order total, the payment link, the receipt and the staff New booking screen.",
    ifChanged: "New orders use the new fee. Orders already placed keep the fee they were given. Sales tax is worked out on the fee too.",
    askAccountant: true,
  },
  deliveryZoneList: { what: "The delivery zones from the Google map as a list: each one on or off (off = kept, but not used), the order (when a house is in two zones, the one with the Kiryas Joel prices wins, then the higher one on the list), and whether it uses the Kiryas Joel prices or the outside Kiryas Joel prices.", where: "Delivery settings > Delivery Prices by Map Area.", ifChanged: "The next price quoted (phone, website, New booking) follows the new list. Orders already made keep their price." },
  deliveryMapUrl: { what: "The Google My Maps map the zone shapes come from. Empty = today's map.", where: "Delivery settings > Map, Line and Counties.", ifChanged: "The next Reload the map reads the new map. Your names, order and prices are kept for zones with the same name." },
  zoneLineMeters: { what: "A house within this many meters of a zone line counts as on the line and gets the lower price. Today: 10.", where: "Delivery settings > Map, Line and Counties.", ifChanged: "Houses near a line are priced the new way from the next quote." },
  deliveryCounties: { what: "Outside every zone, we deliver only to houses in these counties. Empty = Orange County, NY only (today).", where: "Delivery settings > Map, Line and Counties.", ifChanged: "A house outside every zone in a county not on the list is told we do not deliver there." },
  deliveryFeeAreaCents: {
    what: "The delivery fee for the nearby towns (for example Monroe and Highland Mills), in cents. 1500 means $15.00.",
    where: "Customers booking an address in a nearby town: phone order total, payment link, receipt and New booking.",
    ifChanged: "New orders use the new fee; orders already placed keep theirs.",
  },
  deliveryExtraItemCents: {
    what: "The amount for \"Add $5 for each extra item\", in cents (500 means $5.00). Only used while the switch for each extra item is on: then every item after the first in the same order adds this amount to its one delivery charge. Ocean balls never count, and an extra paddle boat uses the extra boat amount instead.",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts, while the switch is on.",
    ifChanged: "New orders use the new amount; orders already placed keep theirs.",
  },
  deliveryExtraItemOn: {
    what: "\"Add $5 for each extra item\" for all items (Abraham, Nov 27, 2026): off by default. On: every item after the first in the same order adds the extra item amount to its one delivery charge.",
    where: "The delivery charge on the phone (and the spoken \"for each additional item\" line), New booking, the payment page, invoices and receipts.",
    ifChanged: "New orders are priced with or without the extra item amount; orders already placed keep theirs.",
  },
  deliveryBounceKjCents: {
    what: "The one delivery charge for an order with bounce houses (and no laser tag) inside the Kiryas Joel line, in cents (1000 means $10.00), however many bounce houses (Abraham, Nov 27, 2026).",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts; the website delivery text.",
    ifChanged: "New orders use the new price; orders already placed keep theirs. Change the website and phone delivery text too, if the price in it changes.",
  },
  deliveryBounceOutCents: {
    what: "The one delivery charge for an order with bounce houses (and no laser tag) outside Kiryas Joel, in cents (1500 means $15.00).",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts; the website delivery text.",
    ifChanged: "New orders use the new price; orders already placed keep theirs.",
  },
  deliveryLaserKjCents: {
    what: "The one delivery charge for an order with laser tag inside the Kiryas Joel line, in cents (1500 means $15.00), however many sets. An order with laser tag and other items pays this price.",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts; the website delivery text.",
    ifChanged: "New orders use the new price; orders already placed keep theirs.",
  },
  deliveryLaserOutCents: {
    what: "The one delivery charge for an order with laser tag outside Kiryas Joel, in cents (2000 means $20.00).",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts; the website delivery text.",
    ifChanged: "New orders use the new price; orders already placed keep theirs.",
  },
  deliveryPaddleKjCents: {
    what: "The delivery charge for the first paddle boat inside the Kiryas Joel line, in cents (1000 means $10.00), when the order has no other items (with other items, the order's own charge counts instead).",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts.",
    ifChanged: "New orders use the new price; orders already placed keep theirs.",
  },
  deliveryPaddleOutCents: {
    what: "The delivery charge for the first paddle boat outside Kiryas Joel, in cents (1500 means $15.00), when the order has no other items.",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts.",
    ifChanged: "New orders use the new price; orders already placed keep theirs.",
  },
  deliveryExtraBoatOn: {
    what: "Whether each extra paddle boat adds the extra boat amount to the order's one delivery charge (on by default, Abraham, Nov 27, 2026). Example: 3 boats in Kiryas Joel = $10 + $5 + $5 = $20.",
    where: "The delivery charge on the phone (and the spoken \"for the second item\" / \"for each additional item\" lines), New booking, the payment page, invoices and receipts.",
    ifChanged: "Off: extra boats add nothing. New orders only.",
  },
  deliveryExtraBoatCents: {
    what: "The amount each extra paddle boat adds to the order's delivery charge, in cents (500 means $5.00).",
    where: "The delivery charge on the phone, New booking, the payment page, invoices and receipts.",
    ifChanged: "New orders use the new amount; orders already placed keep theirs.",
  },
  deliveryFeeOutsideCents: {
    what: "The delivery fee for the rest of Orange County, outside the colored map areas, in cents. 2000 means $20.00.",
    where: "Customers booking an address farther out in Orange County.",
    ifChanged: "New orders use the new fee; orders already placed keep theirs.",
  },
  paidConfirmedLine: {
    what: "The line a customer sees after paying by payment link, right above their order (order number, dates, items, total paid and any balance). It shows only once the card payment is really recorded on the order (Sola's notice or Sola's own report), never before; until then the page shows the order and keeps checking for up to one minute. Now \"Thank you, your payment was received and your order is confirmed.\"",
    where: "Customers coming back from the secure card page to the thank-you page (/paid).",
    ifChanged: "Customers see the new line on their next payment. Customer words: publishing needs the Owner's \"I approve these exact words\"; Undo puts back the version before.",
  },
  payClosedReopenNotice: {
    what: "The notice a customer sees on a payment link when Shabbos and Yom Tov are back to back. The link then opens again on the next working day (or the first day of Chol Hamoed) when customer service opens. {day} becomes that day (\"Tuesday, April 13th\") and {time} the time (\"9:00 AM\"). Empty until Abraham approves the words; until then the Shabbos and Yom Tov notice above shows.",
    where: "The payment link page, from the cut-off until the link opens again.",
    ifChanged: "Customers read the new words with the day and time filled in.",
  },
  payClosedNotice: {
    what: "The notice a customer sees instead of the card form when they open a payment link from 15 minutes before candle lighting on Erev Shabbos or Erev Yom Tov until the phone opens again after (the same times as the phone). It starts as a short placeholder, \"Payments are closed at this time.\", which is waiting for Abraham's own words.",
    where: "Customers who open a payment link (text or email) during that time, on the review-and-pay page.",
    ifChanged: "The new words show on the pay page right away. Payment stays closed in that window either way; only the notice changes. Blank: the placeholder shows.",
  },
  payShabbesNotice: {
    what: "The words a customer sees on a payment link from the Erev Shabbos cut-off until Shabbos ends, with no pay button (Abraham's words, Nov 29, 2026). {start} becomes the time Shabbos ends (Rabbeinu Tam) and {end} one hour later, like \"5:41 PM\". A new line (\\n) starts a new line on the page, as before \"A good Shabbos!\".",
    where: "Customers who open a payment link (text or email) from the Friday cut-off until Mutze Shabbos.",
    ifChanged: "The new words show on the pay page right away. The times stay automatic. The link still opens at Shabbos end for one hour either way. Yom Tov keeps its own notice (Payment link: notice on Shabbos and Yom Tov).",
  },
  seasonalJoinConfirmOn: {
    what: "Whether a number that joins the seasonal offers gets the sign-up confirmation text Abraham approved on Nov 27, 2026 (once, right away, also on Shabbos). The wording itself is in Hotline prompts, Texts and emails. It was set in the code (on) until Nov 28, 2026.",
    where: "Customers who join by pressing 1 on Line 8 after paying, by replying JOIN to the catalog text, or by replying YES after the website sign-up box.",
    ifChanged: "Off: they are still signed up exactly the same way, but no confirmation text goes out. On: the text goes out once per number, never a second time.",
  },
  staffPromoMode: {
    what: "Whether the staff promo sign-up box on an order page shows a Preview mark. \"owner_preview\" shows the mark while Abraham reviews the box; \"live\" removes it. The box itself, its three lines and the confirmation text stay exactly as approved.",
    where: "Owner and Secretary, on each order page (the promo sign-up box). Customers do not see this setting.",
    ifChanged: "The Preview mark on the box shows or goes away. Nothing is sent and nobody is signed up by changing it.",
  },
  liveRefundsOn: {
    what: "Live refunds: whether the Refund button on an order sends real money back to the customer's card (Stripe phone payments and Sola website payments). Off: only test (sandbox) refunds work. It was set in the code (off) until Nov 27, 2026.",
    where: "The Owner, on the order page (Refund). The customer gets the money back on their card.",
    ifChanged: "On: a refund on an order goes to the real card. Off: the Refund button says live refunds are off. With the safety check on, turning it on needs a fresh code and typed words.",
  },
  invoiceEmailOn: {
    what: "Whether the Email to customer button on an invoice sends the customer a link to view and print it (the wording Abraham approved on Nov 15, 2026). It was set in the code (on) until Nov 27, 2026.",
    where: "Staff with Bookkeeping, on an invoice page. The customer gets the email with the invoice link.",
    ifChanged: "Off: the button says emailing invoices is turned off; the customer link can still be copied and sent by hand.",
  },
  itemTypes: {
    what: "What each category and laser tag item is (laser tag, laser add-on packs, paddle boats, ocean balls, jumping balloons; and for laser items: a maze with 6 or 4 guns, or a 6 or 4 gun set). Until Nov 27, 2026 this was worked out only from words in the names. Anything not set here is still worked out from the name, exactly as before.",
    where: "Staff on New booking (mazes, add-on packs, ocean balls under a balloon). The phone and the prices still work it out from the names until they are connected to this list.",
    ifChanged: "New booking treats the item as the type chosen. Renaming an item no longer changes what it is once its type is set here.",
  },
  deliveryPromoOn: {
    what: "Turns on the free-delivery offer: Kiryas Joel free and the nearby towns $10.00 between the start and end dates below. The farther area keeps its price.",
    where: "Customers booking during the offer dates: the delivery line on their order total.",
    ifChanged: "On: new orders within the dates get the lower delivery fee. Off: normal fees.",
  },
  deliveryPromoStart: {
    what: "The first day of the free-delivery offer (year-month-day, Eastern time). Blank means it starts at once.",
    where: "Customers booking during the offer.",
    ifChanged: "The offer begins on the new day.",
  },
  deliveryPromoEnd: {
    what: "The last day of the free-delivery offer. Blank means no end date.",
    where: "Customers booking during the offer.",
    ifChanged: "The offer ends after the new day.",
  },
  laserThirdSetHalfOn: {
    what: "Laser tag: every third set added to an order is half price (full sets and extra gun sets are counted separately). It adds together with the other offers: the half price is in the set price, and other offers are worked out on top (Abraham, Nov 26, 2026).",
    where: "Callers adding laser tag sets on the phone, the order total, the payment link, and New booking.",
    ifChanged: "Off: every set is full price. Orders already placed keep their price.",
  },
  offerThuSunOn: {
    what: "Offer: keep the rental Thursday to Sunday for 1.5 times the price, picked up Monday.",
    // Deep check Nov 30 06:00 A31: the phone never offers it (a phone booking is always picked up the next day)
    where: "New booking only: staff tick Thursday to Sunday for a Thursday booking. The phone does not offer it (a phone booking on a Thursday is picked up Friday, one day's price), and the website does not either.",
    ifChanged: "On: New booking shows the Thursday to Sunday choice and gives the offer to qualifying new orders. Off: no such choice. Offers never combine with each other. The phone does not change either way.",
  },
  offerFourthSundayOn: {
    what: "Offer: rent three Sundays and the fourth Sunday is free (delivery is still charged).",
    where: "Customers booking several Sundays.",
    ifChanged: "On: qualifying new orders get the free Sunday. Offers never combine.",
  },
  offersIntro: {
    what: "The line at the top of the Admin Offers page.",
    where: "Staff only: the Offers page.",
    ifChanged: "Staff see the new line. Customers never see it.",
  },
  catalogTextPicture1: {
    what: "The first catalog picture sent when a customer asks for the catalog by text (sent with the catalog words).",
    where: "Customers who press 8 and choose the catalog by text.",
    ifChanged: "The next catalog text uses the new picture. Blank sends the words only. Edited on the Catalog page.",
  },
  catalogTextPicture2: {
    what: "The second catalog picture, sent as its own message right after the first.",
    where: "Customers who ask for the catalog by text.",
    ifChanged: "The next catalog text uses the new picture. Blank sends only the first message.",
  },
  catalogTextItems: {
    what: "The catalog pictures sent by text, in order, each with its own words.",
    where: "Customers who ask for the catalog by text.",
    ifChanged: "Edited on the Catalog email and text page; the next catalog text follows the new list.",
  },
  catalogTextMissingAt: {
    what: "The last time a customer asked for the catalog by text while no catalog pictures were set. Filled in by the system.",
    where: "Staff only: a warning on the Catalog email and text page.",
    ifChanged: "Nothing to change by hand.",
  },
  catalogName: {
    what: "The catalog's name, added to the subject of the catalog email.",
    where: "Customers who ask for the catalog by email.",
    ifChanged: "The next catalog email uses the new name in its subject.",
  },
  catalogAutoAttach: {
    what: "Attaches the catalog file to the catalog email automatically.",
    where: "Customers who ask for the catalog by email.",
    ifChanged: "Off: the email goes without the catalog file attached.",
  },
  catalogEmailSubjectText: {
    what: "The subject line of the catalog email. Blank uses the approved subject.",
    where: "Customers who ask for the catalog by email.",
    ifChanged: "The next catalog email uses the new subject. Customer words: needs the Owner's approval of the exact text.",
  },
  catalogEmailBodyText: {
    what: "The words of the catalog email. Blank uses the approved words. {Catalog Name} is filled in automatically.",
    where: "Customers who ask for the catalog by email.",
    ifChanged: "The next catalog email uses the new words. Customer words: needs the Owner's approval of the exact text.",
  },
  musicStaffWait: {
    what: "The songs, in order, that callers hear while staff phones ring.",
    where: "Callers waiting to be connected to staff.",
    ifChanged: "Edited on the Music page. The next waiting caller hears the new songs; blank means the song \"2 Phone Holding Music\" when it is uploaded (with the hold music switch on).",
  },
  musicPlaceRules: {
    what: "The rules for each music place, set on the Music page: whether the chosen songs play in the order shown or shuffled, each song's volume there (percent, 100 = as uploaded), and how it plays: like a radio or from the start, the start song, seconds of quiet first, a line between songs every few minutes, and (waiting for staff only) minutes of music before a line and the voicemail. It also keeps each place's name, whether it is on, and the places the Owner added (these need Claude to connect them to the phone). Blank means today's: the radio, in order, full volume, no lines and no limit of its own.",
    where: "Callers waiting with music (waiting for staff, connecting to the payment line).",
    ifChanged: "Edited on the Music page. The next song a waiting caller hears follows the new rules.",
  },
  musicPayConnect: {
    what: "The songs callers hear while the card payment line is being connected.",
    where: "Callers paying by card on the phone.",
    ifChanged: "Edited on the Music page. Blank means no music there.",
  },
  handPriceOn: { what: "When on, the Owner can set an order's rentals amount by hand on the order page, with a reason that is kept in Activity, and take it back. Delivery and sales tax are still added. Only before any payment; nothing is charged or refunded.", where: "General Settings > Price on an Order by Hand; then each order's page.", ifChanged: "Off: the box is hidden and no one can set a price by hand; prices already set by hand stay until taken back.", askAccountant: true },
  emailLook: { what: "The look of every email: the main color (business name, links, bottom line), the button color, the line under the logo, the background around the email, the logo on or off and its size, and the text size.", where: "General Settings > Email Look.", ifChanged: "The next email that goes out has the new look. The words, the signature and the unsubscribe footer do not change." },
  emailSignature: {
    what: "The signature at the bottom of emails to customers. Blank uses the approved signature.",
    where: "Customers: every email from the business.",
    ifChanged: "New emails carry the new signature. Customer words: needs the Owner's approval.",
  },
  emailMailingAddress: {
    what: "The mailing address printed at the bottom of promotional emails (the law requires one in marketing emails).",
    where: "Customers who get promotional emails.",
    ifChanged: "New promotional emails show the new address.",
  },
  nameSpeakingRate: {
    what: "How fast the phone voice says household names live. 1 is normal speed; 1.1 is 10 percent faster.",
    where: "Callers hearing their name read back on the phone.",
    ifChanged: "A higher number speaks names faster; a lower number slower. Allowed from 0.5 to 2.",
  },
  smsRepeatDays: { what: "When a customer texts a keyword that has an auto-reply and already got that same reply within this many days, the reply is not sent again; the text shows in their messages as \"ignored - repeat within 30 days\". Each reply can have its own time on the Text auto-replies page; this is the time for those that do not. STOP, HELP, START, UNSTOP and JOIN are always answered.", where: "Text auto-replies (incoming texts).", ifChanged: "Repeat keyword texts are answered again sooner or later." },
  messageTemplates: { what: "The list on Messages and triggers > Templates: the order of the driver texts, which are turned off, and your own templates (their approved words and any draft waiting).", where: "The driver's list of texts on Deliveries; your own templates once a trigger sends them.", ifChanged: "Drivers see the new list on their next page. Only approved words are ever sent; a turned-off text is kept and can be turned on again." },
  messageDates: { what: "For each text and email that has a date: the English date only (as today), or the English and the Hebrew date side by side.", where: "Messages and triggers > Dates.", ifChanged: "The next message of that kind shows the date that way. With the Hebrew date a text counts 70 characters per part instead of 160, so it can take more parts." },
  ownerAlertRoutes: { what: "For each alert to the Owner (a delivery problem, a job that failed, a late payment and the others): on or off, by email, text or both, and which staff also get it; and the cell number that gets every info@ email by text.", where: "Messages and triggers > Owner alerts.", ifChanged: "The next alert goes the new way. Alerts about money always stay on and always keep the email to the Owner." },
  messageTriggers: { what: "Your own triggers on Messages and triggers > Triggers: when a text or email should go out (for example the day before delivery), to whom, by text, email or both, with which of your templates, and after how long.", where: "Nothing yet: each one shows Needs Claude to connect until the code to send it is added.", ifChanged: "Nothing is sent by a trigger of your own until Claude connects it; the list is kept so it is ready." },
  joinInviteOn: { what: "The JOIN invitation by text: one separate text per customer who gets order texts and is not on promotions, inviting them to reply JOIN. Off today.", where: "Sent by the every-3-hours job, only in the promo sending hours, once per customer.", ifChanged: "On: customers start getting the invitation (with the words saved on Campaigns). Off: no more invitations." },
  promoStartHour: { what: "The earliest hour a promotional text goes out, in the customer's own time (8 AM today). It can be later, never earlier than 8 AM.", where: "Campaigns and every promotional text.", ifChanged: "A text before this hour waits until it." },
  promoEndHour: { what: "The hour promotional texts stop, in the customer's own time (9 PM today). It can be earlier, never later than 9 PM.", where: "Campaigns and every promotional text.", ifChanged: "A text after this hour waits until the next morning." },
  orderStopGapDays: { what: "The first order text a number gets ends with \"Reply STOP to opt out.\", and so does the first one after this many days without an order text.", where: "Order and payment texts to customers.", ifChanged: "The STOP line comes back sooner (fewer days) or later (more days). It is never left off the very first text." },
  helpReplyText: { what: "The words sent when a customer texts HELP (or one of your extra HELP words). They must name Hup Up Attractions, the phone (845) 777-7585 and the email, and say how to stop. Empty = today's reply.", where: "The reply to HELP. Twilio answers the word HELP itself, so the same words must also be set in the Twilio Console (Needs Claude to connect).", ifChanged: "Your extra HELP words get the new reply at once; the word HELP gets it once the Twilio Console is set the same." },
  extraStopWords: { what: "More words that mean STOP, one per line. A text that is only one of these words stops every text to that number, with the one opt-out confirmation.", where: "Texts customers send to the hotline.", ifChanged: "More (or fewer) words stop texts. STOP and the other standard words always work." },
  extraHelpWords: { what: "More words that mean HELP, one per line. A text that is only one of these words gets the HELP reply.", where: "Texts customers send to the hotline.", ifChanged: "More (or fewer) words get the HELP reply. HELP and INFO always work." },
  extraNopromoWords: { what: "More words that mean NOPROMO, one per line: promotions stop, order texts keep coming.", where: "Texts customers send to the hotline.", ifChanged: "More (or fewer) words stop promotions only." },
  emailAutoReplyWho: { what: "Who gets your email automatic replies from info@: anyone whose email is really from them (today), only senders whose email server signs their emails, only our customers' email addresses, only the addresses and domains on your list, or nobody.", where: "Email automatic replies on Settings > Automatic Replies (the built-in Catalog reply has its own switch).", ifChanged: "From the next email, only those senders get an automatic reply. Every email still reaches the inbox." },
  ownerCodeEmail: { what: "The email address that gets the Owner's sign-in code when the Owner's staff account has no email saved. Blank: today's address.", where: "Sign in > Email me a code, for the Owner.", ifChanged: "The next Owner code by email goes to the new address." },
  fullJobsEveryHours: { what: "How often the full set of jobs runs (release ended holds, Sola sweep, voicemail safety net, held promotional texts and more): every 3 hours today. A run that was missed is caught up at the next 5-minute call.", where: "System status > Jobs.", ifChanged: "From the next run, the full jobs run at the new period. Fewer hours wake the free database more often." },
  schedulerCron: { what: "How often the free Cloudflare scheduler calls the website: every 5 minutes (today) or every 3 hours. Held texts, phone hang-up checks, address re-checks and the Sola watch need the 5-minute calls; the full jobs run every 3 hours either way.", where: "The scheduler Worker on Cloudflare (set at each live build).", ifChanged: "From the next live build the Worker calls the site at the new timing." },
  emailAutoReplyTrustCatalog: { what: "When on, the built-in Catalog email reply (subject Catalog) goes only to the senders chosen in \"who gets email replies\". Off: as today, anyone whose email is really from them.", where: "The Catalog reply to info@.", ifChanged: "From the next email, the catalog is sent only to those senders." },
  emailAutoReplyTrusted: { what: "Email addresses (name@example.com) and whole domains (example.com) that may get your email automatic replies, one per line.", where: "Used only when \"who gets them\" is set to the list.", ifChanged: "From the next email, only these senders get an automatic reply." },
  smsCatalogRepeatDays: { what: "When a customer texts for the catalog and we already sent it to that number by text within this many days, it is not sent again (the text is logged in their messages).", where: "The catalog auto-reply on the Text auto-replies page.", ifChanged: "The catalog can be texted again sooner or later." },
  phoneExtraBalloonsOn: { what: "Turn this on to let phone callers add more than 12 balloons.", where: "The jumping balloons list on the phone (key 1).", ifChanged: "Off (the default): the phone offers its 12 balloons only; staff and the website can book every balloon. On: nothing changes yet, because the phone words for the 13th balloon and up still need Abraham's OK; they play only after he approves them." },
  payStartMinutes: { what: "When the customer starts paying on the payment link (presses the pay button), the hold restarts with this many minutes, so they can pay without pressure. It never makes the time shorter.", where: "Every payment link (phone and website).", ifChanged: "Customers get more or fewer minutes once they start paying." },
  payAddMinutes: { what: "How many minutes the \"add more time\" button on the payment link adds each time it is pressed.", where: "The payment link page, when time is almost up.", ifChanged: "Each press adds a different number of minutes." },
  payAddMaxUses: { what: "How many times a customer can press the \"add more time\" button on one payment link. After that the button goes away. A declined card gives the uses back.", where: "The payment link page.", ifChanged: "Customers can add time more or fewer times." },
  payAddWarnMinutes: { what: "The \"add more time\" button shows when this many minutes or fewer are left on the payment link.", where: "The payment link page.", ifChanged: "The button shows earlier or later." },
  phoneClosingMinutes: { what: "How many minutes before shkiah (sunset in Monroe, NY 10950) the phone closes orders and card payments on Erev Shabbos and Erev Yom Tov. New callers from then hear the closed greeting; a caller in the middle of an order hears the closing line, their order is held, and the call ends. 16 is 1 minute before candle lighting.", where: "Every Erev Shabbos and Erev Yom Tov, on the phone line.", ifChanged: "The phone closes earlier or later before Shabbos and Yom Tov." },
  closingLinkZman: { what: "After Shabbos or Yom Tov, the zman the closing line's payment link opens after: rabbeinu_tam (the reopen time in the Jewish calendar settings, 72 minutes after shkiah) or tzeis (nightfall, the regular Mutze Shabbos zman). The spoken end time and the end of the hold are counted from it.", where: "The closing line before Shabbos and Yom Tov, and the call-back line after.", ifChanged: "The end time callers hear, and how long their order stays held, move to the other zman." },
  phoneMenuNoKeyEnd: { what: "When the main menu has played its plays with no key (the phone timers above), what happens: hangup ends the call (today), operator rings key 0's ring list, voicemail goes to the voicemail box chosen below.", where: "Callers who press nothing on the main menu.", ifChanged: "Silent callers on the main menu are rung through or sent to voicemail instead of the call ending." },
  phoneMenuNoKeyEndLine: { what: "The recording slot played first when the main menu ends with no key: no_input_final today. Type another slot name from Hotline prompts, or none for no line. The words of each slot are edited and approved in Hotline prompts.", where: "Callers who press nothing on the main menu.", ifChanged: "Another line, or none, before the ending." },
  phoneNoKeyLine: { what: "The recording slot played when a screen (not the main menu) gets no key, before the screen plays again: no_choice today (\"We did not get your choice. Please try again.\"). none plays nothing.", where: "Every key screen but the main menu.", ifChanged: "Callers hear another line, or none, when they press nothing." },
  phoneNoKeyEnd: { what: "When a screen has had no key for the seconds in the phone timers (one minute), what happens: hangup ends the call, operator rings key 0's ring list, voicemail goes to the voicemail box chosen below, menu goes back to the main menu. A screen's own value below wins.", where: "Every key screen but the main menu.", ifChanged: "Silent callers are rung through, sent to voicemail or back to the main menu instead of the call ending." },
  phoneNoKeyEndLine: { what: "The recording slot played first at that ending: no_input_final today. none plays nothing.", where: "Every key screen but the main menu.", ifChanged: "Another line, or none, before the ending." },
  phoneNoKeyVoicemailBox: { what: "The voicemail box used when a no-key or wrong-key ending is voicemail: main, or an extension's box by its key (2, 4, 5, 6, 8, or 9 for comments).", where: "Only when an ending above is voicemail.", ifChanged: "Those messages go to another box." },
  phoneScreenTiming: { what: "A screen's own no-key values, one screen a line, for example: cart: wait=8, end=120, line=no_choice, ending=menu, endline=none. wait = seconds to wait for a key (2 to 30), end = seconds with no key before the ending (20 to 600), line = the no-key line, ending = hangup, operator, voicemail or menu, endline = the line before the ending. Leave out what should follow the defaults. The screen names are those in Phone screens.", where: "The screens listed.", ifChanged: "Only those screens wait or end differently. Empty: every screen uses the defaults above." },
  phoneWrongKeyLine: { what: "The recording slot played when a caller presses a key that does nothing on that screen: not_valid today (\"Sorry, that is not a valid selection.\"), then the same screen. none plays nothing.", where: "Every key screen.", ifChanged: "Callers hear another line, or none, after a wrong key." },
  phoneWrongKeyLimit: { what: "How many wrong keys in a row a caller can press before the ending below. 0 (today) = no limit: the screen just plays again. A right key starts the count again.", where: "Every key screen.", ifChanged: "After that many wrong keys the caller is rung through, sent to voicemail, sent to the main menu or the call ends." },
  phoneWrongKeyEnd: { what: "What happens when the wrong-key limit is reached: hangup ends the call, operator rings key 0's ring list, voicemail goes to the voicemail box chosen below, menu goes back to the main menu.", where: "Only when the limit above is more than 0.", ifChanged: "Another ending after too many wrong keys." },
  phoneKeypadOnly: { what: "The spoken questions that skip speaking and go straight to typing on the keypad: name, email, or both (comma between). Empty (today): callers say their answer, or press 9 to type. Each keypad question is a recording slot (ask_name_keypad, ask_email_keypad) that waits for Abraham's OK; until it is approved the live line asks as today and only preview calls use keypad only.", where: "The checkout questions on the phone.", ifChanged: "Callers type that answer instead of saying it." },
  phoneTermsTries: { what: "How many times the rental terms question is asked (after no key or a wrong key) before the terms_required line and the end of the call. 2 today.", where: "Callers checking out on the phone, when the rental terms are on.", ifChanged: "Callers get more or fewer tries to press pound and agree." },
  phoneSmsConsentNoKey: { what: "What no key means on the order texts question: no (today: no texts, checkout goes on) or repeat (the no-choice line and the question once more, then no). It can never mean yes: texting needs the caller's own key press (the law), so that choice is locked.", where: "Callers checking out on the phone.", ifChanged: "Silent callers are asked once more before it counts as no." },
  phoneCardOptionNoKey: { what: "What no key means on the card payment offer (box 140: stay on the line to pay by card, or press 0 for a payment link): card (today: on to the card payment line) or link (the payment link steps).", where: "Callers at payment when a card payment on the phone is offered.", ifChanged: "Silent callers get the payment link instead of the card line." },
  phonePayChoiceNoKey: { what: "What no key means on the choice \"press 1 to pay now by card, press 2 for a payment link\": link (today) or card.", where: "Callers at payment, when that choice is offered.", ifChanged: "Silent callers go to the card payment instead of the link." },
  phoneWaitOutLines: { what: "On these lines, a staff call that ends early (rejected, key 2, busy) is waited out with ringing until its full ring time, before the next call; the others move on at once. Ring keys: 2, 4, 5, 6, 8 and 0 (4 is customer service, today the only one). Empty: no line waits.", where: "Callers being rung through to staff.", ifChanged: "On the lines listed, callers hear ringing for the full ring time even when a staff phone declines quickly." },
  phoneVmAccessCode: { what: "The keys staff press while the general voicemail greeting (main menu key 9) plays, to reach voicemail by phone: star 7 4 today. Star and 1 to 4 digits; it is never announced to callers.", where: "Staff only, on the general voicemail.", ifChanged: "Staff press the new code; the old one no longer works." },
  phoneWrongKeyEndLine: { what: "A recording slot played after the wrong-key line when the limit is reached, before the ending: none today.", where: "Only when the limit above is more than 0.", ifChanged: "An extra line before the ending." },
  closingLinkOpenAfterMinutes: { what: "How many minutes after the zman above the closing line's payment link opens. It then stays open for the payment link's minutes after Shabbos or Yom Tov (two hours); the end of that time is the end time callers hear and the end of the hold.", where: "The closing line before Shabbos and Yom Tov.", ifChanged: "The end time callers hear moves by the same minutes." },
  phoneHangupCheck1Minutes: { what: "When a caller hangs up in the middle of a phone card payment, Sola is checked for that payment this many minutes later. Found = the order is paid as usual.", where: "Phone card payments (Sola PhonePay) that ended with the caller hanging up.", ifChanged: "The first check runs earlier or later (the free 5-minute timer runs it within about 5 minutes of this time)." },
  phoneHangupCheck2Minutes: { what: "Sola is checked again this many minutes after the hang-up. Still not paid: the order's hold is released and the items are back in stock. The order stays held until then.", where: "The same orders.", ifChanged: "Items of an unfinished phone payment are held longer or shorter." },
  phoneHangupBackupMinutes: { what: "One last Sola check this many minutes after the hang-up, in case Sola was down. A charge found on an order already released books the same order again if everything is still free, and the Owner is emailed (rebooked, or not available: needs care or a refund). Never refunded automatically. Then the order is not checked again.", where: "The same orders.", ifChanged: "The backup check runs earlier or later." },
  phoneCardStopMinutes: { what: "In these last minutes before the Shabbos or Yom Tov cut-off, the phone starts no new card payment: the caller keeps the order held and gets the payment link instead, which opens again after Shabbos or Yom Tov.", where: "The phone line's card payment (Sola PhonePay or Stripe).", ifChanged: "Card payments on the phone stop earlier or later before Shabbos. 0 lets them run until the cut-off." },
  payReopenWindowMinutes: { what: "A payment link sent before the Shabbos or Yom Tov cut-off and not paid stays held over Shabbos or Yom Tov, and works again for this many minutes after it ends (Rabbeinu Tam after Shabbos). Then the link expires and the items are released unless it was paid.", where: "Every payment link, and the closed notice on the payment page ({start} and {end}).", ifChanged: "The link stays open longer or shorter after Shabbos or Yom Tov, and the notice's end time changes with it." },
  savedCardWaitsForSola: { what: "Open question for Abraham (card statuses, Dec 2, 2026). When on, a charge to a saved card that Sola approves is Card Approved until it is found in Sola's records (checked right away, then every few minutes), like every other Sola card payment; a second charge is refused while one waits.", where: "The Owner's Charge Saved Card on an order (staff only).", ifChanged: "Off (the default): the charge is counted as paid at once, as before. On: counted once Sola's records show it; then the customer gets the usual payment received text and email, as for any Sola payment found in Sola's records." },
  cardApprovedShowPaid: { what: "Abraham's words (Dec 2, 2026): \"Card Approved means Paid, but not confirmed in Sola.\" When on, the payment line of a Card Approved order on the staff screens says \"Paid (Card Approved)\" instead of \"Card approved · waiting for Sola\". The money is still not counted or booked until Sola's records show the sale.", where: "The orders list, the Dashboard and the order page (staff only). Customers do not see this.", ifChanged: "Off (the default): \"Card approved · waiting for Sola\". On: \"Paid (Card Approved)\". Nothing else changes." },
  linkPayVoidPhoneCharges: { what: "Decision D30 (Abraham, Nov 29, 2026): when a phone card payment could not be confirmed and the customer then pays by the payment link, the phone charges that could not be confirmed are voided in Sola, so the customer is never charged twice.", where: "Sola (the void) and the Owner's email; each one is written on the order. Customers get no message.", ifChanged: "Off (the default): nothing is voided; the Owner gets an email listing each phone charge that would be voided, to check in Sola. On: they are voided in Sola right away and the Owner is emailed the result." },
  payYomTovIntoShabbosNotice: { what: "Open question for Abraham (U24 / V36): when Yom Tov runs into Shabbos, or Yom Kippur falls on Shabbos (for example Shavuos Jun 11-12, 2027; Yom Kippur Sep 30, 2028), which closed notice the payment link shows. Either way the link opens again after Shabbos for the same window.", where: "The payment link page while payments are closed (customers see it).", ifChanged: "yomtov (the default, today's rule): the Yom Tov closed notice. shabbos: Abraham's Shabbos notice, with the time the link opens again and closes." },
  cardApprovedVerifyRef: { what: "Payments deep check (Dec 2, 2026) item 3. When on, a customer coming back from Sola's card page is marked Card Approved (items held longer) only when Sola itself knows that Sola reference, approved, for this booking's invoice. Anyone with the payment link could otherwise add a made-up reference to the link and keep the items held.", where: "The /paid page after Sola's card page (customers see no change).", ifChanged: "Off (the default, today): the reference in the link is used as it is. On: checked in Sola first; an unknown reference is logged and nothing is held. A real payment is still found by the Sola watch every 5 minutes either way." },
  cardApprovedMaxPerOrder: { what: "Payments deep check (Dec 2, 2026) item 3. The most different Sola references that can mark one booking Card Approved.", where: "The /paid page after Sola's card page.", ifChanged: "0 (the default, today): no limit. 1 is recommended: a second, different reference is logged and holds nothing." },
  unmatchedPhoneChargeReport: { what: "Payments deep check (Dec 2, 2026) item 1. Sola PhonePay charges of the last 24 hours (Invoice empty or a phone number) that are not recorded on any order, any phone try, the books or the activity log are emailed to the Owner, each once, with the calls that had a try of that amount within 20 minutes. Nothing is voided, refunded or recorded by it.", where: "The Owner's email (phone payment check route). Checked while the system is in use (about every 10 minutes) and every 3 hours.", ifChanged: "Off (the default, today): no such email. On (recommended): one email per new charge found." },
  voidNoInvoiceAfterDecline: { what: "Payments deep check (Dec 2, 2026) item 6. When unconfirmed phone charges are voided after a link payment (decision D30), a sale with no invoice of the same amount in the time of a phone try recorded declined is treated as that caller's charge. It could also be a walk-in sale typed in Sola's site.", where: "Sola (the void) and the Owner's email. Only matters while the D30 void switch is on.", ifChanged: "On (the default, today): voided too. Off (recommended): only a charge carrying the caller's number is voided; the no-invoice sale is listed in the Owner's email to check." },
  payLinkAmountCheck: { what: "Payments deep check (Dec 2, 2026) item 9. A payment through Sola's card page for less than the link asked (for example the amount typed over on the card page) already puts the order in Needs attention and emails the Owner. With this on, that email also says the amount was probably changed on the card page.", where: "The Owner's \"paid less than the total\" email (staff only).", ifChanged: "Off (the default, today): the email as before. On: one more line. Also free: make the amount read only in Sola's PaymentSITE settings." },
  cardApprovedKeepMinutes: { what: "When Sola says a card was approved but the sale is not in Sola's records yet (Card Approved), the items stay held at least this many minutes while Sola is checked every few minutes. Nothing is counted as paid until Sola's records show it.", where: "The website, payment links and the Admin card page (back from Sola's card page).", ifChanged: "A longer or shorter wait. If the sale is still not found when the hold ends, the order is marked Needs staff attention (never released) and the Owner is emailed." },
  payDeclineMinutes: { what: "When a card is declined on the payment link, this many minutes are added to the hold right away, so the customer does not run out of time while trying again.", where: "Every payment link (Sola's declined notice).", ifChanged: "More or fewer minutes after a decline. 0 adds nothing." },
  deliveryPhotoRequired: { what: "When on, the driver (or staff) must add a photo of the stop with Add photo before pressing Delivered or Picked up.", where: "The Deliveries screen and the driver screen (staff only). Customers do not see this.", ifChanged: "Off (the default): Delivered and Picked up work without a photo, as today. On: without a photo of that stop the button says to add one first." },
  posItemPhotosOn: { what: "Shows each item's Catalog photo next to it in New booking's item list, so staff see what it is.", where: "New booking (staff only). The website and the phone do not change.", ifChanged: "On (the default): photos show, and an item without one shows \"No photo in Catalog\". Off: no photos, so the list is shorter and loads faster on a slow phone." },
  posAvailableSize: { what: "How big New booking shows the green \"N available\" number next to each item (red at 0).", where: "New booking (staff only). The website and the phone do not change.", ifChanged: "Large (the default) is as today. Medium or small make the item list shorter on a phone; the number and its color stay the same." },
  directorySuggestMax: { what: "How many households from the directory list New Booking suggests while you type a name, a phone number or an address. The best matches come first (the unit, ZIP and town you typed).", where: "New Booking, for the Owner only. Customers never see it.", ifChanged: "12 (the default): as before. A bigger number shows more households under the box; 5 to 50." },
  staffHoldMaxDays: { what: "The longest time staff can put an order on hold (New booking's \"Put on hold\", and Extend hold on an order). It is a safety limit, so a typo cannot hold items for years. 90 days at first.", where: "New booking and the order page (staff only). The phone and the website do not change.", ifChanged: "New holds and extensions can be up to the new number of days. Holds already set keep their end time." },
  posPayChoicesOff: { what: "The payment choices staff cannot use on New booking (cash, check, card, pay on delivery, payment link by text, put on hold). Change them with the ticks in the \"Payment choices\" box at the bottom of New booking (Owner only). At least one stays on.", where: "New booking (staff only). The phone, the website and the payment link page do not change.", ifChanged: "New booking shows only the ticked choices, and a booking with a switched-off choice is refused. Bookings already made are not changed." },
  customersDirectoryMatchesOn: { what: "When you search a phone number on the Customers list, also show the households in the directory list with that number (\"Also in the directory list\").", where: "The Customers list, for the Owner only. Customers never see it.", ifChanged: "On (the default): the matches show, as today. Off: only customers are shown; the directory list itself is not changed." },
  calendarSpansOff: { what: "The week lengths the Calendar does not offer (Week, 2 weeks, 4 weeks, 5 weeks). Change them with the ticks in the \"Week Lengths\" box at the bottom of the Calendar (Owner only). At least one stays on.", where: "The Calendar (staff only).", ifChanged: "The Calendar offers only the ticked lengths; a link to a switched-off length shows one week instead. Nothing else changes." },
  dashboardCardsOff: { what: "The Dashboard cards that are hidden (my tasks, inbox, texts that did not go out, the number cards, the charts, hotline calls, what callers ask for, upcoming orders). Change them with the ticks in the \"Cards shown\" box at the bottom of the Dashboard (Owner only). Warnings always show.", where: "The Dashboard (Owner only; customers never see it).", ifChanged: "The Dashboard shows only the ticked cards. Nothing is deleted; tick a card again to see it." },
  searchKindsOff: { what: "The kinds of results the Search page leaves out (orders, customers, emails, voicemails, calls). Change them with the ticks in the \"Kinds of results\" box on the Search page (Owner only).", where: "The Search page and the search bar on the dashboard (staff only; customers never see it).", ifChanged: "Searches show only the ticked kinds. Nothing is deleted; tick a kind again to see it." },
  ordersCsvColumnsOff: { what: "The columns left out of the Orders CSV download. Change them with the ticks in the \"CSV columns\" box on the Orders page (Owner only); the Order column always stays.", where: "The Download CSV button on the Orders page (staff only; customers never see it).", ifChanged: "The next CSV download has only the ticked columns. Nothing else changes." },
  payLinkReopenRule: { what: "When a payment link refused for Shabbos or Yom Tov works again. q21 (the starting value, today): right when the last closed day ends (Rabbeinu Tam), for the window set on Payments. next_working_day: when customer service hours start on the first open day after the closed days. The page then shows the Owner's reopen words (or the plain closed notice), never new words.", where: "The payment link page from the cut-off before Shabbos or Yom Tov until it opens again.", ifChanged: "next_working_day: the link stays closed until the next business morning. Locked for now: Admin refuses next_working_day until Abraham approves the phone's closing line for it, because the approved phone line says the link opens right after Shabbos." },
  phoneScreensEditorScope: { what: "What the Use the Phone screens editor switch covers. New (the starting value): the switch covers only the editor's new controls; changes made on Phone screens before December 2 play either way, as today. All: the switch covers every Phone screens change; with the switch off the phone plays exactly as built. Split: two switches, each on its own: this one for changes made before December 2, and Use the Phone screens editor for the new controls (the Owner's own screens and new key actions).", where: "Every phone screen with a change saved on Phone screens.", ifChanged: "All with the switch off: every Phone screens change stops reaching callers until the switch is turned on. Nothing saved is lost." },
  phoneScreensOldChangesOn: { what: "Whether the changes made on Phone screens before December 2 (line order, lines added or turned off, keys) reach callers. On (the starting value) as today. Only used when the editor switch covers is set to split.", where: "Every phone screen with a change saved on Phone screens before December 2.", ifChanged: "Off with split: those screens play exactly as built, while the new controls follow their own switch. Nothing saved is lost." },
  key7HoursSource: { what: "What a caller hears after pressing 7 on the main menu. Recording (the starting value, today): the approved customer service hours recording. Read customer service hours: the customer service hours from the Hours page, read out. Office: the office hours from the Hours page, read out. Both: customer service hours first, then office hours.", where: "Main menu key 7 on the phone line.", ifChanged: "Callers hear the chosen hours at once. The read options use the computer voice for any word that has no recording; their opening words stay empty until Abraham approves them." },
  key7CsIntro: { what: "Opening words before the customer service hours when key 7 reads them from the Hours page. Empty (the starting value): no opening words.", where: "Main menu key 7, only when it is set to read the customer service hours.", ifChanged: "Callers hear these words before the hours. They are customer words: publish them only after Abraham approves the exact text." },
  key7OfficeIntro: { what: "Opening words before the office hours when key 7 reads them from the Hours page. Empty (the starting value): no opening words.", where: "Main menu key 7, only when it is set to read the office hours.", ifChanged: "Callers hear these words before the office hours. They are customer words: publish them only after Abraham approves the exact text." },
  combinedUploadApproval: { what: "How Abraham approves combined recordings (one recording for a whole screen's fixed lines) before Hark uploads them. Each (the starting value, today): Abraham says y for every file on its own. Batch: the Combined Recordings page lists every file ready to upload with its screen, and one y covers the whole list. Uploading by itself when every line is ready is shown but locked until Abraham changes the rule.", where: "The Combined Recordings page in Admin (Phone screens). Nothing on the phone line changes and nothing is uploaded by this setting.", ifChanged: "Batch: the page shows the batch list and says one y covers it. A combined recording still plays only while it matches its lines; an out of date one never plays." },
  attractionMenuWordsMode: { what: "What main-menu key 2 (instructions) and key 6 (learn about our rentals) do when the Owner changes the list of attractions on Phone settings. as_today (the starting value): the new list is used once the menu line's approved words or its recording say exactly that list. none: an attraction added from a category is never offered; the three built-in ones work as today. draft_voice: while the menu line has no recording, the suggested words are read in the computer voice and the keys follow the new list (these words are not approved yet). approved_only: the new list is used only once the menu line has a recording that says it.", where: "Main-menu keys 2 and 6 on the phone, only when the attraction list on Phone settings is not the usual jumping balloons, laser tag and paddle boats.", ifChanged: "With the usual list nothing changes. draft_voice puts words Abraham has not approved on the phone line, so pick it only after he agrees. none and approved_only can keep today's three keys longer." },
  takenOldSlots: { what: "The older lines that offer the nearest free days when an item is taken (key 2 on the item taken menu: the day before, the day after, the nearest date before and after). as_today (the starting value): they play as today. retire: they are shown as Not Used in the Recordings library and never play; the newer approved line for each plays instead. fallback: the newer line plays once it has a recording, else the older one.", where: "The nearest days screen after an item is taken, and the Recordings library in Admin.", ifChanged: "Locked for now: no approved newer line replaces these five lines yet, so Admin refuses retire (callers would hear no choices) and fallback plays the older lines as today until the newer lines exist." },
  screenSafetyMode: { what: "What Make Live on Phone screens does with a change that could leave a caller stuck. block (the starting value, today): it refuses every such change (a screen with no lines, a main menu with no way out, a key that plays nothing and comes back, a key to a screen that no longer exists). block_critical: it refuses only the loops, the main menu with no way out and keys to a missing screen; a silent screen is only warned about. warn: the screen page warns and Make Live goes ahead.", where: "Make Live and the warnings on each Phone screens page. A key to a missing screen takes the caller to the main menu.", ifChanged: "block_critical or warn can put a silent screen or a loop on the phone line. Keys to an archived item, a removed recording or an extension that does not ring are refused in every answer." },
  voiceSwitchMode: { what: "Which voice each part of a call is in. puck_until_all (the starting value, today): a line with a recording plays it, a line with no recording is read by the computer voice (Puck unless changed on Phone settings), and a changing part such as a name, price or date plays the word recordings when every word has one, else the computer voice. achird_fixed_puck_live: lines and fixed pieces play their recordings, and every changing part is said by the computer voice (Puck). achird_everywhere: every part with no recording is said in Achird by the paid Google voice.", where: "Every phone call, on every line and changing part.", ifChanged: "achird_fixed_puck_live: names, prices and dates are always in the computer voice, even when recorded. achird_everywhere is refused unless the paid Google voice is already switched on on Hotline prompts, slots page, because the phone company cannot speak Achird and the Google voice costs money; it never turns that voice on." },
  phoneScreensEditorOn: { what: "Puts the Phone screens editor's new controls on the phone line: a pause after a line, and the other new choices as they are added. Changes already made live on Phone screens play either way.", where: "Every phone screen with one of these new choices saved.", ifChanged: "On: callers hear the new choices that are live on Phone screens. Off (the starting value): the phone line plays exactly as today. Turn it on first on the preview site." },
  payAddButtonOn: { what: "Shows the \"Need more time? Add 3 minutes\" button on the payment link when about a minute is left (Abraham's approved words; edit them on Settings > Wording).", where: "The payment link page.", ifChanged: "On: customers see the button when time is almost up. Off: no button (the start-paying and declined minutes still apply)." },
  phoneLinkHoldMinutes: {
    what: "How many minutes a payment link sent from the phone line holds the rentals for the caller.",
    where: "Callers who choose a payment link: the rentals stay reserved for this long while they pay.",
    ifChanged: "New links hold for the new time. The spoken and texted words say the time, so change those words too if they mention it.",
  },
  adminLinkHoldMinutes: {
    what: "How many minutes a payment link sent by staff from New booking holds the rentals.",
    where: "Customers who get a payment link from staff.",
    ifChanged: "New links hold for the new time.",
  },
  salesTaxPercent: {
    what: "The sales tax percent added to every order, including the delivery fee.",
    where: "Customers: the tax line on the phone total, payment link, receipt and invoice. Staff: Bookkeeping sales tax reports.",
    source: "The Orange County, New York rate (8.125 percent).",
    calculation: "Tax = (rentals + delivery fee) × this percent ÷ 100, rounded to the cent.",
    example: "A $200.00 rental plus a $15.00 delivery fee at 8.125 percent: $215.00 × 8.125 ÷ 100 = $17.47 tax, total $232.47.",
    ifChanged: "New orders are taxed at the new rate; orders already placed keep theirs.",
    askAccountant: true,
  },
  zoneKjPlaces: {
    what: "Place names that count as Kiryas Joel for the delivery fee, one per line.",
    where: "Customers whose address matches one of these names get the Kiryas Joel fee when the map areas cannot decide.",
    ifChanged: "Addresses with the added or removed names get a different delivery fee on new orders.",
  },
  zoneAreaPlaces: {
    what: "Town names that count as the nearby-towns zone for the delivery fee, one per line.",
    where: "Customers whose address is in one of these towns, when the map areas cannot decide.",
    ifChanged: "New orders in these towns get the nearby-towns fee.",
  },
  zoneCountyPlaces: {
    what: "Town names in the rest of Orange County, one per line, for the outside-zone delivery fee.",
    where: "Used only when no map service can place a house: the price then comes from the town the customer gave.",
    ifChanged: "New orders in these towns get the rest-of-Orange-County fee when the map services cannot answer.",
  },
  geoBackupCensusOn: {
    what: "Backup 1 for the address check: the free US Census Bureau address service.",
    where: "Every delivery address on the phone, the website and New booking, when the main map service fails or finds nothing.",
    ifChanged: "Off: the Census Bureau is not asked, so the next backup (or the town price) is used sooner.",
  },
  geoBackupOsmOn: {
    what: "Backup 2 for the address check: the free Open Street Map address service (at most one lookup a second).",
    where: "Every delivery address, only when the main service and backup 1 both fail or find nothing.",
    ifChanged: "Off: Open Street Map is not asked; when the others fail the price comes from the town name.",
  },
  addressRecheckEarlyMinutes: {
    what: "How often an address that was not confirmed is checked again at first, in minutes.",
    where: "Orders marked red Address not confirmed yet (order page, deliveries list, driver screen).",
    ifChanged: "Shorter: checked more often in the first part; longer: fewer checks.",
  },
  addressRecheckEarlyForMinutes: {
    what: "How long the first, more frequent checks go on, in minutes after the booking.",
    where: "Orders marked Address not confirmed yet. After this time the Owner gets one text if it is still not confirmed.",
    ifChanged: "The Owner text and the switch to the slower checks come earlier or later.",
  },
  addressRecheckLaterMinutes: {
    what: "How often the address is checked again after the first period, in minutes.",
    where: "Orders still marked Address not confirmed yet, or with an address problem.",
    ifChanged: "The later checks happen more or less often.",
  },
  ownerUsername: {
    what: "The Owner's sign-in username for Admin.",
    where: "Staff only: the Admin sign-in screen.",
    ifChanged: "The Owner signs in with the new username from then on.",
  },
  solaPhonePayOn: {
    what: "Lets callers pay by card on the phone through Sola PhonePay.",
    where: "Callers at checkout hear the choice to pay by card now.",
    ifChanged: "Off: callers only get a payment link.",
  },
  solaPhonePayOwnerOnly: {
    what: "Offers pay by card on the phone only to the test numbers below.",
    where: "Callers at checkout.",
    ifChanged: "On: other callers only get a payment link.",
  },
  solaPhonePayNumber: {
    what: "The Sola PhonePay phone number the system calls to take the card payment.",
    where: "Callers paying by card are connected to it.",
    ifChanged: "A wrong number breaks card payments on the phone. Change only on Sola's instruction.",
  },
  solaPhonePayBackup: {
    what: "Sola's backup PhonePay number, used if the main one does not answer.",
    where: "Callers paying by card.",
    ifChanged: "Change only on Sola's instruction.",
  },
  solaPhonePayDigits: {
    what: "The keys the system presses on the Sola call: waits, the merchant password and the amount.",
    where: "Callers paying by card (they hear Sola's voice, not these keys).",
    ifChanged: "Wrong keys stop payments from going through. Change only after a test call.",
  },
  solaPhonePayCustomDigits: {
    what: "The keys pressed for the Owner's custom charge from the Owner voicemail menu.",
    where: "Owner only: the Owner voicemail menu, key 7, when taking a custom card charge.",
    ifChanged: "Change only after a test call.",
  },
  solaPhonePayCustomCapCents: {
    what: "The highest custom charge the Owner can take by phone, in cents. 500000 means $5,000.00.",
    where: "Owner only: the custom card charge from the Owner voicemail menu.",
    ifChanged: "Charges above the new amount are refused.",
  },
  phonePayTriesPerCall: {
    what: "How many times a caller may try a card in one call.",
    where: "Callers paying by card whose card is declined.",
    ifChanged: "After this many tries the caller is offered a payment link instead.",
  },
  phonePayDeclinesBlockOn: { what: "Payments deep check (Dec 2, 2026) item 7. Turns on the declines limit: after this many card tries by phone that did not go through from one number in the block window, card by phone is blocked for that number (unlock in Admin > Card blocks) and the caller is offered the payment link. The Owner is emailed once.", where: "The hotline's card payment by phone.", ifChanged: "Off (the default, today): the declines limit is not enforced; only the calls-per-day limit is. On: the declines limit is enforced too." },
  phonePayDeclinesPerDay: {
    what: "How many card tries by phone that did not go through, from one number in the block window, before that number is blocked. Used only when \"Enforce the declines limit\" is on (Off by default).",
    where: "The hotline's card payment by phone.",
    ifChanged: "With the switch off: no effect. With it on: a lower number blocks sooner.",
  },
  phonePayCallsPerDay: {
    what: "How many calls with card tries one phone number may make in 24 hours.",
    where: "Callers paying by card.",
    ifChanged: "After this many, the caller is only offered a payment link. Protects against card testing.",
  },
  phonePayBlockHours: {
    what: "How many hours back the calls with card tries from one phone number are counted for the card block (24 as before).",
    where: "Callers paying by card on the phone.",
    ifChanged: "A longer window blocks repeat callers sooner; a shorter one lets them try again sooner. Numbers already blocked stay blocked until unlocked.",
  },
  phonePaySolaNoResultMinutes: {
    what: "When a caller is on Sola's payment line and Sola shows no result for this many minutes, we hang up the Sola line and the try counts as not gone through (3 as before).",
    where: "Callers paying by card on the phone.",
    ifChanged: "Shorter brings a stuck caller back sooner; too short can cut off a caller who is slow to type the card. Sola is checked once more before anything is said.",
  },
  phoneSaysDiscount: {
    what: "On (as today, Abraham, Nov 19, 2026): before payment, box 156 tells a caller with a discount the total, the discount and the new total. Off: the phone says only the total with the discount, and box 156 is not played.",
    where: "Callers booking by phone who have a discount.",
    ifChanged: "Calls from now on follow it. The discount itself is the same either way.",
  },
  phonePayEmailsOff: {
    what: "Which failed card tries on the phone email the Owner. Empty means every email goes, as before. Emails where a charge may have gone through always go.",
    where: "Owner emails about card payments by phone.",
    ifChanged: "The emails turned off are no longer sent; nothing changes for callers.",
  },
  phonePayDeclineHangupSeconds: {
    what: "After Sola says a card was declined, how many seconds to wait before hanging up the Sola call.",
    where: "Callers whose card is declined: so they do not hear Sola cut off mid-sentence.",
    ifChanged: "Too short cuts Sola off; too long adds silence.",
  },
  phoneOfferSecondDayOn: {
    what: "On: after an item's price the phone offers the next day too (key 2), when that day is open and the item is free. Off: the offer is not made. The price stays as the price rules set it.",
    where: "Callers booking an item by phone (Offers During the Call page).",
    ifChanged: "Callers hear the second-day offer or not.",
  },
  phoneOfferLaserSetOn: {
    what: "On: after a laser set is added the phone offers another set (key 9). Off: no offer.",
    where: "Callers booking laser tag by phone.",
    ifChanged: "Callers hear the another-set offer or not.",
  },
  phoneOfferSecondOneOn: {
    what: "On: after the first paddle boat is added the phone offers a second one (key 1) while another is free that date. Off: no offer.",
    where: "Callers booking paddle boats by phone.",
    ifChanged: "Callers hear the second-boat offer or not.",
  },
  phoneOfferOceanOn: {
    what: "On: after a jumping balloon is added the phone offers ocean balls (key 9) while a set is free that date. Off: no offer.",
    where: "Callers booking jumping balloons by phone.",
    ifChanged: "Callers hear the ocean balls offer or not.",
  },
  phoneOfferTakenOrder: {
    what: "The order of the two choices when an item is taken: closest sizes on key 1 and nearest days on key 2 (default, today), or nearest days first. The keys are said by one recorded line, so nearest days first is used only once that line's approved words or recording say it.",
    where: "Bookings on the phone, when the item asked for is taken on that date.",
    ifChanged: "Once the line says it, callers press 1 for the nearest days and 2 for the closest sizes.",
  },
  phoneOfferOceanItems: {
    what: "Which jumping balloons lead to the ocean balls offer on the phone. All checked (default) is today: every jumping balloon. An unchecked one is added without the offer.",
    where: "Bookings on the phone, after a jumping balloon is added.",
    ifChanged: "Only the checked balloons are followed by the ocean balls offer.",
  },
  phoneOfferOceanRepeat: {
    what: "How often the ocean balls offer is made: once, after the first jumping balloon of the call (default), or after every jumping balloon.",
    where: "Callers booking jumping balloons by phone.",
    ifChanged: "Callers booking several balloons hear the offer once or each time.",
  },
  phoneOfferLaserMaxSets: {
    what: "The most laser sets the another-set offer goes up to on one booking (1 to 3; default 3). The third set is offered only while the half-price switch is on.",
    where: "Callers booking laser tag by phone.",
    ifChanged: "The offer stops sooner (1: never offered).",
  },
  phoneOfferNearestBefore: {
    what: "When an item is taken and the caller asks for the nearest dates, how many days before the date the phone searches (default 60; never before today).",
    where: "Callers whose item is taken on their date.",
    ifChanged: "An earlier free date is found or not.",
  },
  phoneOfferNearestAfter: {
    what: "When an item is taken and the caller asks for the nearest dates, how many days after the date the phone searches (default 90; never past the last date the phone books).",
    where: "Callers whose item is taken on their date.",
    ifChanged: "A later free date is found or not.",
  },
  phonePayHoldLineOn: {
    what: "On: before a card payment by phone, the caller hears the hold line chosen below (today: pay_hold_secure) while the payment line is called. Off: no line, the caller goes straight to the music or the payment line.",
    where: "Every card payment by phone (Sola PhonePay page).",
    ifChanged: "Callers hear the hold line or not before the payment line.",
  },
  phonePayHoldLine: {
    what: "Which recording plays as the hold line before the payment line (a recording slot name; default pay_hold_secure).",
    where: "Every card payment by phone, when the hold line is on.",
    ifChanged: "Callers hear a different recording before the payment line. Its wording keeps the draft, approve and version history in Hotline prompts.",
  },
  phonePayHoldMaxWait: {
    what: "The longest the call to Sola waits for the hold line to finish before it joins the caller, in seconds (default 60).",
    where: "Card payments by phone with music for the payment line.",
    ifChanged: "A long hold line is cut off sooner or later when Sola is ready first.",
  },
  phonePayRetryWaitSeconds: {
    what: "Seconds to wait before calling the payment line a second time (another try, or Sola dropped the first call). Default 3: Sola can drop a call made right after the last one.",
    where: "Card payment tries by phone after the first.",
    ifChanged: "The second call to Sola starts sooner or later.",
  },
  phonePaySilenceSeconds: {
    what: "Seconds of silence on the Sola call before the system checks the payment and moves the caller on.",
    where: "Callers paying by card.",
    ifChanged: "Shorter moves on faster but may cut a slow payment.",
  },
  solaListenOn: {
    what: "Uses the listening helper that hangs up the Sola call half a second after Sola stops talking.",
    where: "Callers paying by card.",
    ifChanged: "On: faster return to the caller after the result. Turn on only after a passed test call.",
  },
  paymentTestNumbers: {
    what: "Phone numbers that are treated as test callers for card payments, one per line.",
    where: "Only callers from these numbers when card payment is limited to tests.",
    ifChanged: "The new numbers get the test choices on the next call.",
  },
  phoneCardProvider: {
    what: "Which service takes card payments on the phone: Sola or Stripe.",
    where: "Callers paying by card.",
    ifChanged: "Switches the card service on the next call. Stripe is test numbers only until approved.",
  },
  deliveryAreas: {
    what: "The delivery map areas with their names and prices.",
    where: "Customers: the delivery fee on every order.",
    ifChanged: "Edited on the Delivery settings page by reloading the map.",
  },
  deliveryAreasLoadedAt: {
    what: "When the delivery map was last loaded. Filled in by the system.",
    where: "Staff only: shown on the Delivery settings page.",
    ifChanged: "Nothing to change by hand.",
  },
  localStreets: {
    what: "The Kiryas Joel streets that get the $10.00 delivery fee, one per line.",
    where: "Customers whose delivery address is on one of these streets.",
    ifChanged: "New orders on added or removed streets get a different fee.",
  },
  achirdWholeLine: {
    what: "Builds whole phone lines from recorded pieces (numbers, letters and rental names) whenever every piece is recorded.",
    where: "Callers hearing lines with changing parts.",
    ifChanged: "On: more of the call uses recordings instead of the computer voice.",
  },
  googleLiveVoice: {
    what: "Uses the Google voice for changing parts of phone lines. It costs money, so it stays off.",
    where: "Callers would hear it on lines with changing parts, such as names and prices.",
    ifChanged: "Do not turn on: it is a paid service.",
  },
  smsTestOnly: {
    what: "Sends customer texts only to the test numbers below.",
    where: "Every customer text.",
    ifChanged: "On: real customers get no texts. Off (the normal setting): every customer gets texts, consent rules unchanged.",
  },
  smsTestNumbers: {
    what: "The numbers that still get texts while texting is limited to tests, one per line.",
    where: "Test numbers only.",
    ifChanged: "Used only while the test-only switch is on.",
  },
  calendarEnabled: {
    what: "Closes the phone ringing and bookings for Shabbos and Yom Tov.",
    where: "Callers and customers on Shabbos and Yom Tov.",
    ifChanged: "Protected: cannot be switched off from Admin.",
  },
  calendarLatitude: {
    what: "The location used to work out halachic times (chatzos, candle lighting, nightfall): Monroe, New York.",
    where: "Every closing time on Fridays and holidays.",
    ifChanged: "Times move to match the new location.",
  },
  calendarLongitude: {
    what: "The east-west part of the location used for halachic times.",
    where: "Every closing time on Fridays and holidays.",
    ifChanged: "Times move to match the new location.",
  },
  erevShabbosClose: {
    what: "Erev Shabbos closes at chatzos (halachic midday) or at candle lighting.",
    where: "Callers and customers on Friday afternoons.",
    ifChanged: "Changes when the phone stops ringing and bookings close on Fridays.",
  },
  erevYomTovClose: {
    what: "Erev Yom Tov closes at chatzos or at candle lighting.",
    where: "Callers and customers on the day before Yom Tov.",
    ifChanged: "Changes the closing time on those days.",
  },
  sameDayCutoff: {
    what: "The latest time someone can book for the same day, on regular days (for example 15:30 is 3:30 PM). After that time, today is not offered as a date.",
    where: "The phone line, when a caller picks today's date.",
    ifChanged: "Same-day bookings close earlier or later in the day.",
  },
  sameDayCutoffErev: {
    what: 'The latest time someone can book for the same day on Friday and Erev Yom Tov: "chatzos" (halachic midday, worked out every day) or a time like 11:30.',
    where: "The phone line, when a caller picks today's date on Friday or Erev Yom Tov.",
    ifChanged: "Same-day bookings on those days close earlier or later.",
  },
  sameDayHoursClose: {
    what: "How long a same-day delivery takes close by, in hours from-to (2.5-3.5 means about two and a half to three and a half hours).",
    where: "The time spoken inside the two same-day notice recordings (phone, after the address; website pay page). Since Nov 27, 2026 both versions say the close-by and the surrounding-area time to every caller.",
    ifChanged: "The phone and website do not pick a time by area; saving a new value marks the two same-day notice recordings \"Needs a new recording\" with a draft that has the new time (deep check 31).",
  },
  sameDayHoursFar: {
    what: "How long a same-day delivery takes in the surrounding areas, in hours from-to (3.5-4.5 means about three and a half to four and a half hours).",
    where: "The time spoken inside the two same-day notice recordings (phone, after the address; website pay page). Since Nov 27, 2026 both versions say the close-by and the surrounding-area time to every caller.",
    ifChanged: "The phone and website do not pick a time by area; saving a new value marks the two same-day notice recordings \"Needs a new recording\" with a draft that has the new time (deep check 31).",
  },
  sameDayCloseAreas: {
    what: "Which delivery map areas count as close by for the same-day notice, one area name per line, exactly as on the Delivery areas map. Empty means only the Kiryas Joel zone; every other area is a surrounding area.",
    where: "The same-day delivery notice on the phone.",
    ifChanged: "Nothing today (deep check 31, Nov 27, 2026): since Nov 27 the same-day notice is one of the two approved versions by customer service hours, the same for every area, so this setting is not read. It is kept in case Abraham wants areas again.",
  },
  recordingLinks: {
    what: "Which settings and prices are spoken inside which recordings (for example the ocean ball prices inside the ocean ball lines). When one of them is saved with a new value, those recordings are marked \"Needs a new recording\", their text gets a draft with the new value, a red banner lists them, and the Owner gets an email.",
    where: "The Recording text list (Phone recordings) and the Admin home page.",
    ifChanged: "A different set of recordings is watched for changed values.",
  },
  recordingFlags: {
    what: "The recordings that need a new recording because a value spoken inside them changed. Filled in automatically; it clears when a new recording is put on the line or the value is changed back.",
    where: "The red banner on the Recording text list and the Admin home page.",
    ifChanged: "Nothing to change by hand.",
  },
  recordingValues: {
    what: "For each recording that says a changing value (the payment link minutes, the ocean ball prices and the others), the value the whole recording was made with. While the setting still equals it, the phone plays the whole recording. Filled in automatically.",
    where: "The phone line and the recording alert on the Recording text list and the Admin home page.",
    ifChanged: "Nothing to change by hand.",
  },
  staffHoldMusicOn: {
    what: "On: a caller being put through to a staff member (customer service, operator, problems, delivery, schools and the other lines) hears the \"Waiting for staff to answer\" songs from the Music page (default: 2 Phone Holding Music) until someone presses 1, instead of ringing. Note: with it on, staff phones show the hotline number instead of the customer's own number (the announcement still says the caller's number). Off: the ringing as before, and staff see the customer's number. To ring first and then play music, set the seconds of ringing on the Music page (While Callers Wait for Staff).",
    where: "Every transfer to a person on the phone.",
    ifChanged: "Callers hear music or ringing while staff are called; no answer still goes to the line's voicemail.",
  },
  addressTriesBeforeMenu: {
    what: "How many times a caller's address can fail (street not found, or the map cannot find the house) before the phone takes them back to the menu where they choose how to find the address (by their phone number or by entering it). The count starts over when they choose again; there is no limit on rounds, and they are never sent to customer service for this.",
    where: "The phone, during the delivery address steps.",
    ifChanged: "Callers go back to the address menu after more or fewer failed tries.",
  },
  phoneCutoffMinutes: {
    what: "How many minutes before candle lighting payment links and card payments by phone close and promo texts stop. Phone bookings no longer use this: since Dec 2, 2026 they close by the closing line (Phone Timing, minutes before shkiah).",
    where: "Every Erev Shabbos and Erev Yom Tov: the pay page, card payments on the phone, and promo texts.",
    ifChanged: "Payments close and promo texts stop earlier or later before Shabbos and Yom Tov.",
  },
  shabbesSaveMinutes: {
    what: "Not used now (Dec 2, 2026): the phone's closing line keeps a caller's items until its own end time, so this is no longer read and is hidden in Admin. It was: when the phone stopped a booking before Shabbos or Yom Tov, the caller's items stayed saved until this many minutes after the phone opened again.",
    where: "Callers who were in the middle of a booking at the cut-off.",
    ifChanged: "Their saved items go back to stock earlier or later after Shabbos or Yom Tov.",
  },
  candleLightingMinutes: {
    what: "Minutes before sunset for candle lighting.",
    where: "Every Friday and Erev Yom Tov closing that uses candle lighting.",
    ifChanged: "Closing moves earlier or later.",
  },
  reopenAfter: {
    what: "When the business reopens after Shabbos and Yom Tov: minutes after sunset (72 is Rabbeinu Tam), or nightfall.",
    where: "Callers on Mutze Shabbos and after Yom Tov.",
    ifChanged: "Changes when the phone starts ringing again.",
  },
  reopenExtraMinutes: {
    what: "Extra minutes after the reopen time before the phone and bookings open again after Shabbos and Yom Tov (2 to start, 0 to 30).",
    where: "Callers, payments and the closing line on Mutze Shabbos and after Yom Tov.",
    ifChanged: "Everything opens that many minutes after the reopen time. Closing before Shabbos is locked and does not change.",
  },
  closeCholHamoed: { what: "Closes on Chol Hamoed.", where: "Callers and customers during Chol Hamoed.", ifChanged: "Yes: no ringing or deliveries on those days." },
  closeChanukah: { what: "Closes on Chanukah.", where: "Callers and customers during Chanukah.", ifChanged: "Yes: no ringing or deliveries those days." },
  closePurim: { what: "Closes on Purim.", where: "Callers and customers on Purim.", ifChanged: "No: open on Purim." },
  closeTishaBav: { what: "Closes on Tisha B'Av.", where: "Callers and customers on Tisha B'Av.", ifChanged: "No: open on Tisha B'Av." },
  closeMinorFasts: { what: "Closes on the minor fast days.", where: "Callers and customers on fast days.", ifChanged: "Yes: closed on those days." },
  closeLagBaomer: { what: "Closes on Lag Ba'omer.", where: "Callers and customers on Lag Ba'omer.", ifChanged: "Yes: closed that day." },
  closeMutzeShabbos: { what: "Closes every phone line on Mutze Shabbos and the evening after Yom Tov.", where: "Every ringing line (Hours page).", ifChanged: "Yes: those evenings go to the after-hours message; No: each line's own Mutze Shabbos hours." },
  calendarDayExtras: {
    what: "A name for each of your own days, and which phone lines its Open, Closed or hours entry is for.",
    where: "Business hours & holidays; the phone lines on those days.",
    ifChanged: "Every line (the starting value): the day closes or opens every line and bookings. Some lines: only those lines; bookings follow the calendar.",
  },
  calendarOverrides: {
    what: "Dates the Owner opens or closes by hand, one per line, for example \"2027-01-01 closed\".",
    where: "Callers and customers on those dates.",
    ifChanged: "Edited on the Holidays page; the date follows the new rule.",
  },
  hoursSchedules: {
    what: "Every phone line's hours, groups and date changes.",
    where: "Callers: whether staff phones ring, and the hours spoken on key 7.",
    ifChanged: "Edited on the Hours page.",
  },
  hoursMonThu: { what: "Office hours Monday to Thursday.", where: "Website hours and live calls.", ifChanged: "The website and the phone follow the new hours." },
  hoursFridayOpen: { what: "Friday opening time; Friday closing follows the Erev Shabbos rule.", where: "Website hours and live calls.", ifChanged: "Friday opens at the new time." },
  hoursSunday: { what: "Sunday office hours.", where: "Website hours and live calls.", ifChanged: "Sunday follows the new hours." },
  hoursMotzeiOpen: { what: "Mutze Shabbos opening: for example 2 hours after Shabbos ends.", where: "Website hours and live calls on Mutze Shabbos.", ifChanged: "Mutze Shabbos opens at the new time." },
  hoursMotzeiCloseWinter: { what: "Mutze Shabbos closing time in winter.", where: "Mutze Shabbos calls in winter.", ifChanged: "Mutze Shabbos closes at the new time." },
  hoursMotzeiCloseSummer: { what: "Mutze Shabbos closing time in summer.", where: "Mutze Shabbos calls in summer.", ifChanged: "Mutze Shabbos closes at the new time." },
  hoursMotzeiSeason: { what: "Which Mutze Shabbos closing applies: summer while the clocks are on summer time.", where: "Mutze Shabbos calls.", ifChanged: "Switches between the winter and summer closing rule." },
  hoursCholHamoed: { what: "Office hours on Chol Hamoed.", where: "Website and live calls during Chol Hamoed.", ifChanged: "Chol Hamoed follows the new hours." },
  hoursChanukah: { what: "Office hours on Chanukah.", where: "Website and live calls during Chanukah.", ifChanged: "Chanukah follows the new hours." },
  siteSlogan: {
    what: "The big heading at the top of the home page (the slogan), shown in capital letters.",
    where: "Every website visitor, first thing on the home page. It is also the page's one main heading for Google.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteIntro: {
    what: "The line under the slogan at the top of the home page. The part up to the first \"!\" sits on its own line on computers.",
    where: "Every website visitor, under the slogan.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteWhyList: {
    what: "The items in \"Why Choose Hup Up Attractions\", one per line, in order (up to 6; each line keeps its picture in the same place).",
    where: "Website visitors, in the Why Choose section.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteStep1Word: {
    what: "The big word of step 1 in How It Works (now EXPLORE).",
    where: "Website visitors, in How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteStep1Text: {
    what: "The sentence under step 1 in How It Works.",
    where: "Website visitors, in How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteStep2Word: {
    what: "The big word of step 2 in How It Works (now CALL).",
    where: "Website visitors, in How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteStep2Text: {
    what: "The sentence under step 2 in How It Works.",
    where: "Website visitors, in How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteStep3Word: {
    what: "The big word of step 3 in How It Works (now CONFIRM).",
    where: "Website visitors, in How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteStep3Text: {
    what: "The sentence under step 3 in How It Works.",
    where: "Website visitors, in How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteHowItWorksDelivery: {
    what: "The delivery sentence with the truck picture under the three steps.",
    where: "Website visitors, under How It Works.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteHeroDelivery: {
    what: "The delivery line with the truck picture at the bottom of the Call to book card at the top of the home page.",
    where: "Website visitors, at the top of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteServiceAreaDeliveryNote: {
    what: "The delivery note in the Kiryas Joel box of the Service Area section.",
    where: "Website visitors, in Service Area.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteFinalCtaTitle: {
    what: "The heading of the yellow band with the big call button near the bottom of the home page.",
    where: "Website visitors, near the bottom of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteFinalCtaText: {
    what: "The sentence under that heading in the yellow band.",
    where: "Website visitors, near the bottom of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteHoursNote: {
    what: "The words in the box beside the hours, which also dials the hotline when tapped (now \"Book by phone 24 hours.\").",
    where: "Website visitors, in Our Hours.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteSignupDoneTitle: {
    what: "The first line a visitor sees right after signing up for texts on the website (now \"Thank you, you are now signed up.\").",
    where: "Website visitors, on the Get Text Updates page (/text-alerts), right after they press Sign Up.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteSignupDoneLine: {
    what: "The line under it, about the confirmation text and how to stop (now \"A confirmation text is on its way. You may reply STOP at any time to unsubscribe.\").",
    where: "Website visitors, on the Get Text Updates page (/text-alerts), right after they press Sign Up.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved website text; Undo puts back the version before.",
  },
  siteSignupJoinedLine: {
    what: "The line a visitor sees after typing the right code from our text, when the number has joined the promotional texts (now \"Your phone number has successfully joined our promos.\").",
    where: "Website visitors, on the home page (Stay Informed) and the Get Text Updates page (/text-alerts), right after they type the right code.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are Abraham's approved line (Nov 30, 2026); Undo puts back the version before.",
  },
  siteTextUpdatesHeading: {
    what: "The big heading at the top of the Get Text Updates page (now \"Get Text Updates\"). Shown in Title Case.",
    where: "Website visitors on the Get Text Updates page (/text-alerts).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteTextUpdatesIntro: {
    what: "The sentence under that heading (now \"Choose the texts you’d like from Hup Up Attractions. You can opt out at any time.\"). The sign-up boxes and their consent words below it stay as they are.",
    where: "Website visitors on the Get Text Updates page (/text-alerts).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteStayKicker: {
    what: "The small label above the Stay Informed title at the bottom of the home page (now \"Never miss a deal\"). Shown in Title Case.",
    where: "Website visitors, at the bottom of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteStayTitle: {
    what: "The title of the Stay Informed box at the bottom of the home page (now \"Stay Informed\").",
    where: "Website visitors, at the bottom of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteStayIntro: {
    what: "The sentence under the Stay Informed title (now \"Be the first to hear about seasonal deals, specials, and new rentals from Hup Up Attractions.\"). The \"up to 5 promo texts a year\" line and the consent words stay as they are.",
    where: "Website visitors, at the bottom of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteHeroSticker: {
    what: "The yellow sticker above the big slogan at the top of the home page (now \"Reservations by Phone\"). Shown in Title Case.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteRentalsKicker: {
    what: "The small label above the Our Rentals title (now \"What we rent\"). Shown in Title Case.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteRentalsTitle: {
    what: "The title of the rentals section (now \"Our Rentals\"). The menu at the top keeps its own words.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteWhyTitle: {
    what: "The title of the Why Choose section (now \"Why Choose Hup Up Attractions\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteHowKicker: {
    what: "The small label above the How It Works title (now \"Booking is easy\"). Shown in Title Case.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteHowTitle: {
    what: "The title of the How It Works section (now \"How It Works\"). The menu at the top keeps its own words.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteAreaKicker: {
    what: "The small label above the Service Area title (now \"Right to your door\"). Shown in Title Case.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteAreaTitle: {
    what: "The title of the Service Area section (now \"Service Area\"). The menu at the top keeps its own words.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteHoursKicker: {
    what: "The small label above the Our Hours title (now \"When to reach us\"). Shown in Title Case.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteHoursTitle: {
    what: "The title of the hours section (now \"Our Hours\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteContactKicker: {
    what: "The small label above the Contact Us title (now \"Get in touch\"). Shown in Title Case.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteContactTitle: {
    what: "The title of the contact section (now \"Contact Us\"). The menu at the top keeps its own words.",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogEmailButton: {
    what: "The button that emails the catalog (now \"Email Me the Catalog\"). Shown in Title Case.",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogTextButton: {
    what: "The button that texts the catalog (now \"Text Me the Catalog\"). Shown in Title Case.",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogEmailHint: {
    what: "The light grey hint inside the empty email box (now \"Your email address\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogPhoneHint: {
    what: "The light grey hint inside the empty phone box (now \"Your cell phone number\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogSent: {
    what: "The message after the catalog is emailed (now \"Sent! Please check your email.\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogTextSent: {
    what: "The message after the catalog is texted (now \"Sent! Please check your texts.\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogAgain: {
    what: "The message when the same email address already got the catalog today (now \"We already sent the catalog to this email today. Please check your inbox.\"). Nothing is sent again.",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogTextAgain: {
    what: "The message when the same phone number already got the catalog today (now \"We already texted the catalog to this number today.\"). Nothing is sent again.",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogBadEmail: {
    what: "The message when the email address typed is not valid (now \"Please enter a valid email address.\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogBadPhone: {
    what: "The message when the phone number typed is not 10 digits (now \"Please enter a 10-digit phone number.\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCatalogFailed: {
    what: "The message when the catalog could not be sent, or the card's limits were reached (now \"Sorry, we could not send it right now. Please call us at (845) 777-7585.\").",
    where: "Website visitors, in the catalog card in Our Rentals on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteCallCardLabel: {
    what: "The small label above the big phone number in the card at the top of the home page (now \"Call to Book\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteCustomerServiceLabel: {
    what: "The label above customer service's own hours in Our Hours (now \"Customer Service\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteContactBusinessLabel: {
    what: "The small label above the business name in Contact Us (now \"Business\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteContactPhoneLabel: {
    what: "The small label above the phone number in Contact Us (now \"Phone\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteContactEmailLabel: {
    what: "The small label above the email address in Contact Us (now \"Email\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteContactAreaLabel: {
    what: "The small label above the service area in Contact Us (now \"Service Area\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteContactHoursLabel: {
    what: "The small label above the hours in Contact Us (now \"Hours\").",
    where: "Website visitors, on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteFooterExplore: {
    what: "The heading of the footer's first column, the page links (now \"Explore\").",
    where: "Website visitors, at the bottom of every website page (the footer); the error page always shows the starting words.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteFooterRentals: {
    what: "The heading of the footer's second column, the rental categories (now \"Rentals\").",
    where: "Website visitors, at the bottom of every website page (the footer); the error page always shows the starting words.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteFooterContact: {
    what: "The heading of the footer's third column, the phone and email (now \"Contact\").",
    where: "Website visitors, at the bottom of every website page (the footer); the error page always shows the starting words.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteAreaMainLabel: {
    what: "The small label at the top of the first Service Area card (now \"Main service area:\"). Shown in Title Case.",
    where: "Website visitors, in the Service Area section of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteAreaMain: {
    what: "The big name in the first Service Area card, which opens Google Maps when tapped (now \"Kiryas Joel\").",
    where: "Website visitors, in the Service Area section of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteAreaMainSub: {
    what: "The line under the main area (now \"Town of Palm Tree, Orange County, NY\").",
    where: "Website visitors, in the Service Area section of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteAreaAlsoTitle: {
    what: "The small label at the top of the second Service Area card (now \"We also deliver to these nearby towns:\"). Shown in Title Case.",
    where: "Website visitors, in the Service Area section of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteAreaTowns: {
    what: "The nearby towns in the second Service Area card, one per line, each in its own box (now Monroe, Blooming Grove, Woodbury and Highland Mills, Chester, Harriman, Washingtonville). Up to 12. Middletown is never shown on the website (refused here).",
    where: "Website visitors, in the Service Area section of the home page; also the places Google reads in the page's business details.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Where the house is checked for delivery does not change: that is the delivery map in Delivery settings.",
  },
  siteAreaRegion: {
    what: "The county in the line under the towns (now \"Orange County, NY\", shown as \"All in Orange County, NY. Delivery fee applies, call for pricing.\").",
    where: "Website visitors, in the Service Area section of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteFooterBlurb: {
    what: "The short description under the business name at the bottom of every page (now \"Jumping balloons, laser tag, inflatable mazes, and paddle boats for parties, schools, celebrations, and special occasions. Reservations by phone.\").",
    where: "Website visitors, at the bottom of every website page (the footer); the error page always shows the starting words.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePayReviewTitle: {
    what: "The line under the pay page heading (now \"Review and Pay for Order #{number}\"); {number} is filled in with the order number and must stay.",
    where: "Customers on their review-and-pay page (the payment link).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePayButton: {
    what: "The button that opens the secure card page (now \"Continue to Secure Payment\").",
    where: "Customers on their review-and-pay page (the payment link).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePayButtonPending: {
    what: "What the button says while the card page opens (now \"One Moment…\").",
    where: "Customers on their review-and-pay page (the payment link).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePaySecureLine: {
    what: "The small line under the button (now \"You will pay on our payment provider’s secure page.\").",
    where: "Customers on their review-and-pay page (the payment link).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePayNotWaiting: {
    what: "Shown when the order is no longer waiting for payment (now \"This order is not waiting for payment. Questions? Call (845) 777-7585.\").",
    where: "Customers on their review-and-pay page (the payment link).",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePaidThanks: {
    what: "The heading while the payment is being confirmed (now \"Thank You!\").",
    where: "Customers on the page they come back to after the secure card page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePaidBeingConfirmed: {
    what: "The line under it (now \"{order} is being confirmed. You will receive a text as soon as it's done.\"); {order} becomes \"Order #1234\" (or \"Your order\") and must stay.",
    where: "Customers on the page they come back to after the secure card page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePaidFailedTitle: {
    what: "The heading when the card did not go through (now \"Payment Did Not Go Through\").",
    where: "Customers on the page they come back to after the secure card page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  sitePaidFailedLine: {
    what: "The line under it (now \"Please try the link again, or call us at {phone}.\"); {phone} becomes the hotline number and must stay.",
    where: "Customers on the page they come back to after the secure card page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before.",
  },
  siteNavLinks: {
    what: "The website's menu links, one per line as name | address, in the order shown (now: Home | /#top, Our Rentals | /#rentals, How It Works | /#how-it-works, Service Area | /#service-area, Hours | /#hours, Contact Us | /#contact). Add a line to add a link, delete a line to remove it, move lines to reorder. Addresses: a page or section of this website (starting with /) or a secure link (https://). Up to 8. Locked, with the reason: the footer's Privacy Policy, text message terms and Text Updates links always stay (the texting approval needs them on every page).",
    where: "Website visitors, in the menu at the top of every page (and the phone menu) and the footer's first column. A link to a home page section you turned off simply scrolls nowhere.",
    ifChanged: "Visitors see the new menu within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting links are today's; Undo puts back the version before.",
  },
  siteBusinessPhone: {
    what: "The phone number the website shows and dials when tapped (now (845) 777-7585). Write it like (845) 777-7585. This changes the website only: every website page and its Google and share details (including the Privacy and Terms contact lines and the page-not-found screen). Kept on the hotline number, with the reason: the text message terms page (it must match the texting registration), the pay page and the page after paying (the pay line), and the error screen shown when the site itself breaks (it cannot read Admin then). The phone line itself, texts and emails keep the hotline number.",
    where: "Website visitors: the top of every page, Call to Book, Contact Us and the footer.",
    ifChanged: "Visitors see the change within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Undo puts back the version before.",
  },
  siteBusinessEmail: {
    what: "The email address the website shows and opens when tapped (now info@hupupattractions.com). The website only (including the Privacy and Terms contact lines and the page-not-found screen): the text message terms page, the pay pages, texts, emails and invoices keep their own.",
    where: "Website visitors: Contact Us and the footer.",
    ifChanged: "Visitors see the change within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Undo puts back the version before.",
  },
  siteBusinessAddress: {
    what: "A business address to show on the website, in Contact Us and in the page's business details for Google. Empty (now): no address is shown, as today.",
    where: "Website visitors, in Contact Us on the home page, once you add one.",
    ifChanged: "Visitors see the change within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Undo puts back the version before.",
  },
  siteContactAddressLabel: {
    what: "The small label above the address in Contact Us (\"Address\"); shown only when an address is set. Always shown in Title Case.",
    where: "Website visitors, in Contact Us on the home page, once an address is set.",
    ifChanged: "Visitors see the change within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Undo puts back the version before.",
  },
  siteHeroCallButton: {
    what: "The yellow button at the top of the home page that dials the hotline (now \"Call Now to Book\").",
    where: "Website visitors, at the top of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteHeroExploreButton: {
    what: "The white button beside it that scrolls to Our Rentals (now \"Explore Our Rentals\").",
    where: "Website visitors, at the top of the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  siteCallBandButton: {
    what: "The navy button in the yellow call band that dials the hotline (now \"Call Now to Book\").",
    where: "Website visitors, in the yellow call band on the home page.",
    ifChanged: "Visitors see the new words within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting words are today's website words; Undo puts back the version before. Always shown in Title Case.",
  },
  seoHomeTitle: {
    what: "The title of the Home page (/): the blue line Google shows for it in search results, and the name on the browser tab. It must keep \"Hup Up Attractions\" and differ from every other page's title (10 to 75 characters).",
    where: "People searching on Google and other search engines, and visitors' browser tabs and bookmarks.",
    ifChanged: "The page shows the new title within about an hour; Google updates its results when it next visits the page (days or weeks). Customer words: publishing needs the Owner's \"I approve these exact words\". The starting title is today's; Undo puts back the version before.",
  },
  seoHomeDescription: {
    what: "The short description of the Home page (/) that Google may show under the title in search results (50 to 300 characters). Natural words that say what the page offers; no keyword stuffing.",
    where: "People searching on Google and other search engines (not shown on the page itself).",
    ifChanged: "The page carries the new description within about an hour; Google updates its results when it next visits the page. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting description is today's; Undo puts back the version before.",
  },
  seoPrivacyTitle: {
    what: "The title of the Privacy Policy page (/privacy): the blue line Google shows for it in search results, and the name on the browser tab. It must keep \"Hup Up Attractions\" and differ from every other page's title (10 to 75 characters).",
    where: "People searching on Google and other search engines, and visitors' browser tabs and bookmarks.",
    ifChanged: "The page shows the new title within about an hour; Google updates its results when it next visits the page (days or weeks). Customer words: publishing needs the Owner's \"I approve these exact words\". The starting title is today's; Undo puts back the version before.",
  },
  seoPrivacyDescription: {
    what: "The short description of the Privacy Policy page (/privacy) that Google may show under the title in search results (50 to 300 characters). Natural words that say what the page offers; no keyword stuffing.",
    where: "People searching on Google and other search engines (not shown on the page itself).",
    ifChanged: "The page carries the new description within about an hour; Google updates its results when it next visits the page. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting description is today's; Undo puts back the version before.",
  },
  seoTermsTitle: {
    what: "The title of the Terms and Conditions page (/terms): the blue line Google shows for it in search results, and the name on the browser tab. It must keep \"Hup Up Attractions\" and differ from every other page's title (10 to 75 characters).",
    where: "People searching on Google and other search engines, and visitors' browser tabs and bookmarks.",
    ifChanged: "The page shows the new title within about an hour; Google updates its results when it next visits the page (days or weeks). Customer words: publishing needs the Owner's \"I approve these exact words\". The starting title is today's; Undo puts back the version before.",
  },
  seoTermsDescription: {
    what: "The short description of the Terms and Conditions page (/terms) that Google may show under the title in search results (50 to 300 characters). Natural words that say what the page offers; no keyword stuffing.",
    where: "People searching on Google and other search engines (not shown on the page itself).",
    ifChanged: "The page carries the new description within about an hour; Google updates its results when it next visits the page. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting description is today's; Undo puts back the version before.",
  },
  seoSmsTermsTitle: {
    what: "The title of the text message terms page (/sms-terms): the blue line Google shows for it in search results, and the name on the browser tab. It must keep \"Hup Up Attractions\" and differ from every other page's title (10 to 75 characters).",
    where: "People searching on Google and other search engines, and visitors' browser tabs and bookmarks.",
    ifChanged: "The page shows the new title within about an hour; Google updates its results when it next visits the page (days or weeks). Customer words: publishing needs the Owner's \"I approve these exact words\". The starting title is today's; Undo puts back the version before.",
  },
  seoSmsTermsDescription: {
    what: "The short description of the text message terms page (/sms-terms) that Google may show under the title in search results (50 to 300 characters). Natural words that say what the page offers; no keyword stuffing.",
    where: "People searching on Google and other search engines (not shown on the page itself).",
    ifChanged: "The page carries the new description within about an hour; Google updates its results when it next visits the page. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting description is today's; Undo puts back the version before.",
  },
  seoTextAlertsTitle: {
    what: "The title of the Text updates sign-up page (/text-alerts): the blue line Google shows for it in search results, and the name on the browser tab. It must keep \"Hup Up Attractions\" and differ from every other page's title (10 to 75 characters).",
    where: "People searching on Google and other search engines, and visitors' browser tabs and bookmarks.",
    ifChanged: "The page shows the new title within about an hour; Google updates its results when it next visits the page (days or weeks). Customer words: publishing needs the Owner's \"I approve these exact words\". The starting title is today's; Undo puts back the version before.",
  },
  seoTextAlertsDescription: {
    what: "The short description of the Text updates sign-up page (/text-alerts) that Google may show under the title in search results (50 to 300 characters). Natural words that say what the page offers; no keyword stuffing.",
    where: "People searching on Google and other search engines (not shown on the page itself).",
    ifChanged: "The page carries the new description within about an hour; Google updates its results when it next visits the page. Customer words: publishing needs the Owner's \"I approve these exact words\". The starting description is today's; Undo puts back the version before.",
  },
  legalPrivacyText: {
    what: "The whole Privacy Policy page's text, in plain words: a line starting with ## is a heading, a blank line starts a new paragraph. Empty (now): today's Privacy Policy page, exactly.",
    where: "Website visitors, on the Privacy Policy page (/privacy).",
    ifChanged: "Visitors see the change within about an hour of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Every published version is kept in the history; Undo puts back the version before.",
  },
  legalPrivacyDate: {
    what: "The date shown at the top of the Privacy Policy page as Last updated, like December 2, 2026. Empty (now): today's date line (November 2026).",
    where: "Website visitors, on the Privacy Policy page (/privacy).",
    ifChanged: "Visitors see the change within about an hour of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Every published version is kept in the history; Undo puts back the version before.",
  },
  legalTermsText: {
    what: "The whole Terms and Conditions page's text, in plain words: a line starting with ## is a heading, a blank line starts a new paragraph. Empty (now): today's Terms and Conditions page, exactly. Customers who accept the Terms accept this text; until Payments, New booking and the phone are connected to it, they keep recording today's Terms text.",
    where: "Website visitors, on the Terms and Conditions page (/terms).",
    ifChanged: "Visitors see the change within about an hour of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Every published version is kept in the history; Undo puts back the version before.",
  },
  legalTermsDate: {
    what: "The date shown at the top of the Terms and Conditions page as Last updated, like December 2, 2026. Empty (now): today's date line (November 2026).",
    where: "Website visitors, on the Terms and Conditions page (/terms).",
    ifChanged: "Visitors see the change within about an hour of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Every published version is kept in the history; Undo puts back the version before.",
  },
  legalSmsTermsText: {
    what: "The whole text message terms page's text, in plain words: a line starting with ## is a heading, a blank line starts a new paragraph. Empty (now): today's text message terms page, exactly. The texting approval (A2P registration) lists this page: a change here may also need to be sent to the texting provider.",
    where: "Website visitors, on the text message terms page (/sms-terms).",
    ifChanged: "Visitors see the change within about an hour of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Every published version is kept in the history; Undo puts back the version before.",
  },
  legalSmsTermsDate: {
    what: "The date shown at the top of the text message terms page as Last updated, like December 2, 2026. Empty (now): today's date line (November 2026).",
    where: "Website visitors, on the text message terms page (/sms-terms).",
    ifChanged: "Visitors see the change within about an hour of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Every published version is kept in the history; Undo puts back the version before.",
  },
  termsLiveOn: {
    what: "Shows the Terms and Conditions page on the live website and its link in the footer. Off (now): the Terms page is preview only, as today. Needs Claude to connect for the pay page's Terms box, New booking and the phone: until then they keep today's Terms setting, so turn this on together with them.",
    where: "Website visitors: the Terms and Conditions page (/terms), the footer link and Google's list of pages.",
    ifChanged: "The website changes within about an hour. Not customer words; every change is in the history and Undo puts back the setting before.",
  },
  siteLogoUrl: {
    what: "The logo at the top of every website page. Empty (now): today's Hup Up Attractions logo. To change it: a secure link (https://) to the picture, ending in .png, .jpg, .webp or .svg. Uploading a picture here: not yet (Needs Claude to connect); a link works now.",
    where: "Website visitors, at the top of every page, and the logo Google shows with the business.",
    ifChanged: "Look at it on the Website preview first. The website shows the new logo within about a minute of publishing; Undo puts back the logo before.",
  },
  siteColors: {
    what: "The website's four brand colors, one per line as name and code: yellow #FFD84D (buttons, the call band), sky #8CCBFF (the top of the page, Service Area), deep #123D73 (the navy words and borders), tint #EEF7FF (light section backgrounds). Now: today's colors. Locked, with the reason: a change is refused when words would be hard to read (it needs 4.5 to 1: navy words on white, the tint, sky blue and yellow; white words on navy; and the softer section labels).",
    where: "Website visitors, on every website page (the pay page and the page after paying keep their own colors).",
    ifChanged: "Look at the colors on the Website preview first (Abraham's rule for anything visual). The website changes within about a minute of publishing; Undo puts back the colors before.",
  },
  sitePages: {
    what: "Your own website pages, for example party tips or a holiday notice. Each page is a block; put a line with only --- between pages. The first line of a block is: name | Title | on or off | menu or no menu (for example: party-tips | Party Tips | on | menu); the lines under it are the page's text, a blank line between paragraphs. The name is the page's address (hupupattractions.com/p/name). The order of the blocks is the order in the menu. Up to 10 pages; each title must be different from every other page's (Google needs it). Now: no pages. Pictures on these pages: not yet (Needs Claude to connect a picture upload).",
    where: "Website visitors, at hupupattractions.com/p/name for each page that is on; a page with menu is added at the end of the menu links. Off = the page is not shown (its address shows the page-unavailable screen) and kept here.",
    ifChanged: "Visitors see the change within about a minute of publishing. Customer words: publishing needs the Owner's \"I approve these exact words\". Undo puts back the version before.",
  },
  siteSchemaDescription: {
    what: "The short description of the business that Google may show. Now today's text. It must not mention Middletown.",
    where: "Google: the business details it reads from the home page (not shown on the page itself).",
    ifChanged: "Customer words: publishing needs the Owner's \"I approve these exact words\". Google reads the change the next time it visits the website (usually within days). Every change is in the history and Undo puts back the value before.",
  },
  siteSchemaTown: {
    what: "The town in the business address Google reads. Now Kiryas Joel.",
    where: "Google: the business details it reads from the home page (not shown on the page itself).",
    ifChanged: "Google reads the change the next time it visits the website (usually within days). Every change is in the history and Undo puts back the value before.",
  },
  siteSchemaPriceRange: {
    what: "How expensive the rentals are, for Google: $ to $$$$, or a range like $150 - $600. Empty (now): left out.",
    where: "Google: the business details it reads from the home page (not shown on the page itself).",
    ifChanged: "Google reads the change the next time it visits the website (usually within days). Every change is in the history and Undo puts back the value before.",
  },
  siteSchemaProfileLinks: {
    what: "Links to the business's own pages on other websites (Google Business Profile, Yelp, and so on), one per line, each starting with https://. Empty (now): none.",
    where: "Google: the business details it reads from the home page (not shown on the page itself).",
    ifChanged: "Google reads the change the next time it visits the website (usually within days). Every change is in the history and Undo puts back the value before.",
  },
  siteSchemaMapPinOn: {
    what: "Adds the business's map pin (the same location the Shabbos times use) to the details Google reads. Off (now): left out.",
    where: "Google: the business details it reads from the home page (not shown on the page itself).",
    ifChanged: "Google reads the change the next time it visits the website (usually within days). Every change is in the history and Undo puts back the value before.",
  },
  webConsentMarketingWeb: {
    what: "The words next to the promotions box on the Text Updates page and in Stay Informed on the home page. Today's words still say a person is signed up only after replying YES, but the website box signs people up right away (decision 17), so new words are needed. They must keep STOP, HELP, message and data rates, and that consent is not a condition of purchase, and must not mention a YES reply. A suggested start: Yes, sign me up for Hup Up Attractions text offers: seasonal offers, discount codes, and rental deals, up to 5 per calendar year. Consent is not a condition of purchase. Message and data rates may apply. Reply STOP to cancel, or HELP for help. See our text message terms and Privacy Policy. Empty (now): today's words.",
    where: "Website visitors who sign up for text offers (Text Updates page and the home page). Each sign-up records the exact words and their version.",
    ifChanged: "Customer words: publishing needs the Owner's \"I approve these exact words\". The box changes only when \"use the new words\" is also on. The texting approval (A2P registration) may need the new words too.",
  },
  webConsentMarketingWebOn: {
    what: "Shows the new promotions box words (above) instead of today's. Off (now): today's words. Turn on only after the new words are approved and published.",
    where: "Website visitors who sign up for text offers.",
    ifChanged: "The box changes within about a minute. Every change is in the history and Undo puts back the setting before.",
  },
  siteTextsPerDayMax: {
    what: "The most texts the website may make us send in 24 hours, all visitors together: text sign-ups, sign-up codes and Text me the catalog. Each number and each internet address already has its own limit; this one stops a flood from many addresses at once, since every text costs money. 0 (now): no limit, as today. At the limit visitors see the usual try again later line and the Owner gets one email that day.",
    where: "Website visitors who sign up for texts or ask for the catalog by text.",
    ifChanged: "The limit applies right after publishing. Every change is in the history and Undo puts back the number before.",
  },
  guardPhraseStyle: {
    what: "How the words you type to turn on a sensitive switch (call recording, the paid Google voice, PhonePay, Stripe, live refunds) are shown. caps (now): TURN ON CALL RECORDING. title: Turn on Call Recording, as the capitals style guide asks. You can type them in any case either way.",
    where: "Admin, on the pages with those switches.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteFormDownLine: {
    what: "What the text sign-up and catalog forms say if our system fails while a visitor sends them. today (now): the website's error page, as today. draft: Sorry, we could not finish that right now. Please try again in a few minutes or call us at our number. own: your own line from the box below. errorpage: the approved error-page sentence (Please try again in a few minutes. For reservations or any questions, please call us at our number). The visitor stays on the form either way except today.",
    where: "Website visitors using the text sign-up or the catalog card, only when something fails.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteFormDownLineOwn: {
    what: "Your own line for the sign-up and catalog forms when something fails, used only with own. {phone} becomes our number. Empty (now): as today.",
    where: "Website visitors, only when something fails.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  siteGoogleFriday: {
    what: "Whether Friday is in the business hours Google reads from the website. out (now): Friday is left out, as it closes at chatzos, which moves every week. earliest: Friday from the office's Friday opening until the earliest chatzos of the coming year (never later than the real time). weekly: Friday until this week's chatzos, worked out again at least every hour. No Google key or paid service is needed.",
    where: "Google's listing (business hours); visitors see no change on the page.",
    ifChanged: "The website's data changes within about an hour; Google reads it on its next visit. Every change is in the history and Undo puts back the setting before.",
  },
  siteAreaLineMode: {
    what: "The line under the towns in the Service Area section. kept (now): All in Orange County, NY. Delivery fee applies, call for pricing. removed: Delivery fee applies, call for pricing. own: your own line from the box below (until you write it, today's line stays).",
    where: "The home page's Service Area section.",
    ifChanged: "The home page changes within about an hour. Every change is in the history and Undo puts back the setting before.",
  },
  siteAreaLineOwn: {
    what: "Your own line under the Service Area towns, used only when the choice above is own. Empty (now): today's line.",
    where: "The home page's Service Area section.",
    ifChanged: "The home page changes within about an hour. Every change is in the history and Undo puts back the words before.",
  },
  receiptLastLine: {
    what: "The last line of the payment receipt email. due (now): Total due, as today. paid: when the order is paid in full, Total paid instead (with a balance left it still says Total due). both: paid in full, Total due and then a Total paid line. Total paid is new wording: pick paid or both once you approve it.",
    where: "Customers' payment receipt emails.",
    ifChanged: "Applies to the next receipt. Every change is in the history and Undo puts back the setting before.",
  },
  siteInvoiceTitleStyle: {
    what: "The title in the browser tab of a customer's invoice page. dot (now): Your Invoice · Hup Up Attractions. bar: Your Invoice | Hup Up Attractions, like every other page. number: Invoice and its number, like Invoice INV-1001 | Hup Up Attractions (only on a link that opens the invoice).",
    where: "Customers who open their invoice link. The page is never on Google.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteUnsubscribeDescription: {
    what: "A short description of the unsubscribe page, used when a link to it is shared. Empty (now): none, as today. The page is never on Google. New words: fill in once you approve them.",
    where: "The unsubscribe page.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  sitePayDescription: {
    what: "A short description of the payment page, used when a payment link is shared or previewed. Empty (now): none, as today. The page is never on Google. New words: fill in once you approve them.",
    where: "The payment page.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  siteInvoiceDescription: {
    what: "A short description of the customer's invoice page, used when the link is shared or previewed. Empty (now): none, as today. A draft to consider: Your invoice from Hup Up Attractions. View or print it here. The page is never on Google.",
    where: "The customer's invoice page.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  paidCalendarOn: {
    what: "After paying, a link on the thank-you page and a file with the confirmation email that put the delivery and pickup days into the customer's phone calendar (all-day entries with the times, the items and the address). Off (now): none. The link's words are a draft: turn on once you approve them.",
    where: "Customers who paid by the payment link, and their confirmation email.",
    ifChanged: "Applies to the next payment. Every change is in the history and Undo puts back the setting before.",
  },
  paidReceiptPdfOn: {
    what: "After paying, a link on the thank-you page and a file with the confirmation email: a printable file of the receipt (order number, items, delivery and pickup, paid and balance). Off (now): none. The link's words are a draft: turn on once you approve them.",
    where: "Customers who paid by the payment link, and their confirmation email.",
    ifChanged: "Applies to the next payment. Every change is in the history and Undo puts back the setting before.",
  },
  paidCalendarLabel: {
    what: "The words of the Add to Calendar link on the thank-you page. Draft until you approve it.",
    where: "The thank-you page after paying, while Add to Calendar is on.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  paidReceiptPdfLabel: {
    what: "The words of the receipt file link on the thank-you page. Draft until you approve it.",
    where: "The thank-you page after paying, while the receipt file is on.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  siteReviewsOn: {
    what: "A What Customers Say section on the home page with the reviews you paste in below (only real reviews, only the ones you mark on). Off (now): no section. On: the section shows where it is in Home page sections, and Google gets the star rating of the reviews shown. With no reviews marked on, nothing shows even when on.",
    where: "Home page visitors and Google.",
    ifChanged: "The home page changes within about an hour. Every change is in the history and Undo puts back the setting before.",
  },
  siteReviews: {
    what: "The reviews for the What Customers Say section, one per line: the person's name or initials, the stars (1 to 5), the review in their words, the date (like 2026-11-30), where it came from (Google, a text, an email), and on or off. Only paste real reviews, word for word, with the person's OK.",
    where: "The home page, while the section is on.",
    ifChanged: "Changes within about an hour. Every change is in the history and Undo puts back the reviews before.",
  },
  siteReviewsTitle: {
    what: "The title above the reviews. Draft until you approve it.",
    where: "The home page, while the section is on.",
    ifChanged: "Changes within about an hour. Every change is in the history and Undo puts back the words before.",
  },
  siteVisitsOn: {
    what: "Counts how the website is used, as daily totals only: page views, taps on the phone number, taps on the texting number, and text sign-ups. No cookies, and nothing about who visited is kept. Off (now): nothing is counted. On: the totals show on the Dashboard (Website Visits). Previews and Admin pages are never counted.",
    where: "The Dashboard; visitors see nothing different.",
    ifChanged: "Counting starts or stops within about an hour. Every change is in the history and Undo puts back the setting before.",
  },
  siteItemPagesOn: {
    what: "A page of its own for each catalog item, at /rentals/ and the item's name, with its picture, its description, and a Call to Book button, so people who search for that item can find it. Off (now): no item pages. On: the pages show and are listed for Google. The titles and descriptions below are drafts: turn on once you approve them.",
    where: "Website visitors and Google.",
    ifChanged: "The pages appear or go within a minute; Google sees the change within about an hour. Every change is in the history and Undo puts back the setting before.",
  },
  siteTownPagesOn: {
    what: "A page of its own for each town we serve (Kiryas Joel and the Service Area towns), at /areas/ and the town's name, with a short line, links to our rentals and a Call to Book button. Middletown never gets a page. Off (now): no town pages. On: the pages show and are listed for Google. The words below are drafts: turn on once you approve them.",
    where: "Website visitors and Google.",
    ifChanged: "The pages appear or go within a minute; Google sees the change within about an hour. Every change is in the history and Undo puts back the setting before.",
  },
  siteItemPageSizeOn: {
    what: "Whether the item pages show the item's size (from the catalog). Off (now): no size, as sizes are not on the website yet.",
    where: "Visitors to the item pages.",
    ifChanged: "Applies within a minute. Every change is in the history and Undo puts back the setting before.",
  },
  siteItemPageTitle: {
    what: "The title of each item page (shown on the page and on Google). {item} becomes the item's name. Draft until you approve it.",
    where: "Item pages, while they are on.",
    ifChanged: "Applies within a minute. Every change is in the history and Undo puts back the words before.",
  },
  siteItemPageDescription: {
    what: "The short description Google shows for each item page. {item} becomes the item's name. Also shown on the page when the item has no description of its own. Draft until you approve it.",
    where: "Item pages, while they are on.",
    ifChanged: "Applies within a minute. Every change is in the history and Undo puts back the words before.",
  },
  siteTownPageTitle: {
    what: "The title of each town page (shown on the page and on Google). {town} becomes the town's name. Draft until you approve it.",
    where: "Town pages, while they are on.",
    ifChanged: "Applies within a minute. Every change is in the history and Undo puts back the words before.",
  },
  siteTownPageDescription: {
    what: "The line on each town page, also the short description Google shows. {town} becomes the town's name. Draft until you approve it.",
    where: "Town pages, while they are on.",
    ifChanged: "Applies within a minute. Every change is in the history and Undo puts back the words before.",
  },
  sitePageItemPricesOn: {
    what: "Your own website pages can list the items of a category with [Items: Category name]. Off (now): each item with its picture and name, no price, as the website shows no prices today. On: the price under each item.",
    where: "Visitors to your own pages that use the Items block.",
    ifChanged: "The pages change within a minute. Every change is in the history and Undo puts back the setting before.",
  },
  helpReplyUsesSiteContact: {
    what: "The phone number and email in the automatic answer to a HELP text. Off (now): the fixed answer, (845) 777-7585 and our public email, exactly as in our texting registration. On: the same sentence with the phone and email from Website, Business details, so changing them there changes the answer too. The words stay the same.",
    where: "Anyone who texts HELP (or one of your extra HELP words) to our texting number.",
    ifChanged: "Applies to the next HELP text. Every change is in the history and Undo puts back the setting before.",
  },
  invoiceLinkDays: {
    what: "How long the link to a customer's invoice page keeps working, counted from when it is sent or copied. 0 (now): it never stops, as today. A forwarded old link can also be stopped at any time with Make a New Customer Link on the invoice. Links sent before you set a number keep working.",
    where: "Customers who open their invoice from the link we send.",
    ifChanged: "Applies to links sent or copied after the change. Every change is in the history and Undo puts back the number before.",
  },
  invoiceLinkExpiredOn: {
    what: "What a customer sees when their invoice link has stopped working. Off (now): the usual page not found. On: the expired-link words below. These are new words: turn on once you approve them.",
    where: "Customers who open an invoice link that has stopped working.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the setting before.",
  },
  invoiceLinkExpiredText: {
    what: "The words shown when an invoice link has stopped working, only while the switch above is on. {phone} becomes our phone number. Draft until you approve it.",
    where: "Customers who open an invoice link that has stopped working.",
    ifChanged: "Applies at once. Every change is in the history and Undo puts back the words before.",
  },
  emailHoldRestOn: {
    what: "Order emails that would go out during Shabbos or Yom Tov wait and go out by themselves right after it ends, at the time the phone and the payment links open again. On (now), as you decided on November 30. The sign-in codes, the catalog people ask for and the automatic replies are never held. Off: they go out at once, as before.",
    where: "Customers and the Owner, for the emails ticked under Which emails.",
    ifChanged: "Applies to the next email. Emails already waiting still go out after Shabbos or Yom Tov. Every change is in the history and Undo puts back the setting before.",
  },
  emailHoldRestKinds: {
    what: "Which order emails are held over Shabbos and Yom Tov, one per line. receipt: payment receipts and order confirmations. payLink: payment links sent by email. latePayment: late payment notices. orderText: order texts sent by email when there is no text consent. ownerOrder: new order emails to the Owner. ownerMoney: payment and refund problem emails to the Owner. All are on the list now; take one off to let it go out at once.",
    where: "Only while Hold order emails over Shabbos and Yom Tov is on.",
    ifChanged: "Applies to the next email. Every change is in the history and Undo puts back the list before.",
  },
  payLinkRealOpenOnly: {
    what: "Texting apps (iPhone Messages, Android Messages, WhatsApp) open a payment link by themselves the moment the text arrives, to draw its little preview. Off (now): that counts as the customer opening the link, as today, so the hold is kept and a link refused for Shabbos gets its held hour even if the customer never looked. On: those preview robots get an empty page and change nothing, and the link counts as opened only once the page is really on the customer's screen and they touch, scroll or type (or, when the link goes straight on to the secure card page, as soon as it is on screen). Nothing new is shown to customers.",
    where: "Customers who get a payment link by text or email, and the holds on their items.",
    ifChanged: "The pay page follows the new setting within about a minute. Every change is in the history and Undo puts back the setting before.",
  },
  payLinkPreviewBots: {
    what: "The names of link-preview robots whose visits to a payment link are ignored while Count it as opened only when the customer really opens it is on. One per line; a visit whose browser name contains any of them is ignored. A visit with no browser name at all is always ignored.",
    where: "Only visits to payment links, and only while that switch is on.",
    ifChanged: "Applies within about a minute. Every change is in the history and Undo puts back the list before.",
  },
  siteA11yExtrasOn: {
    what: "Two helps for visitors who use a keyboard or a screen reader. A Skip to Main Content link is the first thing the Tab key reaches (hidden until then), so they do not have to go through the whole menu. And the light-grey sample number in the phone boxes is read aloud as Example: 845-415-7585, so it is not taken for a typed number. Off (now): neither. These are new words: turn on once you approve them.",
    where: "Website visitors who use a keyboard or a screen reader; nothing changes on screen for others.",
    ifChanged: "The website changes within about an hour. Every change is in the history and Undo puts back the setting before.",
  },
  siteBookPathTarget: {
    what: "Where the booking addresses people may type go: /book, /booking, /reserve and /order. The website has no online booking (reservations are by phone). unavailable (now): the page that says it is temporarily unavailable, with the phone number. home: the top of the home page, with Call to Book. contact: the Contact Us section. rentals: the Our Rentals section.",
    where: "Website visitors who type one of those addresses.",
    ifChanged: "Visitors go to the new place right after publishing. Not customer words (every choice uses pages already on the website); every change is in the history and Undo puts back the choice before.",
  },
  siteOnlineBooking: {
    what: "Online booking, first step. off (now): the website has no online booking (reservations are by phone). preview: only the Owner, signed in, can try it at Admin > Website > Online Booking Preview: pick a date, see every item with how many are free that day, choose items and an address, and see the same total the New Booking screen gives. The preview never saves an order, holds an item or takes a payment. Opening it to customers comes in a later step, after you approve its words.",
    where: "Only the Owner's Admin screens; customers see nothing either way.",
    ifChanged: "The preview page opens or closes right away. Every change is in the history and Undo puts back the choice before.",
  },
  websiteHoldMode: {
    what: "For when the website takes orders (not yet: the online booking preview holds nothing). How long a website order holds its items before it is paid. phone (now): the same as a payment link from the phone line (Payment link hold, phone line, 10 minutes). admin: the same as Admin New booking (25 minutes). own: the minutes in Website orders: own hold. continue: nothing is held until the customer presses Continue to Secure Payment, then the phone line's minutes.",
    where: "Website orders, once a website checkout exists. Nothing changes today.",
    ifChanged: "Takes effect for website orders made after the change. Every change is in the history and Undo puts back the choice before.",
  },
  websiteHoldMinutes: {
    what: "The minutes a website order holds its items when Website orders: how long items are held is set to own. 2 to 240. Now 10.",
    where: "Website orders, once a website checkout exists.",
    ifChanged: "Takes effect for website orders made after the change. Every change is in the history and Undo puts back the number before.",
  },
  seasonalJoinConfirmScope: {
    what: "What the Seasonal offers sign-up confirmation switch covers. asBuilt (now): JOIN and START texts and the phone line; a sign-up on the website always gets the confirmation (the first time the number ever signs up). all: the switch covers the website too, so with the switch off nobody gets it.",
    where: "New sign-ups for seasonal offers: by text, by phone and on the website.",
    ifChanged: "Takes effect for sign-ups after the change. Every change is in the history and Undo puts back the choice before.",
  },
  firstTextEndingMode: {
    what: "The ending on the first text a number gets. today (now): a number we never texted gets the short ending (Reply STOP to stop, or HELP for help.); a number texted before gets the long ending (Msg frequency varies. Msg and data rates may apply. Reply STOP to opt out, HELP for help. Terms: link) on its first order text after it agrees to texts. long: the long ending both times. short: the short ending both times. Both endings are your approved words, edited at Hotline prompts > Texts and emails.",
    where: "Customer texts: the first catalog, order or payment text to a number, and the first order text after a texting consent.",
    ifChanged: "Takes effect for texts sent after the change. Every change is in the history and Undo puts back the choice before.",
  },
  termsSwitchScope: {
    what: "What the Terms and Conditions switch controls. The Terms stay a draft until you fill the blanks, so every switch is off now. website (now): the switch covers the website only (the Terms page and its links); the payment page's Terms box, New booking's Terms question and the phone line's Terms step keep today's rule. all: the one switch covers all four. separate: one switch each (the website switch plus the three below), with a Turn All On button at Admin > Website. When a place is on through a switch, the acceptance records the Terms text you published, word for word.",
    where: "Customers on the website, the payment page and the phone line, and staff on New booking.",
    ifChanged: "Takes effect right away. Every change is in the history and Undo puts back the choice before.",
  },
  termsLivePayOn: {
    what: "Only with separate Terms switches: the Terms box on the payment page (the customer ticks it before paying). Off (now): no Terms box. Turn the website switch on too, so the Terms link opens.",
    where: "Customers on the payment page.",
    ifChanged: "Takes effect right away. Every change is in the history and Undo puts back the switch before.",
  },
  termsLiveBookingOn: {
    what: "Only with separate Terms switches: New booking asks how the customer accepted the Terms. Off (now): no Terms question.",
    where: "Staff on Admin New booking.",
    ifChanged: "Takes effect right away. Every change is in the history and Undo puts back the switch before.",
  },
  termsLivePhoneOn: {
    what: "Only with separate Terms switches: the phone line's Terms step before checkout (press pound to accept). Off (now): no Terms step.",
    where: "Callers booking on the phone line.",
    ifChanged: "Takes effect for calls after the change. Every change is in the history and Undo puts back the switch before.",
  },
  payReviewPageMode: {
    what: "What a payment link opens while the payment page has no Terms box. direct (now): an order with no delivery address goes straight to the secure card page, so the Setup box is not shown (an order with a delivery address already shows our page with the billing box). review: our review page always shows first, with the Setup box and no Terms box, then the customer continues to the secure card page. To show the Terms box too, publish the Terms and turn them on for the payment page (Legal pages: what the Terms switch controls).",
    where: "Customers who open a payment link.",
    ifChanged: "Takes effect for links opened after the change. Every change is in the history and Undo puts back the choice before.",
  },
  smsTermsLock: {
    what: "A lock on the texting terms page, which our texting approval lists. editable (now): edited with versions like the other legal pages. locked: its text and date cannot be changed (no draft, publish, Undo or Reset) until you set this back to editable; a change needs re-submission to the carriers. confirm: only you can change it, and publishing needs the typed words Change the texting terms; Undo and Reset are off for it.",
    where: "Admin, All settings: the texting terms page's text and date. Customers see no change.",
    ifChanged: "Takes effect right away. Every change is in the history and Undo puts back the choice before.",
  },
  siteCatalogTextMode: {
    what: "How Text Me the Catalog on the website checks that the number is the person's own. today (now): the ticked box, then the catalog texts. code: we text a 6-digit code first and the catalog goes once the right code is typed (one more text; 10 minutes, 5 wrong tries; its words are the sign-up code box's, so on the live site it starts once you approve those). email: Text Me the Catalog is turned off and Email Me the Catalog stays. reply: we text one short line asking to reply CATALOG, and the catalog goes only after that reply, within a day (its words are the two boxes below; until you fill them, the live site keeps today's way).",
    where: "Website visitors, on the catalog card (home page).",
    ifChanged: "Takes effect right away. Every change is in the history and Undo puts back the choice before.",
  },
  siteCatalogReplyAskText: {
    what: "For the reply way only: the text that asks the person to reply CATALOG. Empty (now) = not approved, so the live site does not use the reply way. A draft for you to review: Hup Up Attractions: To get our catalog by text, reply CATALOG.",
    where: "Texted to the number typed on the catalog card, in the reply way.",
    ifChanged: "Takes effect right away. New customer words: publish only once you approve them.",
  },
  siteCatalogReplyAskedLine: {
    what: "For the reply way only: the line on the page after that text is sent. Empty (now) = the usual sent line. A draft for you to review: We texted you. Reply CATALOG to that text to get our catalog.",
    where: "Website visitors, on the catalog card.",
    ifChanged: "Takes effect right away. New customer words: publish only once you approve them.",
  },
  unprovenSignupMode: {
    what: "Website promotions sign-ups saved before the phone code check, so the number was never proven (listed at Admin > Campaigns). leave (now): as today. ask: you can send each one, once, a short text asking to reply YES to keep getting offers (a button on Campaigns; never by itself); a YES within 7 days proves the number. exclude: they get no promotional text until they sign up again with a code, JOIN, START or YES.",
    where: "Promotional texts to those numbers, and the Campaigns page.",
    ifChanged: "Takes effect right away. Every change is in the history and Undo puts back the choice before.",
  },
  unprovenAskText: {
    what: "For ask only: the text asking an unproven website sign-up to reply YES. Empty (now) = not approved, so nothing can be sent. It must say how to stop. A draft for you to review: Hup Up Attractions: You signed up for our offers on our website. Reply YES to keep getting them. Reply STOP to stop.",
    where: "Texted once to each unproven number, when you press the button on Campaigns.",
    ifChanged: "Used the next time you press the button. New customer words: publish only once you approve them.",
  },
  startReplyMode: {
    what: "Twilio's own automatic reply to START and JOIN is set in the Twilio console, not here, and still says reply YES. This records what it should say and shows the exact words on Messages and triggers > Text rules, for Hark or you to paste in the console. console (now): leave it as it is. approved: your approved sign-up confirmation. short: a shorter reply for START and JOIN (a draft, waiting for your OK). app: turn the console reply off, so only our own confirmation goes (once per number, the first time it ever signs up).",
    where: "People who text START or JOIN to our texting number.",
    ifChanged: "Nothing changes for customers until the console is changed by hand. Every change is in the history and Undo puts back the choice before.",
  },
  siteSectionBreaks: {
    what: "A thin break with the logo between home page sections. Empty (now): none. Otherwise the spots, comma separated, 1 to 9: spot 1 is right after the first section shown, spot 2 after the second, and so on (Stay Informed, always last, is not counted). With today's order, 2 is between Our Rentals and Why Choose Hup Up Attractions (the suggested spot). Several spots are fine, for example 2, 5.",
    where: "Website visitors, on the home page (phones and computers).",
    ifChanged: "The home page changes within about a minute of publishing. Not customer words; every change is in the history and Undo puts back the spots before.",
  },
  siteLogoSkyHeader: {
    what: "Shows the logo on a light-blue rounded tile in the website header. Off (now): the logo straight on the white header, as today.",
    where: "Website visitors, at the top of every page.",
    ifChanged: "The website changes within about a minute of publishing. Not customer words; every change is in the history and Undo puts back the switch before.",
  },
  siteLogoSkyFooter: {
    what: "Shows the logo on a light-blue rounded tile in the website footer, instead of the written name Hup Up Attractions. Off (now): the written name, as today.",
    where: "Website visitors, at the bottom of every page.",
    ifChanged: "The website changes within about a minute of publishing. Not customer words; every change is in the history and Undo puts back the switch before.",
  },
  siteLogoSkyTab: {
    what: "Uses the logo on a light-blue square as the small icon in the browser tab (and when saved to a phone's home screen). Off (now): today's icon.",
    where: "Website visitors, in the browser tab.",
    ifChanged: "Browsers may keep the old icon for a while. Every change is in the history and Undo puts back the switch before.",
  },
  siteAreaCardStyle: {
    what: "The look of the two Service Area cards. today (now): Option C, the hero card style you approved (even navy border, solid navy shadow). A: soft white cards with a light shadow. B: outlined cards with a yellow top accent. The words stay the same. All three can be seen at Admin > Mock-ups > Service Area.",
    where: "Website visitors, on the home page Service Area section.",
    ifChanged: "The home page changes within about a minute of publishing. Not customer words; every change is in the history and Undo puts back the style before.",
  },
  adminExportExcelOn: {
    what: "Adds a Download Excel button on All Orders, beside Download CSV: the same list, with the same columns, as an Excel file. Off (now): CSV only, as today.",
    where: "The Owner, on Admin > All Orders.",
    ifChanged: "The button shows or hides right away. Every change is in the history and Undo puts back the switch before.",
  },
  adminExportSheetsOn: {
    what: "Adds Google Sheets buttons to every report on Reports: a file made for Google Sheets and a link that opens a new Google Sheet (then File, Import, Upload). No Google account link or key is needed. Off (now): Excel and CSV only, as today.",
    where: "Staff who can see Reports.",
    ifChanged: "The buttons show or hide right away. Every change is in the history and Undo puts back the switch before.",
  },
  siteIconStyle: {
    what: "The line weight of the website's icons (W2). regular (now): today's icons. bold: thicker lines. thin: lighter lines. The icons stay the same professional set; no emoji.",
    where: "Website visitors: every icon on the website.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  siteLogoSizePct: {
    what: "The size of the logo in the website header and footer, in percent of today's size (W3). 100 (now) = today; 60 to 160.",
    where: "Website visitors: the logo on every page.",
    ifChanged: "The website changes within about a minute. Undo puts back the size before.",
  },
  siteShowMiddletown: {
    what: "Adds Middletown to the Service Area towns on the website (W7). Off (now): Middletown is served but never shown on the website, the standing rule.",
    where: "Website visitors: the Service Area section.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  siteAreaLayout: {
    what: "How the nearby towns are laid out (W8). grid (now): even tiles, 2 or 3 per row. list: one town per row.",
    where: "Website visitors: the Service Area section.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  siteNavLayout: {
    what: "How the menu links sit in the website header on a computer (W8). even (now): spread evenly. left: close together on the left.",
    where: "Website visitors: the header menu.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  siteHoursHidden: {
    what: "Hours lines to leave off the website's Our Hours list (W9), by the name before the colon, one per line, for example Sunday, or Customer Service. Empty (now) = every line shows.",
    where: "Website visitors: the Our Hours section.",
    ifChanged: "The website changes within about a minute. Undo puts back the list before.",
  },
  siteMotzeiLineOn: {
    what: "Adds the Mutze Shabbos line to Our Hours in Abraham's November 6 format: 2 hours after Shabbos until 11:00 PM in winter, until 12:00 AM in summer (the times from the Hours page) (W9). Off (now): no Mutze Shabbos line, customer service is closed then.",
    where: "Website visitors: the Our Hours section.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  siteCatalogPreset: {
    what: "The look of the catalog card on the home page (W11). today (now): today's light blue card. compact: less space around it. bright: a yellow card with a yellow border.",
    where: "Website visitors: Our Rentals, the catalog card.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  siteErrorHeadingOwn: {
    what: "Your own heading for the page-not-found page (W13). Empty (now) = Abraham's words. The page shown when the website itself breaks keeps his words, because it must show even with the database down.",
    where: "Website visitors who open a page that is not there.",
    ifChanged: "The page changes within about a minute after you approve the exact words.",
  },
  siteErrorTextOwn: {
    what: "Your own line on the page-not-found page, followed by the phone number (W13). Empty (now) = Abraham's words.",
    where: "Website visitors who open a page that is not there.",
    ifChanged: "The page changes within about a minute after you approve the exact words.",
  },
  greyLineHome: {
    what: "The small grey line under the home page sign-up box (W16). short (now): Message and data rates may apply. long: the same plus Reply STOP to stop, or HELP for help.",
    where: "Website visitors: Stay Informed on the home page.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  greyLineTextAlerts: {
    what: "The small grey line on the Text Updates sign-up page (W16). short (now) or long, as on the home page.",
    where: "Website visitors: the Text Updates page.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  greyLinePay: {
    what: "The small grey line under the text boxes on the payment page (W16). short (now) or long.",
    where: "Customers paying by link: the payment page.",
    ifChanged: "The page changes within about a minute. Undo puts back the choice before.",
  },
  siteSamplePhoneOn: {
    what: "The very light grey sample number 845-415-7585 inside the empty phone box of the sign-up forms (W17). On (now, Abraham's decision). Off: an empty box.",
    where: "Website visitors: the sign-up boxes.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  signupConfirmEveryJoin: {
    what: "Sends the sign-up confirmation text each time a number signs up again on the website (W20). Off (now, Abraham's decision): only the first time a number ever signs up.",
    where: "Customers who sign up for texts on the website.",
    ifChanged: "Takes effect within about a minute. Undo puts back the choice before.",
  },
  catalogOldLinkMode: {
    what: "What an old catalog link does (W23). current (now, Abraham's decision): it opens the current catalog right away. notice: a short page says the catalog was updated, with a button to the new one (draft words, waiting for Abraham).",
    where: "Customers opening a catalog link from an older email or text.",
    ifChanged: "Takes effect at once. Undo puts back the choice before.",
  },
  sitePickupOn: {
    what: "Offers customer pickup with no delivery charge in website checkout (W25), now in the Owner's online booking preview. Off (now). Needs the pickup address below.",
    where: "The Owner's online booking preview; website checkout once it is turned on.",
    ifChanged: "Takes effect at once. Undo puts back the choice before.",
  },
  sitePickupAddress: {
    what: "Where customers pick up (W25). Used for the sales tax area too. Empty (now) = no pickup.",
    askAccountant: true,
    where: "Website checkout with pickup.",
    ifChanged: "Takes effect at once. Undo puts back the address before.",
  },
  sitePickupTimes: {
    what: "The pickup times customers see (W25), for example Sunday to Thursday, 9:00 AM to 5:00 PM. Empty (now) = none shown.",
    where: "Website checkout with pickup.",
    ifChanged: "Shows after you approve the exact words. Undo puts back the words before.",
  },
  sitePickupOffItems: {
    what: "Items that are delivery only, by item number (W25). Empty (now) = every item can be picked up when pickup is on.",
    where: "Website checkout with pickup.",
    ifChanged: "Takes effect at once. Undo puts back the list before.",
  },
  websiteRabbeinuTamMinutes: {
    what: "How many minutes after sunset the website checkout opens again on Mutze Shabbos and after Yom Tov (Rabbeinu Tam). 72 (now) is today's rule. From 30 to 120. The phone line keeps its own times.",
    where: "The website checkout and the payment link pages.",
    ifChanged: "The next Shabbos or Yom Tov opens at the new time. Every change is in the history and Undo puts back the number before.",
  },
  websiteCloseEarlyMinutes: {
    what: "Closes the website checkout and the payment link this many minutes before shkiah on Erev Shabbos and Erev Yom Tov (W26). 0 (now) = at shkiah, Abraham's decision; it still opens again at Rabbeinu Tam.",
    where: "Customers paying on the website before Shabbos and Yom Tov.",
    ifChanged: "Takes effect at once. Undo puts back the minutes before.",
  },
  siteCatalogLineMode: {
    what: "The catalog line in Our Rentals (W29). mailto (now, Abraham's decision): email info@hupupattractions.com with subject Catalog (automatic reply). form: only the catalog card's form, while the card is on.",
    where: "Website visitors: Our Rentals.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  signupYesAskText: {
    what: "The text asking a website sign-up to reply YES (W18). Used only when the code box is set to yes. Empty (now) = the YES way cannot run and sign-ups stay as decided, with no YES. It must name Hup Up Attractions, ask for YES and say how to stop.",
    where: "Customers who sign up for texts on the website, by text.",
    ifChanged: "Used after you approve the exact words. Undo puts back the words before.",
  },
  siteA11yStatementOn: {
    what: "An accessibility page at /accessibility saying how to reach us for help with anything on the website that is hard to read or use, with the phone number. Off (now): no page. On: the preview site shows the draft words; the live site shows the page only with your own words below.",
    where: "The website (/accessibility).",
    ifChanged: "The page shows or goes away at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteA11yStatement: {
    what: "Your own words for the accessibility page (a blank line starts a new paragraph). The phone number is added under them by the page. Empty (now): the draft words, on the preview site only.",
    where: "The accessibility page.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the words before.",
  },
  siteClosuresOn: {
    what: "Your decision today: no holidays on the website (the phone system handles them). The Website-First plan asks for holidays, temporary closures and an after-hours line in the hours section. Off (now): as today. On: each closure line below shows in the hours list only between its dates, and the after-hours line shows under the hours.",
    where: "The hours section of the home page.",
    ifChanged: "Shows or goes away at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteClosures: {
    what: "Closure lines, one per line: start date | end date | words, for example 2026-12-24 | 2026-12-25 | Closed Thursday and Friday, December 24 and 25. Dates are New York days, both included. Empty (now): none.",
    where: "The hours list, while closures are on.",
    ifChanged: "The new list is used at once. Every change is in the history and Undo puts back the list before.",
  },
  siteAfterHoursLine: {
    what: "A line under the hours telling customers what to do after hours, in your own words. Empty (now): none.",
    where: "The hours section, while closures are on.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the words before.",
  },
  siteAreaUnsupported: {
    what: "Places you do not serve, one per line. A place on this list never shows in the Service Area towns, never gets a town page and is never in the sitemap, even if it is in the town list. Empty (now): none.",
    where: "The Service Area section, the town pages and the sitemap.",
    ifChanged: "The place disappears from the website at once. Every change is in the history and Undo puts back the list before.",
  },
  siteAreaZips: {
    what: "The ZIP codes you serve, separated by commas or one per line (5 digits each). When filled, they show under the Service Area towns. Empty (now): no ZIP line, as today.",
    where: "The Service Area section of the home page.",
    ifChanged: "Shows at once (on the live site only once your words before them are saved). Every change is in the history and Undo puts back the list before.",
  },
  siteAreaZipLabel: {
    what: "Your words before the ZIP codes. Empty (now): the draft words ZIP codes we serve, on the preview site only.",
    where: "The Service Area section, under the towns.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the words before.",
  },
  siteItemDetailsOn: {
    what: "Public details on each item page, from the list below: capacity, ages, space needed, power, surface and anchoring, wet or dry, safety, what is included, add-ons, getting ready and rental conditions. A detail left empty shows nothing. Off (now): no details. On: the preview site shows them with draft field names; the live site only with your own field names below. Item pages themselves have their own switch.",
    where: "The website's item pages.",
    ifChanged: "Shows or goes away at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteItemDetails: {
    what: "The details, one block per item. Each block starts with the item's name on its own line, then one line per detail, written as the field, a colon and the words, for example power: One outlet within 50 feet. Fields: capacity, age, space, power, surface, wetdry, safety, included, addons, prep, conditions. Put a line with only --- between items. Only words you approve are published. Empty (now): none.",
    where: "The website's item pages.",
    ifChanged: "The pages show the new details at once. Every change is in the history and Undo puts back the list before.",
  },
  siteItemDetailLabels: {
    what: "Your own names for the detail fields on the page, one per line as field: name, for example space: Room Needed. A field you leave out keeps the draft name. Empty (now): the draft names, on the preview site only.",
    where: "The website's item pages.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the names before.",
  },
  siteCatalogApiOn: {
    what: "A read-only list of your categories and items for the future customer and employee apps, at the address /api/v1/catalog. It has only what the website shows: names, descriptions, sizes, pictures, order, and the price words the website shows. Never the count owned, costs, notes, bookings or customers. Off (now): the address answers not available. Nothing uses it yet.",
    where: "The address /api/v1/catalog only; no page changes.",
    ifChanged: "Opens or closes at once. Every change is in the history and Undo puts back the setting before.",
  },
  sitePageScheduleOn: {
    what: "Publish and unpublish dates for your own pages. Off (now): every page that is on shows, as today. On: a page listed below shows only between its dates and goes away by itself after the end date; a page not listed shows as before. A date never turns on a page that is off.",
    where: "Your own pages on the website, the menu and the list for Google.",
    ifChanged: "Takes effect at once. Every change is in the history and Undo puts back the setting before.",
  },
  sitePageSchedule: {
    what: "One line per page: the page name from its address (/p/name), its first day and its last day, with a bar between them, for example chanukah | 2026-12-10 | 2027-01-02. Write - instead of the last day for no end. New York days, both included. Empty (now): no dates.",
    where: "Your own pages on the website, the menu and the list for Google.",
    ifChanged: "Takes effect at once. Every change is in the history and Undo puts back the list before.",
  },
  sitePageSeoOn: {
    what: "Search settings for each of your own pages, and moves from old page addresses. Off (now): every page is shown to Google on the live site with the website's usual sharing picture, and an old address shows Page Not Found. On: the two lists below are used. Preview sites are never shown to Google, whatever is set.",
    where: "Your own pages (/p/name) and the list for Google.",
    ifChanged: "Takes effect at once; Google sees it the next time it visits. Every change is in the history and Undo puts back the setting before.",
  },
  sitePageSeo: {
    what: "One line per page: the page name from its address, index (Google may show it) or noindex (Google is asked not to show it, and it leaves the list for Google), and the address of the picture shown when the page is shared, or - for the usual one. For example party-tips | index | /photos/castle.jpg. Each page keeps its own address as its main address. Empty (now): none.",
    where: "Your own pages (/p/name) and the list for Google.",
    ifChanged: "Takes effect at once. Every change is in the history and Undo puts back the list before.",
  },
  sitePageMoves: {
    what: "When you rename a page, add a line old name | new name, so the old address sends visitors and Google to the new page for good (a permanent move, which Google treats like a 301). For example tips | party-tips. Only used when the old name is no longer a page. Empty (now): none.",
    where: "Old page addresses (/p/name).",
    ifChanged: "Takes effect at once. Every change is in the history and Undo puts back the list before.",
  },
  siteMediaLibraryOn: {
    what: "A media library under Website Photos at Admin > Website: each uploaded picture with its title, type, size, width and height, upload date and where it is used (home page, logo, your pages). Pictures are never deleted: Remove takes a photo off the home page and it shows as Archived, and a page that uses it still shows it. Off (now): the photos show as today.",
    where: "Admin > Website only; the website does not change.",
    ifChanged: "Shows or hides the list at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteMediaDetails: {
    what: "The details of each uploaded picture, written by Upload Photo: its address, type, size in bytes, width and height, upload date and title. You do not need to type here. Empty (now): no pictures uploaded since the library was added.",
    where: "Admin > Website, the media library.",
    ifChanged: "The library shows the new details. Every change is in the history and Undo puts back the list before.",
  },
  siteCategoryPagesOn: {
    what: "A page for each active catalog category, at /categories/name: the category's name, icon, picture and description from the catalog, and its items with their pictures and the price as your price setting shows it (with links to the item pages while those are on). A hidden category has no page and is not given to Google. Off (now): no category pages.",
    where: "The website and the list for Google.",
    ifChanged: "The pages open or close at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteCategorySeo: {
    what: "Your own search title and description for a category page, one line per category: the category's name, the title and the description, with a bar between them. For example Jumping Balloons | Bounce House Rentals | Bounce houses for parties in Monroe and Kiryas Joel. Up to 60 letters for the title and 160 for the description. A category with no line uses its name and its own description. Empty (now): none.",
    where: "The category pages' titles and descriptions for Google.",
    ifChanged: "Takes effect at once. Every change is in the history and Undo puts back the list before.",
  },
  siteFaqSearchFrom: {
    what: "The questions and answers page shows a search box once it has at least this many questions. 11 (now), so a page with 10 or fewer has no box. From 1 to 200.",
    where: "The website's questions and answers page (/faq).",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the number before.",
  },
  siteFaqOn: {
    what: "A questions and answers page at /faq, with Google's question data, a search box once there are more than 10 questions, and a Call button. Off (now): no page. On: the page shows once there is at least one question below; the live site also needs your own page words below (the drafts show on the preview site only).",
    where: "The website (/faq).",
    ifChanged: "The page shows or goes away at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteFaq: {
    what: "The questions and answers, each written as Q: the question, then A: the answer on the next line, with a blank line between them. Only words you approve are published. Empty (now): none.",
    where: "The questions and answers page.",
    ifChanged: "The page shows the new list at once. Every change is in the history and Undo puts back the list before.",
  },
  siteFaqWords: {
    what: "Your own words for the questions and answers page, one per line as name: words. Names: heading, intro, search, none (shown when a search finds nothing), call (the button). A name you leave out keeps the draft. Empty (now): the draft words, on the preview site only.",
    where: "The questions and answers page.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the words before.",
  },
  siteAnnouncementsOn: {
    what: "A short announcement at the top of the home page, such as a holiday reminder, that shows only between its start and end dates and goes away by itself. Off (now): no announcement. On: the first announcement whose dates include today shows.",
    where: "The top of the home page.",
    ifChanged: "Shows or goes away at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteAnnouncements: {
    what: "The announcements, one per line: start date | end date | words, for example 2026-12-20 | 2027-01-02 | Book early for Chanukah parties. Dates are New York days and both are included. Empty (now): none.",
    where: "The top of the home page, while announcements are on.",
    ifChanged: "The new list is used at once. Every change is in the history and Undo puts back the list before.",
  },
  sitePriceDisplay: {
    what: "How prices show on the item pages and in the Items block of your pages. As the switch (now): the Your pages show prices switch decides (off = no price, on = the exact price). None: never a price. Call for pricing: those words instead of a price. From: the word From and the item's price. Exact: the exact price. The price always comes from the catalog.",
    where: "The website's item pages and the Items block on your own pages.",
    ifChanged: "Shows at once. Call for pricing and From are draft words: the live site shows them only once you save your own words below. Every change is in the history and Undo puts back the setting before.",
  },
  sitePriceCallWords: {
    what: "Your words shown instead of a price when Prices is set to Call for pricing. Empty (now): the draft words Call for pricing, on the preview site only; the live site shows no price.",
    where: "The website's item pages and Items blocks.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the words before.",
  },
  sitePriceFromWord: {
    what: "Your word shown before the price when Prices is set to From. Empty (now): the draft word From, on the preview site only; the live site shows no price.",
    where: "The website's item pages and Items blocks.",
    ifChanged: "Shows at once. Every change is in the history and Undo puts back the word before.",
  },
  sitePhase1Lock: {
    what: "The Website-First plan keeps the website to information and inquiries in Phase 1: no online booking, cart or checkout. On: online booking (today only a try-out page for the Owner in Admin) and its pickup option are off, whatever their own switches say. Off (now): each switch works as it is set.",
    where: "Admin, Website (the online booking preview) and the website's booking addresses.",
    ifChanged: "The lock applies at once. Nothing saved is lost; turning it off puts every switch back as it was set. Every change is in the history and Undo puts back the setting before.",
  },
  siteInquiryFormOn: {
    what: "A contact inquiry form on its own page (/contact): name, phone, email, event date, town, the rental they are asking about, a message and the best time to call back, with two text boxes that are never ticked in advance. Each form makes a lead in Admin, Website Inquiries, and the Owner gets an alert. It never books, holds an item or takes a payment. Off (now): no form. On: the form shows on the preview site with the draft words; the live site shows it only once your own words below are saved and approved.",
    where: "The website (/contact) and Admin, Website Inquiries.",
    ifChanged: "The form shows or goes away at once. Leads already sent stay in Admin. Every change is in the history and Undo puts back the setting before.",
  },
  siteInquiryOrgFormOn: {
    what: "A form for schools, camps, shuls, companies and organizations (/contact/organizations): organization name, contact person, phone, email, event date, location, about how many people, the rentals they are asking about, whether they need a purchase order, and a message. It makes an organization lead in the same Website Inquiries list. No prices or terms are shown. Off (now): no form. On: as the contact form (preview site with the draft words, live site only with your approved words).",
    where: "The website (/contact/organizations) and Admin, Website Inquiries.",
    ifChanged: "The form shows or goes away at once; leads already sent stay. Every change is in the history and Undo puts back the setting before.",
  },
  siteOrgCalloutOn: {
    what: "A short line on the home page for schools, camps, shuls and companies, with a button to the organizations form. It shows only while the organizations form shows (its switch on, and on the live site your approved words). Off (now): no line.",
    where: "Near the top of the home page.",
    ifChanged: "Shows or goes away at once. Every change is in the history and Undo puts back the setting before.",
  },
  siteInquiryWords: {
    what: "Your own words for the two inquiry forms, one per line, written as name: words (for example, send: Send My Question). Names: contactHeading, contactIntro, orgHeading, orgIntro, name, phone, email, eventDate, town, address, interest, message, callbackTime, orgName, contactPerson, location, attendance, poRequired, orderTexts, promoTexts, consentNote, send, done, doneLine, limit, orgCallout, orgButton. A name you leave out keeps the draft. Empty (now): the draft words, used on the preview site only. Saving words here, with your approval, lets the live site show a form that is switched on.",
    where: "The inquiry forms on the website.",
    ifChanged: "The forms use the new words at once. Every change is in the history and Undo puts back the words before.",
  },
  siteInquiryPerPhoneHour: {
    what: "The most inquiry forms one phone number can send in an hour; the next one is refused. 3 (now). From 1 to 20.",
    where: "The website's contact and organizations forms.",
    ifChanged: "The next form uses the new number. Every change is in the history and Undo puts back the number before.",
  },
  siteInquiryDuplicateDays: {
    what: "A form from the same phone or email as an open inquiry from the last this many days is kept and linked to the first one, with no second alert to you. 30 (now). From 1 to 365.",
    where: "The website's contact and organizations forms, and Website Inquiries in Admin.",
    ifChanged: "The next form uses the new number. Every change is in the history and Undo puts back the number before.",
  },
  siteInquiryPerIpHour: {
    what: "The most inquiry forms one internet address may send in an hour, against floods of fake forms. One phone number may send 3 an hour. Now: 10.",
    where: "The inquiry forms on the website.",
    ifChanged: "The new limit applies to the next form. Every change is in the history and Undo puts back the setting before.",
  },
  signupYesPageLine: {
    what: "The line the sign-up page shows after the YES text is sent (W18). Empty (now) = the YES way cannot run.",
    where: "Website visitors who sign up for texts.",
    ifChanged: "Shows after you approve the exact words. Undo puts back the words before.",
  },
  sitePhotosOn: {
    what: "Shows the photos you upload at Admin > Website on the home page (W2). Off (now, Abraham's decision): no photos on the website.",
    where: "Website visitors: the home page, above Stay Informed.",
    ifChanged: "The website changes within about a minute. Undo puts back the choice before.",
  },
  sitePhotos: {
    what: "The website photos you uploaded, each with words saying what it shows (for screen readers and Google). Set by Upload Photo at Admin > Website. Empty (now) = none.",
    where: "Website visitors: the home page, while Website photos is on.",
    ifChanged: "The website changes within about a minute. Undo puts back the list before.",
  },
  optionLayers: {
    what: "Extra options for every setting: rules that give a setting another value only on one channel (website, phone line, staff and Admin), for some categories, items, customers or orders, between two dates, on some weekdays and hours, or only or never on Shabbos and Yom Tov; and who besides the Owner may change it. Each setting's own box has an Extra Options part to add or remove rules. None (now) = every setting works as today.",
    where: "Wherever the setting with a rule is used.",
    ifChanged: "A new rule takes effect within about a minute. Every change is in the history and Undo puts back the rules before. Rules with customer words wait until you approve the exact words; money settings stay Owner only.",
  },
  signupCodeMode: {
    what: "The website text sign-up code box. today (now): the live site keeps the open sign-up with no code until the code box words are approved; the preview checks the phone with a code. draft: the live site checks the phone with a 6-digit code, with the draft words. own: the same, with your own words (Text sign-up code box: your own words). off: the homepage Stay Informed sign-up box is hidden on the live site (the Text Updates page, catalog and order texts stay as they are).",
    where: "Website visitors who sign up for texts: the homepage and the Text Updates page.",
    ifChanged: "The website changes within about a minute of publishing. Every change is in the history and Undo puts back the choice before.",
  },
  signupCodeOwnWords: {
    what: "Your own words for the code box, one name and its words per line, for example label: Code From Our Text. There is a name for each of the ten lines of the box (the line saying the code was sent must keep the phone place marker); a wrong name is refused and the message lists the names. A name left out keeps the draft words. Used only when the code box is set to own.",
    where: "Website visitors who sign up for texts: the code step.",
    ifChanged: "The website changes within about a minute of publishing. Undo puts back the words before.",
  },
  siteLogoSource: {
    what: "Where the website logo comes from. url (now): the logo link box; empty = today's logo. upload: a picture you upload at Admin > Website (PNG, JPG or WebP, at most 1 MB, kept in the same free storage as the catalog photos); none uploaded = today's logo. both: the uploaded picture when there is one, else the link.",
    where: "Website visitors: the header logo on every page.",
    ifChanged: "The website changes within about a minute of publishing. Every change is in the history and Undo puts back the choice before.",
  },
  siteLogoUploaded: {
    what: "The uploaded logo picture, set by Upload Logo at Admin > Website. Empty (now) = none. Used only when Website logo is upload or both.",
    where: "Website visitors: the header logo on every page.",
    ifChanged: "The website changes within about a minute. Undo puts back the picture before.",
  },
  siteHomeSections: {
    what: "The home page's sections in the order they show, one per line: top, rentals, why, how, area, call, hours, contact, stay. Add the word off after one to hide it (for example: why off). Now all on, in today's order. Locked, with the reason: top stays first and on (it holds the page's main heading, which Google needs, and Call to Book); stay (Stay Informed) stays last, above the footer, and can be turned off.",
    where: "Website visitors, on the home page. While a section is hidden, its menu link is left out of the menu (and the footer's Rentals links while Our Rentals is hidden), so no link goes nowhere.",
    ifChanged: "The home page changes within about a minute of publishing. Not customer words, so no word approval is needed; every change is in the history and Undo puts back the order before.",
  },
  siteCatalogCardOn: {
    what: "Shows the catalog card on the home page, with the \"Email me the catalog\" and \"Text me the catalog\" boxes. Off: the card and both boxes are gone, and only the approved line to email info@ for the catalog stays; a box sent from an old open page answers that it could not send.",
    where: "Website visitors, under Our Rentals on the home page.",
    ifChanged: "The home page changes within about a minute. Nothing else changes: the catalog by phone (key 8) and by texting CATALOG keep working.",
  },
  siteCatalogSendsPerAddressPerDay: {
    what: "The most catalogs (by email and by text together) that one internet address can ask for from the website in 24 hours. It stops a robot from sending the catalog to many numbers or emails, since each text costs money. Each email address or number still gets the catalog once a day.",
    where: "Website visitors using the catalog card. Past the limit, the visitor sees the approved line that the catalog could not be sent, with our phone number.",
    ifChanged: "Takes effect at once. Higher lets more sends from one place (an office or school that shares one internet address); lower blocks robots sooner. Allowed from 1 to 100; the starting value was 10.",
    example: "At 10: a visitor who already asked for 10 catalogs today gets the could-not-send line on the 11th.",
  },
  hoursWebsiteNote: {
    what: "The note shown under the hours on the website.",
    where: "Website visitors, in the hours section.",
    ifChanged: "Visitors see the new note. Customer words: needs the Owner's approval.",
  },
  operatorTargets: {
    what: "The staff phones that ring when a caller presses 0 to speak to someone, one per line: \"Name | phone number | ring seconds\". Blank rings the Owner's phone.",
    where: "Callers who press 0.",
    ifChanged: "The next call rings the new list. Test a call after changing it.",
  },
  operatorMode: {
    what: "How the key 0 phones ring: one after another (sequential) or all at once (simultaneous).",
    where: "Callers who press 0 hear hold music either way.",
    ifChanged: "Simultaneous reaches someone faster but rings everyone.",
  },
  operatorAcceptPrompt: {
    what: "The staff member must press 1 to accept a key 0 call, so a personal voicemail cannot take it.",
    where: "Staff only: the staff member hears the announcement and presses 1. The caller keeps hearing hold music until then.",
    ifChanged: "Off: calls connect as soon as the staff phone picks up.",
  },
  operatorAcceptText: {
    what: "Older setting for the staff accept words. The announcement now comes from each line's settings.",
    where: "Not used for callers now.",
    ifChanged: "No effect on callers or staff; each line's announcement setting is the one in use.",
  },
  phoneStarNowHouseUnit: {
    what: "On the house number and unit steps, star (go back) ends the entry at once. The phone can end a typed entry on one key only, so pound then counts like a digit: after a short house number and pound, the caller waits the typing time. Off (default, today): pound ends the entry at once and star waits the typing time.",
    where: "Checkout on the phone: the house number and unit steps.",
    ifChanged: "On: star goes back at once there, and pound waits a few seconds. Off: as today.",
  },
  phoneStreetLetters: {
    what: "How many letters of the street name the keypad street search compares, 2 to 8 (default 4, today). When the line asking for the letters plays and says a number (\"the first four letters\"), that number is used, so what callers hear and the search always agree.",
    where: "Checkout on the phone: the street search with the keypad.",
    ifChanged: "Fewer letters find more streets to choose from; more letters find fewer.",
  },
  phoneAttractionTypes: {
    what: "The attractions on main-menu key 2 (instructions) and key 6 (learn about our rentals), in key order: add one from a category, remove one or change the order. Each menu is one recorded line that says every attraction and its key, so a menu uses this list only once its approved words or recording say exactly this list; until then today's three keys stay.",
    where: "Main-menu keys 2 and 6 on the phone.",
    ifChanged: "Once the menu words say it, callers hear and press the attractions in this order.",
  },
  phoneCatsMore: {
    what: "Key 9 on the phone's categories menu lists the active categories that have no phone key from 1 to 7, up to nine. Off by default, as today. Its two lines are new words waiting for Abraham; until he approves them the live line does not offer key 9.",
    where: "Bookings on the phone, the categories menu.",
    ifChanged: "Callers can reach categories that have no phone key of their own.",
  },
  phoneQtyAsk: {
    what: "Which categories ask how many on the phone, each with its highest number (2 to 9). Off for every category by default: each item goes in as one, as today. Never more than are free that day. The question is a new line waiting for Abraham's words; until he approves it the live line does not ask.",
    where: "Bookings on the phone, after an item and its date are chosen.",
    ifChanged: "Callers in that category are asked how many and can book several at once.",
  },
  phoneZipMenu: {
    what: "The towns on the phone's zip menu, by zip code, in key order: the first is key 1 and so on, and the next key types another zip. Today: Monroe, Highland Mills, Chester, Washingtonville, Central Valley and Harriman. The menu is one line that says each town, its zip and its key, so a changed list is used only once that line's approved words name exactly this list. Only zip codes that have a street list can be on it.",
    where: "Checkout on the phone, the address steps.",
    ifChanged: "Once the zip menu says the new list, callers press the new keys for the towns.",
  },
  phoneEmailEndings: {
    what: "The email endings a caller picks by key when the catalog is sent by email: the first ending is key 1 and so on, and the next key types another ending. Up to 8. Today: gmail.com, outlook.com, yahoo.com and icloud.com. The ending menu is one line that says each ending and its key, so a changed list is used only once that line's approved words name exactly these endings and keys.",
    where: "Main-menu key 8, catalog by email, on the keypad.",
    ifChanged: "Once the ending menu says the new list, callers press the new keys for the endings.",
  },
  phoneWithheldList: {
    what: "What a hidden number shows as, one per line: words Twilio sends for a hidden number (anonymous, private and so on) and numbers that stand for one. A blank caller number always counts. A withheld line in the block list blocks all of these.",
    where: "Callers with a hidden number, when the block list has a withheld line.",
    ifChanged: "Callers whose number shows as an added line are treated as withheld; a removed one reaches the hotline as a normal number.",
  },
  phoneBlockedAction: {
    what: "What a blocked caller gets: a busy signal (default, the call is never answered), a recording and then the end of the call, or the voicemail.",
    where: "Callers on the block list.",
    ifChanged: "Blocked callers are answered with the chosen line or the voicemail instead of a busy signal.",
  },
  phoneBlockedLine: {
    what: "The recording slot said to a blocked caller when the choice is a line. Empty means a busy signal.",
    where: "Callers on the block list, when they get a line.",
    ifChanged: "Blocked callers hear this line before the call ends.",
  },
  blockedCallers: {
    what: "Phone numbers that are blocked, one per line: an exact number, a pattern, or \"withheld\".",
    where: "Blocked callers hear a busy signal and are not connected.",
    ifChanged: "Takes effect on the next call. A wide pattern can block real customers.",
  },
  promosPerYear: {
    what: "The most promotional texts one customer can get in a calendar year. Abraham decided 5.",
    where: "Campaigns (who can still get a promo text this year) and every promo send. The text message terms page, the sign-up texts and the phone line say 5.",
    ifChanged: "The limit changes right away. The words customers see and hear still say 5, so a new number needs new approved words and new recordings first.",
  },
  staffMutzeEveryWeek: {
    what: "When on, staff can book a Mutze Shabbos on New booking every week of the year, not only during Chanukah and Chol Hamoed. Delivery is after Shabbos ends, pickup is Sunday morning, and it costs one day.",
    where: "Admin New booking only. The phone system and the website do not change: callers get Mutze Shabbos only during Chanukah and Chol Hamoed, as before.",
    ifChanged: "Off: a Saturday shows as closed on New booking again. Bookings already made stay as they are.",
  },
  staffMutzeDeliveryAfterMin: {
    what: "Mutze Shabbos deliveries start this many minutes after zman Rabbeinu Tam in Monroe (72 minutes after sunset), rounded to the nearest 5 minutes. 150 is two and a half hours, as Abraham set: about 8:10 PM on Saturday, December 5, 2026.",
    where: "Every Mutze Shabbos delivery time: the phone, New booking, the order page, the delivery list and texts.",
    ifChanged: "New Mutze Shabbos bookings show the new delivery time. Bookings already made keep theirs.",
  },
  phoneMenuNames: {
    what: "The plain name of each phone menu as the call log shows it (for example Bookings menu). The Owner can rename any of them. Names are for Admin only: callers never hear them and no recording changes.",
    where: "Admin only: the call log's Journey lines and each call's Menus line, on past and new calls alike.",
    ifChanged: "Every call in the log, past and new, shows the new name at once (each call keeps which menu it was, not the name).",
  },
  joinInviteText: {
    what: "The one-time text that invites a number to reply JOIN for special offers and new rentals. Approved wording (Abraham, Dec 1, 2026): \"Hup Up Attractions: You will receive text notifications and updates about your order. To also receive our special offers and new rentals, reply JOIN.\"",
    where: "The JOIN invite text, sent once to a number that gets order texts. It joins promos only after its owner replies JOIN (texting consent). JOIN number: (845) 415-7585.",
    ifChanged: "The next invite uses the new words. Invites already sent stay as they were.",
  },
  mutzeNightCutoff: {
    what: "In the summer the Mutze Shabbos delivery time can be after midnight (about June 19 to July 3, 2027, for example 12:15 AM). A delivery time from midnight until this time belongs to the Mutze Shabbos of the Saturday before. 6:00 AM to start.",
    where: "Every staff screen: the Calendar, Bookings by Date, the order page and the Deliveries screen show it under that Saturday as \"Mutze Shabbos, 12:15 AM\", not as Sunday; until this time on a Sunday night the Deliveries screen still opens on the Saturday.",
    ifChanged: "Staff screens group the after-midnight deliveries by the new time right away. No order is changed.",
  },
  mutzePriceChanukah: {
    what: "The price of a Mutze Shabbos booking (delivered Mutze Shabbos after Shabbos, picked up Sunday morning) during Chanukah: a percent of each item's one-day price, or the one-day price minus a dollar amount. Example: 75 percent makes a $100.00 item $75.00; minus $20.00 makes it $80.00 (never below $0.00).",
    where: "Every Mutze Shabbos booking in a Chanukah week: New booking, the cart, payment links, invoices, receipts and Bookkeeping, all with one calculation. Friday plus Mutze Shabbos keeps its own days setting.",
    ifChanged: "New Mutze Shabbos bookings use the new price. Orders already made keep theirs. 100 percent is the full one-day price, as before.",
  },
  mutzePriceCholHamoed: {
    what: "The price of a Mutze Shabbos booking during Chol Hamoed: a percent of each item's one-day price, or the one-day price minus a dollar amount. Example: 50 percent makes a $100.00 item $50.00.",
    where: "Every Mutze Shabbos booking in a Chol Hamoed week, everywhere it is priced. Friday plus Mutze Shabbos keeps its own days setting.",
    ifChanged: "New Mutze Shabbos bookings use the new price. Orders already made keep theirs.",
  },
  mutzePriceRegular: {
    what: "The price of a Mutze Shabbos booking on a regular week (not Chanukah or Chol Hamoed): a percent of each item's one-day price, or the one-day price minus a dollar amount. Example: minus $20.00 makes a $100.00 item $80.00.",
    where: "Mutze Shabbos bookings made by staff on New booking on regular weeks (and the phone, only once its regular-weeks switch is on).",
    ifChanged: "New Mutze Shabbos bookings use the new price. Orders already made keep theirs.",
  },
  phoneMutzeRegularWeeks: {
    what: "When on, the phone would offer Mutze Shabbos every Mutze Shabbos (not on a Yom Tov night), at the regular-weeks Mutze Shabbos price, with the same delivery after Shabbos and Sunday 9:00 AM pickup as Chanukah.",
    where: "Callers booking by phone.",
    ifChanged: "Stays off. It cannot be switched on until Abraham approves the phone lines for regular weeks.",
  },
  sensitiveSwitchGuard: {
    what: "When on, turning on call recording, the paid Google voice, phone card payments or Stripe asks for a fresh code sent to the Owner's own phone and typed words, so none of them can be turned on by a stray click or on a device left signed in.",
    where: "Owner only: the Phone settings, Hotline prompts slots and phone card payment pages, at the moment one of those is turned on. Turning them off is never blocked.",
    ifChanged: "Locked on (Abraham, Dec 1, 2026): those switches always need the code and the typed words to turn on. It cannot be switched off.",
  },
  callRecording: {
    what: "Records calls. Every caller would hear the recording notice first.",
    where: "Every caller.",
    ifChanged: "Stays off until the Owner approves the notice wording.",
  },
  stockAddress: {
    what: "The warehouse address where the delivery run starts and ends.",
    where: "Staff only: route links on the Delivery screen.",
    ifChanged: "Routes start and end at the new address.",
  },
  menuOrders: {
    what: "The order of the recordings in each phone menu.",
    where: "Callers hearing a menu.",
    ifChanged: "Edited on the Menu order page; callers hear the new order.",
  },
  offersStacking: {
    what: "What happens when an order qualifies for more than one saving (a customer discount and the 4th Sunday free). \"best\": only the biggest saving applies (how it has always worked). \"add\": both apply together, on top of the laser tag half price, and the discount is never more than the rentals cost.",
    where: "Customers: the discount on the order total on the phone, the payment link, the receipt and New booking. Thursday to Sunday, holiday weeks and closed-day prices never combine with anything, either way.",
    ifChanged: "New orders are priced with the new rule; orders already placed keep their price.",
    example: "A $300.00 order with a 10 percent customer discount ($30.00) that also gets a 4th Sunday worth $75.00: best takes off $75.00; add takes off $105.00.",
  },
  paidPromoSkipOptedIn: {
    what: "After a card payment, skips Line 8 (the seasonal offers by text question) for a caller whose number already gets promotional texts.",
    where: "Callers who just paid by card on the phone, right before the last goodbye line.",
    ifChanged: "Off: every paying caller hears the offers question, even if already signed up. A number that replied STOP never hears it either way.",
  },
  disconnectSilenceMinutes: {
    what: "How many minutes a caller with items in the cart can stay silent (no key pressed) before the phone asks whether the call got disconnected.",
    where: "Callers in the middle of a booking with items in the cart. Callers with an empty cart keep the usual timing.",
    ifChanged: "A bigger number waits longer before asking; a smaller number asks sooner. Allowed from 1 to 10 minutes.",
  },
  disconnectCheckSeconds: {
    what: "How many seconds the phone waits for a key after asking \"It sounds like we got disconnected. To continue, press any key.\"",
    where: "Callers with items in the cart who stayed silent for the minutes above.",
    ifChanged: "Any key in this time returns the caller to the exact step they were on. With no key, the goodbye line plays and the call ends. Allowed from 1 to 15 seconds.",
  },
  holidayPerDayChanukah: { what: "Chanukah rentals are charged one price per booking day, picked up the next morning.", where: "Customers booking during Chanukah.", ifChanged: "Off: normal pricing during Chanukah." },
  holidayPerDayCholHamoed: { what: "Chol Hamoed rentals are charged one price per booking day, picked up the next morning.", where: "Customers booking during Chol Hamoed.", ifChanged: "Off: normal pricing during Chol Hamoed." },
  holidayNoPromos: { what: "No offers or discounts during Chanukah and Chol Hamoed weeks.", where: "Customers booking those weeks.", ifChanged: "Off: offers can apply those weeks." },
  holidayPickupAfterShabbesMin: { what: "During those weeks, Friday rentals are picked up this many minutes after Shabbos.", where: "Customers with a Friday holiday rental.", ifChanged: "Pickup moves earlier or later." },
  holidayMutzeDeliveryAfterMin: { what: "Mutze Shabbos deliveries start this many minutes after Shabbos ends.", where: "Customers booking for Mutze Shabbos.", ifChanged: "Deliveries start earlier or later." },
  holidaySundayPickup: { what: "The pickup time on Sunday morning for holiday rentals.", where: "Customers with a Mutze Shabbos holiday rental.", ifChanged: "Pickup moves to the new time." },
  paddleBoatPriceCents: { what: "The price of each of the first paddle boats on one order (6000 = $60). Empty: the paddle boat item's own price in the catalog.", where: "Website, phone and staff bookings with paddle boats.", ifChanged: "New bookings and carts are priced with it." },
  paddleBoatLaterPriceCents: { what: "The price of each paddle boat from the lower-price boat on (4500 = $45).", where: "Website, phone and staff bookings with paddle boats.", ifChanged: "New bookings and carts are priced with it." },
  paddleBoatLaterFrom: { what: "Which boat on an order is the first one at the lower price (3 = boats 1 and 2 at the first price, boat 3 and after at the lower one).", where: "Website, phone and staff bookings with paddle boats.", ifChanged: "New bookings and carts are priced with it." },
  laserPackEvery: { what: "Laser tag: every this-many-th gun pack on a booking is discounted (3 = the 3rd, 6th, 9th ...).", where: "Website, phone and staff bookings with laser tag gun packs.", ifChanged: "New bookings and carts are priced with the new count." },
  laserPackPercent: { what: "Laser tag: how much that pack is discounted, in percent (50 = half price).", where: "Website, phone and staff bookings with laser tag gun packs.", ifChanged: "New bookings and carts are priced with the new percent." },
  discountCombine: { what: "Which discounts may be used together on one order. With every discount on No, an order gets only the one discount that saves the customer the most.", where: "Every booking's price: website, phone and staff.", ifChanged: "New prices follow the new rules." },
  thuSunTimes: { what: "A Thursday to Sunday booking (delivered Thursday, picked up Monday) costs this many times the rental items' day price (1.5 = one and a half).", where: "Website, phone and staff bookings kept Thursday to Sunday.", ifChanged: "New bookings get the new price; bookings already made keep theirs." },
  fourthSundayAfter: { what: "After this many Sundays in a row booked and paid, the next Sunday's rental is free (3 = the 4th Sunday).", where: "Customers who book Sundays in a row.", ifChanged: "New Sunday bookings count with the new number." },
  deliveryPromoKjCents: { what: "While the free delivery promo is on, delivery in Kiryas Joel costs this (0 = free).", where: "Bookings delivered in Kiryas Joel during the promo dates.", ifChanged: "New bookings in the promo dates get the new price. With the per-item delivery prices only a $0 promo price changes the charge, as before." },
  deliveryPromoAreaCents: { what: "While the free delivery promo is on, delivery in the nearby towns costs this (1000 = $10).", where: "Bookings delivered in the nearby towns during the promo dates.", ifChanged: "New bookings in the promo dates get the new price." },
  deliveryPromoOutsideCents: { what: "While the free delivery promo is on, delivery anywhere else costs this. Empty: the promo does not cover anywhere else (as before).", where: "Bookings delivered outside Kiryas Joel and the nearby towns during the promo dates.", ifChanged: "New bookings in the promo dates get the new price." },
  taxRatesByZone: { what: "A sales tax rate for a delivery zone on the map. A zone not on this list uses the business-wide sales tax.", where: "Every booking's tax, by where it is delivered.", ifChanged: "New prices use the new rate; orders already priced keep theirs until they are priced again.", askAccountant: true },
  laserAddonsMazeOnly: { what: "On: an additional laser gun pack can only be booked together with an inflatable maze (as before). Off: it can be booked without one, at its price without a maze.", where: "Website and staff bookings; the phone keeps its own menu rule until it is connected.", ifChanged: "New bookings follow it." },
  laserAddonPriceRules: { what: "Each laser tag add-on pack's own price with a maze and without one. Blank: with a maze, the item's catalog price; without one, the price of the guns-only set of the same size (as before).", where: "Every booking with an add-on pack: website, phone and staff.", ifChanged: "New bookings and carts are priced with it." },
  payStartEachTime: { what: "Off (as before): the hold restarts with the start-paying minutes only the first time the customer starts paying on a link. On: each time they start paying again (for example after closing the page), never shorter than the time left.", where: "Customers paying on a payment link.", ifChanged: "Links opened from now on follow it." },
  payLinkOwnMethodsOn: { what: "Off (as before): the payment link shows only the card form. On: your own paid-by-hand methods that tick Payment Link show under the heading below, each with its How to pay words. Turning it on is your OK of those words.", where: "Customers' payment links.", ifChanged: "Links opened from now on follow it. Payments by these methods are still marked paid by hand." },
  payLinkOwnMethodsTitle: { what: "The heading above your own payment methods on the payment link (a draft until you turn the switch on).", where: "Customers' payment links, only while the switch is on.", ifChanged: "Links opened from now on show the new heading." },
  paymentMethodList: { what: "Every way to pay, in one list: on or off, its order, and where it shows (phone line, New booking, payment link page, Bookkeeping). A new method is paid outside the system and marked paid by hand on the order (recorded as Other with its name).", where: "The order page's Record a payment now; the other screens once they are connected.", ifChanged: "Record a payment shows the new list at once." },
  addedFees: { what: "Fees such as late pickup, setup, cancellation or holiday: amount, when it applies, taxed or not, said on the phone or not. Each waits as Needs Claude to connect before it is charged by itself; staff add such a charge to an order as a service.", where: "Admin only for now.", ifChanged: "Nothing is charged until a fee is connected." },
  discountRules: { what: "Discounts that are not for one phone number: for everyone (on chosen items, days or dates), a customer's first booking, or a school or organization (its phone numbers). A coupon code is saved but waits until a box to type it in is connected. Each has a minimum order, On/Off, a place in the list and whether it combines.", where: "Every booking's price: website, phone and staff.", ifChanged: "New prices follow the list; orders already made keep theirs." },
  offerWordsDraft: { what: "Draft words for the Thursday to Sunday order note and the free Sunday offer name, for when those numbers change. A draft only: the order note and name stay as today until Abraham approves the words and Claude connects them.", where: "Nowhere yet (draft).", ifChanged: "Nothing changes for customers; only the draft is saved." },
  customOffers: { what: "The Owner's own offers, built on the Offers page from items, days or dates, percent or dollars off or times the price, every Nth item and a minimum order. Each has On/Off, a place in the list (priority) and whether it combines with other discounts.", where: "Every booking's price: website, phone and staff.", ifChanged: "New prices follow the list; orders already made keep theirs." },
  closedDayPriceTimes: { what: "An item kept over a closed day (for example Friday through Shabbos, picked up after) costs this many times its own day price. Every item counts, ocean balls and laser tag included.", where: "Website, phone and staff bookings that keep an item over a closed day.", ifChanged: "New bookings get the new price; bookings already made keep theirs." },
  editDeliveredOrders: { what: "Whether the Owner and the Secretary see Edit Order on a Delivered or Picked-up order, to add more items (its date, quantities and customer stay locked). Yes, as today.", where: "Staff only: the Orders list, the order page and New Booking's edit.", ifChanged: "No: Edit Order is hidden on Delivered and Picked-up orders, as in Message 82; it still shows on every other order except Cancelled." },
  closedDayOfferOn: { what: "Whether callers and staff are offered keeping an item from the day before a closed day to the day after (yes, as today).", where: "Phone, website and staff bookings for a closed day.", ifChanged: "No: a closed day is simply not bookable; nothing else is offered." },
  closedDayHolidayTimes: { what: "On Chanukah and Chol Hamoed, an item kept over a closed day costs this many times its own day price (2 to start, 1 to 3).", where: "Bookings kept over a closed day in Chanukah or Chol Hamoed.", ifChanged: "New bookings get the new price; bookings already made keep theirs." },
  holidayFridayMutzeDays: { what: "How many rental days are charged for Friday plus Mutze Shabbos.", where: "Customers keeping a rental from Friday through Mutze Shabbos.", ifChanged: "The price for that booking changes on new orders." },
  invoiceTermsDays: { what: "How many days a customer has to pay a new invoice, to start with (0 = due now).", where: "New invoices in Bookkeeping and Send invoice on an order.", ifChanged: "New invoices get a later due date; each invoice can still be changed when it is made." },
  invoiceCancelledBooking: { what: "What the customer's invoice shows once its booking is cancelled (a draft until Abraham approves).", where: "The invoice page customers open and print.", ifChanged: "Nothing until approved; then a cancelled booking's invoice shows nothing more owed and a grey badge." },
  mutzeAloneDaysUse: { what: "How the Mutze Shabbos alone days charged are used in the price (a draft until Abraham approves).", where: "Bookings of Mutze Shabbos alone (picked up Sunday).", ifChanged: "Nothing until approved; then new bookings: days times the one-day price, with or without the Mutze Shabbos price." },
  holidayMutzeAloneDays: { what: "How many rental days are charged for Mutze Shabbos alone.", where: "Customers booking only Mutze Shabbos.", ifChanged: "The price for that booking changes on new orders." },
};

export const CONFIG_EXPLANATIONS: Record<string, Explanation> = { ...OTHER, ...RING, ...BOOKS, ...TIMERS };

/** Plain-English helpers for the page. */
export const ACCOUNTANT_NOTE = ACCOUNTANT;
export function configExplanation(key: string): Explanation | null {
  return CONFIG_EXPLANATIONS[key] ?? null;
}
