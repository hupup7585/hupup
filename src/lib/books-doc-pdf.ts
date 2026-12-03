/**
 * New-plan item A441 (Complete Rental System, Appendix A p38; register row checked Dec 3, 2026): the invoice or quote as a
 * PDF attached to its email. Books Options "Attach the Document as a PDF": empty (today) the email carries the link
 * only; "on": it also carries a PDF of the document, made from the same words as the printed page (Settings > Wording,
 * no new words) and the document options (A435 and the rest). An email kept for after Shabbos or Yom Tov goes with the
 * link only, as today.
 */
export async function pdfAttachOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksPdfAttach")) === "on";
}

const m = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The document's lines for the PDF, in the Owner's words. */
export async function docPdfLines(id: number): Promise<{ title: string; lines: string[]; fileName: string } | null> {
  const { docDetail } = await import("@/lib/invoices");
  const d = await docDetail(id);
  if (!d) return null;
  const C = await import("@/lib/customer-words");
  await C.loadWords();
  const { DOC_TRANSLATIONS, fill } = await import("@/lib/books-documents");
  const v = d.docView;
  const word = (key: string, vars: Record<string, string> = {}) => (v.lang && DOC_TRANSLATIONS[v.lang][key] ? fill(DOC_TRANSLATIONS[v.lang][key], vars) : C.word(key, vars));
  const { orderNumber } = await import("@/lib/order-number");
  const { doc } = d;
  const titleKey = doc.kind === "quote" ? "invoice.titleQuote" : doc.kind === "credit_note" ? "invoice.titleCredit" : "invoice.titleInvoice";
  const number = doc.number ?? `#${doc.id}`;
  const lines: string[] = [
    `${word(titleKey)} ${number}`,
    word("invoice.date", { date: doc.issueDate }),
    ...(doc.kind === "invoice" ? [word("invoice.due", { date: doc.dueDate })] : []),
    ...(doc.orderId ? [word("invoice.order", { order: orderNumber(doc.orderId) })] : []),
    "",
    `${word("invoice.billTo")}: ${doc.customerName}`,
    ...v.topLines,
    ...v.customLines.map((c) => `${c.label}: ${c.value}`),
    "",
  ];
  for (const l of d.lines) lines.push(v.hidePriceQty ? `${l.description}  ${m(l.lineCents)}` : `${l.description}  ${l.qty} x ${m(l.unitCents)} = ${m(l.lineCents)}`);
  if (!d.lines.length) lines.push(`${doc.notes || word("invoice.rentalServices")}  ${m(doc.amountCents)}`);
  lines.push("");
  if (doc.subtotalCents !== null) lines.push(`${word("invoice.subtotal")}: ${m(doc.subtotalCents)}`);
  if (doc.discountCents > 0) lines.push(`${word("invoice.discount")}: -${m(doc.discountCents)}`);
  if (doc.subtotalCents !== null) lines.push(`${word("invoice.salesTax")}: ${m(doc.taxCents)}`);
  lines.push(`${word("invoice.total")}: ${m(doc.amountCents)}`);
  if (doc.kind === "invoice") {
    for (const p of d.payments) if (p.amountCents) lines.push(`${word("invoice.paid")}: ${m(p.kind === "refund" ? -p.amountCents : p.amountCents)}`);
    if (d.creditCents > 0) lines.push(`${word("invoice.credits")}: -${m(d.creditCents)}`);
    lines.push(`${word("invoice.balanceDue")}: ${m(Math.max(0, d.balanceCents))}`);
  }
  return { title: C.word("invoice.businessName"), lines, fileName: `${word(titleKey)} ${number}.pdf`.replace(/[^\w .#-]/g, "") };
}

/** The attachment for the document's email, or null (off, or not found). */
export async function docPdfAttachment(id: number) {
  if (!(await pdfAttachOn())) return null;
  const p = await docPdfLines(id);
  if (!p) return null;
  const { receiptPdf } = await import("@/lib/paid-extras");
  return { filename: p.fileName, content: receiptPdf(p.lines, p.title).toString("base64") };
}
