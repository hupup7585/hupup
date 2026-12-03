import { beforeAll, describe, expect, it, vi } from "vitest";

/* Q71 (Abraham, Dec 1, 2026, 10:32 PM ET): new orders are numbered from 11001 (5 digits; Admin migration 0118). The
   phone side: the order number spoken after payment (one digit at a time), the number staff type in voicemail key
   "charge" (ends on pound, any length), the digits sent to Sola PhonePay ({order}) and the Sola invoice read back.
   Simulated calls on an order with id 10001 (order 11001) next to an old 4-digit one. */
const h = vi.hoisted(() => ({
  session: { callSid: "CA71", fromNumber: "+18455550571", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "checked_out", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { orderNumber } from "@/lib/order-number";
import { buildSendDigits } from "@/lib/sola-phonepay";
import { invoiceFor, orderIdFromInvoice } from "@/lib/sola";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA71", ...body }, callSid: "CA71", from: "+18455550571" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");
let oldId = 0;
const NEW_ID = 10001;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.customers).values({ name: "Klein, Sara", phone: "+18455550571" }).returning();
  const base = { status: "CONFIRMED" as const, channel: "PHONE" as const, customerId: c.id, eventDate: "2026-12-14", pickupDate: "2026-12-15", subtotalCents: 20000, totalCents: 20000, paidCents: 20000 };
  // explicit ids for both: Admin's migration 0118 moves the id sequence to 10000, so an order without an id would itself
  // take 10001; an old 4-digit order (id 438, order 1438) next to the first new one (id 10001, order 11001)
  oldId = (await db.insert(schema.orders).values({ ...base, id: 438 }).returning())[0].id;
  await db.insert(schema.orders).values({ ...base, id: NEW_ID });
});

describe("Q71: 5-digit order numbers on the phone", () => {
  it("the number is 11001 and is spoken one digit at a time after payment; an old order keeps its 4 digits", async () => {
    expect(orderNumber(NEW_ID)).toBe("11001");
    expect(said(await call("pay-approved", {}, `o=${NEW_ID}`))).toContain("Your order number is 1 1 0 0 1.");
    expect(said(await call("pay-approved", {}, `o=${oldId}`))).toContain(`Your order number is ${String(1000 + oldId).split("").join(" ")}.`);
  });

  it("Sola: the {order} digits and the invoice carry all 5 digits and read back to the same order", () => {
    expect(buildSendDigits("{pin}#{order}#", { pin: "1234", amountCents: 100, orderNumber: orderNumber(NEW_ID) })).toBe("1234#11001#");
    expect(invoiceFor(NEW_ID)).toBe("HU-11001");
    expect(orderIdFromInvoice("HU-11001")).toBe(NEW_ID);
  });

  it("voicemail charge and every keypad entry: no order number field is cut at 4 digits", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    const charge = src.slice(src.indexOf('async "vma-charge"(ctx, vr)'), src.indexOf('"vma-charge-amount"(ctx, vr)'));
    const gather = charge.match(/vr\.gather\(\{[^}]*\}/)?.[0] ?? "";
    expect(gather).toContain('finishOnKey: "#"');
    expect(gather).not.toContain("numDigits");
    // the typed number reads back to the order: 11001 is order id 10001
    const go = src.slice(src.indexOf('async "vma-charge-go"(ctx, vr)'));
    expect(go).toMatch(/Number\(typed\) - (1000|ORDER_NUMBER_OFFSET)/);
  });
});
