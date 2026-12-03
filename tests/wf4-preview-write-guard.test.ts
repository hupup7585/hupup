import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* WF-4 (Website-First p2 rule 4, p11 test 15; Complete Rental System p4, p18 §19, test 21): "On a preview without its own
 * database, saving an order or sending a text is refused with a clear message." The guard is the Vercel variable
 * PREVIEW_WRITE_GUARD, off unless it is exactly "on", and it only ever acts where VERCEL_ENV is "preview". */
const h = vi.hoisted(() => ({ twilio: [] as string[], resend: [] as string[], sid: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string }) => (h.twilio.push(p.to), { sid: `SM${++h.sid}`, status: "queued" }), list: async () => [] } }),
}));
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).includes("resend")) h.resend.push(String((JSON.parse(String(init?.body ?? "{}")) as { to?: unknown }).to));
  return new Response(JSON.stringify({ id: "e1" }), { status: 200 });
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, editOrderItems, reserveItem } from "@/lib/orders";
import { sendEmail, sendSms } from "@/lib/notify";
import { sendMessage } from "@/lib/sms";
import { PREVIEW_SEND_REFUSED, previewWriteGuardOn } from "@/lib/preview-write-guard";

const saved = { ...process.env };
const KEYS = ["VERCEL_ENV", "PREVIEW_WRITE_GUARD", "TWILIO_PHONE_NUMBER", "TWILIO_MESSAGING_SERVICE_SID", "RESEND_API_KEY"];
afterEach(() => {
  for (const k of KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]));
  h.twilio.length = 0;
  h.resend.length = 0;
});
const envIs = (vercelEnv: string | undefined, guard: string | undefined) => {
  for (const [k, v] of [["VERCEL_ENV", vercelEnv], ["PREVIEW_WRITE_GUARD", guard]] as const) (v === undefined ? delete process.env[k] : (process.env[k] = v));
  Object.assign(process.env, { TWILIO_PHONE_NUMBER: "+18454157585", TWILIO_MESSAGING_SERVICE_SID: "MGwf4test", RESEND_API_KEY: "re_test" });
};

let castle = 0;
const book = () => createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate: "2027-07-14", pickupDate: "2027-07-15", channel: "POS", status: "CONFIRMED" });
const outRows = async () => (await db.select().from(schema.messages).where(eq(schema.messages.direction, "out"))).length;
const orderCount = async () => (await db.select({ id: schema.orders.id }).from(schema.orders)).length;
let n = 0;
const text = () => sendMessage({ to: "+18455550444", body: `WF-4 test ${++n}`, kind: "system", event: "owner_alert" });

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "WF4 Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "WF4 Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
});

describe("WF-4 preview write guard", () => {
  it("only the exact value \"on\" on a preview turns it on", () => {
    expect(previewWriteGuardOn({ VERCEL_ENV: "preview", PREVIEW_WRITE_GUARD: "on" })).toBe(true);
    for (const v of [undefined, "", "1", "true", "ON", "on ", "yes", "off"]) expect(previewWriteGuardOn({ VERCEL_ENV: "preview", PREVIEW_WRITE_GUARD: v })).toBe(false);
    for (const e of ["production", "development", undefined]) expect(previewWriteGuardOn({ VERCEL_ENV: e, PREVIEW_WRITE_GUARD: "on" })).toBe(false);
  });

  it("variable unset on a preview: today's behavior (the text goes out, the order is saved)", async () => {
    envIs("preview", undefined);
    const t = await text();
    expect(t.sent).toBe(true);
    expect(h.twilio).toEqual(["+18455550444"]);
    const r = await book();
    expect(r.ok).toBe(true);
  });

  it("\"on\" + preview: texts, emails and order saves are refused, with no network call and no row", async () => {
    envIs("preview", "on");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const rowsBefore = await outRows();
    const ordersBefore = await orderCount();

    const t = await text();
    expect(t).toMatchObject({ sent: false, error: PREVIEW_SEND_REFUSED });
    expect(await sendSms("+18455550444", "WF-4 via notify", { kind: "system", event: "owner_alert" } as never)).toMatchObject({ sent: false });
    expect(await sendEmail("wf4@example.com", "WF-4", "Body")).toMatchObject({ sent: false, error: PREVIEW_SEND_REFUSED });
    expect(h.twilio).toEqual([]);
    expect(h.resend).toEqual([]);
    expect(await outRows()).toBe(rowsBefore);

    const r = await book();
    expect(r).toMatchObject({ ok: false, reason: "not_found", previewGuard: true });
    const phone = await reserveItem({ productId: castle, qty: 1, eventDate: "2027-07-21", channel: "PHONE", holdExpiresAt: new Date(Date.now() + 60_000) });
    expect(phone).toMatchObject({ ok: false, previewGuard: true });
    expect(await orderCount()).toBe(ordersBefore);

    // an existing order is not changed either
    envIs("preview", undefined);
    const made = await book();
    if (!made.ok) throw new Error("setup");
    envIs("preview", "on");
    const ed = await editOrderItems(made.orderId, { items: [{ productId: castle, qty: 2 }], eventDate: "2027-08-04", pickupDate: "2027-08-05" });
    expect(ed).toMatchObject({ ok: false, previewGuard: true });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, made.orderId));
    expect(o.eventDate).toBe("2027-07-14");
    expect(warn.mock.calls.some((c) => String(c[0]).includes("[preview-write-guard]"))).toBe(true);
    warn.mockRestore();
  });

  it("\"on\" + production: never affected", async () => {
    envIs("production", "on");
    const t = await text();
    expect(t.sent).toBe(true);
    expect(h.twilio).toEqual(["+18455550444"]);
    expect((await book()).ok).toBe(true);
  });

  it("\"on\" + development: never affected", async () => {
    envIs("development", "on");
    const t = await text();
    expect(t.sent).toBe(true);
    expect(h.twilio).toEqual(["+18455550444"]);
    expect((await book()).ok).toBe(true);
  });
});
