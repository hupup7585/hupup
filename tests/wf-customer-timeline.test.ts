import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.2-5 (Dec 3, 2026): one customer timeline (orders, status changes, Bookkeeping documents, emails, website
 * inquiries) with the texts, calls and voicemails, behind customerTimelineOn (default Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { moreTimeline } from "@/lib/customer-timeline";

let cust = 0;
const opts = (showMoney: boolean, booksOk = true) => ({ showMoney, booksOk, statusName: (s: string) => s.toLowerCase(), orderPath: (id: number) => `/o/${id}`, orderNumber: (id: number) => String(id) });

beforeAll(async () => {
  cust = (await db.insert(schema.customers).values({ name: "Timeline Tl", phone: "+18455550951", email: "tl@example.com" }).returning())[0].id;
  const [o] = await db.insert(schema.orders).values({ customerId: cust, status: "CONFIRMED", channel: "PHONE", eventDate: "2027-07-01", pickupDate: "2027-07-02", subtotalCents: 1, totalCents: 1, createdAt: new Date("2027-06-01T12:00:00Z") } as never).returning();
  await db.insert(schema.orderStatusHistory).values({ orderId: o.id, fromStatus: null, toStatus: "PENDING_PAYMENT", at: new Date("2027-06-01T12:00:00Z") } as never);
  await db.insert(schema.orderStatusHistory).values({ orderId: o.id, fromStatus: "PENDING_PAYMENT", toStatus: "CONFIRMED", at: new Date("2027-06-01T12:05:00Z"), reason: "Paid" } as never);
  await db.insert(schema.bookInvoices).values({ kind: "quote", customerId: cust, customerName: "Timeline Tl", issueDate: "2027-05-20", dueDate: "2027-06-20", amountCents: 25000, number: "Q-TL", createdAt: new Date("2027-05-20T10:00:00Z") } as never);
  await db.insert(schema.inboxEmails).values({ fromAddress: "tl@example.com", subject: "Question about the slide", receivedAt: new Date("2027-05-19T09:00:00Z") } as never);
  await db.insert(schema.websiteInquiries).values({ kind: "contact", status: "new", name: "Timeline Tl", phone: "+18455550951", interest: "Castle", createdAt: new Date("2027-05-18T08:00:00Z") } as never);
});

describe("WF-4.2-5 one customer timeline", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).customerTimelineOn).toBe(false));
  it("adds the order, its status change, the quote, the email and the inquiry; amounts only with showMoney", async () => {
    const t = (await moreTimeline({ id: cust, phone: "+18455550951", email: "TL@example.com" }, opts(true))).sort((a, b) => b.at.getTime() - a.at.getTime());
    expect(t.map((e) => e.kind)).toEqual(["Order status", "Order made", "Quote made", "Email from customer", "Website inquiry"]);
    expect(t[0].text).toMatch(/confirmed \(Paid\)/);
    expect(t[2].text).toBe("Q-TL · $250.00");
    const noMoney = await moreTimeline({ id: cust, phone: "+18455550951", email: "tl@example.com" }, opts(false));
    expect(noMoney.find((e) => e.kind === "Quote made")?.text).toBe("Q-TL");
  });
  it("audit: Books documents only with Books access; the inquiry email matches in any capitals", async () => {
    await db.insert(schema.websiteInquiries).values({ kind: "contact", status: "new", name: "Other Tl", phone: "+18455550999", email: "Caps.TL@Example.com", interest: "Maze", createdAt: new Date("2027-05-17T08:00:00Z") } as never);
    const noBooks = await moreTimeline({ id: cust, phone: "+18455550951", email: "caps.tl@example.com" }, opts(false, false));
    expect(noBooks.some((e) => e.kind.startsWith("Quote"))).toBe(false);
    expect(noBooks.filter((e) => e.kind === "Website inquiry").map((e) => e.text).sort()).toEqual(["Castle", "Maze"]);
    expect(readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8")).toContain("booksOk: await (await import(\"@/lib/books\")).canUseBooks(staff)");
  });
  it("the customer page adds them only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8");
    expect(page).toContain("if (timelineAll) {");
  });
});
