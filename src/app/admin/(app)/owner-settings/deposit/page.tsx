import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import DraftWordsForm from "../DraftWordsForm";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";
import { DEPOSIT_CONNECTED, approvedDepositWords, depositRule } from "@/lib/deposit-rules";
import DepositForm from "./DepositForm";

export const metadata = { title: "Deposit | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Item 46 (new plan, Abraham, Dec 2, 2026): a deposit confirms the order; the rest is due by a chosen day. Owner only. */
export default async function DepositPage() {
  await requireOwner("/admin/owner-settings/deposit");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const r = depositRule(st);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Orders
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Deposit</h1>
      <p className="mb-4 mt-1 text-muted">Off to start: orders are paid as today. On, a deposit confirms the order and the rest is due by the day you choose.</p>
      <DepositForm initial={{ on: r.on, kind: r.kind, value: r.kind === "amount" ? (r.value / 100).toFixed(2) : String(r.value), days: String(r.balanceDaysBefore) }} connected={DEPOSIT_CONNECTED} wordsApproved={approvedDepositWords(st) !== ""} perItemOn={st.depositPerItemOn === true || st.depositPerItemOn === "true"} />
      {/* Abraham, Dec 2, 2026: "It should work even they have questions": the words wait as a draft for his OK */}
      <DraftWordsForm id="deposit" title={DRAFT_WORDS.deposit.title} help={DRAFT_WORDS.deposit.help} {...draftWordsState("deposit", (await getSettings()) as unknown as Record<string, unknown>)} />
      {/* B-20 gap (Dec 3, 2026): the line shown when the rest is paid by the link; nothing is shown until approved */}
      <DraftWordsForm id="depositBalance" title={DRAFT_WORDS.depositBalance.title} help={DRAFT_WORDS.depositBalance.help} {...draftWordsState("depositBalance", st)} />
    </div>
  );
}
