import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 39 audit (Dec 2, 2026): the date each message uses follows the saved choice, read live (phone pay link
   text, payment received...), and a broken or missing setting means today's English date. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { messageDate } from "@/lib/dual-date";
import { dateFor } from "@/lib/message-dates";

beforeEach(async () => {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, "messageDates"));
  clearSettingsCache();
});

describe("dateFor", () => {
  it("English by default", async () => {
    expect((await dateFor("phone_pay_link"))("2026-11-08")).toBe("Sunday, November 8");
  });
  it("the phone pay link shows both dates once chosen; other messages stay English", async () => {
    await saveSetting("messageDates" as never, JSON.stringify({ phone_pay_link: "both" }) as never);
    clearSettingsCache();
    expect((await dateFor("phone_pay_link"))("2026-11-08")).toBe(messageDate("2026-11-08", true));
    expect((await dateFor("payment_received"))("2026-11-08")).toBe("Sunday, November 8");
  });
  it("a broken saved value means English", async () => {
    await saveSetting("messageDates" as never, "{broken" as never);
    clearSettingsCache();
    expect((await dateFor("owner_paid"))("2026-11-08")).toBe("Sunday, November 8");
  });
});
