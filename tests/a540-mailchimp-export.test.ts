import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan A540 (Dec 4, 2026; built around the open question "may customers' emails be uploaded to Mailchimp?"):
   a download for a Mailchimp contact import, Owner only, switch mailchimpExportOn Off to start. Test data only. */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: 1, role: who.role, name: "X" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { mailchimpRows, splitName } from "@/lib/mailchimp-export";
import { GET } from "@/app/api/admin/mailchimp-export/route";

const at = new Date("2026-11-21T02:00:00Z"); // 9 PM in New York on Nov 20
beforeAll(async () => {
  await db.insert(schema.customers).values([
    { name: "Avram Moshe Schwartz", email: " Avram@Example.com ", phone: "+18455550101", marketingOptIn: true, marketingOptInAt: at },
    { name: "Same Address", email: "avram@example.com", marketingOptIn: true },
    { name: "Not Agreed", email: "no@example.com", marketingOptIn: false },
    { name: "Gone", email: "gone@example.com", marketingOptIn: true },
    { name: "Test Entry", email: "test@example.com", marketingOptIn: true, isTest: true },
    { name: "Bad", email: "not-an-email", marketingOptIn: true },
    { name: "Leah", email: "leah@example.com", marketingOptIn: true },
  ]);
  await db.insert(schema.emailUnsubscribes).values({ email: "gone@example.com" } as never);
});

describe("A540: Download for Mailchimp", () => {
  it("Off by default: not found, and the setting is Off", async () => {
    expect(SETTING_DEFAULTS.mailchimpExportOn).toBe(false);
    expect((await GET(new Request("http://x/api/admin/mailchimp-export"))).status).toBe(404);
  });
  it("only agreed, valid, not unsubscribed, not test; one row per address; names split", async () => {
    expect(await mailchimpRows()).toEqual([
      ["avram@example.com", "Avram Moshe", "Schwartz", "+18455550101", "2026-11-20"],
      ["leah@example.com", "Leah", "", "", ""],
    ]);
    expect(splitName("  ")).toEqual({ first: "", last: "" });
  });
  it("On: the Owner gets the file in Mailchimp's columns, and it is in Activity; others are refused", async () => {
    await saveSetting("mailchimpExportOn" as never, true as never, null);
    const r = await GET(new Request("http://x/api/admin/mailchimp-export"));
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(text.split("\n")[0]).toBe('"Email Address","First Name","Last Name","Phone Number","Agreed On"');
    expect(text.split("\n")).toHaveLength(3);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, "mailchimp"));
    expect(log.map((l) => l.after)).toEqual([{ rows: 2 }]);
    who.role = "secretary";
    expect((await GET(new Request("http://x/api/admin/mailchimp-export"))).status).toBe(403);
  });
});
