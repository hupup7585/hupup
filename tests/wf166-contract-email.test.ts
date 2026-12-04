/**
 * WF-166 / CR-B94 (Other, Dec 3, 2026): the rental agreement email from the order page. Off; words a draft until approved.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
process.env.AUTH_SECRET ||= "test-secret-for-wf166-contract-email-0123456789";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string; files: string[] }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string, text: string, a: { filename: string }[] = []) => (h.emails.push({ to, subject, text, files: a.map((x) => x.filename) }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { CONTRACT_MESSAGES, contractRules, fillContract, sendContractEmail } from "@/lib/contract-email";

const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
let order = 0;
let noEmail = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Chaya Weiss", phone: "+18455550111", email: "chaya@example.com" }).returning();
  const [c2] = await db.insert(schema.customers).values({ name: "No Mail", phone: "+18455550112" }).returning();
  const base = { channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0, eventDate: "2026-12-20", pickupDate: "2026-12-21", status: "PENDING_PAYMENT" };
  [{ id: order }] = await db.insert(schema.orders).values({ ...base, customerId: c.id } as never).returning();
  [{ id: noEmail }] = await db.insert(schema.orders).values({ ...base, customerId: c2.id } as never).returning();
});
beforeEach(() => {
  h.emails = [];
});

describe("WF-166 rental agreement email", () => {
  it("is Off with empty, unapproved words by default; listed with labels and explanations", () => {
    expect(SETTING_DEFAULTS.contractEmailOn).toBe(false);
    expect(SETTING_DEFAULTS.contractEmailSubjectDraft).toBe("");
    expect(SETTING_DEFAULTS.contractEmailWordsDraft).toBe("");
    expect(SETTING_DEFAULTS.contractEmailWordsApproved).toBe(false);
    expect(contractRules(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toMatchObject({ on: false, ready: false });
    expect(validateConfig(configDef("contractEmailWordsDraft")!, "Read it here")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("contractEmailWordsDraft")!, "Read and accept it here: {link}")).toMatchObject({ ok: true });
  });

  it("Off, or words not approved: nothing is sent", async () => {
    expect(await sendContractEmail(order, { userId: 1 })).toEqual({ ok: false, message: CONTRACT_MESSAGES.off });
    await set("contractEmailOn", true);
    await set("contractEmailSubjectDraft", "Your rental agreement, order {order}");
    await set("contractEmailWordsDraft", "Hi {name}, please read and accept: {link}");
    expect(await sendContractEmail(order, { userId: 1 })).toEqual({ ok: false, message: CONTRACT_MESSAGES.words });
    expect(h.emails).toEqual([]);
  });

  it("no signed copy and the page would not ask for the Terms: nothing is sent", async () => {
    await set("contractEmailWordsApproved", true);
    await db.update(schema.orders).set({ status: "CONFIRMED" } as never).where(eq(schema.orders.id, order));
    expect(await sendContractEmail(order, { userId: 1 })).toEqual({ ok: false, message: CONTRACT_MESSAGES.nothing });
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" } as never).where(eq(schema.orders.id, order));
    expect(h.emails).toEqual([]);
  });

  it("approved: emails the order's review-and-pay link, filled in, and logs it", async () => {
    await set("termsSwitchScope", "separate");
    await set("termsLivePayOn", true); // the pay page asks for the Terms

    const r = await sendContractEmail(order, { userId: 1 });
    expect(r.ok).toBe(true);
    expect(h.emails).toHaveLength(1);
    expect(h.emails[0].to).toBe("chaya@example.com");
    expect(h.emails[0].text).toMatch(/^Hi Chaya, please read and accept: \S+\/pay\/\d+\?t=\S+$/);
    expect(h.emails[0].subject).not.toContain("{order}");
    expect(h.emails[0].files).toEqual([]); // not accepted yet: no signed copy
    const log = await db.select().from(schema.auditLog);
    expect(log.find((l) => l.action === "order.contract_email")?.entityId).toBe(String(order));
  });

  it("after acceptance the signed copy is attached", async () => {
    await db.insert(schema.termsAcceptances).values({ orderId: order, method: "web_checkbox", termsVersion: "test", termsHash: "x", termsText: "The terms.", acceptanceStatement: "I agree", acceptedAt: new Date() } as never);
    await sendContractEmail(order, { userId: 1 });
    expect(h.emails[0].files).toEqual([expect.stringMatching(/^rental-agreement-.+\.pdf$/)]);
  });

  it("no email address or no order: says so, sends nothing", async () => {
    expect(await sendContractEmail(noEmail, { userId: 1 })).toEqual({ ok: false, message: CONTRACT_MESSAGES.email });
    expect(await sendContractEmail(999999, { userId: 1 })).toEqual({ ok: false, message: CONTRACT_MESSAGES.order });
    expect(h.emails).toEqual([]);
  });

  it("fills every blank; the order page shows the section only while On, for Owner and Secretary", () => {
    expect(fillContract("{name} {order} {link} {name}", { name: "A", order: "1001", link: "L" })).toBe("A 1001 L A");
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("if (!r.on) return null;");
    expect(page).toContain("Send Rental Agreement");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/contract-actions.ts", "utf8")).toMatch(/sendContractEmailAction[\s\S]*requireStaff\(\["owner", "secretary"\]\)/);
  });
});
