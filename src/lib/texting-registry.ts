/**
 * A52 / A53 (Complete Rental System checklist p.24). A52: the texting campaign registry (10DLC) status. Today
 * Campaigns shows only "Not active yet" while the Messaging Service is not set. With Settings "Texting Registration:
 * Check Status" (textingRegistryCheckOn, Off) on, Campaigns also asks Twilio for the registered campaign's status
 * (a free read; it runs each time the page opens). A53: a plain-English note on carrier fees and fines for texting
 * that breaks the rules, always on the same card (Owner only). Admin words only.
 */
export function textingRegistryCheckOn(s: Record<string, unknown>): boolean {
  return s.textingRegistryCheckOn === true || s.textingRegistryCheckOn === "true";
}

export type RegistryStatus =
  | { state: "no_service" }
  | { state: "none_registered" }
  | { state: "ok"; campaigns: { status: string; useCase: string; id: string }[] }
  | { state: "error" };

type A2pClient = { messaging: { v1: { services: (sid: string) => { usAppToPerson: { list: (o: { limit: number }) => Promise<{ campaignStatus?: string; usAppToPersonUsecase?: string; campaignId?: string; sid?: string }[]> } } } } };

export async function loadRegistryStatus(client: A2pClient | null, serviceSid: string | undefined): Promise<RegistryStatus> {
  if (!serviceSid) return { state: "no_service" };
  if (!client) return { state: "error" };
  try {
    const list = await client.messaging.v1.services(serviceSid).usAppToPerson.list({ limit: 5 });
    if (!list.length) return { state: "none_registered" };
    return { state: "ok", campaigns: list.map((c) => ({ status: c.campaignStatus ?? "unknown", useCase: c.usAppToPersonUsecase ?? "", id: c.campaignId ?? c.sid ?? "" })) };
  } catch {
    return { state: "error" };
  }
}

/** Twilio's campaign states in plain words. */
export const CAMPAIGN_STATUS_WORDS: Record<string, string> = {
  VERIFIED: "Approved: texts can be sent.",
  PENDING: "Waiting for approval: texts are not sent yet.",
  IN_PROGRESS: "Waiting for approval: texts are not sent yet.",
  FAILED: "Not approved: Twilio lists the reason in its console. Fix it there and send it again.",
  SUSPENDED: "Suspended by the carriers: texts are blocked until it is fixed in the Twilio console.",
  EXPIRED: "Expired: register again in the Twilio console.",
};
export const statusWords = (s: string) => CAMPAIGN_STATUS_WORDS[s.toUpperCase()] ?? `Twilio says: ${s}.`;

/** A53: the texting fees and fines note (estimates; Twilio's and the carriers' pages are exact). */
export const TEXTING_FEES_NOTES = [
  "Every business text in the US goes through a registered campaign (10DLC). Texts from an unregistered number are blocked by the carriers.",
  "Carriers add their own fee to each text, on top of Twilio's price: about $0.003 for a plain text and about $0.01 for a picture text from a registered number. They charge more, or block the text, when the number is not registered.",
  "Carriers can fine a business for texts that break their rules (for example texts without consent, or banned content), and can suspend the campaign. Fines can be thousands of dollars per violation; T-Mobile lists up to $10,000.",
  "Under the federal Telephone Consumer Protection Act, a marketing text sent without consent can lead to claims of $500 to $1,500 per text. This system only sends promotions to customers who signed up, and stops at STOP.",
  "These are estimates from Twilio's and the carriers' published rules; Twilio's billing and its 10DLC pages are exact.",
] as const;
