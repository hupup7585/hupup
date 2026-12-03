import { describe, expect, it, vi } from "vitest";

/* WB-47 (deep check website, Dec 2, 2026): the ending on a number's first text, per choice. */
const h = vi.hoisted(() => ({ sent: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push({ to: p.to, body: p.body }), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { db, schema } from "@/lib/db";
import { sendMessage } from "@/lib/sms";
import { saveSetting } from "@/lib/settings";

process.env.TWILIO_PHONE_NUMBER = "+18454157585";
const SHORT = "Reply STOP to stop, or HELP for help.";
const LONG = "Msg frequency varies.";
const catalog = (to: string) => sendMessage({ to, body: "Hup Up Attractions: Here is our catalog!", kind: "system", event: "catalog_request" });
const last = (to: string) => h.sent.filter((m) => m.to === to).at(-1)!.body;
/** A number texted before that now agrees to order texts; returns its first order text after consent. */
async function afterConsent(P: string) {
  await catalog(P); // texted before
  const [c] = await db.insert(schema.customers).values({ phone: P, name: "T" }).returning();
  await db.insert(schema.smsConsents).values({ customerId: c.id, phone: P, scope: "transactional", action: "opt_in", source: "web", method: "checkbox", wording: "x" });
  await sendMessage({ to: P, body: "Hup Up Attractions order #1007: pay here.", kind: "transactional", event: "order_payment_link" });
  return last(P);
}

describe("WB-47: first-text ending", () => {
  it("(a) today: short for a brand-new number, long after consent for a number texted before", async () => {
    await catalog("+18455550801");
    expect(last("+18455550801").endsWith(SHORT)).toBe(true);
    expect(await afterConsent("+18455550802")).toContain(LONG);
  });
  it("(b) long both times", async () => {
    await saveSetting("firstTextEndingMode" as never, "long" as never);
    await catalog("+18455550803");
    expect(last("+18455550803")).toContain(LONG);
    expect(last("+18455550803")).not.toContain(SHORT);
    expect(await afterConsent("+18455550804")).toContain(LONG);
  });
  it("(c) short both times", async () => {
    await saveSetting("firstTextEndingMode" as never, "short" as never);
    await catalog("+18455550805");
    expect(last("+18455550805").endsWith(SHORT)).toBe(true);
    const b = await afterConsent("+18455550806");
    expect(b.endsWith(SHORT)).toBe(true);
    expect(b).not.toContain(LONG);
    await saveSetting("firstTextEndingMode" as never, "today" as never);
  });
});
