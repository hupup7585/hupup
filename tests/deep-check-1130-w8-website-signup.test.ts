import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 00:00 W8 (website column): the website promo sign-up showed "Almost done! Check your phone and reply
 * YES ..." when no text was sent (the number already signed up after JOIN, or an order-texts YES question waiting).
 * Fixed on claude/bold-ride-b340xq with Abraham's approved words only: D18 (already signed up: his line, no text) and
 * decision 17 (a website promotions sign-up is enrolled right away with his confirmation text, no YES step), so the
 * "Almost done / reply YES" words never show on the website. In-memory database; every text is caught.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], state: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.88", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { ok: true, status: "sent", sent: true }),
}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useActionState: () => [h.state, () => {}, false] }));

import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { signUpForTexts } from "@/app/text-alerts/actions";
import SignUpForm from "@/app/text-alerts/SignUpForm";
import { ALREADY_PROMO_LINE, WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const page = (state: Record<string, unknown>) => {
  h.state = state;
  return renderToStaticMarkup(createElement(SignUpForm, { transactionalText: "t", marketingText: "m", smsNumber: "(845) 415-7585", disabledReason: null, v3: true }));
};

describe("W8: the website sign-up never says 'reply YES' when no YES text is sent", () => {
  it("already signed up after JOIN: Abraham's 'already signed up' line, no text, never 'Almost done' or 'reply YES'", async () => {
    await db.insert(schema.customers).values({ phone: "+18455558801", name: null, marketingOptIn: true, marketingOptInAt: new Date() });
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "8455558801", marketing: "on" }));
    expect(h.texts).toEqual([]);
    const html = page(r);
    expect(html).toContain(ALREADY_PROMO_LINE);
    for (const old of ["Almost done", "reply YES", "Check your phone"]) expect(html).not.toContain(old);
  });

  it("an order-texts YES question waiting (after START): the promo sign-up is enrolled and texted at once, never 'reply YES'", async () => {
    const [c] = await db.insert(schema.customers).values({ phone: "+18455558802", name: null }).returning();
    await db.insert(schema.smsReenrollRequests).values({ phone: "+18455558802", customerId: c.id, scope: "transactional", status: "pending", promptText: "START question", expiresAt: new Date(Date.now() + 23 * 3600_000) });
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "8455558802", marketing: "on" }));
    expect(r).toMatchObject({ ok: true, promo: true });
    expect(h.texts).toEqual([{ to: "+18455558802", body: WEBSITE_PROMO_SIGNED_UP_SMS }]);
    const [after] = await db.select().from(schema.customers).where(eq(schema.customers.id, c.id));
    expect(after.marketingOptIn).toBe(true);
    const html = page(r);
    expect(html).toContain("Thank you, you are now signed up.");
    for (const old of ["Almost done", "reply YES", "Check your phone"]) expect(html).not.toContain(old);
  });

  it("the words 'Almost done' and 'reply YES to our text' are gone from the sign-up page's code", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/text-alerts/SignUpForm.tsx", "utf8");
    expect(src).not.toContain("Almost done");
    expect(src).not.toContain("reply YES to our text");
  });
});
