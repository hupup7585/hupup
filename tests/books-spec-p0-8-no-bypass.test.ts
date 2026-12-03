import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Books Spec P0-8 (rule: no hidden bypass through an API, webhook, Admin screen, job or service account; R6 test 5).
 * Every place that can send a refund or charge a card is on this list, with the check it must keep. A new place fails
 * this test until it is reviewed and added with its own check.
 */
const CALLERS: Record<string, { calls: RegExp; guard: RegExp[] }> = {
  "src/app/admin/(app)/orders/[id]/stripe-actions.ts": { calls: /\b(refundOrder|refundPayment)\(/, guard: [/requireOwner\(("[^"]*")?\)/, /mustRequest/] },
  "src/app/admin/(app)/orders/[id]/cancel-refund-actions.ts": { calls: /confirmRefundOffer\(/, guard: [/mustRequest\(s\)/] },
  "src/lib/cancel-refund.ts": { calls: /refundOrder\(/, guard: [] }, // only reached from the action above
  "src/lib/refund-anytime.ts": { calls: /refundOrder\(/, guard: [] }, // refundPayment: only reached from the actions and requests
  "src/lib/refund-requests.ts": { calls: /refundPayment\(/, guard: [/s\.role !== "owner"/, /eq\(schema\.refundRequests\.status, "pending"\)/] },
  "src/app/admin/(app)/owner-settings/saved-card/actions.ts": { calls: /chargeSavedCard\(/, guard: [/can\(me, "action:charge"\)/] },
};
const MONEY = /\b(refundOrder|refundPayment|confirmRefundOffer|chargeSavedCard)\(/;
const DEFINED_IN = new Set(["src/lib/refunds.ts", "src/lib/refund-anytime.ts", "src/lib/cancel-refund.ts", "src/lib/saved-card.ts"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe("Books Spec P0-8: no hidden way to refund or charge", () => {
  it("only the reviewed places call a refund or a charge", () => {
    const found = files("src").filter((f) => {
      const s = readFileSync(f, "utf8").replace(/export async function (refundOrder|refundPayment|confirmRefundOffer|chargeSavedCard)\(/g, "");
      return MONEY.test(s);
    });
    expect(found.filter((f) => !(f in CALLERS) && !DEFINED_IN.has(f))).toEqual([]);
  });
  for (const [f, c] of Object.entries(CALLERS))
    it(`${f} keeps its check`, () => {
      const s = readFileSync(f, "utf8");
      expect(s).toMatch(c.calls);
      for (const g of c.guard) expect(s).toMatch(g);
    });
  it("no API route, webhook or scheduled job refunds or charges", () => {
    const api = files("src/app/api");
    for (const f of api) expect(readFileSync(f, "utf8"), f).not.toMatch(MONEY);
  });
});
