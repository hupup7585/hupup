import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan A508 / A511 / A526 (Dec 3, 2026): copies on staff-written inbox emails, the email history on the order
   page, and the browser pop-up for new website orders. Each Off by default; nothing new is sent to a customer.
   A515 does not apply (one shared info@ inbox; no inbox sync per worker). */
const h = vi.hoisted(() => ({ st: {} as Record<string, unknown>, staff: null as null | { userId: number | null; role: string; name: string } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.st }) };
});

vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => h.staff }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { orderNumber } from "@/lib/order-number";
import * as M from "@/lib/msg-extras";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;

describe("A508 A511 A526 message extras", () => {
  it("all three are Off by default", () => {
    for (const k of ["emailCcOn", "orderEmailHistoryOn", "browserAlertsOn"]) expect(D[k], k).toBe(false);
    expect(M.emailCcOn(D) || M.orderEmailHistoryOn(D) || M.browserAlertsOn(D)).toBe(false);
  });

  it("A508 checks the copy addresses: real addresses only, at most five, no repeats, not the main address", () => {
    expect(M.parseCc("A@x.com, b@y.org; a@x.com  main@z.com", "main@z.com")).toEqual(["a@x.com", "b@y.org"]);
    expect(() => M.parseCc("not-an-address")).toThrow(/not right/);
    expect(() => M.parseCc("a@b.co <c@d.co>")).toThrow(/not right/);
    expect(() => M.parseCc("1@a.co 2@a.co 3@a.co 4@a.co 5@a.co 6@a.co")).toThrow(/at most 5/);
    expect(M.parseCc("")).toEqual([]);
  });

  it("A508 a new inbox email with copies is written down (and without copies nothing extra is kept)", async () => {
    const { sendNewEmail } = await import("@/lib/inbox");
    const r = await sendNewEmail({ to: "person@example.com", subject: "Hello", body: "Testing", fileIds: [], userId: 1, cc: ["copy@example.com"] });
    const kept = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.kind, "msg_cc"));
    expect(kept.map((k) => k.data)).toEqual([{ replyId: r.id, cc: ["copy@example.com"] }]);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "inbox.cc"))).length).toBe(1);
    expect((await M.ccOf([r.id])).get(r.id)).toEqual(["copy@example.com"]);
    await sendNewEmail({ to: "person@example.com", subject: "Again", body: "No copies", fileIds: [], userId: 1 });
    expect((await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.kind, "msg_cc"))).length).toBe(1);
  });

  it("A508 copies go only with a staff-written email, never while test routing sends elsewhere, and the actions check the switch", () => {
    const notify = readFileSync("src/lib/notify.ts", "utf8");
    expect(notify).toContain("...(opts.cc?.length && route.to === to ? { cc: opts.cc } : {})");
    const act = readFileSync("src/app/admin/(app)/inbox/actions.ts", "utf8");
    expect(act).toContain("M.emailCcOn(");
    expect(act).toMatch(/async function ccFor[\s\S]*?if \(!M\.emailCcOn\([\s\S]*?\)\) return \[\];/);
    // automatic emails (recordSentEmail, scheduled sends) never pass a copy
    expect(readFileSync("src/lib/inbox.ts", "utf8").match(/cc: input\.cc/g)?.length).toBe(2);
  });

  it("A511 lists the emails about the order: Sent copies naming the number or sent to the customer, activity notes, delivery notes", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Hist Customer", phone: "+18455550301", email: "hist@example.com" } as never).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "WEB", customerId: c.id, eventDate: "2099-05-01", pickupDate: "2099-05-01", subtotalCents: 100, totalCents: 100 } as never).returning();
    const num = orderNumber(o.id);
    await db.insert(schema.inboxReplies).values([
      { toAddress: "owner@example.com", subject: `Refund on order #${num}`, body: "x", sent: true, kind: "auto" },
      { toAddress: "Hist@Example.com", subject: "Your booking", body: "y", sent: false, error: "bounced", kind: "auto" },
      { toAddress: "other@example.com", subject: `Order #${num}9 confirmed`, body: "z", sent: true, kind: "auto" },
    ] as never);
    await db.insert(schema.auditLog).values({ action: "order.paid_after_cutoff_email", entityType: "order", entityId: String(o.id) });
    await db.insert(schema.emailEvents).values({ noticeId: "n1", type: "email.bounced", email: "hist@example.com", subject: "Your booking" });
    const list = await M.orderEmailHistory(o.id);
    expect(list.filter((r) => r.source === "sent").map((r) => r.subject).sort()).toEqual([`Refund on order #${num}`, "Your booking"]);
    expect(list.some((r) => r.source === "activity" && r.subject === "order.paid_after_cutoff_email")).toBe(true);
    expect(list.some((r) => r.source === "delivery" && r.result === "bounced")).toBe(true);
    expect(list.find((r) => r.subject === "Your booking" && r.source === "sent")?.result).toMatch(/^Not sent/);
    expect(await M.orderEmailHistory(999999)).toEqual([]);
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("ME.orderEmailHistoryOn(st) ? await ME.orderEmailHistory(o.id) : null");
  });

  it("A526 finds new website orders and inquiries since a time (not carts, not spam, not phone orders)", async () => {
    const since = new Date(Date.now() - 60_000);
    const [web] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "WEB", eventDate: "2099-06-01", pickupDate: "2099-06-01", subtotalCents: 1, totalCents: 1 } as never).returning();
    const skipped = await db.insert(schema.orders).values([
      { status: "HOLD", channel: "WEB", eventDate: "2099-06-01", pickupDate: "2099-06-01", subtotalCents: 1, totalCents: 1 },
      { status: "CONFIRMED", channel: "PHONE", eventDate: "2099-06-01", pickupDate: "2099-06-01", subtotalCents: 1, totalCents: 1 },
    ] as never).returning();
    const [inq] = await db.insert(schema.websiteInquiries).values({ kind: "contact", name: "Alert Person", phone: "+18455550302" } as never).returning();
    const [spam] = await db.insert(schema.websiteInquiries).values({ kind: "contact", status: "spam", name: "Spam", phone: "+18455550303" } as never).returning();
    const keys = (await M.newSince(since)).map((a) => a.key);
    expect(keys).toContain(`o${web.id}`);
    expect(keys).toContain(`i${inq.id}`);
    for (const o of skipped) expect(keys).not.toContain(`o${o.id}`);
    expect(keys).not.toContain(`i${spam.id}`);
    expect(await M.newSince(new Date(Date.now() + 60_000))).toEqual([]);
  });

  it("A526 the staff route is refused while Off, to drivers and to nobody; the pop-up only renders while On", async () => {
    const route = await import("../src/app/api/admin/new-alerts/route");
    const req = () => new Request("https://x.example/api/admin/new-alerts?since=2026-01-01T00:00:00Z");
    h.staff = null;
    expect((await route.GET(req())).status).toBe(401);
    h.staff = { userId: 7, role: "delivery", name: "D" };
    expect((await route.GET(req())).status).toBe(403);
    h.staff = { userId: 1, role: "owner", name: "O" };
    h.st = {};
    expect((await route.GET(req())).status).toBe(404);
    h.st = { browserAlertsOn: true };
    const r = await route.GET(req());
    expect(r.status).toBe(200);
    expect(Array.isArray(((await r.json()) as { items: unknown[] }).items)).toBe(true);
    h.st = {};
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain('st?.browserAlertsOn === true && <NewOrderAlerts />');
  });
});
