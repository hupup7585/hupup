import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";
import { reminderDays, reminderMax, remindersOn, remindersReady } from "@/lib/payment-reminder-rules";

export const metadata = { title: "Payment Reminder Emails | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Payment reminder emails (Complete Rental System #75-#79): the switch, the days and the most sends (All settings), and
 * the subject and words, which wait as a draft for Abraham's OK. Owner only. Messages only: a reminder never charges.
 */
export default async function PaymentRemindersPage() {
  await requireOwner("/admin/owner-settings/payment-reminders");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const days = reminderDays(st).map((d) => (d === 0 ? "on the due day" : d > 0 ? `${d} day${d === 1 ? "" : "s"} before` : `${-d} day${d === -1 ? "" : "s"} after`));
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Payment Reminder Emails
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Payment Reminder Emails</h1>
      <p className="mb-4 mt-1 text-muted">An email to the customer about the balance still due, on the days you choose before or after the due day. Messages only: a reminder never charges a card or cancels an order. Off to start; nothing is sent until the switch is On and the subject and words below are approved.</p>
      <section className="card space-y-1 p-4 text-sm" data-reminder-settings>
        <p><b>Payment Reminder Emails:</b> {remindersOn(st) ? "On" : "Off"}{remindersOn(st) && !remindersReady(st) ? " (nothing is sent until the subject and words are approved)" : ""}</p>
        <p><b>Days:</b> {days.join(", ")}</p>
        <p><b>Most sends per order:</b> {reminderMax(st)}</p>
        <p><Link className="font-semibold text-navy underline" href="/admin/config?q=payment reminder">Change These in All Settings</Link></p>
      </section>
      <DraftWordsForm id="paymentReminderSubject" title={DRAFT_WORDS.paymentReminderSubject.title} help={DRAFT_WORDS.paymentReminderSubject.help} {...draftWordsState("paymentReminderSubject", st)} />
      <DraftWordsForm id="paymentReminder" title={DRAFT_WORDS.paymentReminder.title} help={DRAFT_WORDS.paymentReminder.help} {...draftWordsState("paymentReminder", st)} />
      {/* Payments A45 (Dec 3, 2026): the reminder by text, its own switch (paymentReminderTextsOn, Off) and draft words */}
      <p className="mt-6 text-sm" data-reminder-text-state><b>Payment Reminder Texts:</b> {st.paymentReminderTextsOn === true || st.paymentReminderTextsOn === "true" ? "On" : "Off"} (about $0.0083 per text segment through Twilio; nothing is sent until the words are approved)</p>
      <DraftWordsForm id="paymentReminderText" title={DRAFT_WORDS.paymentReminderText.title} help={DRAFT_WORDS.paymentReminderText.help} {...draftWordsState("paymentReminderText", st)} />
    </div>
  );
}
