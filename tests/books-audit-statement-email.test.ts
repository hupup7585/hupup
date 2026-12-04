import { describe, expect, it, vi } from "vitest";

/* Books B-27 (parked; Abraham's open question: a customer statement page, or the balance only): Email Statement only
   once Abraham approves the words on Settings, New Plan Words. Words with {link} are refused (no customer page yet).
   Held on Shabbos and Yom Tov. Logged. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createDoc, issueDoc, sendStatementEmail, statementEmailWords } from "@/lib/invoices";

const TUESDAY = new Date("2027-01-19T17:00:00Z");
const SHABBOS = new Date("2027-01-23T17:00:00Z");
const set = (k: string, v: string) => saveSetting(k as never, v as never);

describe("statement email", () => {
  it("not approved (today): nothing sent; drafts alone send nothing", async () => {
    const inv = await createDoc({ kind: "invoice", customerName: "Monroe School", customerEmail: "office@example.com", issueDate: "2027-01-02", termsDays: 0, lines: [{ description: "Rental", qty: 1, unitCents: 20000 }] } as never, null);
    await issueDoc(inv.id, null);
    expect(await statementEmailWords()).toBeNull();
    await expect(sendStatementEmail("Monroe School", null, TUESDAY)).rejects.toThrow(/not approved yet/);
    expect(h.emails).toHaveLength(0);
  });

  it("approved with {link}: refused (no customer statement page yet)", async () => {
    await set("statementEmailSubjectWords", "Statement for {name}");
    await set("statementEmailMessageWords", "Balance {balance}: {link}");
    await expect(sendStatementEmail("Monroe School", null, TUESDAY)).rejects.toThrow(/no customer statement page/);
    expect(h.emails).toHaveLength(0);
  });

  it("approved without {link}: one email with the balance to the invoice email (any capitals of the name); logged", async () => {
    await set("statementEmailMessageWords", "Hello {name}, the balance due is {balance}.");
    const r = await sendStatementEmail("monroe  school", null, TUESDAY);
    expect(r).toEqual({ to: "office@example.com", held: null });
    expect(h.emails.at(-1)).toEqual({ to: "office@example.com", subject: "Statement for Monroe School", body: "Hello Monroe School, the balance due is $200." });
    expect((await db.select().from(schema.auditLog)).some((a) => a.action === "statement.emailed")).toBe(true);
  });

  it("held on Shabbos; refused with no email on the invoices", async () => {
    const before = h.emails.length;
    expect((await sendStatementEmail("Monroe School", null, SHABBOS)).held).not.toBeNull();
    expect(h.emails.length).toBe(before);
    await createDoc({ kind: "invoice", customerName: "No Email", issueDate: "2027-01-02", termsDays: 0, lines: [{ description: "Rental", qty: 1, unitCents: 100 }] } as never, null);
    await expect(sendStatementEmail("No Email", null, TUESDAY)).rejects.toThrow(/No email address/);
  });
});
