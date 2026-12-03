import { BooksError, assertNoCardNumber, parseMoney } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026), 4.4 and P1-21: the free bank file fallback reads OFX and QFX too (Quicken and Money
 * downloads most banks offer), next to CSV. Books Options, "Bank File Types": "" (today) CSV only; "csvOfx" CSV, OFX and
 * QFX. Reads both OFX 1 (SGML, tags left open) and OFX 2 (XML). Each transaction: the posted date, the amount (money
 * out is negative) and the name and memo as the description. The bank's own transaction ID (FITID) is kept at the end
 * of the description (its last 10 characters, so a long numeric ID never looks like a card number) so two identical real
 * lines stay two lines, and the same file imported again adds nothing.
 */
export function looksLikeOfx(name: string, text: string): boolean {
  return /\.(ofx|qfx)$/i.test(name) || /^\s*(OFXHEADER|<\?xml[^>]*>\s*<\?OFX|<OFX>)/i.test(text);
}

/** One tag's value inside a block: <TAG>value (OFX 1, no closing tag) or <TAG>value</TAG> (OFX 2). */
function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"));
  return (m?.[1] ?? "").trim();
}

const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

export function parseStatementOfx(text: string): { lineDate: string; description: string; amountCents: number }[] {
  if (!/<OFX>/i.test(text)) throw new BooksError("That file is not an OFX or QFX bank file.");
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  const out: { lineDate: string; description: string; amountCents: number }[] = [];
  for (const b of blocks) {
    const d = tag(b, "DTPOSTED").match(/^(\d{4})(\d{2})(\d{2})/);
    if (!d) continue;
    const cents = parseMoney(tag(b, "TRNAMT").replace(/^\+/, ""));
    if (cents === null || cents === 0) continue;
    const name = unescape(tag(b, "NAME"));
    const memo = unescape(tag(b, "MEMO"));
    const fitid = tag(b, "FITID");
    const description = [name, memo && memo !== name ? memo : "", fitid ? `(bank ID ${fitid.slice(-10)})` : ""].filter(Boolean).join(" ").trim().slice(0, 300) || "Bank transaction";
    assertNoCardNumber(description);
    out.push({ lineDate: `${d[1]}-${d[2]}-${d[3]}`, description, amountCents: cents });
  }
  return out;
}
