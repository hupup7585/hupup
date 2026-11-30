import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 06:00 A11 (website column): the /text-alerts "Order and Service Notifications" box sent the
 * enrollment text on every sign-up, so anyone could text a number 6 times a day. Now a number already signed up for
 * order texts gets no second confirmation text (the new sign-up is still recorded), and the page leaves out "A
 * confirmation text is on its way" when no text went out. No new words. In-memory database; every text is caught.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], state: {} as Record<string, unknown>, ip: 1 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": `198.51.100.${h.ip++}`, "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { ok: true, status: "sent" }),
}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useActionState: () => [h.state, () => {}, false] }));

import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { signUpForTexts } from "@/app/text-alerts/actions";
import SignUpForm from "@/app/text-alerts/SignUpForm";
import { TRANSACTIONAL_CONFIRMATION_SMS } from "@/lib/sms-consent";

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
const LINE = "A confirmation text is on its way. You may reply STOP at any time to unsubscribe.";

describe("A11: the order texts box texts a number once", () => {
  it("first sign-up: the confirmation text and both lines; again the same day: recorded, no second text, no 'on its way' line", async () => {
    h.texts.length = 0;
    const first = await signUpForTexts({}, form({ phone: "8455551101", transactional: "on" }));
    expect(h.texts).toEqual([{ to: "+18455551101", body: TRANSACTIONAL_CONFIRMATION_SMS }]);
    expect(page(first)).toContain(LINE);

    const again = await signUpForTexts({}, form({ phone: "8455551101", transactional: "on" }));
    expect(again).toMatchObject({ ok: true, orders: true, textSent: false });
    expect(h.texts).toHaveLength(1); // no second text
    const html = page(again);
    expect(html).toContain("Thank you, you are now signed up.");
    expect(html).not.toContain(LINE);
    const rows = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455551101"));
    expect(rows.filter((r) => r.scope === "transactional" && r.action === "opt_in")).toHaveLength(2); // both sign-ups recorded
  });

  it("six sign-ups in a day for one number: one text, not six", async () => {
    h.texts.length = 0;
    for (let i = 0; i < 6; i++) await signUpForTexts({}, form({ phone: "8455551102", transactional: "on" }));
    expect(h.texts.filter((t) => t.to === "+18455551102")).toHaveLength(1);
  });

  it("already on order texts but new to promotions: only the promotions text goes out, and the line shows", async () => {
    await signUpForTexts({}, form({ phone: "8455551103", transactional: "on" }));
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "8455551103", transactional: "on", marketing: "on" }));
    expect(h.texts).toHaveLength(1);
    expect(h.texts[0].body).not.toBe(TRANSACTIONAL_CONFIRMATION_SMS);
    expect(r.textSent).toBe(true);
    expect(page(r)).toContain(LINE);
  });
});
