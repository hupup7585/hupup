/**
 * New plan NP-W28..W33 (Website-First spec 3.2 F and G, Hark for Abraham, Dec 3, 2026): the words of the two website
 * inquiry forms. DRAFT: none of these words are approved by Abraham, so the forms show them only on the preview site
 * (or on the live site once the Owner saves and approves his own words at Admin, "Inquiry forms: your words").
 * Client-safe (no server imports).
 */
export type InquiryWords = {
  contactHeading: string;
  contactIntro: string;
  orgHeading: string;
  orgIntro: string;
  name: string;
  phone: string;
  email: string;
  eventDate: string;
  town: string;
  address: string;
  interest: string;
  message: string;
  callbackTime: string;
  orgName: string;
  contactPerson: string;
  location: string;
  attendance: string;
  poRequired: string;
  orderTexts: string;
  promoTexts: string;
  consentNote: string;
  send: string;
  done: string;
  doneLine: string;
  limit: string;
  orgCallout: string;
  orgButton: string;
};

export const INQUIRY_WORD_NAMES = [
  "contactHeading", "contactIntro", "orgHeading", "orgIntro", "name", "phone", "email", "eventDate", "town", "address", "interest", "message", "callbackTime",
  "orgName", "contactPerson", "location", "attendance", "poRequired", "orderTexts", "promoTexts", "consentNote", "send", "done", "doneLine", "limit", "orgCallout", "orgButton",
] as const satisfies readonly (keyof InquiryWords)[];

export const DRAFT_INQUIRY_WORDS: InquiryWords = {
  contactHeading: "Ask Us About a Rental",
  contactIntro: "Tell us what you are planning and we will call you back. This is a question, not a booking: our team checks the date and confirms everything with you by phone.",
  orgHeading: "Schools, Camps and Organizations",
  orgIntro: "Planning an event for a school, camp, shul, company or organization? Send us the details and our team will call you back.",
  name: "Your name",
  phone: "Phone number",
  email: "Email (optional)",
  eventDate: "Event date (optional)",
  town: "Town (optional)",
  address: "Address (optional)",
  interest: "What rental are you interested in?",
  message: "Message",
  callbackTime: "Best time to call you back",
  orgName: "Organization name",
  contactPerson: "Contact person",
  location: "Event location",
  attendance: "About how many people?",
  poRequired: "We need a purchase order (PO)",
  orderTexts: "Text me about this inquiry and my order (optional)",
  promoTexts: "Text me Hup Up Attractions offers, up to 5 a year (optional)",
  consentNote: "You can send this form without ticking either box.",
  send: "Send",
  done: "Thank You, We Got It",
  doneLine: "Our team will call you back soon. Nothing is booked until we speak with you and confirm.",
  limit: "Too many forms were sent from here. Please call us instead.",
  orgCallout: "Planning for a school, camp, shul or company? We work with organizations of every size.",
  orgButton: "Tell Us About Your Event",
};

/** The Owner's own words: one per line, "name: words" (names as listed above); anything left out keeps the draft. */
export function parseInquiryWords(text: string): Partial<InquiryWords> {
  const out: Partial<InquiryWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (INQUIRY_WORD_NAMES as readonly string[]).includes(m[1])) out[m[1] as keyof InquiryWords] = m[2];
  }
  return out;
}

/** The check for the Owner's words (Admin): known names, plain words, sensible length. */
export function checkInquiryWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m) return `"${line.slice(0, 40)}": write name: words.`;
    if (!(INQUIRY_WORD_NAMES as readonly string[]).includes(m[1])) return `"${m[1]}" is not one of the form's word names.`;
    if (!m[2].trim() || m[2].length > 400) return `"${m[1]}": 1 to 400 characters.`;
  }
  return null;
}

export const INQUIRY_STATUSES = ["new", "assigned", "contacted", "awaiting_customer", "quote_requested", "converted", "not_proceeding", "spam"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];
export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = {
  new: "New",
  assigned: "Assigned",
  contacted: "Contacted",
  awaiting_customer: "Awaiting Customer",
  quote_requested: "Quote Requested",
  converted: "Converted",
  not_proceeding: "Not Proceeding",
  spam: "Spam",
};
export const INQUIRY_KINDS = ["contact", "organization"] as const;
export type InquiryKind = (typeof INQUIRY_KINDS)[number];
