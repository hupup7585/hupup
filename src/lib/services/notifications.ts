/**
 * Notifications service (Complete Rental p5 §3.2, CR-B17; Main proof part 1, Dec 3, 2026). Owns sending a text or an
 * email, with every consent, quiet-hour, preview and card-number check those senders already make. Channels: the
 * phone line, Admin, the website forms and the scheduled jobs.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

export { sendSms, sendOrderText, sendEmail } from "@/lib/notify";
export { sendMessage, checkEligibility, hasTransactionalConsent, containsCardNumber } from "@/lib/sms";
