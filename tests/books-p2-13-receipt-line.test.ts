import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* Books P2-13 (Dec 3, 2026), Payments' part: the receipt shows the transaction number and the balance left. Customer
   words: Off to start, and only with Abraham's approved words (a draft until then). Messages only. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], s: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";

import { db, schema } from "@/lib/db";
import { receiptRefLine, sendPhoneReceipt } from "@/lib/phone-receipt";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { DRAFT_WORDS } from "@/lib/draft-words";

const WORDS = "Transaction number: {ref}. Balance left: {balance}.";
async function order(o: { paid: number; total: number; sola?: string | null; stripe?: string | null }) {
  const [row] = await db.insert(schema.orders).values({ status: o.paid >= o.total ? "CONFIRMED" : "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: o.total, totalCents: o.total, paidCents: o.paid, solaRefNum: o.sola ?? null, stripePaymentId: o.stripe ?? null }).returning();
  return row.id;
}
beforeEach(() => {
  h.emails = [];
  h.s = {};
});

describe("Books P2-13: receipt line", () => {
  it("Off to start, words empty, editable in Admin with a draft", () => {
    expect(SETTING_DEFAULTS.receiptRefLineOn).toBe(false);
    expect(SETTING_DEFAULTS.receiptRefWords).toBe("");
    expect(SETTING_DEFAULTS.receiptRefWordsDraft).toBe("");
    expect(configDef("receiptRefLineOn")).toMatchObject({ type: "bool", group: "Payments" });
    expect(DRAFT_WORDS.receiptRef).toMatchObject({ draftKey: "receiptRefWordsDraft", approvedKey: "receiptRefWords" });
  });

  it("Off, or On with only a draft: no line (today's receipt)", async () => {
    const id = await order({ paid: 10000, total: 30000, sola: "S1001" });
    expect(await receiptRefLine(id)).toBeNull();
    h.s = { receiptRefLineOn: true, receiptRefWordsDraft: WORDS };
    expect(await receiptRefLine(id)).toBeNull();
    await sendPhoneReceipt("a@example.com", { orderId: id, paidAt: new Date(), amountCents: 10000, last4: "4242", grouped: "" });
    expect(h.emails.at(-1)!.text).not.toMatch(/Transaction number/);
  });

  it("On with approved words: the Sola or Stripe reference and the balance left, at the end of the receipt", async () => {
    h.s = { receiptRefLineOn: true, receiptRefWords: WORDS };
    const a = await order({ paid: 10000, total: 30000, sola: "S1002" });
    expect(await receiptRefLine(a)).toBe("Transaction number: S1002. Balance left: $200.00.");
    const b = await order({ paid: 5000, total: 5000, stripe: "ch_77" });
    expect(await receiptRefLine(b)).toBe("Transaction number: ch_77. Balance left: $0.00.");
    await sendPhoneReceipt("b@example.com", { orderId: a, paidAt: new Date(), amountCents: 10000, last4: "4242", grouped: "" });
    expect(h.emails.at(-1)!.text.trimEnd().endsWith("Transaction number: S1002. Balance left: $200.00.")).toBe(true);
  });

  it("no transaction number on the order: no line when the words need one", async () => {
    h.s = { receiptRefLineOn: true, receiptRefWords: WORDS };
    expect(await receiptRefLine(await order({ paid: 100, total: 100 }))).toBeNull();
    h.s = { receiptRefLineOn: true, receiptRefWords: "Balance left: {balance}." };
    expect(await receiptRefLine(await order({ paid: 100, total: 300 }))).toBe("Balance left: $2.00.");
  });

  it("Owner-only settings page with the draft form", () => {
    const page = readFileSync("src/app/admin/(app)/owner-settings/receipt-line/page.tsx", "utf8");
    expect(page).toContain('requireOwner("/admin/owner-settings/receipt-line")');
    expect(page).toContain('DraftWordsForm id="receiptRef"');
  });
});
