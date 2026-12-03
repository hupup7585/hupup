import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";

export const metadata = { title: "Receipt Line | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Books P2-13 (Dec 3, 2026): the receipt shows the transaction number and the balance left. The switch is in All
 * Settings (Off to start); the words wait as a draft for Abraham's OK. Owner only.
 * Saves receiptRefWordsDraft (draft) and receiptRefWords (approved) through the draft words form.
 */
export default async function ReceiptLinePage() {
  await requireOwner("/admin/owner-settings/receipt-line");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const on = st.receiptRefLineOn === true || st.receiptRefLineOn === "true";
  const w = draftWordsState("receiptRef", st);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Receipt Line
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Receipt Line</h1>
      <p className="mb-4 mt-1 text-muted">A line at the end of the receipt email after a phone payment, with the card payment&apos;s transaction number and the balance still due. Off to start; nothing is added until the switch is On and the words below are approved.</p>
      <section className="card space-y-1 p-4 text-sm" data-receipt-line-settings>
        <p><b>Receipt Shows the Transaction Number and Balance:</b> {on ? "On" : "Off"}{on && !w.approved ? " (nothing is added until the words are approved)" : ""}</p>
        <p><Link className="font-semibold text-navy underline" href="/admin/config?q=receipt shows">Change This in All Settings</Link></p>
      </section>
      <DraftWordsForm id="receiptRef" title={DRAFT_WORDS.receiptRef.title} help={DRAFT_WORDS.receiptRef.help} {...w} />
    </div>
  );
}
