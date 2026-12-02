import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30, 06:00, A11 (claimed by the Admin session; no column owns src/app/text-alerts): the website "Order
 * and Service Notifications" box sent the order-texts confirmation on every sign-up, so anyone could have a number texted
 * up to 6 times a day. Now a number whose order texts are already on gets no second confirmation (no new words). A number
 * that stopped and signs up again still gets it (or is told it is stopped). Simulated: the real sign-up action, repeated.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.31", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { sent: true, ok: true, status: "sent" }),
}));

import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out
import { TRANSACTIONAL_CONFIRMATION_SMS, recordConsent } from "@/lib/sms-consent";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const orderConfirms = (to: string) => h.texts.filter((t) => t.to === to && t.body === TRANSACTIONAL_CONFIRMATION_SMS).length;

describe("A11: the order-texts confirmation is not sent again to a number already signed up", () => {
  it("signing up the same number 3 times sends one confirmation; each sign-up is still recorded as ok", async () => {
    const phone = "+18455550301";
    for (let i = 0; i < 3; i++) expect((await signUpWithCode(form({ phone: "845-555-0301", transactional: "on" }), h.texts)).ok).toBe(true);
    expect(orderConfirms(phone)).toBe(1);
  });

  it("a number that stopped order texts, then signs up again on the website, is not texted the confirmation by mistake", async () => {
    const phone = "+18455550302";
    expect((await signUpWithCode(form({ phone: "845-555-0302", transactional: "on" }), h.texts)).ok).toBe(true);
    await recordConsent({ phone, scope: "transactional", action: "opt_out", source: "sms", method: "keyword", wording: "STOP", wordingVersion: "stop" } as never);
    const before = orderConfirms(phone);
    await signUpWithCode(form({ phone: "845-555-0302", transactional: "on" }), h.texts);
    // after an opt-out the last record is no longer a sign-up: if the page lets them back in, they get the confirmation
    // once more; if the STOP rule refuses them, nothing is sent. Either way never two in a row without a stop between.
    expect(orderConfirms(phone) - before).toBeLessThanOrEqual(1);
  });
});
