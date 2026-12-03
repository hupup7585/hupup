import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Customer words the Owner can change (Abraham, Nov 28, 2026, 11:40 PM: "make sure every line for the invoice should
 * be editable by admin and so on for the whole admin"; 11:41 PM: "with a reset to the original and to last").
 *
 * Each word has its original text (today's exact words, so nothing changes until the Owner edits), the blanks it needs
 * ({amount}, {date}, ...), a plain-English explanation and an example. The Owner's text is saved as the setting
 * "words.<id>" through the same history as every setting (who, when, old and new), so Undo last change (step by step)
 * and Reset to original work the same way, and every change is in the audit log. A text that leaves out a needed
 * blank is refused.
 */
export type WordDef = { id: string; section: string; label: string; text: string; blanks: string[]; explain: string; example: string; /** longest text allowed (default 500) */ max?: number };

const W = (section: string, id: string, label: string, text: string, explain: string, example: string, max?: number): WordDef => ({
  id,
  section,
  label,
  text,
  blanks: [...text.matchAll(/\{([a-z]+)\}/gi)].map((m) => m[1]),
  explain,
  example,
  ...(max ? { max } : {}),
});

/** `staff`: a section only staff see (step 4 of the settings plan); the page then says "staff see them". */
export const WORD_SECTIONS: Record<string, { title: string; help: string; staff?: boolean }> = {
  invoice: { title: "Invoices and quotes", help: "The words printed on an invoice, quote or credit note, in Admin and on the customer's invoice page." },
  receipt: { title: "Receipt and payment lines", help: "The line names on the payment page, the receipt and the receipt text and email." },
  paylink: { title: "Payment link page", help: "The words a customer reads on the payment link page: the hold time, an expired link, items taken meanwhile and the nearest options (Abraham's approved words). {minutes} is filled in by itself." },
  booktabs: { title: "Bookkeeping tab names (staff screens only)", help: "The names of the Bookkeeping pages, in the side menu and as each page's big title. Customers never see these. Changing a name changes only the words, never what the page shows.", staff: true },
  // Books deep check B-26 (Dec 3, 2026): the names of the entry kinds and payment methods in Bookkeeping, today's to start
  bookwords: { title: "Bookkeeping words (staff screens only)", help: "The names of each kind of entry and each payment method on Income, Expenses, All entries and their downloads. Customers never see these. Changing a name changes only the words: the kinds themselves stay, since they decide where the money lands.", staff: true },
  outcomes: { title: "Call outcome names (staff screens only)", help: "How each phone call ended, as shown on the Call log, a customer's page and Search. Customers never see these. Changing a name changes only the words.", staff: true },
  driverbuttons: { title: "Driver screen buttons (staff screens only)", help: "The buttons on each stop of the Deliveries and driver screen. Customers never see these. Changing a word changes only the button's name, never what it does.", staff: true },
  stages: { title: "Delivery stage names (staff screens only)", help: "The names of each stop's stage on the Deliveries screen and the driver screen. Customers never see these. Changing a name changes only the words, never what the buttons do.", staff: true },
  roles: { title: "Staff role names (staff screens only)", help: "The names of the three staff roles on the Staff page. Customers never see these. Changing a name changes only the words, never what each role can do.", staff: true },
  tasks: { title: "Task words (staff screens only)", help: "The task status and priority names on Tasks, on each task, on the My tasks card and in the task downloads. Customers never see these. Changing a name changes only the words, never how a task works.", staff: true },
  inbox: { title: "Inbox words (staff screens only)", help: "The snooze menu in the email Inbox (on the list and on an open email). Customers never see these. Changing a word changes only the words, never when the email comes back.", staff: true },
  dashboard: { title: "Dashboard words (staff screens only)", help: "The card titles and period buttons on the Dashboard (the first Admin page). Customers never see these. Changing a word changes only the words, never the numbers.", staff: true },
  search: { title: "Search words (staff screens only)", help: "The words of the search bar (on the dashboard and the Search page) and the Search page. Customers never see these. Changing a word changes only the words, never what is found.", staff: true },
  newbooking: { title: "New booking words (staff screens only)", help: "The labels, hints and buttons on New booking. Customers never see these. Changing a word changes only the words, never what the form does.", staff: true },
  status: { title: "Order status names (staff screens only)", help: "The names staff see for an order's status: on the orders list and its filter, on each order and its history, on the dashboard, calendar, calls, customers and search. Customers never see these. Changing a name changes only the words, never how the order works.", staff: true },
  calendar: { title: "Calendar words (staff screens only)", help: "The heading, help line, buttons and color key on the Calendar. Customers never see these. Changing a word changes only the words, never which days or items show.", staff: true },
  customercols: { title: "Customers list column names (staff screens only)", help: "The column names at the top of the Customers list. Customers never see these. Changing a name changes only the heading, never what the column shows.", staff: true },
  orderscols: { title: "Orders list column names (staff screens only)", help: "The column names at the top of the Orders list. Customers never see these. Changing a name changes only the heading, never what the column shows.", staff: true },
  unitstatus: { title: "Equipment unit status names (staff screens only)", help: "The names staff see for each equipment unit's status on Equipment units (the list, the change box and the history) and in the email when a unit is taken out of service. Customers never see these. Changing a name changes only the words: only Available units can be booked, whatever their name.", staff: true },
  deliverytexts: { title: "Delivery texts to customers", help: "The four texts a driver (or staff) can send a customer from Deliveries: on the way, delivered, delay and pickup reminder (Abraham's approved words, Round 7). Drivers pick one; they can never type their own. They go only to customers who agreed to order texts, with the stop's newest photo when there is one." },
  // New plan item 33 (Abraham, Dec 2, 2026): the payment link texts staff send from Admin, today's words to start
  paylinktexts: { title: "Payment link texts sent from Admin", help: "The text (and email, when there is no text consent) with the payment link that staff send from New booking and from an order's page. Today's words to start. {number}, {date}, {amount}, {minutes} and {link} are filled in by themselves; the link is always the order's own." },
  // Settings plan "Not editable yet" (Hark for Abraham, Dec 1, 2026): the Voicemail, Campaigns and Compliance pages
  compliance: { title: "Compliance page words (staff screens only)", help: "The headings and help lines on the SMS Compliance page (and the report page other staff see). Customers never see these. Changing a word changes only the words, never the checks, the records or who is notified. {days}, {interval} and {count} are filled in by themselves.", staff: true },
  campaigns: { title: "Campaigns page words (staff screens only)", help: "The headings and help lines on the Campaigns page. Customers never see these: the campaign texts themselves are written on the page, with their required start and ending. Changing a word here never changes a limit (texts a year, sending hours, length). {max} and {chars} are filled in by themselves.", staff: true },
  voicemail: { title: "Voicemail page words (staff screens only)", help: "The headings, help lines and buttons on the Voicemail page. Customers never see these, and the phone's own recordings are not here (Hotline prompts). The voicemail password limits (3 wrong tries, then locked 15 minutes) stay fixed on purpose: they stop someone guessing a password.", staff: true },
  taxexempt: { title: "Tax exempt certificate form", help: "The email and text that send a tax exempt customer the New York form ST-119.1 to fill in, sign and send back (Abraham's approved words, Nov 29, 2026). They go out by themselves once when a tax exempt booking is saved without its certificate, and again each time staff press Send certificate form." },
};

export const WORD_DEFS: WordDef[] = [
  // Invoices (src/components/InvoiceDocument.tsx, src/lib/invoices.ts)
  // Invoice design (Abraham, Nov 29, 2026, 12:23-12:56 AM ET, final and approved; editable here, Nov 28, 11:39 PM)
  W("invoice", "invoice.businessName", "Business name", "Hup Up Attractions Inc.", "The name at the top of every invoice, quote and credit note.", "Hup Up Attractions Inc."),
  W("invoice", "invoice.tagline", "Tagline", "The Rental For All Your Occasions", "The line right under the name.", "The Rental For All Your Occasions"),
  W("invoice", "invoice.phone", "Phone line", "(845) 777-7585", "The phone number in the header, under the tagline.", "(845) 777-7585"),
  W("invoice", "invoice.website", "Website line", "hupupattractions.com", "The website in the header.", "hupupattractions.com"),
  W("invoice", "invoice.email", "Email line", "info@hupupattractions.com", "The email address in the header.", "info@hupupattractions.com"),
  W("invoice", "invoice.badgePaid", "Badge: paid", "Paid", "The green badge next to the title (Invoice) when nothing is left to pay.", "Paid"),
  W("invoice", "invoice.badgeUnpaid", "Badge: not paid", "Unpaid", "The red badge next to the title (Invoice) when there is a balance due.", "Unpaid"),
  W("invoice", "invoice.rentalsSubtotal", "Rentals subtotal", "Rentals subtotal", "The first line of the totals: the item lines added up (before delivery and tax).", "Rentals subtotal $350.00"),
  // The invoice email (Abraham's approved words, Nov 15, 2026), editable here (settings plan, step 2)
  W("invoice", "invoice.emailSubject", "Invoice email: subject", "Hup Up Attractions Invoice #{number}", "The subject of the email that sends a customer their invoice. {number} is the invoice number.", "Hup Up Attractions Invoice #1004"),
  W(
    "invoice",
    "invoice.emailBody",
    "Invoice email: text",
    "Thank you for choosing Hup Up Attractions! Here is your invoice, Invoice #{number}. You can view it and print it here:\n{link}\n\nIf you have any questions, please call us at (845) 777-7585.\n\nHup Up Attractions, We appreciate your business with us.",
    "The email that sends a customer their invoice (Send invoice on the order, and Email on Bookkeeping). {number} is the invoice number, {link} the link to their invoice page.",
    "Thank you for choosing Hup Up Attractions! Here is your invoice, Invoice #1004. You can view it and print it here: https://hupupattractions.com/invoice/...",
    1500,
  ),
  W("invoice", "invoice.titleInvoice", "Title of an invoice", "Invoice", "The big title at the top right of an invoice.", "Invoice"),
  W("invoice", "invoice.titleQuote", "Title of a quote", "Quote", "The big title at the top right of a quote.", "Quote"),
  W("invoice", "invoice.titleCredit", "Title of a credit note", "Credit note", "The big title at the top right of a credit note.", "Credit note"),
  W("invoice", "invoice.date", "Date line", "Date: {date}", "The date the document was made. {date} is filled in.", "Date: 2026-11-29"),
  W("invoice", "invoice.due", "Due date line", "Due: {date}", "When the invoice should be paid. {date} is filled in.", "Due: 2026-12-06"),
  W("invoice", "invoice.order", "Order line", "Order {order}", "The booking the invoice is for. {order} is the order number.", "Order 1068"),
  W("invoice", "invoice.billTo", "Bill to heading", "Bill to", "The small heading above the customer's name and address.", "Bill to"),
  W("invoice", "invoice.deliveryAddressHeading", "Delivery address heading", "Delivery Address", "The small heading above the delivery address on an invoice made from a booking.", "Delivery Address"),
  W("invoice", "invoice.itemsHeading", "Items heading", "Items", "The small heading above the list of items.", "Items"),
  W("invoice", "invoice.taxExempt", "Tax exempt line", "Tax exempt", "Shown under the customer when no sales tax is charged (the certificate number follows).", "Tax exempt, certificate 12345"),
  W("invoice", "invoice.colDescription", "Column: item", "Item", "The first column of the lines.", "Item"),
  W("invoice", "invoice.colQty", "Column: quantity", "Qty", "The quantity column.", "Qty"),
  W("invoice", "invoice.colPrice", "Column: price", "Price", "The price of one.", "Price"),
  W("invoice", "invoice.colAmount", "Column: amount", "Amount", "Quantity times price.", "Amount"),
  W("invoice", "invoice.rentalServices", "Line with no details", "Rental services", "The one line shown when an invoice has no item lines.", "Rental services"),
  W("invoice", "invoice.rentalLine", "Item line", "{item}", "Each item on an invoice made from a booking: {item} is \"Category - Item\". Its date shows under it by itself (\"Mon, Nov 30, 2026\").", "Jumping Balloon - Wheel Thrill"),
  W("invoice", "invoice.subtotal", "Subtotal", "Subtotal", "The lines added up, before discount and tax.", "Subtotal $300.00"),
  W("invoice", "invoice.discount", "Discount", "Discount", "Money off the subtotal.", "Discount -$25.00"),
  W("invoice", "invoice.salesTax", "Sales tax", "Sales tax", "The sales tax charged.", "Sales tax $24.38"),
  W("invoice", "invoice.total", "Total", "Total", "What the whole invoice costs.", "Total $299.38"),
  W("invoice", "invoice.deposit", "Deposit required", "Deposit required", "Shown when a deposit is asked for.", "Deposit required $50.00"),
  W("invoice", "invoice.paid", "Paid", "Paid", "One line for each payment the customer made (Abraham, Nov 29, 2026).", "Paid: $232.47"),
  W("invoice", "invoice.credits", "Credits", "Credits", "Credit notes taken off.", "Credits -$20.00"),
  W("invoice", "invoice.balanceDue", "Total due", "Total due", "What is still left to pay, after the payments (Abraham, Nov 29, 2026: \"Total due\").", "Total due: $67.53"),
  // Receipt and payment lines (src/lib/pay-breakdown.ts, src/lib/second-day.ts)
  W("receipt", "receipt.secondDay", "One and a half days: the half day", "Second day (50% off)", "The extra half day of a one-and-a-half-day booking (Thursday to Sunday, a closed day, Friday plus Mutze Shabbos), on its own line with its amount.", "Second day (50% off) $100.00"),
  W("receipt", "receipt.delivery", "Delivery", "Delivery", "The delivery charge line.", "Delivery $20.00"),
  W("receipt", "receipt.salesTax", "Sales tax", "Sales tax ({percent}%)", "The sales tax line. {percent} is the tax rate.", "Sales tax (8.125%) $17.47"),
  W("receipt", "receipt.discount", "Discount heading", "Discount", "The heading above money off.", "Discount"),
  W("receipt", "receipt.alreadyPaid", "Already paid heading", "Already paid", "Days of the same order that were paid before.", "Already paid"),
  W("receipt", "receipt.partial", "Partial payment heading", "Partial payment", "Shown when part of the order was paid before.", "Partial payment"),
  W("receipt", "receipt.paidSoFar", "Paid so far", "Paid so far", "How much was paid before this payment.", "Paid so far: $50.00"),
  W("receipt", "receipt.totalDue", "Total due", "Total due", "What is left to pay now.", "Total due $234.38"),
  // The payment link page (Abraham's approved words, Nov 13 / Nov 18, 2026), editable here (settings plan, step 2)
  W("paylink", "paylink.holdNote", "How long the link holds", "This link holds your booking for {minutes} minutes.", "Under the order on the payment link page. {minutes} is this link's hold: the phone's (10) for a link sent by the phone, the Admin hold (25) for one sent by staff.", "This link holds your booking for 10 minutes."),
  W("paylink", "paylink.expiredTitle", "Expired: title", "This payment link has expired", "The heading when the link's hold has ended.", "This payment link has expired"),
  W("paylink", "paylink.expiredBodyOne", "Expired: text (one item)", "Your item was back into stock so other customers could book. Tap below to check if it's still free for your date.", "Under the heading when the order has one item.", "Your item was back into stock so other customers could book..."),
  W("paylink", "paylink.expiredBodyMany", "Expired: text (several items)", "Your items were back into stock so other customers could book. Tap below to check if they are still free for your date.", "Under the heading when the order has several items.", "Your items were back into stock so other customers could book..."),
  W("paylink", "paylink.checkButton", "Expired: button", "Check availability again", "The button that holds the items again when they are still free.", "Check availability again"),
  W("paylink", "paylink.heldAgain", "Held again", "It's still available! We are holding it for you for the next {minutes} minutes.", "After the button, when the items are free again. {minutes} is this link's hold.", "It's still available! We are holding it for you for the next 10 minutes."),
  W("paylink", "paylink.goneOne", "Taken: one item", "This item is no longer available for your date.", "When someone else booked the item meanwhile.", "This item is no longer available for your date."),
  W("paylink", "paylink.goneMany", "Taken: several items", "These items are no longer available for your date.", "When someone else booked the items meanwhile.", "These items are no longer available for your date."),
  W("paylink", "paylink.goneCall", "Taken: call us", "Please call us at (845) 777-7585, to choose another option or another day.", "Under the taken items.", "Please call us at (845) 777-7585, to choose another option or another day."),
  W("paylink", "paylink.optionsIntro", "Nearest options", "Here are the nearest options that are free for you right now. Tap one to hold it for you:", "Above the nearest free options for a taken item.", "Here are the nearest options that are free for you right now..."),
  // Payment link timer (Abraham, Nov 30, 2026, 12:19 AM ET: approved words; {minutes} from Admin, 5 and 3 to start)
  W("paylink", "paylink.startPaying", "After the hold time", "Once you start paying, you get {minutes} more minutes.", "On the payment link page, after \"This link holds your booking for ... minutes.\": the extra time once the customer starts paying. {minutes} is the setting \"Payment link: minutes when the customer starts paying\" (5).", "Once you start paying, you get 5 more minutes."),
  W("paylink", "paylink.addTimeLastWarning", "Last extra time warning", "This is the last time to add {minutes} minutes.", "Shown with the more time button before the customer adds the last extra minutes (Abraham's approved words, Dec 1, 2026, 10:56 PM ET). {minutes} is the setting \"Payment link: minutes the add more time button adds\" (3).", "This is the last time to add 3 minutes."),
  W("paylink", "paylink.addTimeButton", "More time button", "Need more time? Add {minutes} minutes", "The button on the payment link page when about a minute is left. {minutes} is the setting \"Payment link: minutes the add more time button adds\" (3).", "Need more time? Add 3 minutes"),
  // Tax exempt certificate form (Abraham, Nov 29, 2026, 5:37 PM: approved words; {order} and {date} fill in by themselves)
  // Bookkeeping tab names (settings plan, step 7; src/lib/bookkeeping-tabs.ts)
  // Books deep check B-26 (Dec 3, 2026): Bookkeeping words, today's names to start
  W("bookwords", "bookkind.income", "Income (kind of entry)", "Income", "Money from a booking or a sale.", "Income", 40),
  W("bookwords", "bookkind.deposit", "Deposit (kind of entry)", "Deposit", "A deposit paid before the rest.", "Deposit", 40),
  W("bookwords", "bookkind.cancellation_fee", "Cancellation fee (kind of entry)", "Cancellation fee", "Money kept when a booking is cancelled.", "Cancellation fee", 40),
  W("bookwords", "bookkind.expense", "Expense (kind of entry)", "Expense", "Money paid out for the business.", "Expense", 40),
  W("bookwords", "bookkind.refund", "Refund (kind of entry)", "Refund", "Money given back to a customer.", "Refund", 40),
  W("bookwords", "bookkind.processor_fee", "Processor fee (kind of entry)", "Processor fee", "A card company's fee (Sola, Stripe).", "Processor fee", 40),
  W("bookwords", "bookkind.contractor", "Staff or contractor payment (kind of entry)", "Staff or contractor payment", "A payment to a staff member or contractor.", "Staff or contractor payment", 40),
  W("bookwords", "bookmethod.cash", "Cash (payment method)", "Cash", "How the money was paid, in Bookkeeping.", "Cash", 40),
  W("bookwords", "bookmethod.check", "Check (payment method)", "Check", "How the money was paid, in Bookkeeping.", "Check", 40),
  W("bookwords", "bookmethod.zelle", "Zelle (payment method)", "Zelle", "How the money was paid, in Bookkeeping.", "Zelle", 40),
  W("bookwords", "bookmethod.card", "Card (payment method)", "Card", "How the money was paid, in Bookkeeping.", "Card", 40),
  W("bookwords", "bookmethod.sola", "Card (Sola) (payment method)", "Card (Sola)", "How the money was paid, in Bookkeeping.", "Card (Sola)", 40),
  W("bookwords", "bookmethod.sola_phonepay", "Sola (phone) (payment method)", "Sola (phone)", "How the money was paid, in Bookkeeping.", "Sola (phone)", 40),
  W("bookwords", "bookmethod.stripe", "Stripe (payment method)", "Stripe", "How the money was paid, in Bookkeeping.", "Stripe", 40),
  W("bookwords", "bookmethod.bank", "Bank (payment method)", "Bank", "How the money was paid, in Bookkeeping.", "Bank", 40),
  W("bookwords", "bookmethod.other", "Other (payment method)", "Other", "How the money was paid, in Bookkeeping.", "Other", 40),
  W("booktabs", "booktab.overview", "Overview tab", "Overview", "Money in: the summary of income, expenses and what is owed.", "Overview", 40),
  W("booktabs", "booktab.income", "Income tab", "Income", "Money in: every payment received.", "Income", 40),
  W("booktabs", "booktab.payments", "Payments tab", "Payments", "Money in: payments by method, each day, week, month or year.", "Payments", 40),
  W("booktabs", "booktab.invoices", "Invoices tab", "Invoices", "Money in: invoices, quotes and credit notes.", "Invoices", 40),
  W("booktabs", "booktab.expenses", "Expenses tab", "Expenses", "Money out: what the business spent.", "Expenses", 40),
  W("booktabs", "booktab.bills", "Bills I owe tab", "Bills I owe", "Money out: bills still to pay.", "Bills I owe", 40),
  W("booktabs", "booktab.refunds", "Refunds tab", "Refunds", "Money out: refunds, voids and card chargebacks.", "Refunds", 40),
  W("booktabs", "booktab.processor", "Sola fees tab", "Sola fees", "Money out: card fees taken by Sola.", "Sola fees", 40),
  W("booktabs", "booktab.stripe", "Stripe fees tab", "Stripe fees", "Money out: card fees taken by Stripe.", "Stripe fees", 40),
  W("booktabs", "booktab.bank", "Bank & card tab", "Bank & card", "The bank account and credit card entries.", "Bank & card", 40),
  W("booktabs", "booktab.tax", "Sales tax tab", "Sales tax", "Sales tax collected and owed.", "Sales tax", 40),
  W("booktabs", "booktab.equipment", "Equipment tab", "Equipment", "The equipment bought and its value.", "Equipment", 40),
  W("booktabs", "booktab.people", "Staff & 1099 tab", "Staff & 1099", "Staff pay and 1099 contractors.", "Staff & 1099", 40),
  W("booktabs", "booktab.mileage", "Mileage tab", "Mileage", "Trips driven for the business.", "Mileage", 40),
  W("booktabs", "booktab.reports", "Reports tab", "Reports", "Reports to view and download.", "Reports", 40),
  W("booktabs", "booktab.ledger", "All entries tab", "All entries", "Every bookkeeping entry.", "All entries", 40),
  W("booktabs", "booktab.gl", "General ledger tab", "General ledger", "The accounts and their balances.", "General ledger", 40),
  W("booktabs", "booktab.settings", "Settings tab", "Settings", "Bookkeeping settings.", "Settings", 40),
  // Call outcome names (settings plan, step 6; the Call log)
  W("outcomes", "outcome.browsing", "Browsed only (outcome)", "Browsed only", "The caller listened but put nothing in the cart.", "Browsed only", 60),
  W("outcomes", "outcome.carted", "In cart (live) (outcome)", "In cart (live)", "The caller has items in the cart and the call is still going.", "In cart (live)", 60),
  W("outcomes", "outcome.checked_out", "Checked out (outcome)", "Checked out", "The caller finished a booking.", "Checked out", 60),
  W("outcomes", "outcome.dropped", "Hung up \u00b7 hold released (outcome)", "Hung up \u00b7 hold released", "The caller hung up with items in the cart; the items went back into stock.", "Hung up \u00b7 hold released", 60),
  W("outcomes", "outcome.forwarded", "Transferred to you (outcome)", "Transferred to you", "The call was passed to a staff phone.", "Transferred to you", 60),
  W("outcomes", "outcome.voicemail", "Left a voicemail (outcome)", "Left a voicemail", "The caller left a voicemail.", "Left a voicemail", 60),
  // Driver screen buttons (settings plan, step 5; src/app/admin/deliveries/StopActions.tsx)
  W("driverbuttons", "driver.call", "Call button", "Call", "Phones the customer.", "Call", 100),
  W("driverbuttons", "driver.sendTemplate", "Send text button", "Send template text", "Sends the delivery text picked in the list.", "Send template text", 100),
  W("driverbuttons", "driver.addPhoto", "Add photo button", "Add photo", "Takes or picks a photo of the stop.", "Add photo", 100),
  W("driverbuttons", "driver.markDelivered", "Mark delivered button", "Mark delivered", "Marks the delivery done.", "Mark delivered", 100),
  W("driverbuttons", "driver.markPickedUp", "Mark picked up button", "Mark picked up", "Marks the pickup done.", "Mark picked up", 100),
  W("driverbuttons", "driver.reportProblem", "Report a problem button", "Report a problem", "Opens the box to tell the office what went wrong.", "Report a problem", 100),
  W("driverbuttons", "driver.problemHint", "Problem box hint", "What happened? For example: no one home, wrong address, item damaged", "The grey hint inside the problem box.", "What happened? For example: no one home, wrong address, item damaged", 100),
  W("driverbuttons", "driver.sendToOffice", "Send to the office button", "Send to the office", "Sends the problem to the office (they get an email).", "Send to the office", 100),
  // Delivery stage names (settings plan, step 5; src/lib/delivery-stages.ts)
  W("stages", "stage.booked", "Booked", "Booked", "The stop is booked; the driver has not left yet.", "Booked", 40),
  W("stages", "stage.out_for_delivery", "Out for delivery", "Out for delivery", "The driver is on the way to deliver.", "Out for delivery", 40),
  W("stages", "stage.delivered", "Delivered", "Delivered", "The items were delivered.", "Delivered", 40),
  W("stages", "stage.out_for_pickup", "Out for pickup", "Out for pickup", "The driver is on the way to pick up.", "Out for pickup", 40),
  W("stages", "stage.picked_up", "Picked up", "Picked up", "The items were picked up.", "Picked up", 40),
  W("stages", "stage.accepted", "Accepted by the driver", "Accepted by the driver", "The driver took this stop (only with More Driver Steps on).", "Accepted by the driver", 40),
  W("stages", "stage.loaded", "Loaded", "Loaded", "The items are on the truck (only with More Driver Steps on).", "Loaded", 40),
  W("stages", "stage.arrived", "Arrived", "Arrived", "The driver is at the address (only with More Driver Steps on).", "Arrived", 40),
  W("stages", "stage.returned", "Back at the warehouse", "Back at the warehouse", "The picked-up items are back at the warehouse (only with More Driver Steps on).", "Back at the warehouse", 40),
  W("stages", "stage.inspected", "Checked after return", "Checked after return", "The returned items were checked (only with More Driver Steps on).", "Checked after return", 40),
  W("stages", "stage.problem", "Problem reported", "Problem reported", "The driver reported a problem (the office gets an email).", "Problem reported", 40),
  // Staff role names (settings plan, step 4 / section 8; the Staff page)
  W("roles", "roles.owner", "Owner", "Owner", "The role that can do everything (Abraham).", "Owner", 40),
  W("roles", "roles.secretary", "Secretary", "Secretary", "The role for bookings and customers.", "Secretary", 40),
  W("roles", "roles.delivery", "Delivery", "Delivery", "The role for drivers: only their own stops.", "Delivery", 40),
  // Task words (settings plan, step 4 / section 8; src/lib/tasks.ts)
  W("tasks", "tasks.todo", "Status: to do", "To do", "A task nobody started yet.", "To do", 40),
  W("tasks", "tasks.in_progress", "Status: in progress", "In progress", "A task someone is working on.", "In progress", 40),
  W("tasks", "tasks.done", "Status: done", "Done", "A finished task.", "Done", 40),
  W("tasks", "tasks.low", "Priority: low", "Low", "A task that can wait.", "Low", 40),
  W("tasks", "tasks.normal", "Priority: normal", "Normal", "A usual task (the priority picked at first).", "Normal", 40),
  W("tasks", "tasks.high", "Priority: high", "High", "An urgent task.", "High", 40),
  // Inbox words (settings plan, step 4; the snooze menu in src/app/admin/(app)/inbox)
  W("inbox", "inbox.snoozeTitle", "Snooze menu heading", "Snooze until...", "The small heading at the top of the snooze menu.", "Snooze until...", 60),
  W("inbox", "inbox.snoozeLater", "Snooze: later today", "Later today", "Brings the email back at 6 PM today (or in 3 hours when it is later than 5 PM).", "Later today", 60),
  W("inbox", "inbox.snoozeTomorrow", "Snooze: tomorrow", "Tomorrow", "Brings the email back tomorrow at 8 AM.", "Tomorrow", 60),
  W("inbox", "inbox.snoozeWeekend", "Snooze: Sunday", "This weekend (Sunday)", "Brings the email back on Sunday at 8 AM.", "This weekend (Sunday)", 60),
  W("inbox", "inbox.snoozeNextweek", "Snooze: next week", "Next week", "Brings the email back on Monday at 8 AM.", "Next week", 60),
  // Dashboard words (settings plan, step 4; src/app/admin/(app)/page.tsx)
  W("dashboard", "dashboard.week", "Period button: week", "This week", "The button that shows this week's numbers.", "This week", 60),
  W("dashboard", "dashboard.month", "Period button: month", "This month", "The button that shows this month's numbers (the one picked at first).", "This month", 60),
  W("dashboard", "dashboard.year", "Period button: year", "This year", "The button that shows this year's numbers.", "This year", 60),
  W("dashboard", "dashboard.revenue", "Card: booked revenue", "Booked revenue", "The money of the orders booked in the period.", "Booked revenue", 60),
  W("dashboard", "dashboard.orders", "Card: orders", "Orders", "How many orders were booked in the period.", "Orders", 60),
  W("dashboard", "dashboard.fleet", "Card: fleet use", "Fleet utilization", "How much of the equipment was booked (unit-days).", "Fleet utilization", 60),
  W("dashboard", "dashboard.today", "Card: today", "Today", "Today's deliveries and pickups (a link to today on the Calendar).", "Today", 60),
  W("dashboard", "dashboard.revenueWeeks", "Chart: revenue by week", "Revenue by event week", "The chart of the money per event week.", "Revenue by event week", 60),
  W("dashboard", "dashboard.leaderboard", "Card: leaderboard", "Leaderboard", "The items that brought the most money in the period.", "Leaderboard", 60),
  W("dashboard", "dashboard.upcoming", "Card: upcoming orders", "Upcoming orders", "The next orders coming up.", "Upcoming orders", 60),
  // Search words (settings plan, step 4; src/components/SearchBar.tsx, src/app/admin/(app)/search/page.tsx)
  W("search", "search.placeholder", "Search bar hint", "Search orders, customers, emails, voicemails and calls", "The grey hint inside the empty search bar.", "Search orders, customers, emails, voicemails and calls", 200),
  W("search", "search.button", "Search button", "Search", "The button at the end of the search bar.", "Search", 200),
  W("search", "search.tooShort", "Too short", "Type at least 2 letters: a name, phone number, email, address or order number.", "Shown before anything is typed (or only 1 letter).", "Type at least 2 letters: a name, phone number, email, address or order number.", 200),
  W("search", "search.empty", "Nothing found", "Nothing found for “{q}”.", "Shown when nothing matches. {q} is what was typed.", "Nothing found for “bounce”.", 200),
  W("search", "search.orders", "Orders heading", "Orders", "The heading over the matching orders.", "Orders", 200),
  W("search", "search.customers", "Customers heading", "Customers", "The heading over the matching customers.", "Customers", 200),
  W("search", "search.emails", "Emails heading", "Emails", "The heading over the matching emails.", "Emails", 200),
  W("search", "search.voicemails", "Voicemails heading", "Voicemails", "The heading over the matching voicemails.", "Voicemails", 200),
  W("search", "search.calls", "Calls heading", "Calls", "The heading over the matching calls.", "Calls", 200),
  // New booking words (settings plan, step 4; src/app/admin/(app)/pos/PosForm.tsx)
  W("newbooking", "newbooking.dateLabel", "Date label", "Event (delivery) date — pickup is the next open day", "Above the date box.", "Event (delivery) date — pickup is the next open day", 120),
  W("newbooking", "newbooking.customerHeading", "Customer heading", "Customer", "The heading over the customer's details.", "Customer", 120),
  W("newbooking", "newbooking.name", "Name box hint", "Full name *", "The grey hint in the name box (* means it must be filled in).", "Full name *", 120),
  W("newbooking", "newbooking.phone", "Phone box hint", "Mobile phone", "The grey hint in the phone box.", "Mobile phone", 120),
  W("newbooking", "newbooking.email", "Email box hint", "Email (optional)", "The grey hint in the email box.", "Email (optional)", 120),
  W("newbooking", "newbooking.address", "Address box hint", "Delivery address (or type a name, phone or street to find it in the Directory)", "The grey hint in the address box.", "Delivery address (or type a name, phone or street to find it in the Directory)", 120),
  W("newbooking", "newbooking.notes", "Notes box hint", "Notes", "The grey hint in the notes box.", "Notes", 120),
  W("newbooking", "newbooking.termsLabel", "Terms label", "Customer accepted the Terms and Conditions by *", "Above the choices of how the customer accepted the Terms.", "Customer accepted the Terms and Conditions by *", 120),
  W("newbooking", "newbooking.paymentHeading", "Payment heading", "Payment", "The heading over the payment choices.", "Payment", 120),
  W("newbooking", "newbooking.amountReceived", "Amount box hint", "Amount received", "The grey hint in the box for cash or check taken now.", "Amount received", 120),
  W("newbooking", "newbooking.pay_cash", "Payment choice: cash", "Cash", "The cash button.", "Cash", 120),
  W("newbooking", "newbooking.pay_check", "Payment choice: check", "Check", "The check button.", "Check", 120),
  W("newbooking", "newbooking.pay_card", "Payment choice: card", "Credit or debit card", "The card button.", "Credit or debit card", 120),
  W("newbooking", "newbooking.pay_later", "Payment choice: on delivery", "Pay on delivery", "The pay-on-delivery button.", "Pay on delivery", 120),
  W("newbooking", "newbooking.pay_link", "Payment choice: link", "Send payment link by text", "The payment link button.", "Send payment link by text", 120),
  W("newbooking", "newbooking.pay_hold", "Payment choice: hold", "Put on hold", "The put-on-hold button.", "Put on hold", 120),
  W("newbooking", "newbooking.bookButton", "Book button", "Book it", "The big button that saves the booking.", "Book it", 120),
  // The smaller lines inside the form (settings plan "Not editable yet", Dec 1, 2026)
  W("newbooking", "newbooking.taxExempt", "Tax exempt box", "Tax Exempt", "The tax exempt check box.", "Tax Exempt", 120),
  W("newbooking", "newbooking.taxExemptExplain", "Tax exempt explanation", "Check this for a school or organization with a New York tax exempt certificate. No sales tax will be charged.", "The small line under the tax exempt box.", "Check this for a school or organization with a New York tax exempt certificate. No sales tax will be charged.", 300),
  W("newbooking", "newbooking.exemptNumber", "Exempt number label", "Exempt Organization Number (6 Digits)", "Above the exempt number box.", "Exempt Organization Number (6 Digits)", 120),
  W("newbooking", "newbooking.exemptFile", "Certificate label", "Certificate (PDF or Photo)", "Above the certificate file box.", "Certificate (PDF or Photo)", 120),
  W("newbooking", "newbooking.holdLength", "Hold: for how long", "For How Long", "The first hold choice (a length of time).", "For How Long", 120),
  W("newbooking", "newbooking.holdExact", "Hold: until a date", "Until a Date and Time", "The second hold choice (an exact end).", "Until a Date and Time", 120),
  W("newbooking", "newbooking.billingDelivery", "Billing: same as delivery", "Billing address is the same as the delivery address", "The card billing box for the delivery address.", "Billing address is the same as the delivery address", 160),
  W("newbooking", "newbooking.billingHome", "Billing: same as home", "Billing address is the same as the home address", "The card billing box for the customer's home address.", "Billing address is the same as the home address", 160),
  W("newbooking", "newbooking.billingExplain", "Billing explanation", "Check a box to use that address as the card's billing address. Leave both empty to type a different billing address.", "The small line under the billing boxes.", "Check a box to use that address as the card's billing address. Leave both empty to type a different billing address.", 300),
  // Order status names on the staff screens (settings plan, step 4; src/components/StatusBadge.tsx)
  W("status", "status.HOLD", "On hold during a call", "On hold · in call", "An order the phone is holding while the customer is still on the call.", "On hold · in call", 40),
  W("status", "status.PENDING_PAYMENT", "Waiting for payment", "Awaiting payment", "The order is saved and the payment link was sent, but it is not paid yet.", "Awaiting payment", 40),
  W("status", "status.CONFIRMED", "Confirmed", "Confirmed", "The order is paid (or approved) and booked.", "Confirmed", 40),
  W("status", "status.DELIVERED", "Delivered", "Delivered", "The items were delivered to the customer.", "Delivered", 40),
  W("status", "status.PICKED_UP", "Picked up", "Picked up", "The items were picked up after the event.", "Picked up", 40),
  W("status", "status.CANCELLED", "Cancelled", "Cancelled", "The order was cancelled.", "Cancelled", 40),
  W("status", "status.NEEDS_ATTENTION", "Needs staff", "Needs staff attention", "Something needs a person to look at it (for example, paid after the Shabbos cut-off).", "Needs staff attention", 40),
  W("status", "status.ON_HOLD", "On hold", "On hold", "Staff put the order on hold.", "On hold", 40),
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET, his exact names; src/lib/card-status.ts)
  W("status", "status.CARD_APPROVED", "Card approved, not yet in Sola", "Card Approved", "Sola said the card was approved, but the sale is not found in Sola's records yet. Nothing is counted as paid and the items stay held until it is.", "Card Approved", 40),
  W("status", "status.CARD_DECLINED", "Card declined", "Card Declined", "The card was declined. No payment was recorded; the order stays on hold (a payment link gets extra minutes).", "Card Declined", 40),
  W("status", "status.ORDER_CONFIRMED", "Card order confirmed", "Order Confirmed", "The card sale was found in Sola's records for the right amount: paid, approved and confirmed.", "Order Confirmed", 40),
  W("status", "status.HOLD_EXPIRED", "Hold ended", "Hold expired", "The hold time ended before the customer paid, so the items went back into stock.", "Hold expired", 40),
  // Calendar words (settings plan, step 4; src/app/admin/(app)/calendar/page.tsx)
  W("calendar", "calendar.title", "Heading", "Availability", "The big heading at the top of the Calendar (the dates follow it).", "Availability", 300),
  W("calendar", "calendar.help", "Help line", "Starts with this week. ‹ › move one week, « » move a month. Days that are over are dark grey; you can still open them to see their bookings.", "The small help line under the heading.", "Starts with this week. ‹ › move one week, « » move a month. Days that are over are dark grey; you can still open them to see their bookings.", 300),
  W("calendar", "calendar.thisWeek", "This week button", "This week", "The button that goes back to this week.", "This week", 300),
  W("calendar", "calendar.today", "Today mark", "Today", "The small mark on today's date.", "Today", 300),
  W("calendar", "calendar.legendAvailable", "Color key: green", "Available", "The color key for a free cell.", "Available", 300),
  W("calendar", "calendar.legendBooked", "Color key: red", "Booked (event day)", "The color key for an item booked on its event day.", "Booked (event day)", 300),
  W("calendar", "calendar.legendPickup", "Color key: yellow", "Pickup day (still out)", "The color key for an item still out until its pickup day.", "Pickup day (still out)", 300),
  W("calendar", "calendar.legendCart", "Color key: blue", "Held in a live phone cart", "The color key for an item held while a caller is on the phone.", "Held in a live phone cart", 300),
  W("calendar", "calendar.legendOver", "Color key: grey", "Day is over", "The color key for a day that is over.", "Day is over", 300),
  W("calendar", "calendar.clickHint", "Booking hint", "Click a green cell to book that item for that day.", "The hint at the end of the color key.", "Click a green cell to book that item for that day.", 300),
  W("calendar", "calendar.onHold", "On hold heading", "On hold (reserved, not going out)", "The heading over the orders staff put on hold for the chosen day.", "On hold (reserved, not going out)", 300),
  // Customers list column names (settings plan, step 4; src/app/admin/(app)/customers/page.tsx)
  W("customercols", "customercols.name", "Name column", "Name", "The customer's name, a link to their page.", "Name", 40),
  W("customercols", "customercols.phone", "Phone column", "Phone", "Their phone number.", "Phone", 40),
  W("customercols", "customercols.email", "Email column", "Email", "Their email address.", "Email", 40),
  W("customercols", "customercols.bookings", "Bookings column", "Bookings", "How many orders they have.", "Bookings", 40),
  W("customercols", "customercols.lastEvent", "Last event column", "Last event", "The day of their latest event.", "Last event", 40),
  W("customercols", "customercols.texts", "Texts column", "Texts", "Whether they replied STOP, or agreed to get promotional texts.", "Texts", 40),
  // Orders list column names (settings plan, step 4; src/app/admin/(app)/orders/page.tsx)
  W("orderscols", "orderscols.number", "Order number column", "Order number", "The order number, a link to the order.", "Order number", 40),
  W("orderscols", "orderscols.customer", "Customer column", "Customer", "The customer's name and phone.", "Customer", 40),
  W("orderscols", "orderscols.dates", "Event → pickup column", "Event → pickup", "The event day and the pickup day.", "Event → pickup", 40),
  W("orderscols", "orderscols.items", "Items column", "Items", "What the customer booked.", "Items", 40),
  W("orderscols", "orderscols.channel", "Channel column", "Channel", "Where the order came from (phone, website, staff).", "Channel", 40),
  W("orderscols", "orderscols.total", "Total column", "Total", "The order total.", "Total", 40),
  W("orderscols", "orderscols.paid", "Paid column", "Paid", "How much is paid so far.", "Paid", 40),
  W("orderscols", "orderscols.status", "Status column", "Status", "The order's status (the names are under Order status names).", "Status", 40),
  W("orderscols", "orderscols.placedBy", "Placed By column", "Placed By", "Who placed the order: Website, Phone Line, or the staff member signed in to Admin (Nov 30, 2026).", "Placed By", 40),
  // Equipment unit status names (settings plan, step 4; src/lib/units.ts)
  W("unitstatus", "unitstatus.available", "Available", "Available", "The unit is ready and can be booked.", "Available", 40),
  W("unitstatus", "unitstatus.maintenance", "In maintenance", "Under maintenance", "The unit is being fixed or cleaned and cannot be booked.", "Under maintenance", 40),
  W("unitstatus", "unitstatus.damaged", "Damaged", "Damaged", "The unit is damaged and cannot be booked.", "Damaged", 40),
  W("unitstatus", "unitstatus.missing", "Missing", "Missing", "The unit cannot be found and cannot be booked.", "Missing", 40),
  W("unitstatus", "unitstatus.unavailable", "Not available", "Unavailable", "The unit is out of service for another reason and cannot be booked.", "Unavailable", 40),
  // Delivery texts to customers (Abraham's approved words, Round 7; src/lib/delivery-templates.ts), editable here
  W("deliverytexts", "deliverytext.on_the_way", "Driver on the way", "Hello, this is Hup Up Attractions. Your delivery driver is on the way with your rental order. Thank you!", "Sent when the driver leaves for the delivery.", "Hello, this is Hup Up Attractions. Your delivery driver is on the way with your rental order. Thank you!", 320),
  W("deliverytexts", "deliverytext.delivered", "Delivery completed", "Hello, your Hup Up Attractions delivery has been completed. Your rental items have been delivered. Thank you for choosing Hup Up Attractions!", "Sent after the items are delivered.", "Hello, your Hup Up Attractions delivery has been completed. Your rental items have been delivered. Thank you for choosing Hup Up Attractions!", 320),
  W("deliverytexts", "deliverytext.delay", "Delivery delay", "Hello, this is Hup Up Attractions. Your delivery is experiencing a delay. We will update you as soon as possible. Thank you for your patience.", "Sent when the delivery is running late.", "Hello, this is Hup Up Attractions. Your delivery is experiencing a delay. We will update you as soon as possible. Thank you for your patience.", 320),
  W("deliverytexts", "deliverytext.pickup_reminder", "Pickup reminder", "Hello, this is Hup Up Attractions. This is a reminder that your rental pickup is scheduled. Thank you!", "Sent before the pickup.", "Hello, this is Hup Up Attractions. This is a reminder that your rental pickup is scheduled. Thank you!", 320),
  W("paylinktexts", "paylinktext.newBooking", "From New booking (payment link)", "Hup Up Attractions order #{number} for {date}: ${amount}. Pay securely within {minutes} minutes to confirm: {link}", "Sent when staff save a booking on New booking with Payment link. {minutes} is the Admin payment link hold.", "Hup Up Attractions order #1094 for Sunday, December 6: $150.00. Pay securely within 25 minutes to confirm: https://hupupattractions.com/pay/1094"),
  W("paylinktexts", "paylinktext.orderPage", "From an order's page (Send payment link)", "Hup Up Attractions order #{number} for {date}: ${amount} due. Pay securely here: {link}", "Sent when staff press Send payment link on an order's page. {amount} is what is still due.", "Hup Up Attractions order #1094 for Sunday, December 6: $150.00 due. Pay securely here: https://hupupattractions.com/pay/1094"),
  W("taxexempt", "taxexempt.emailSubject", "Email subject", "Tax Exempt Form for Your Order #{order}", "The subject of the email with the form attached. {order} is the order number.", "Tax Exempt Form for Your Order #1094"),
  W(
    "taxexempt",
    "taxexempt.emailBody",
    "Email text",
    "Dear Mosad/Organization,\n\nThank you for choosing Hup Up Attractions! Your order #{order} for {date} is marked tax exempt, so no sales tax was charged.\n\nPlease fill out and sign the attached New York State Form ST-119.1, including your 6-digit exempt organization number, and send it back by replying to this email.\n\nPlease note: we cannot deliver the rentals until we receive the completed form.\n\nThank you,\nHup Up Attractions\n(845) 777-7585",
    "The email the form goes with (the filled-in ST-119.1 PDF is attached; a reply comes to the business inbox). {order} is the order number, {date} the event day (for example Sunday, December 6, 2026).",
    "Dear Mosad/Organization, Thank you for choosing Hup Up Attractions! Your order #1094 for Sunday, December 6, 2026 is marked tax exempt...",
    1500,
  ),
  W(
    "taxexempt",
    "taxexempt.text",
    "Text message",
    "Hup Up Attractions: Your order #{order} for {date} is tax exempt. Please fill out, sign and send back NYS Form ST-119.1 (also sent to your email): {link}. We cannot deliver the rentals until we receive the completed form. Questions? Call (845) 777-7585.",
    "The text from the hotline number, with a link to the form. {order} is the order number, {date} the event day, {link} the link to the form.",
    "Hup Up Attractions: Your order #1094 for Sunday, December 6, 2026 is tax exempt. Please fill out, sign and send back NYS Form ST-119.1 (also sent to your email): https://hupupattractions.com/forms/hup-up-st-119-1.pdf. ...",
  ),
  // The Compliance, Campaigns and Voicemail pages (settings plan "Not editable yet", Dec 1, 2026): today's words
  W("compliance", "compliance.title", "Page heading", "SMS Compliance", "The big heading on the Compliance page (Owner).", "SMS Compliance", 80),
  W("compliance", "compliance.intro", "Help line", "Last {days} days. Review at least every {interval} days: system checks, employee access, consent records, opt-outs, and promotional messages.", "Under the heading. {days} is the period shown, {interval} how often to review.", "Last 30 days. Review at least every 90 days: system checks, employee access, consent records, opt-outs, and promotional messages.", 300),
  W("compliance", "compliance.reportTitle", "Report page heading", "Report a Compliance Issue", "The heading the Secretary and Delivery see (they can only report).", "Report a Compliance Issue", 80),
  W("compliance", "compliance.reportHelp", "Report page help line", "Report any suspected SMS compliance problem or unauthorized access to customer information right away. The owner is notified immediately.", "Under the report heading.", "Report any suspected SMS compliance problem or unauthorized access to customer information right away. The owner is notified immediately.", 300),
  W("compliance", "compliance.review", "Periodic Review heading", "Periodic Review", "The box where the Owner marks a review done.", "Periodic Review", 80),
  W("compliance", "compliance.checks", "Automatic Checks heading", "Automatic Checks", "The list of problems the system found.", "Automatic Checks", 80),
  W("compliance", "compliance.consent", "Consent Records heading", "Consent Records", "The count of text consents in the period.", "Consent Records", 80),
  W("compliance", "compliance.promos", "Promotional Messages heading", "Promotional Messages", "The count of promo texts in the period.", "Promotional Messages", 80),
  W("compliance", "compliance.optOuts", "Opt-Outs heading", "Opt-Outs Processed ({count})", "The STOP and other opt-outs. {count} is how many.", "Opt-Outs Processed (4)", 80),
  W("compliance", "compliance.access", "Employee Access heading", "Employee Access", "Who can sign in to Admin.", "Employee Access", 80),
  W("compliance", "compliance.accessHelp", "Employee Access help line", "Owner sign-ins without a staff account: {count}. Deactivate anyone who no longer needs access.", "Under the staff list. {count} is the number of Owner sign-ins.", "Owner sign-ins without a staff account: 2. Deactivate anyone who no longer needs access.", 300),
  W("compliance", "compliance.issues", "Reported Issues heading", "Reported Issues ({count})", "Issues staff reported. {count} is how many.", "Reported Issues (0)", 80),
  W("compliance", "compliance.newIssue", "Report a New Issue heading", "Report a New Issue", "Above the report form on the Owner's page.", "Report a New Issue", 80),
  W("campaigns", "campaigns.title", "Page heading", "Campaigns", "The big heading on the Campaigns page.", "Campaigns", 80),
  W("campaigns", "campaigns.intro", "Help line", "Seasonal promo texts. Only customers who signed up for promos get them, at most {max} a year each. Texts go out between 8 AM and 9 PM in the customer\u2019s time.", "Under the heading. {max} is the most promo texts a customer gets a year (fixed). Changing the hours here does not change when texts go out.", "Seasonal promo texts. Only customers who signed up for promos get them, at most 5 a year each. Texts go out between 8 AM and 9 PM in the customer\u2019s time.", 300),
  W("campaigns", "campaigns.join", "JOIN Invitation heading", "JOIN Invitation", "The box about the JOIN invitation text (Owner).", "JOIN Invitation", 80),
  W("campaigns", "campaigns.list", "Campaigns list heading", "Campaigns", "The heading over the list of campaigns.", "Campaigns", 80),
  W("campaigns", "campaigns.emptyOwner", "No campaigns yet (Owner)", "No campaigns yet. Write the first one below.", "Shown to the Owner when there are no campaigns.", "No campaigns yet. Write the first one below.", 200),
  W("campaigns", "campaigns.emptyStaff", "No campaigns yet (Secretary)", "No campaigns yet. The Owner writes and approves campaigns; approved ones show here for you to send.", "Shown to the Secretary when there are no campaigns.", "No campaigns yet. The Owner writes and approves campaigns; approved ones show here for you to send.", 200),
  W("campaigns", "campaigns.write", "Write a Campaign heading", "Write a Campaign", "The heading over the campaign writer (Owner).", "Write a Campaign", 80),
  W("campaigns", "campaigns.writeHelp", "Write a Campaign help line", "Write only the offer. The required start and ending are added for you, up to {chars} characters in all. Add up to two pictures (catalog photos or your own); the preview shows exactly what customers get. After you approve it, you or the Secretary can send it.", "Under Write a Campaign. {chars} is the longest a promo text can be (fixed).", "Write only the offer. The required start and ending are added for you, up to 1,600 characters in all. Add up to two pictures (catalog photos or your own); the preview shows exactly what customers get. After you approve it, you or the Secretary can send it.", 400),
  W("campaigns", "campaigns.signups", "Sign-ups heading", "Who Signed up for Promos", "The heading over the list of promo sign-ups.", "Who Signed up for Promos", 80),
  W("campaigns", "campaigns.signupsEmpty", "No sign-ups yet", "No one has signed up for promo texts yet. Sign-ups come from the website, the phone line, and text replies; each one is confirmed by the customer.", "Shown when no one has signed up.", "No one has signed up for promo texts yet. Sign-ups come from the website, the phone line, and text replies; each one is confirmed by the customer.", 300),
  W("campaigns", "campaigns.results", "Recipients and Results", "Recipients and Results ({count})", "Under each sent campaign. {count} is how many it went to.", "Recipients and Results (12)", 80),
  W("voicemail", "voicemail.title", "Page heading", "Voicemail", "The big heading on the Voicemail page.", "Voicemail", 80),
  W("voicemail", "voicemail.intro", "Help line", "Messages left on the hotline, from every box (Main and each extension).", "Under the heading.", "Messages left on the hotline, from every box (Main and each extension).", 200),
  W("voicemail", "voicemail.newCount", "New messages", "{count} new.", "After the help line when there are new messages. {count} is how many.", "3 new.", 80),
  W("voicemail", "voicemail.noNew", "No new messages", "No new messages.", "After the help line when everything was heard.", "No new messages.", 80),
  W("voicemail", "voicemail.empty", "No messages yet", "No messages yet.", "Shown when there are no messages at all.", "No messages yet.", 120),
  W("voicemail", "voicemail.markHeard", "Mark as Heard button", "Mark as Heard", "On a new message.", "Mark as Heard", 40),
  W("voicemail", "voicemail.markNew", "Mark as New button", "Mark as New", "On a message already heard.", "Mark as New", 40),
  W("voicemail", "voicemail.markUrgent", "Mark Urgent button", "Mark Urgent", "On a message that is not urgent.", "Mark Urgent", 40),
  W("voicemail", "voicemail.notUrgent", "Not Urgent button", "Not Urgent", "On an urgent message.", "Not Urgent", 40),
  W("voicemail", "voicemail.deleted", "Deleted Messages heading", "Deleted Messages ({count})", "The Owner's list of hidden messages. {count} is how many.", "Deleted Messages (2)", 80),
  W("voicemail", "voicemail.deletedHelp", "Deleted Messages help line", "Hidden from the list, recording kept. Only you can show one again or delete it for good.", "Under Deleted Messages.", "Hidden from the list, recording kept. Only you can show one again or delete it for good.", 200),
  W("voicemail", "voicemail.byPhone", "Voicemail by Phone heading", "Voicemail by Phone (Staff)", "The Owner's box about staff using voicemail by phone (the steps under it stay as they are).", "Voicemail by Phone (Staff)", 80),
  W("voicemail", "voicemail.actions", "Every Action by Phone heading", "Every Action by Phone", "The list of what staff did by phone.", "Every Action by Phone", 80),
  W("voicemail", "voicemail.settings", "Voicemail Settings heading", "Voicemail Settings", "The Owner's settings box.", "Voicemail Settings", 80),
  W("voicemail", "voicemail.save", "Save button", "Save Voicemail Settings", "The button that saves the voicemail settings.", "Save Voicemail Settings", 60),
];

const BY_ID = new Map(WORD_DEFS.map((d) => [d.id, d]));
export const WORD_KEY = (id: string) => `words.${id}`;
export const wordDef = (keyOrId: string) => BY_ID.get(keyOrId.replace(/^words\./, "")) ?? null;
export const isWordKey = (key: string) => key.startsWith("words.") && BY_ID.has(key.slice(6));

/** The placeholder guard: every needed blank kept, no unknown blank, not empty, not too long. Null = fine. */
export function checkWords(id: string, text: string): string | null {
  const d = wordDef(id);
  if (!d) return "Unknown text.";
  const t = text.trim();
  if (!t) return "Write the words (to go back to the original, use Reset to original).";
  if (t.length > (d.max ?? 500)) return `Keep it under ${d.max ?? 500} characters.`;
  const missing = d.blanks.filter((b) => !t.includes(`{${b}}`));
  if (missing.length) return `Keep ${missing.map((b) => `{${b}}`).join(" and ")} in the text: it is filled in with the real ${missing.join(" and ")}.`;
  const unknown = [...t.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).filter((b) => !d.blanks.includes(b));
  if (unknown.length) return `${unknown.map((b) => `{${b}}`).join(" and ")} cannot be filled in here. Use only ${d.blanks.length ? d.blanks.map((b) => `{${b}}`).join(", ") : "plain words"}.`;
  return null;
}

/** Fill the blanks: fill("Date: {date}", { date: "2026-11-29" }). */
export const fill = (text: string, vars: Record<string, string | number> = {}) => text.replace(/\{([a-z]+)\}/gi, (m, k) => (k in vars ? String(vars[k]) : m));

// The Owner's words, kept for a minute (and cleared on every save in this server), so every page can read them
let cache: { at: number; map: Map<string, string> } | null = null;
export const clearWordsCache = () => void (cache = null);

/** Load the Owner's words (call it at the top of a page or before sending, so the newest words are used). */
export async function loadWords(): Promise<void> {
  if (cache && Date.now() - cache.at < 60_000) return;
  try {
    const r = await db.execute(sql`SELECT key, value FROM app_settings WHERE key LIKE 'words.%'`);
    const map = new Map<string, string>();
    for (const x of r.rows as { key: string; value: unknown }[]) if (typeof x.value === "string" && isWordKey(x.key) && !checkWords(x.key, x.value)) map.set(x.key.slice(6), x.value);
    cache = { at: Date.now(), map };
  } catch (e) {
    console.error("customer words load failed, using the original words", e);
    cache = { at: Date.now(), map: new Map() };
  }
}

/** Q49 (Abraham, Dec 1, 2026, 10:45 PM ET): the old ALL-CAPS badge words, if saved in Admin before, read as "Paid" / "Unpaid". */
const OLD_CAPS: Record<string, string> = { "invoice.badgePaid": "PAID", "invoice.badgeUnpaid": "UNPAID" };

/** The word now (the Owner's if set and loaded, else the original), with its blanks filled in. */
export function word(id: string, vars: Record<string, string | number> = {}): string {
  const d = BY_ID.get(id);
  if (!d) throw new Error(`Unknown customer words: ${id}`);
  const own = cache?.map.get(id);
  return fill(own !== undefined && OLD_CAPS[id] === own.trim() ? d.text : (own ?? d.text), vars);
}
