import { describe, expect, it } from "vitest";
import { paymentKeyWarnings, stripeKeyKind } from "@/lib/payment-keys-check";

/* Website-First (p2 rule 4, p7, test 15): separate test and live credentials; the preview never holds live payment keys. */
describe("Website-First: test and live payment keys kept apart (report only)", () => {
  it("tells live and test Stripe keys apart, never anything else", () => {
    expect(stripeKeyKind("sk_live_abc")).toBe("live");
    expect(stripeKeyKind("rk_test_abc")).toBe("test");
    expect(stripeKeyKind("whsec_abc")).toBeNull();
    expect(stripeKeyKind(undefined)).toBeNull();
  });

  it("preview with Sola settings or a live Stripe key: reported by name, never by value", () => {
    const w = paymentKeyWarnings({ VERCEL_ENV: "preview", SOLA_API_KEY: "real-value-123", STRIPE_REFUNDS_KEY: "sk_live_zzz", STRIPE_PHONE_KEY: "sk_test_ok" });
    expect(w.map((x) => x.key).sort()).toEqual(["SOLA_API_KEY", "STRIPE_REFUNDS_KEY"]);
    expect(JSON.stringify(w)).not.toMatch(/real-value-123|sk_live_zzz/);
  });

  it("live site with a Stripe test key is reported; a clean live site and a local run report nothing", () => {
    expect(paymentKeyWarnings({ VERCEL_ENV: "production", STRIPE_SECRET_KEY: "sk_test_x" }).map((x) => x.key)).toEqual(["STRIPE_SECRET_KEY"]);
    expect(paymentKeyWarnings({ VERCEL_ENV: "production", STRIPE_SECRET_KEY: "sk_live_x", SOLA_API_KEY: "k" })).toEqual([]);
    expect(paymentKeyWarnings({ SOLA_API_KEY: "k", STRIPE_SECRET_KEY: "sk_live_x" })).toEqual([]);
  });

  it("preview with test keys only and no Sola settings: nothing to report", () => {
    expect(paymentKeyWarnings({ VERCEL_ENV: "preview", STRIPE_SECRET_KEY: "sk_test_x" })).toEqual([]);
  });
});

describe("the Payment Exceptions List shows the key warnings", () => {
  it("by name only", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/admin/(app)/payments/exceptions/page.tsx", "utf8");
    expect(page).toContain("paymentKeyWarnings()");
    expect(page).toMatch(/k\.key[\s\S]*k\.problem/);
    expect(page).not.toMatch(/process\.env/);
  });
});
