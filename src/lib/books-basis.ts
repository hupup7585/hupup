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

/**
 * Books Spec P1-14 (Dec 3, 2026): the business profile on the accountant's reports. Books Options: legal name, doing
 * business as, address (each empty to start, and then reports show "Hup Up Attractions" only, as today). The fiscal
 * year start (P1-9), method (P1-8) and numbering (Settings, Books Numbers) are already set elsewhere. The tax ID (EIN)
 * is not stored here (open question for Abraham: keep it on the reports or only with the accountant).
 */
export async function profileLine(): Promise<string> {
  const { booksOptionNow } = await import("@/lib/books-options");
  const legal = (await booksOptionNow("booksLegalName")).trim();
  const dba = (await booksOptionNow("booksDba")).trim();
  const addr = (await booksOptionNow("booksBusinessAddress")).trim().replace(/\s*\n\s*/g, ", ");
  const name = legal ? `${legal}${dba && dba !== legal ? `, doing business as ${dba}` : legal === "Hup Up Attractions" ? "" : ", doing business as Hup Up Attractions"}` : dba && dba !== "Hup Up Attractions" ? `Hup Up Attractions (${dba})` : "Hup Up Attractions";
  return addr ? `${name}. ${addr}` : name;
}
