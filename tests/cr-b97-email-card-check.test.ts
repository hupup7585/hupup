import { describe, expect, it, vi } from "vitest";

/* CR-B97: emails that look like they hold a card number are not sent (emailCardCheckOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { sendEmail } from "@/lib/notify";

describe("email card-number check", () => {
  it("Off by default: the email goes (dev send)", async () => {
    expect(SETTING_DEFAULTS.emailCardCheckOn).toBe(false);
    expect((await sendEmail("a@example.com", "Card", "4111 1111 1111 1111")).sent).toBe(true);
  });
  it("On: a card number stops it; an order number or phone does not", async () => {
    await saveSetting("emailCardCheckOn" as never, true as never);
    clearSettingsCache();
    expect(await sendEmail("a@example.com", "Card", "my card 4111 1111 1111 1111")).toEqual({ sent: false, error: "Not sent: the email looks like it contains a card number." });
    expect((await sendEmail("a@example.com", "Order 1438", "Call (845) 777-7585 about order 1438.")).sent).toBe(true);
    expect((await sendEmail("a@example.com", "Backup", "4111111111111111", [], { kind: "backup" })).sent).toBe(true);
  });
});
