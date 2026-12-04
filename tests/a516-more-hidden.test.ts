import { describe, expect, it, vi } from "vitest";

/* A516 audit (Dec 4, 2026): "MORE" from the info phone never texts an email the Owner hid while the hide switch is on. */
const h = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }) }));

import { db, schema } from "@/lib/db";
import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { infoTextPhone } from "@/lib/owner-alert-routes";
import { handleMoreRequest } from "@/lib/inbox";

describe("A516: MORE and hidden emails", () => {
  it("while hiding is on, MORE skips a hidden email and MORE <its number> says not found", async () => {
    const phone = await infoTextPhone();
    const t = Date.now();
    await db.insert(schema.inboxEmails).values({ fromAddress: "a@example.com", fromName: "Visible", subject: "Party", textBody: "Visible body", receivedAt: new Date(t - 60_000) } as typeof schema.inboxEmails.$inferInsert);
    const [hid] = await db.insert(schema.inboxEmails).values({ fromAddress: "b@example.com", fromName: "Hidden", subject: "Private", textBody: "Secret body", receivedAt: new Date(t), hiddenAt: new Date(t) } as typeof schema.inboxEmails.$inferInsert).returning();
    // Off (today): the newest email, hidden mark or not
    expect(await handleMoreRequest(phone, "MORE")).toBe(true);
    expect(h.texts.join(" ")).toContain("Secret body");
    h.texts = [];
    await saveSetting("inboxHideOn" as never, true as never);
    clearSettingsCache();
    expect(await handleMoreRequest(phone, "MORE")).toBe(true);
    expect(h.texts.join(" ")).toContain("Visible body");
    expect(h.texts.join(" ")).not.toContain("Secret body");
    h.texts = [];
    expect(await handleMoreRequest(phone, `MORE ${hid.id}`)).toBe(true);
    expect(h.texts.join(" ")).toMatch(/No email \d+ was found/);
  });
});
