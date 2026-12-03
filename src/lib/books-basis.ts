/**
 * Books Spec P1-8 (Dec 3, 2026): every report says which method it uses and since when. The books are kept on the
 * cash basis (money counts on the day it is received or paid), from the opening balance date. When the accountant
 * has turned on "Deposits for Future Events", the deposits held report and the earned view add an accrual-style view
 * beside it; the books themselves stay cash basis.
 */
export async function basisLine(): Promise<string> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const since = typeof st.bookOpeningDate === "string" && st.bookOpeningDate ? ` since ${st.bookOpeningDate}` : "";
  const { depositRule } = await import("@/lib/books-deposits-held");
  const r = await depositRule();
  const extra = r === "eventDay" ? " Deposits for future events are also shown as earned on the event day (a view; the books are not changed)." : r === "eventDone" ? " Deposits for future events are also shown as earned once delivered or picked up (a view; the books are not changed)." : "";
  return `Method: cash basis${since} (money counts on the day it is received or paid).${extra}`;
}
