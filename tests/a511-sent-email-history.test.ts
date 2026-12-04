import { describe, expect, it, vi } from "vitest";

/* A511: emails we sent to a customer show on the customer timeline (part of customerTimelineOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { moreTimeline } from "@/lib/customer-timeline";

describe("sent-email history on the customer timeline", () => {
  it("lists staff, automatic and catalog emails to the address; never codes or backups", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "T", phone: "+18455550100", email: "T@Example.com" }).returning();
    await db.insert(schema.inboxReplies).values([
      { toAddress: "t@example.com", subject: "Your quote", body: "x", sent: true, kind: "sent" },
      { toAddress: "T@EXAMPLE.COM", subject: "Day before delivery", body: "x", sent: false, kind: "auto" },
      { toAddress: "t@example.com", subject: "Your code", body: "x", sent: true, kind: "code" },
      { toAddress: "other@example.com", subject: "Not theirs", body: "x", sent: true, kind: "sent" },
    ] as never);
    const ev = await moreTimeline({ id: c.id, phone: c.phone, email: c.email }, { showMoney: false, statusName: (s) => s, orderPath: (id) => `/o/${id}`, orderNumber: (id) => String(id) });
    const mails = ev.filter((e) => e.kind.includes("to customer"));
    expect(mails.map((e) => `${e.kind}: ${e.text}`).sort()).toEqual(["Automatic email to customer: Day before delivery · not sent", "Email to customer: Your quote"]);
  });
});
