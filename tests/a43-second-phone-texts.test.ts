import { beforeAll, describe, expect, it, vi } from "vitest";

/* A43 (Complete Rental System checklist p.24): text more than one number per customer. Off; with it on (and More
   Contacts on), texts from and to a customer's saved extra phone are filed under that customer. In-memory database;
   nothing is sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: Object.assign(() => ({ update: async () => ({}) }), { create: async () => ({ sid: "SMx", status: "queued" }) }) }) }));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), emailIncomingText: async () => ({ sent: 0 }) }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { handleInboundSms } from "@/lib/sms-inbound";
import { customerBySecondPhone, secondPhoneTextsOn } from "@/lib/second-phone";

const MAIN = "+18455550120";
const EXTRA = "+18455550121";
const EXTRA_OFF = "+18455550122"; // a second saved extra phone, used only while the switch is off
let cust = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ phone: MAIN, name: "Goldberg, Rivky" }).returning();
  cust = c.id;
  await db.insert(schema.customerContacts).values({ customerId: c.id, kind: "phone", value: EXTRA, label: "Husband" });
  await db.insert(schema.customerContacts).values({ customerId: c.id, kind: "phone", value: EXTRA_OFF, label: "Office" });
});
const filedUnder = async (sid: string) => (await db.select().from(schema.messages).where(eq(schema.messages.twilioSid, sid)))[0]?.customerId;

describe("A43: a customer's extra phones", () => {
  it("Off to start, and only with More Contacts on", () => {
    expect(SETTING_DEFAULTS.secondPhoneTextsOn).toBe(false);
    expect(secondPhoneTextsOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(secondPhoneTextsOn({ secondPhoneTextsOn: true, customerContactsOn: false })).toBe(false);
    expect(secondPhoneTextsOn({ secondPhoneTextsOn: true, customerContactsOn: true })).toBe(true);
  });

  it("finds the customer by a saved extra phone", async () => {
    expect(await customerBySecondPhone(EXTRA)).toBe(cust);
    expect(await customerBySecondPhone("+18455550199")).toBeNull();
  });

  it("audit Dec 4: a removed extra phone no longer files texts under the customer", async () => {
    const REMOVED = "+18455550123";
    await db.insert(schema.customerContacts).values({ customerId: cust, kind: "phone", value: REMOVED, label: "Old", removedAt: new Date() } as never);
    expect(await customerBySecondPhone(REMOVED)).toBeNull();
  });

  it("Off: a text from the extra phone starts a new customer (today)", async () => {
    await handleInboundSms({ From: EXTRA_OFF, To: "+18454157585", Body: "Is the slide still free?", MessageSid: "SMa43off" });
    expect(await filedUnder("SMa43off")).not.toBe(cust);
    expect(await db.select().from(schema.customers).where(eq(schema.customers.phone, EXTRA_OFF))).toHaveLength(1);
  });

  it("On: a text from the extra phone is filed under the same customer, with no new customer", async () => {
    await saveSetting("customerContactsOn" as never, true as never, null, "test");
    await saveSetting("secondPhoneTextsOn" as never, true as never, null, "test");
    await handleInboundSms({ From: EXTRA, To: "+18454157585", Body: "Is the castle still free?", MessageSid: "SMa43on" });
    expect(await filedUnder("SMa43on")).toBe(cust);
    expect(await db.select().from(schema.customers).where(eq(schema.customers.phone, EXTRA))).toHaveLength(0);
  });

  it("the reply and the Texts link: on the same customer, only with the switch on", () => {
    expect(readFileSync("src/app/admin/(app)/messages/actions.ts", "utf8")).toContain("sp.customerBySecondPhone(phone)");
    const page = readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8");
    expect(page).toContain('k.kind === "phone" && contactsBox.texts &&');
  });
});
