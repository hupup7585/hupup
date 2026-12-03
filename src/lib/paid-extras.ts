import type { PaidSummary } from "@/lib/paid-summary";

/**
 * Deep check W-15 (Dec 2, 2026): on the paid page and in the receipt email, an "Add to Calendar" file (.ics, the
 * delivery and pickup days) and a receipt PDF. Admin (Payments): paidCalendarOn and paidReceiptPdfOn, both Off; the
 * link words are drafts until Abraham approves them. Free: no outside service, no new library.
 */
const on = (v: unknown) => v === true || v === "true" || v === "on";
export function paidExtras(s: Record<string, unknown>): { calendar: string | null; pdf: string | null } {
  return {
    calendar: on(s.paidCalendarOn) ? String(s.paidCalendarLabel ?? "").trim() || "Add to Calendar" : null,
    pdf: on(s.paidReceiptPdfOn) ? String(s.paidReceiptPdfLabel ?? "").trim() || "Download Receipt (PDF)" : null,
  };
}

const icsText = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (iso: string) => iso.replace(/-/g, "");
const nextDay = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** Lines longer than 75 bytes are folded, as the calendar format asks. */
const fold = (l: string) => (l.length <= 74 ? l : l.match(/.{1,74}/g)!.join("\r\n "));

/** A calendar file with an all-day entry for each delivery and each pickup (the times are in the entry's words). */
export function orderIcs(s: PaidSummary, opts: { now?: Date; business?: string } = {}): string {
  const biz = opts.business ?? "Hup Up Attractions";
  const stamp = (opts.now ?? new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const ev: string[] = [];
  for (const d of s.days) {
    const add = (kind: "delivery" | "pickup", day: string, time: string) =>
      ev.push(
        "BEGIN:VEVENT",
        `UID:order-${s.number}-${d.orderId}-${kind}@hupupattractions.com`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(day)}`,
        `DTEND;VALUE=DATE:${ymd(nextDay(day))}`,
        fold(`SUMMARY:${icsText(`${biz}: ${kind === "delivery" ? "Delivery" : "Pickup"}, order #${s.number}`)}`),
        fold(`DESCRIPTION:${icsText(`${kind === "delivery" ? "Delivery" : "Pickup"}: ${time}${d.items.length ? `\n${d.items.join("\n")}` : ""}`)}`),
        ...(d.address ? [fold(`LOCATION:${icsText(d.address)}`)] : []),
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      );
    add("delivery", d.eventDate, d.deliveryTime);
    add("pickup", d.pickupDate, d.pickupTime);
  }
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hup Up Attractions//Order//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...ev, "END:VCALENDAR", ""].join("\r\n");
}

/** Latin-1 only (the PDF's built-in font): other letters are left out; ( ) and \ escaped. */
const pdfText = (t: string) =>
  Array.from(t)
    .filter((c) => c.charCodeAt(0) <= 255)
    .join("")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");

/** A one-page (or more) PDF of the receipt's lines: the business, then each line of the paid summary. */
export function receiptPdf(lines: string[], title = "Hup Up Attractions"): Buffer {
  const perPage = 46;
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, lines.length); i += perPage) pages.push(lines.slice(i, i + perPage));
  const objs: string[] = [];
  const add = (o: string) => (objs.push(o), objs.length);
  const catalog = add("");
  const pagesObj = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const bold = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  pages.forEach((pl, pi) => {
    const body = [`BT /F2 18 Tf 56 780 Td (${pdfText(title)}) Tj ET`, ...pl.map((l, i) => `BT /F1 12 Tf 56 ${750 - i * 15} Td (${pdfText(l)}) Tj ET`), pi < pages.length - 1 ? "" : ""].join("\n");
    const stream = add(`<< /Length ${Buffer.byteLength(body, "latin1")} >>\nstream\n${body}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${stream} 0 R >>`));
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
