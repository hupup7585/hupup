/**
 * New customer words Abraham has not approved yet (rule R3, and Abraham, Dec 2, 2026: "It should work even they have
 * questions"): a draft the Owner writes, and the approved copy. Customers never see a draft; the approved copy is
 * used only once the part it belongs to is connected (each DRAFT_WORDS entry says which). Every save is kept in the
 * settings history (configVersions) and Activity, and can be undone.
 */
export const DRAFT_WORDS = {
  deposit: { draftKey: "depositWordsDraft", approvedKey: "depositWords", title: "Deposit Words for Customers", help: "What the customer reads about the deposit and the balance due (payment page, receipt). {deposit}, {balance} and {date} fill in by themselves.", page: "/admin/owner-settings/deposit" },
  depositBalance: { draftKey: "depositBalanceWordsDraft", approvedKey: "depositBalanceWords", title: "Balance Words for Customers", help: "What the customer reads on the payment page when paying the rest after a deposit (only while Balance After a Deposit Paid by the Payment Link is On). {paid}, {balance} and {date} fill in by themselves.", page: "/admin/owner-settings/deposit" },
  orderPrefix: { draftKey: "orderPrefixWordsDraft", approvedKey: "orderPrefixWords", title: "How Customers See the Order Number", help: "How the order number with its prefix shows to customers, for example \"Order {number}\". {number} fills in by itself.", page: "/admin/owner-settings/order-number" },
  paymentReminderSubject: { draftKey: "paymentReminderSubjectDraft", approvedKey: "paymentReminderSubject", title: "Payment Reminder Email: Subject", help: "The subject line of the payment reminder email. {order}, {balance} and {date} fill in by themselves.", page: "/admin/owner-settings/payment-reminders" },
  paymentReminder: { draftKey: "paymentReminderWordsDraft", approvedKey: "paymentReminderWords", title: "Payment Reminder Email: Words", help: "The payment reminder email. {order} (the order number), {balance} (the amount still due), {date} (the due day) and {link} (the order's payment link) fill in by themselves.", page: "/admin/owner-settings/payment-reminders" },
  receiptRef: { draftKey: "receiptRefWordsDraft", approvedKey: "receiptRefWords", title: "Receipt: Transaction Number and Balance Line", help: "A line at the end of the receipt email after a phone payment (only while Receipt Shows the Transaction Number and Balance is On). {ref} (the card payment's transaction number) and {balance} (what is still due) fill in by themselves.", page: "/admin/owner-settings/receipt-line" },
  surfaceQuestion: { draftKey: "surfaceQuestionWordsDraft", approvedKey: "surfaceQuestionWords", title: "Setup Surface Question on the Website", help: "New plan A458: the question a website customer would answer about where the rental is set up (grass, concrete or asphalt, indoors, sand, other). Not connected yet: the website asks nothing until Abraham approves the words and the question is built. Staff pick the surface on New Booking and Edit Order meanwhile.", page: "/admin/owner-settings/surface-accessories" },
  quoteAcceptHeading: { draftKey: "quoteAcceptHeadingWordsDraft", approvedKey: "quoteAcceptHeadingWords", title: "Quote: Accept Online: Heading", help: "Shown on the customer's quote page, Accept This Quote box. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  quoteAcceptBody: { draftKey: "quoteAcceptBodyWordsDraft", approvedKey: "quoteAcceptBodyWords", title: "Quote: Accept Online: Words Above the Name Box", help: "Shown on the customer's quote page, Accept This Quote box. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  quoteAcceptButton: { draftKey: "quoteAcceptButtonWordsDraft", approvedKey: "quoteAcceptButtonWords", title: "Quote: Accept Online: Button", help: "Shown on the customer's quote page, Accept This Quote box. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  quoteAcceptDone: { draftKey: "quoteAcceptDoneWordsDraft", approvedKey: "quoteAcceptDoneWords", title: "Quote: Accept Online: After Accepting", help: "Shown on the customer's quote page, Accept This Quote box. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  eventPlanHeading: { draftKey: "eventPlanHeadingWordsDraft", approvedKey: "eventPlanHeadingWords", title: "Quote: Event Planning Form: Heading", help: "Shown on the customer's quote page, event planning form. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  eventPlanBody: { draftKey: "eventPlanBodyWordsDraft", approvedKey: "eventPlanBodyWords", title: "Quote: Event Planning Form: Words Above the Form", help: "Shown on the customer's quote page, event planning form. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  eventPlanButton: { draftKey: "eventPlanButtonWordsDraft", approvedKey: "eventPlanButtonWords", title: "Quote: Event Planning Form: Button", help: "Shown on the customer's quote page, event planning form. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  eventPlanDone: { draftKey: "eventPlanDoneWordsDraft", approvedKey: "eventPlanDoneWords", title: "Quote: Event Planning Form: After Sending", help: "Shown on the customer's quote page, event planning form. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  eventPlanError: { draftKey: "eventPlanErrorWordsDraft", approvedKey: "eventPlanErrorWords", title: "Quote: Event Planning Form: When Something Is Wrong", help: "Shown on the customer's quote page, event planning form. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  pickupSheetTitle: { draftKey: "pickupSheetTitleWordsDraft", approvedKey: "pickupSheetTitleWords", title: "Customer Pickup Sheet: Title", help: "Shown on the printed customer pickup sheet. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  pickupSheetIntro: { draftKey: "pickupSheetIntroWordsDraft", approvedKey: "pickupSheetIntroWords", title: "Customer Pickup Sheet: Opening Words", help: "Shown on the printed customer pickup sheet. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  pickupSheetAgree: { draftKey: "pickupSheetAgreeWordsDraft", approvedKey: "pickupSheetAgreeWords", title: "Customer Pickup Sheet: Agreement Line", help: "Shown on the printed customer pickup sheet. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  pickupSheetSignature: { draftKey: "pickupSheetSignatureWordsDraft", approvedKey: "pickupSheetSignatureWords", title: "Customer Pickup Sheet: Signature Line", help: "Shown on the printed customer pickup sheet. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  pickupSheetPrintedName: { draftKey: "pickupSheetPrintedNameWordsDraft", approvedKey: "pickupSheetPrintedNameWords", title: "Customer Pickup Sheet: Printed Name Line", help: "Shown on the printed customer pickup sheet. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  pickupSheetDate: { draftKey: "pickupSheetDateWordsDraft", approvedKey: "pickupSheetDateWords", title: "Customer Pickup Sheet: Date Line", help: "Shown on the printed customer pickup sheet. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  docViewGuests: { draftKey: "docViewGuestsWordsDraft", approvedKey: "docViewGuestsWords", title: "Quotes and Invoices: Extra Lines: Guest Count Label", help: "Shown on quotes and invoices, the event and sender lines. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  docViewEventType: { draftKey: "docViewEventTypeWordsDraft", approvedKey: "docViewEventTypeWords", title: "Quotes and Invoices: Extra Lines: Event Type Label", help: "Shown on quotes and invoices, the event and sender lines. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  docViewSender: { draftKey: "docViewSenderWordsDraft", approvedKey: "docViewSenderWords", title: "Quotes and Invoices: Extra Lines: Sender Label", help: "Shown on quotes and invoices, the event and sender lines. Customers see only the approved copy; until it is approved that part does not show.", page: "/admin/owner-settings/new-plan-words" },
  surveyService: { draftKey: "surveyServiceWordsDraft", approvedKey: "surveyServiceWords", title: "Satisfaction Survey by Phone: Service Question", help: "Shown on the Marketing page: the questions staff read to the customer after the event. Staff see the survey form only once every question is approved.", page: "/admin/owner-settings/new-plan-words" },
  surveyExperience: { draftKey: "surveyExperienceWordsDraft", approvedKey: "surveyExperienceWords", title: "Satisfaction Survey by Phone: Event Question", help: "Shown on the Marketing page: the questions staff read to the customer after the event. Staff see the survey form only once every question is approved.", page: "/admin/owner-settings/new-plan-words" },
  surveyItem: { draftKey: "surveyItemWordsDraft", approvedKey: "surveyItemWords", title: "Satisfaction Survey by Phone: Item Question", help: "Shown on the Marketing page: the questions staff read to the customer after the event. Staff see the survey form only once every question is approved.", page: "/admin/owner-settings/new-plan-words" },
  afterSaleSurveySubject: { draftKey: "afterSaleSurveySubjectWordsDraft", approvedKey: "afterSaleSurveySubjectWords", title: "After-Sale Survey Message: Email Subject", help: "Shown on the survey message customers get some days after pickup, with the survey link (the email's subject line; {link} is the survey link). Nothing is sent until both lines are approved and its switch is On.", page: "/admin/owner-settings/new-plan-words" },
  afterSaleSurveyMessage: { draftKey: "afterSaleSurveyMessageWordsDraft", approvedKey: "afterSaleSurveyMessageWords", title: "After-Sale Survey Message: Words", help: "Shown on the survey message customers get some days after pickup, with the survey link (the text message and the email's words; {link} is the survey link). Nothing is sent until both lines are approved and its switch is On.", page: "/admin/owner-settings/new-plan-words" },
  afterSaleUpsellSubject: { draftKey: "afterSaleUpsellSubjectWordsDraft", approvedKey: "afterSaleUpsellSubjectWords", title: "After-Sale Add-On Suggestion: Email Subject", help: "Shown on the add-on suggestion customers get some days after a booking, while the event is at least 3 days away, suggesting the add-on from the offer rules (the email's subject line; {item} and {addon} come from the offer rules on the Marketing page). Nothing is sent until both lines are approved and its switch is On.", page: "/admin/owner-settings/new-plan-words" },
  afterSaleUpsellMessage: { draftKey: "afterSaleUpsellMessageWordsDraft", approvedKey: "afterSaleUpsellMessageWords", title: "After-Sale Add-On Suggestion: Words", help: "Shown on the add-on suggestion customers get some days after a booking, while the event is at least 3 days away, suggesting the add-on from the offer rules (the text message and the email's words; {item} and {addon} come from the offer rules on the Marketing page). Nothing is sent until both lines are approved and its switch is On.", page: "/admin/owner-settings/new-plan-words" },
  afterSaleReferralSubject: { draftKey: "afterSaleReferralSubjectWordsDraft", approvedKey: "afterSaleReferralSubjectWords", title: "After-Sale Referral Invitation: Email Subject", help: "Shown on the referral invitation customers get some days after pickup, with the customer's own code (the email's subject line; {code} is R and the customer number). Nothing is sent until both lines are approved and its switch is On.", page: "/admin/owner-settings/new-plan-words" },
  afterSaleReferralMessage: { draftKey: "afterSaleReferralMessageWordsDraft", approvedKey: "afterSaleReferralMessageWords", title: "After-Sale Referral Invitation: Words", help: "Shown on the referral invitation customers get some days after pickup, with the customer's own code (the text message and the email's words; {code} is R and the customer number). Nothing is sent until both lines are approved and its switch is On.", page: "/admin/owner-settings/new-plan-words" },
  upsellCheckoutLine: { draftKey: "upsellCheckoutLineWordsDraft", approvedKey: "upsellCheckoutLineWords", title: "Add-On Line Before Checkout", help: "Shown on the Marketing page preview: the line a customer would see before checkout ({item} and {addon} come from the offer rules). Not on the website yet.", page: "/admin/owner-settings/new-plan-words" },
  // Payments A45, A74, A103 (Abraham's approved list, Dec 3, 2026): draft until Abraham approves the exact words
  paymentReminderText: { draftKey: "paymentReminderTextWordsDraft", approvedKey: "paymentReminderTextWords", title: "Payment Reminder Text: Words", help: "The payment reminder as a text message (only while Payment Reminder Texts is On). {order}, {balance}, {date} and {link} fill in by themselves. Keep it short: each 160 characters is one text segment.", page: "/admin/owner-settings/payment-reminders" },
  invoicePoLabel: { draftKey: "invoicePoLabelDraft", approvedKey: "invoicePoLabel", title: "Invoice: PO Number Line", help: "The line on the invoice with the customer's purchase order number (only while PO Number on Orders is On), for example \"PO number: {po}\". {po} fills in by itself.", page: "/admin/payments/more" },
  combinedSummaryTitle: { draftKey: "combinedSummaryTitleDraft", approvedKey: "combinedSummaryTitle", title: "Statement Title for Customers", help: "The title a customer would read on a statement of all their orders (combined or monthly billing). Staff see the statement on Payments > More Payment Tools; nothing is sent to customers.", page: "/admin/payments/more" },
  // Payments parked items (Dec 3, 2026): built around Abraham's questions; drafts until he approves the exact words
  offlineReceiptSubject: { draftKey: "offlineReceiptSubjectDraft", approvedKey: "offlineReceiptSubject", title: "Hand Payment Receipt: Subject", help: "The subject of the email receipt after cash, a check or another hand payment is recorded (only while Receipt Email for Hand Payments is On). {order} and {amount} fill in by themselves.", page: "/admin/payments/more" },
  offlineReceipt: { draftKey: "offlineReceiptWordsDraft", approvedKey: "offlineReceiptWords", title: "Hand Payment Receipt: Words", help: "The email receipt after a hand payment. {order}, {amount}, {method} and {balance} fill in by themselves.", page: "/admin/payments/more" },
  giftCardPayPage: { draftKey: "giftCardPayPageWordsDraft", approvedKey: "giftCardPayPageWords", title: "Gift Card Box on the Payment Page", help: "The words above the box where a customer types a gift card code (only while Gift Card Box on the Payment Page is On).", page: "/admin/payments/more" },
  giftCardPayPageDone: { draftKey: "giftCardPayPageDoneDraft", approvedKey: "giftCardPayPageDone", title: "Gift Card Box: Used Line", help: "What the customer reads after the gift card is used, for example \"{amount} from your gift card was applied to your order.\" {amount} fills in by itself.", page: "/admin/payments/more" },
  giftCardPayPageNo: { draftKey: "giftCardPayPageNoDraft", approvedKey: "giftCardPayPageNo", title: "Gift Card Box: Not Used Line", help: "What the customer reads when the gift card cannot be used (a wrong code, too many tries, or more than is due), for example \"That gift card could not be used. Please call us.\"", page: "/admin/payments/more" },
  // Books: invoice by text (Abraham, Nov 29, 2026): draft until Abraham approves the exact words
  invoiceTextMessage: { draftKey: "invoiceTextMessageWordsDraft", approvedKey: "invoiceTextMessageWords", title: "Invoice by Text: Message", help: "The text a customer would get when staff press Send Invoice by Text on the order page. {number} (the invoice number) and {link} (the customer's invoice link) fill in by themselves. The button shows only once this is approved. Keep it short: each 160 characters is one text segment.", page: "/admin/owner-settings/new-plan-words" },
  // Books BK-02 (changed delivery time): draft until Abraham approves the exact words
  changedTimeText: { draftKey: "changedTimeTextWordsDraft", approvedKey: "changedTimeTextWords", title: "Changed Delivery Time: Message", help: "The text or email body a customer would get when staff choose Text or Email under Notify the Customer of a Changed Time on the order page. {order}, {day} and {time} fill in by themselves. Nothing is sent until both lines are approved.", page: "/admin/owner-settings/new-plan-words" },
  changedTimeSubject: { draftKey: "changedTimeSubjectWordsDraft", approvedKey: "changedTimeSubjectWords", title: "Changed Delivery Time: Email Subject", help: "The subject line of that email. {order} fills in by itself. Nothing is sent until both lines are approved.", page: "/admin/owner-settings/new-plan-words" },
  payLinkSplit: { draftKey: "payLinkSplitWordsDraft", approvedKey: "payLinkSplitWords", title: "More Than One Card: Box Words", help: "The words above the amount box on the payment link, when a customer pays with more than one card (only while Pay with More Than One Card is On). Empty: no box.", page: "/admin/payments/more" },
  payTipHeading: { draftKey: "payTipHeadingDraft", approvedKey: "payTipHeading", title: "Tip at Checkout: Heading", help: "The words above the tip choices on the payment link (only while Tip at Checkout is On and the Tip Line Name is approved). Empty: no tip box.", page: "/admin/payments/more" },
  cardHoldWords: { draftKey: "cardHoldWordsDraft", approvedKey: "cardHoldWords", title: "Card Hold: Card Page Description", help: "The line on Sola's card page for a damage deposit card hold (only while Damage Deposit Card Hold is On). Empty: no description.", page: "/admin/payments/more" },
  tipLineName: { draftKey: "tipLineNameDraft", approvedKey: "tipLineName", title: "Tip Line Name", help: "The name of the tip line customers see on the order, receipt and invoice (only while Tip Line on the Order is On), for example \"Tip\".", page: "/admin/payments/more" },
} as const;
export type DraftWordsId = keyof typeof DRAFT_WORDS;

export const cleanWords = (s: unknown) => String(s ?? "").replace(/\r\n/g, "\n").trim().slice(0, 500);

export function draftWordsState(id: DraftWordsId, st: Record<string, unknown> | null | undefined): { draft: string; approved: string; waiting: boolean } {
  const d = DRAFT_WORDS[id];
  const draft = cleanWords(st?.[d.draftKey]);
  const approved = cleanWords(st?.[d.approvedKey]);
  return { draft, approved, waiting: Boolean(draft) && draft !== approved };
}

/**
 * Admin deep audit (Dec 4, 2026): the new plan parts customers would read (quote accept box, event planning form,
 * customer pickup sheet, the event and sender lines on quotes and invoices). Each line has a draft and an approved
 * copy (DRAFT_WORDS above, edited on Settings, New Plan Words). A part shows to customers only with every line approved.
 */
export const NEW_PLAN_WORD_GROUPS = {
  quoteAccept: ["heading", "body", "button", "done"],
  eventPlan: ["heading", "body", "button", "done", "error"],
  pickupSheet: ["title", "intro", "agree", "signature", "printedName", "date"],
  docView: ["guests", "eventType", "sender"],
  survey: ["service", "experience", "item"],
  afterSaleSurvey: ["subject", "message"],
  afterSaleUpsell: ["subject", "message"],
  afterSaleReferral: ["subject", "message"],
  upsellCheckout: ["line"],
  changedTime: ["text", "subject"],
  invoiceText: ["message"],
} as const;
export type NewPlanWordGroup = keyof typeof NEW_PLAN_WORD_GROUPS;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** The group's approved words, or null while any line is not approved yet (that part then does not show to customers). */
export function approvedWords<G extends NewPlanWordGroup>(group: G, st: Record<string, unknown> | null | undefined): Record<(typeof NEW_PLAN_WORD_GROUPS)[G][number], string> | null {
  const out: Record<string, string> = {};
  for (const f of NEW_PLAN_WORD_GROUPS[group]) {
    const id = `${group}${cap(f)}` as DraftWordsId;
    const v = cleanWords(st?.[DRAFT_WORDS[id].approvedKey]);
    if (!v) return null;
    out[f] = v;
  }
  return out as Record<(typeof NEW_PLAN_WORD_GROUPS)[G][number], string>;
}
/** The group's draft words (staff previews only; shown with a Draft note, never to customers). */
export function draftGroupWords<G extends NewPlanWordGroup>(group: G, st: Record<string, unknown> | null | undefined): Record<(typeof NEW_PLAN_WORD_GROUPS)[G][number], string> {
  const out: Record<string, string> = {};
  for (const f of NEW_PLAN_WORD_GROUPS[group]) out[f] = cleanWords(st?.[DRAFT_WORDS[`${group}${cap(f)}` as DraftWordsId].draftKey]);
  return out as Record<(typeof NEW_PLAN_WORD_GROUPS)[G][number], string>;
}
