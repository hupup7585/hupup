import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.2-3 / WF-4.2-4 (Dec 3, 2026), migration 0151: more contacts and a type on each customer,
 * switch customerContactsOn (default Off). Staff only; removed contacts are kept with who and when. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addContact, customerTypes, listContacts, parseContact, removeContact, setCustomerType } from "@/lib/customer-contacts";
import { addContactAction } from "@/app/admin/(app)/customers/[id]/contact-actions";
import { searchEverything } from "@/lib/search";

let cust = 0;
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};

beforeAll(async () => {
  cust = (await db.insert(schema.customers).values({ name: "Contacts Cc", phone: "+18455550701", email: "main.cc@example.com" }).returning())[0].id;
});

describe("WF-4.2-3 the contact checks", () => {
  it("phones become +1 numbers, emails are checked, plain words only", () => {
    expect(parseContact("phone", "(845) 555-0702", "Office")).toEqual({ kind: "phone", value: "+18455550702", label: "Office" });
    expect(() => parseContact("phone", "555", "")).toThrow(/10 digits/);
    expect(parseContact("email", " Camp.CC@Example.com ", "")).toEqual({ kind: "email", value: "camp.cc@example.com", label: null });
    expect(() => parseContact("email", "nope@", "")).toThrow(/not complete/);
    expect(() => parseContact("fax", "1", "")).toThrow(/what kind/);
    expect(() => parseContact("person", "<b>", "")).toThrow(/Plain words/);
    expect(() => parseContact("address", "  ", "")).toThrow(/Type the contact/);
  });
  it("customer types: one a line, blanks and repeats left out", () => {
    expect(customerTypes("School\n\nschool\n Camp ")).toEqual(["School", "Camp"]);
    expect(customerTypes(SETTING_DEFAULTS.customerTypes)).toContain("School");
  });
});

describe("WF-4.2-3/4 contacts on a customer", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).customerContactsOn).toBe(false));
  it("adds, refuses repeats and the main contact, removes with a record, logs everything", async () => {
    const k = await addContact(cust, "phone", "845-555-0702", "Office", null);
    await expect(addContact(cust, "phone", "8455550702", "", null)).rejects.toThrow(/already on the list/);
    await expect(addContact(cust, "phone", "8455550701", "", null)).rejects.toThrow(/main contact/);
    await expect(addContact(cust, "email", "MAIN.cc@example.com", "", null)).rejects.toThrow(/main contact/);
    await addContact(cust, "person", "Mrs. Cc", "Wife", null);
    expect((await listContacts(cust)).length).toBe(2);
    await removeContact(cust, k.id, null);
    expect((await listContacts(cust)).map((x) => x.kind)).toEqual(["person"]);
    const [kept] = await db.select().from(schema.customerContacts).where(eq(schema.customerContacts.id, k.id));
    expect(kept.removedAt).not.toBeNull();
    await expect(removeContact(cust, k.id, null)).rejects.toThrow(/not on this customer/);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "customer"));
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["customer.contact_added", "customer.contact_removed"]));
  });
  it("the type must be on the Owner's list; empty clears it", async () => {
    await expect(setCustomerType(cust, "Martian", ["School"], null)).rejects.toThrow(/from the list/);
    await setCustomerType(cust, "school", ["School"], null);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, cust)))[0].customerType).toBe("School");
    await setCustomerType(cust, "", ["School"], null);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, cust)))[0].customerType).toBeNull();
  });
  it("the action refuses while the switch is off; search finds the contacts only while it is on", async () => {
    const f = new FormData();
    f.set("customerId", String(cust));
    f.set("kind", "email");
    f.set("value", "office.cc@example.com");
    expect(await run(() => addContactAction(f))).toMatch(/turned off in Settings/);
    await addContact(cust, "email", "office.cc@example.com", "", null);
    await addContact(cust, "phone", "8455550799", "", null);
    expect((await searchEverything("office.cc", { owner: true })).customers.map((c) => c.id)).not.toContain(cust);
    await saveSetting("customerContactsOn" as never, true as never);
    try {
      expect((await searchEverything("office.cc", { owner: true })).customers.map((c) => c.id)).toContain(cust);
      expect((await searchEverything("845-555-0799", { owner: true })).customers.map((c) => c.id)).toContain(cust);
      const g = new FormData();
      g.set("customerId", String(cust));
      g.set("kind", "phone");
      g.set("value", "12");
      expect(await run(() => addContactAction(g))).toMatch(/Not saved: That phone number is not complete/);
    } finally {
      await saveSetting("customerContactsOn" as never, false as never);
    }
  });
  it("merging customers moves the other contacts and keeps a customer type", async () => {
    const { mergeCustomers } = await import("@/lib/duplicate-customers");
    const a = (await db.insert(schema.customers).values({ name: "Keep Cc", phone: "+18455550721" }).returning())[0].id;
    const b = (await db.insert(schema.customers).values({ name: "Other Cc", phone: "+18455550722", customerType: "School" }).returning())[0].id;
    await addContact(b, "person", "Principal Cc", "", null);
    expect((await mergeCustomers(a, [b], null)).ok).toBe(true);
    expect((await listContacts(a)).map((x) => x.value)).toEqual(["Principal Cc"]);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, a)))[0].customerType).toBe("School");
  });
  it("the customer page shows the box only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8");
    expect(page).toContain("cc.contactsOn(ccSettings)");
    expect(page).toContain("data-customer-contacts");
  });
});
