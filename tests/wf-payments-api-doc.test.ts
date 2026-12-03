import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

/*
 * Website-First Master Developer Specification (sections 2, 7 and 17): the payment and webhook documentation for the
 * handover and the future apps. Acceptance test: the documentation matches the code (every route it lists exists, and
 * each webhook still checks its signature).
 */
const doc = readFileSync("docs/payments-api.md", "utf8");
const routes = [...doc.matchAll(/`(\/(?:api|pay|paid)[^`]*)`/g)].map((m) => m[1]);

const fileFor = (r: string) => {
  const base = `src/app${r}`;
  return [`${base}/route.ts`, `${base}/page.tsx`].find((f) => existsSync(f)) ?? null;
};

describe("Website-First: payments documentation matches the code", () => {
  it("lists the webhooks, customer pages, staff tools and jobs", () => {
    for (const r of ["/api/sola/webhook", "/api/stripe/webhook", "/api/pay-voice/[action]", "/pay/[orderId]", "/paid", "/api/admin/sola/void", "/api/cron/frequent"]) expect(routes).toContain(r);
  });

  it("every route in the documentation exists", () => {
    const missing = routes.filter((r) => !fileFor(r));
    expect(missing).toEqual([]);
  });

  it("the webhooks still check their signatures as documented", () => {
    expect(readFileSync("src/app/api/sola/webhook/route.ts", "utf8")).toMatch(/ck-signature[\s\S]*SOLA_WEBHOOK_PIN/);
    expect(readFileSync("src/app/api/stripe/webhook/route.ts", "utf8")).toMatch(/verifyStripeSignature[\s\S]*claimStripeEventState/);
    expect(readFileSync("src/app/api/pay-voice/[action]/route.ts", "utf8")).toContain("TWILIO_PAY_AUTH_TOKEN");
    expect(readFileSync("src/app/api/admin/sola/void/route.ts", "utf8")).toContain("bridgeKeyOk");
  });
});
