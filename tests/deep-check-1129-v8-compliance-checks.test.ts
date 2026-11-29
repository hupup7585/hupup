import { describe, expect, it } from "vitest";
import { findComplianceIssues } from "@/lib/compliance";
import { marketingBody } from "@/lib/sms";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V8: the Compliance page flagged correct promotions: every current-format promo
   "missing the required opening", a promo held for quiet hours and sent in the morning "outside quiet hours", and a
   promo after STOP then JOIN "sent after opt-out". Real problems still show. */
const phone = "+18455550808";
const at = (iso: string) => new Date(iso);
const promo = (id: number, createdAt: string, extra: Partial<{ sendAfter: Date; body: string; event: string }> = {}) => ({
  id, contactPhone: phone, body: extra.body ?? marketingBody("Winter special: 10% off bounce houses."), kind: "marketing", event: extra.event ?? "campaign", status: "delivered", customerId: null, createdAt: at(createdAt), sendAfter: extra.sendAfter ?? null,
});
const consent = (id: number, scope: string, action: string, createdAt: string, source = "keyword") => ({ id, phone, scope, action, source, disclosureRead: null, correctsConsentId: null, createdAt: at(createdAt) });
const checks = (r: ReturnType<typeof findComplianceIssues>) => r.map((f) => f.check);

describe("V8 compliance checks", () => {
  const optIn = consent(1, "marketing", "opt_in", "2026-11-01T15:00:00Z", "web");
  it("a current-format promo at 2 PM ET with consent: no finding", () => {
    expect(checks(findComplianceIssues({ messages: [promo(1, "2026-11-20T19:00:00Z")], consents: [optIn], customers: [] }))).toEqual([]);
  });
  it("a promo held at 11 PM ET and sent at 10 AM: judged at 10 AM (no finding)", () => {
    expect(checks(findComplianceIssues({ messages: [promo(2, "2026-11-21T04:00:00Z", { sendAfter: at("2026-11-21T15:00:00Z") })], consents: [optIn], customers: [] }))).toEqual([]);
  });
  it("STOP, then JOIN, then a promo: no 'sent after opt-out'; an order text after STOP is still flagged", () => {
    const cs = [consent(2, "transactional", "opt_out", "2026-11-10T15:00:00Z"), consent(3, "marketing", "opt_out", "2026-11-10T15:00:00Z"), consent(4, "marketing", "opt_in", "2026-11-12T15:00:00Z")];
    expect(checks(findComplianceIssues({ messages: [promo(3, "2026-11-20T19:00:00Z")], consents: cs, customers: [] }))).toEqual([]);
    const orderText = { ...promo(4, "2026-11-20T19:00:00Z"), kind: "transactional", event: "order_confirmation", body: "Your order is confirmed." };
    expect(checks(findComplianceIssues({ messages: [orderText], consents: cs, customers: [] }))).toEqual(["sent_after_opt_out"]);
  });
  it("still flags: no opening, a promo really sent at 11 PM, a promo without consent", () => {
    expect(checks(findComplianceIssues({ messages: [promo(5, "2026-11-20T19:00:00Z", { body: "10% off today!" })], consents: [optIn], customers: [] }))).toEqual(["promo_missing_opening"]);
    expect(checks(findComplianceIssues({ messages: [promo(6, "2026-11-21T04:00:00Z")], consents: [optIn], customers: [] }))).toEqual(["promo_quiet_hours"]);
    expect(checks(findComplianceIssues({ messages: [promo(7, "2026-11-20T19:00:00Z")], consents: [], customers: [] }))).toEqual(["promo_without_consent"]);
  });
});
