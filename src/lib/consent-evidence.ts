import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O38 (Phase 1; Complete Rental System p13 "consent evidence"): every texting consent record for one number, in order,
 * as one plain file to give a carrier or a lawyer (who, when, how, the exact words shown or spoken, the answer, and any
 * correction). Read only: the records themselves can never be changed (database rule). Setting "consentEvidenceExport"
 * (off = today) turns on the Owner's download.
 */
export async function consentEvidence(phone: string): Promise<{ text: string; rows: number }> {
  const rows = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, phone)).orderBy(asc(schema.smsConsents.createdAt), asc(schema.smsConsents.id));
  const et = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "long" });
  let out = `Hup Up Attractions: texting consent records for ${phone}\nMade ${et(new Date())}. ${rows.length} record${rows.length === 1 ? "" : "s"}, oldest first. Records are append-only.\n`;
  for (const r of rows) {
    out += `\n#${r.id}  ${et(r.createdAt)}\n`;
    out += `  ${r.scope} ${r.action.replace("_", " ")} by ${r.source}${r.method ? ` (${r.method})` : ""}\n`;
    if (r.keyword) out += `  Keyword: ${r.keyword}\n`;
    if (r.response) out += `  Answer: ${r.response}${r.speechConfidence != null ? ` (speech confidence ${r.speechConfidence})` : ""}\n`;
    if (r.wording) out += `  Words shown or spoken (version ${r.wordingVersion ?? "not recorded"}): ${r.wording}\n`;
    if (r.callSid || r.callerPhone) out += `  Call: ${r.callSid ?? ""}${r.callerPhone ? ` from ${r.callerPhone}` : ""}\n`;
    if (r.pageUrl || r.ip) out += `  Web: ${r.pageUrl ?? ""}${r.ip ? ` from IP ${r.ip}` : ""}${r.userAgent ? `, ${r.userAgent}` : ""}\n`;
    if (r.disclosureRead != null) out += `  Staff read the full disclosure: ${r.disclosureRead ? "yes" : "no"}\n`;
    if (r.orderId) out += `  Order: ${r.orderId}\n`;
    if (r.correctsConsentId) out += `  Corrects record #${r.correctsConsentId}: ${r.correctionReason ?? ""}\n`;
    if (r.reenrollsAfterId) out += `  New consent after opt-out #${r.reenrollsAfterId}\n`;
  }
  return { text: out, rows: rows.length };
}
