import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin documents: WF-168 CR-B107 CR-B108 CR-B125 A388-A412 A340-A342 A299.
   Switch signDocsOn Off by default. Signing in person only; nothing is sent, charged or deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as D from "@/lib/sign-docs";

const owner = { userId: 1, role: "owner" };
const sec = { userId: 2, role: "secretary" };
const drv = { userId: 3, role: "delivery" };
const TEXT = "## Rental for {{customer}}\nFor {{order}} on {{event_date}}.\n\n## Cancellation Policy [initials] [cancellation]\nNo refunds within 48 hours.\n\n## Water Rules [required] [only if: Water Slide]\nAdults watch at all times.\n\n## Safety [initials] [required]\nNo shoes.";

async function orderWith(itemName: string) {
  const [cat] = await db.insert(schema.categories).values({ name: `Doc Cat ${Math.random()}`, slug: `dc-${Math.random()}` } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: itemName, priceCents: 30000, quantity: 2, active: true, dimensions: "15 by 30 feet" } as never).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Doc Customer", phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}` }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 30000, totalCents: 30000 } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 30000 } as never);
  return o;
}

describe("documents to sign", () => {
  it("Off by default", () => {
    expect(D.signDocsOn(SETTING_DEFAULTS as Record<string, unknown>)).toBe(false);
  });
  it("parses sections, marks and fields, and writes them back", () => {
    const s = D.parseTemplateText(TEXT);
    expect(s.map((x) => x.title)).toEqual(["Rental for {{customer}}", "Cancellation Policy", "Water Rules", "Safety"]);
    expect([s[1].initials, s[1].cancellation, s[2].required, s[2].onlyIfItem, s[3].initials, s[3].required]).toEqual([true, true, true, "Water Slide", true, true]);
    expect(D.parseTemplateText(D.templateText(s))).toEqual(s);
    expect(D.parseFields("Guest name *\nAge")).toEqual([{ label: "Guest name", required: true }, { label: "Age" }]);
    expect(() => D.parseTemplateText("## <b>x</b>")).toThrow(D.DocError);
  });
  it("only the Owner writes templates; a change makes a new version", async () => {
    await expect(D.saveTemplate({ kind: "contract", name: "C", text: TEXT, fieldsText: "", options: {} }, sec)).rejects.toBeInstanceOf(D.DocError);
    await expect(D.saveTemplate({ kind: "bad", name: "C", text: TEXT, fieldsText: "", options: {} }, owner)).rejects.toBeInstanceOf(D.DocError);
    await expect(D.saveTemplate({ kind: "contract", name: "C", text: TEXT, fieldsText: "", options: { attachmentUrl: "http://x" } }, owner)).rejects.toBeInstanceOf(D.DocError);
    const id = await D.saveTemplate({ kind: "contract", name: "Rental Contract", text: TEXT, fieldsText: "", options: { itemsHeading: "Your Rentals", showSizes: true } }, owner);
    await D.saveTemplate({ id, kind: "contract", name: "Rental Contract", text: TEXT, fieldsText: "", options: { itemsHeading: "Your Rentals", showSizes: true } }, owner);
    expect((await db.select().from(schema.docTemplates).where(eq(schema.docTemplates.id, id)))[0].version).toBe(2);
  });
  it("makes a filled document, leaves out item-only and (Owner) cancellation sections, then signs in person", async () => {
    const o = await orderWith(`Castle ${Math.random()}`);
    const tid = await D.saveTemplate({ kind: "contract", name: "Contract A", text: TEXT, fieldsText: "Emergency phone *", options: { itemsHeading: "Your Rentals", showSizes: true } }, owner);
    await expect(D.makeDoc(tid, o.id, [], drv)).rejects.toBeInstanceOf(D.DocError);
    await expect(D.makeDoc(tid, o.id, ["Cancellation Policy"], sec)).rejects.toBeInstanceOf(D.DocError);
    const { id } = await D.makeDoc(tid, o.id, [], sec);
    const d = (await D.docById(id))!;
    expect(d.sections.map((s) => s.title)).toEqual(["Your Rentals", "Rental for Doc Customer", "Cancellation Policy", "Safety"]);
    expect(d.sections[0].body).toContain("(15 by 30 feet)");
    expect(d.sections[1].body).toBe(`For Order number ${orderNumber(o.id)} on 2027-06-01.`); // Admin deep audit (Dec 4, 2026): the number the customer sees everywhere else
    const left = await D.makeDoc(tid, o.id, ["Cancellation Policy"], owner);
    expect((await D.docById(left.id))!.sections.map((s) => s.title)).not.toContain("Cancellation Policy");
    // initials (index 2, 3), tick (3) and the needed field are all checked
    await expect(D.signDoc(id, { name: "Doc Customer", initials: { "2": "DC" }, agreed: { "3": true }, fields: { "Emergency phone": "845" } }, "in_person", sec)).rejects.toThrow(/Initials/);
    await expect(D.signDoc(id, { name: "Doc Customer", initials: { "2": "DC", "3": "DC" }, agreed: {}, fields: { "Emergency phone": "845" } }, "in_person", sec)).rejects.toThrow(/tick/);
    await expect(D.signDoc(id, { name: "Doc Customer", initials: { "2": "DC", "3": "DC" }, agreed: { "3": true }, fields: {} }, "in_person", sec)).rejects.toThrow(/fill/);
    await D.signDoc(id, { name: "Doc Customer", initials: { "2": "DC", "3": "DC" }, agreed: { "3": true }, fields: { "Emergency phone": "845" } }, "in_person", sec);
    const signed = (await D.docById(id))!;
    expect([signed.status, signed.signedHow, signed.signerName]).toEqual(["signed", "in_person", "Doc Customer"]);
    await expect(D.signDoc(id, { name: "X Y", initials: {}, agreed: {}, fields: {} }, "in_person", sec)).rejects.toThrow(/already/);
    // A340 countersign: Owner only
    await expect(D.countersign(id, sec)).rejects.toBeInstanceOf(D.DocError);
    await D.countersign(id, owner);
    expect(D.statusLabel((await D.docById(id))!)).toBe("Signed and Countersigned");
    // A403 bundle escapes and lists both documents
    const html = D.bundleHtml(await D.docsForOrders([o.id]), "Docs <x>");
    expect(html).toContain("Docs &lt;x&gt;");
    expect(html.match(/<section/g)?.length).toBe(2);
  });
  it("a changed document cannot be signed (the fingerprint)", async () => {
    const tid = await D.saveTemplate({ kind: "waiver", name: "Waiver B", text: "## Waiver\nI agree.", fieldsText: "", options: {} }, owner);
    const { id } = await D.makeDoc(tid, null, [], sec);
    await db.update(schema.signedDocs).set({ sections: [{ title: "Waiver", body: "Changed." }] }).where(eq(schema.signedDocs.id, id));
    await expect(D.signDoc(id, { name: "Guest One", initials: {}, agreed: {}, fields: {} }, "in_person", sec)).rejects.toThrow(/changed/);
  });
  it("paper signing, paper received, void, and what needs someone", async () => {
    const tid = await D.saveTemplate({ kind: "contract", name: "Paper C", text: "## Terms\nWords.", fieldsText: "", options: {} }, owner);
    const { id } = await D.makeDoc(tid, null, [], sec);
    expect((await D.docsNeedingAction()).waitingSignature.some((d) => d.id === id)).toBe(true);
    await D.recordPaperSigned(id, "Paper Person", sec);
    let need = await D.docsNeedingAction();
    expect([need.paperNotBack.some((d) => d.id === id), need.waitingCountersign.some((d) => d.id === id)]).toEqual([true, true]);
    await D.recordPaperReceived(id, "In the binder", sec);
    need = await D.docsNeedingAction();
    expect(need.paperNotBack.some((d) => d.id === id)).toBe(false);
    await expect(D.voidDoc(id, sec)).rejects.toBeInstanceOf(D.DocError);
    await D.voidDoc(id, owner);
    expect((await D.docById(id))!.voidedAt).not.toBeNull();
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "doc.void"))).length).toBe(1);
  });
  it("A399 link code is made once by the Owner", async () => {
    const tid = await D.saveTemplate({ kind: "waiver", name: "Waiver L", text: "## W\nOk.", fieldsText: "", options: {} }, owner);
    await expect(D.templateLinkToken(tid, sec)).rejects.toBeInstanceOf(D.DocError);
    const t1 = await D.templateLinkToken(tid, owner);
    expect(await D.templateLinkToken(tid, owner)).toBe(t1);
  });
  it("wired behind the switch on the pages, the order box and the download", () => {
    for (const f of ["src/app/admin/(app)/documents/page.tsx", "src/app/admin/(app)/documents/[id]/page.tsx", "src/app/api/admin/order-docs/[orderId]/route.ts"]) expect(readFileSync(f, "utf8")).toContain("signDocsOn(");
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('id="documents"');
    expect(page).toContain("D.signDocsOn(");
  });
});
