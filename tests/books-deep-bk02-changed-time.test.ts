import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-02 (Dec 3, 2026): telling the customer of a corrected delivery time. No message by default; text
   or email send one message once approved (draft words until then); a STOP number is never texted; a staff task is
   the other choice; nothing goes out on Shabbos. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const out = vi.hoisted(() => ({ to: [] as string[], texts: [] as string[], emails: [] as string[], subjects: [] as string[], stop: new Set<string>() }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (to: string, body: string) => (out.stop.has(to) ? { sent: false, blocked: "opted_out" } : (out.to.push(to), out.texts.push(body), { sent: true })),
  sendEmail: async (to: string, s: string, text: string) => (out.emails.push(text), out.subjects.push(s), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as N from "@/lib/changed-time-notice";
import { saveSetting } from "@/lib/settings";

// a weekday afternoon (no Shabbos)
const now = new Date("2027-03-03T17:00:00Z");
const order = async (phone = "8455550101") => {
  const [c] = await db.insert(schema.customers).values({ name: "Test", phone, email: "t@example.com" }).returning();
  return (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-06", pickupDate: "2027-03-07", subtotalCents: 10_000, totalCents: 10_000, customerId: c.id }).returning())[0];
};

describe("notify the customer of a changed time", () => {
  it("(a) the default sends nothing", async () => {
    const o = await order();
    expect((await N.notifyChangedTime(o.id, "8:10 PM", "none", null, { now, approved: true })).done).toBe("nothing");
    expect(out.texts.length + out.emails.length).toBe(0);
  });

  it("draft words until approved: nothing sent", async () => {
    const o = await order();
    const r = await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now });
    expect(r.done).toBe("draft");
    expect(r.words).toMatch(/^Hup Up Attractions: An update on your order \d+: delivery on Mutze Shabbos starts about 8:10 PM\.$/);
    expect(out.texts.length + out.emails.length).toBe(0);
  });

  it("(b) text and (c) email send one message each", async () => {
    const o = await order();
    expect((await N.notifyChangedTime(o.id, "8:10 pm", "text", null, { now, approved: true })).done).toBe("sent");
    expect(out.texts).toHaveLength(1);
    expect((await N.notifyChangedTime(o.id, "8:10 PM", "email", null, { now, approved: true })).done).toBe("sent");
    expect(out.emails).toHaveLength(1);
  });

  it("BK-02 (Dec 4): the text goes to the order's text number when set, else the customer's phone", async () => {
    const o = await order("8455550111");
    await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now, approved: true });
    expect(out.to.at(-1)).toBe("8455550111");
    await db.update(schema.orders).set({ textPhone: "8455550222" }).where(eq(schema.orders.id, o.id));
    await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now, approved: true });
    expect(out.to.at(-1)).toBe("8455550222");
  });

  it("a number that replied STOP is never texted", async () => {
    out.stop.add("8455550199");
    const o = await order("8455550199");
    const before = out.texts.length;
    const r = await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now, approved: true });
    expect(r.done).toBe("blocked");
    expect(out.texts.length).toBe(before);
  });

  it("(d) a Call Customer task on the order", async () => {
    const o = await order();
    expect((await N.notifyChangedTime(o.id, "8:10 PM", "task", null, { now })).done).toBe("task");
    const tasks = await db.select().from(schema.tasks).where(eq(schema.tasks.orderId, o.id));
    expect(tasks.map((t) => t.title)).toEqual(["Call customer"]);
  });

  it("held on Shabbos", async () => {
    const o = await order();
    const before = out.texts.length;
    const r = await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now: new Date("2027-03-06T17:00:00Z"), approved: true });
    expect(r.done).toBe("held");
    expect(out.texts.length).toBe(before);
  });

  it("Books audit: the Owner approves the words on New Plan Words (both lines); a draft alone sends nothing", async () => {
    const o = await order("8455550177");
    const set = (k: string, v: string) => saveSetting(k as never, v as never);
    await set("changedTimeTextWordsDraft", "Order {order}: we now come {day} at about {time}.");
    const d = await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now });
    expect(d.done).toBe("draft");
    expect(d.words).toMatch(/^Order \d+: we now come Mutze Shabbos at about 8:10 PM\.$/);
    await set("changedTimeTextWords", "Order {order}: we now come {day} at about {time}.");
    expect((await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now })).done).toBe("draft"); // subject not approved yet
    await set("changedTimeSubjectWords", "Your order {order}");
    const before = out.texts.length;
    expect((await N.notifyChangedTime(o.id, "8:10 PM", "text", null, { now })).done).toBe("sent");
    expect(out.texts.slice(before)).toEqual([expect.stringMatching(/^Order \d+: we now come Mutze Shabbos at about 8:10 PM\.$/)]);
    expect((await N.notifyChangedTime(o.id, "8:10 PM", "email", null, { now })).done).toBe("sent");
    expect(out.subjects.at(-1)).toMatch(/^Your order \d+$/);
  });
});
