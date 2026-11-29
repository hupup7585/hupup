import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 U29 (= 03:00 T26): an approved Sola notice for a card payment by phone (a phone number as
   its invoice) is not emailed to the Owner as "could not be matched" (the phone line's check records it); an approved
   payment with no invoice at all still is. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { POST as solaWebhook } from "@/app/api/sola/webhook/route";

process.env.SOLA_WEBHOOK_PIN = "pin";
process.env.ADMIN_EMAIL = "staff@test.invalid";
const post = (fields: Record<string, string>) => {
  const lowered = Object.entries(fields).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  const sig = crypto.createHash("md5").update(lowered.map(([, v]) => v).join("") + "pin").digest("hex");
  return solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(fields).toString(), headers: { "ck-signature": sig } }));
};
const unmatched = () => h.emails.filter((e) => /could not be matched/.test(e)).length;

describe("U29: phone card payment notice", () => {
  it("a phone-number invoice: no 'could not be matched' email", async () => {
    h.emails.length = 0;
    const r = await post({ xResult: "A", xStatus: "Approved", xInvoice: "8455550123", xAmount: "100.00", xAuthAmount: "100.00", xRefNum: "PP1", xCommand: "cc:sale" });
    expect(r.status).toBe(200);
    expect(unmatched()).toBe(0);
  });
  it("no invoice at all: the Owner is still told", async () => {
    h.emails.length = 0;
    await post({ xResult: "A", xStatus: "Approved", xAmount: "100.00", xAuthAmount: "100.00", xRefNum: "PP2", xCommand: "cc:sale" });
    expect(unmatched()).toBe(1);
  });
});
