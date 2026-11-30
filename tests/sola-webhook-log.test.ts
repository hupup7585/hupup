import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Hark, Nov 29, 2026, 3:08 PM (order 1094, Sola ref 11228112506): Sola keeps no delivery log, so every notice that
   reaches /api/sola/webhook is written down on our side (time, invoice, reference, result, what we answered, why it was
   refused) and listed in Admin > System status; a JSON body is read too; a signature made over the values as sent is
   accepted (still needs the PIN); a refused notice is never silent. HU-1094 is order 1094 (id 94). */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (_t: string, s: string) => (h.emails.push(s), { sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { invoiceFor, orderIdFromInvoice, paymentLink } from "@/lib/sola";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";
import { recentWebhookHits } from "@/lib/sola-webhook-log";

const PIN = "test-pin-ends-67oH"; // mixed case, like the real one
const sigOver = (f: Record<string, string>, pin = PIN) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + pin).digest("hex");
const form = (f: Record<string, string>) => new URLSearchParams(f).toString();
const send = (body: string, headers: Record<string, string>) => solaWebhook(new Request("https://hupupattractions.com/api/sola/webhook", { method: "POST", body, headers }));
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function waiting() {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-09-14", pickupDate: "2027-09-15", subtotalCents: 23247, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 600_000) } as never).returning();
  return o.id;
}
const sale = (id: number, ref: string) => ({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: "232.47", xMaskedCardNumber: "4xxxxxxxxxxx1111", xRefNum: ref, xName: "Shmiel Kahana" });

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupupattractions.com";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.ADMIN_EMAIL = "owner@example.com";
});
beforeEach(() => {
  process.env.SOLA_WEBHOOK_PIN = PIN;
  h.emails.length = 0;
});

describe("Sola notices are written down (order 1094)", () => {
  it("HU-1094 is order 1094, and the card page (POS / Charge card now) carries that invoice", () => {
    expect(orderIdFromInvoice("HU-1094")).toBe(94);
    expect(invoiceFor(94)).toBe("HU-1094");
    expect(new URL(paymentLink({ orderId: 94, amountCents: 23247 })!).searchParams.get("xInvoice")).toBe("HU-1094");
  });
  it("a signed form notice: recorded, Paid, and logged with what we answered (no card number kept)", async () => {
    const id = await waiting();
    const f = { ...sale(id, "11228112601"), xCardNum: "4111111111111111", xExp: "1229" };
    const r = await send(form(f), { "content-type": "application/x-www-form-urlencoded", "ck-signature": sigOver(f) });
    expect(r.status).toBe(200);
    expect((await get(id)).paidCents).toBe(23247);
    const [hit] = await recentWebhookHits(1);
    expect(hit).toMatchObject({ invoice: invoiceFor(id), ref: "11228112601", command: "cc:sale", result: "A", amount: "232.47", status: 200, answer: "ok", signature: "decoded" });
    const stored = JSON.stringify((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "sola.webhook"))).map((x) => x.after));
    expect(stored).not.toContain("4111111111111111");
    expect(stored).not.toContain("1229");
  });
  it("no signature header: refused, logged with the reason, the Owner emailed", async () => {
    const id = await waiting();
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await send(form(sale(id, "11228112602")), { "content-type": "application/x-www-form-urlencoded" });
    err.mockRestore();
    expect(r.status).toBe(401);
    expect((await recentWebhookHits(1))[0]).toMatchObject({ status: 401, reason: "no ck-signature header", signature: "missing", ref: "11228112602" });
    expect(h.emails.some((s) => s.includes("rejected"))).toBe(true);
    expect((await get(id)).paidCents).toBe(0);
  });
  it("a different PIN (even one letter's case): refused as a mismatch, logged", async () => {
    const id = await waiting();
    const f = sale(id, "11228112603");
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await send(form(f), { "content-type": "application/x-www-form-urlencoded", "ck-signature": sigOver(f, "test-pin-ends-67OH") });
    err.mockRestore();
    expect(r.status).toBe(401);
    expect((await recentWebhookHits(1))[0]).toMatchObject({ status: 401, signature: "mismatch", reason: "the ck-signature did not match SOLA_WEBHOOK_PIN" });
  });
  it("a JSON notice is read and recorded", async () => {
    const id = await waiting();
    const f = sale(id, "11228112604");
    const r = await send(JSON.stringify(f), { "content-type": "application/json", "ck-signature": sigOver(f) });
    expect(r.status).toBe(200);
    expect((await get(id)).paidCents).toBe(23247);
    expect((await recentWebhookHits(1))[0]).toMatchObject({ status: 200, ref: "11228112604" });
  });
  it("a signature made over the values as sent (Shmiel+Kahana) is accepted; it still needs the PIN", async () => {
    const id = await waiting();
    const f = sale(id, "11228112605");
    const body = form(f); // xName=Shmiel+Kahana
    const asSent = Object.fromEntries(body.split("&").map((p) => p.split("=") as [string, string]));
    expect(asSent.xName).toBe("Shmiel+Kahana");
    const r = await send(body, { "content-type": "application/x-www-form-urlencoded", "ck-signature": sigOver(asSent) });
    expect(r.status).toBe(200);
    expect((await recentWebhookHits(1))[0]).toMatchObject({ status: 200, signature: "as_sent" });
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await send(body, { "content-type": "application/x-www-form-urlencoded", "ck-signature": sigOver(asSent, "wrong") })).status).toBe(401);
    err.mockRestore();
  });
  it("PIN not set: 503, logged, the Owner emailed", async () => {
    delete process.env.SOLA_WEBHOOK_PIN;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await send(form(sale(1, "11228112606")), { "content-type": "application/x-www-form-urlencoded", "ck-signature": "x" });
    err.mockRestore();
    expect(r.status).toBe(503);
    expect((await recentWebhookHits(1))[0]).toMatchObject({ status: 503, reason: "SOLA_WEBHOOK_PIN is not set in Vercel" });
    expect(h.emails.some((s) => s.includes("could not be checked"))).toBe(true);
  });
  it("a repeat of the same notice is logged as already recorded", async () => {
    const id = await waiting();
    const f = sale(id, "11228112607");
    await send(form(f), { "content-type": "application/x-www-form-urlencoded", "ck-signature": sigOver(f) });
    await send(form(f), { "content-type": "application/x-www-form-urlencoded", "ck-signature": sigOver(f) });
    expect((await recentWebhookHits(1))[0].answer).toMatch(/already recorded/);
    expect((await get(id)).paidCents).toBe(23247);
  });
  it("Admin > System status lists the notices, a refused one with its reason", async () => {
    const { default: StatusPage } = await import("@/app/admin/(app)/status/page");
    const html = renderToStaticMarkup(await StatusPage({}));
    expect(html).toContain("Sola payment notices");
    expect(html).toContain("11228112601");
    expect(html).toContain("Refused (401): no ck-signature header");
  });
});
