import { describe, expect, it, vi } from "vitest";

/* Phone Line (Dec 3, 2026, Main's handoff): Admin's publish uses the phone's own approval test (approvedNwdLines), so
   next_working_day publishes once both of its closing lines (Shabbes and Yom Tov) are approved, and not before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveDraft, publishDraft } from "@/lib/config-versions";
const approve = (key: string) => db.insert(schema.voicePrompts).values({ key, approvedAt: new Date("2027-01-01") });
import { getSettings } from "@/lib/settings";

describe("publishing next_working_day follows the phone's approved closing lines", () => {
  it("only the Shabbes line approved: refused, nothing changes", async () => {
    await approve("closing_line_nwd");
    const d = await saveDraft("payLinkReopenRule", "next_working_day", null, "test");
    await expect(publishDraft("payLinkReopenRule", d.id, null)).rejects.toThrow(/cannot be turned on yet/);
    expect((await getSettings()).payLinkReopenRule).toBe("q21");
  });
  it("both lines approved: it publishes", async () => {
    await approve("yt_closing_line_nwd");
    const d = await saveDraft("payLinkReopenRule", "next_working_day", null, "test");
    await publishDraft("payLinkReopenRule", d.id, null);
    expect((await getSettings()).payLinkReopenRule).toBe("next_working_day");
  });
});
