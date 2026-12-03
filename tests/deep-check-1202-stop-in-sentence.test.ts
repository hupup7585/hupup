import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 29: STOP inside a sentence. Admin "stopInSentence": "promo" (today: promotional texts
   only) or "all" (a full STOP, like a reply of STOP). A legal question for Abraham; default is today's. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { readFileSync } from "node:fs";
import { detectKeywordDetail } from "@/lib/sms-inbound";
import { SETTING_DEFAULTS } from "@/lib/settings";

describe("deep check Dec 2 item 29: STOP inside a sentence", () => {
  it("default is today's: promotional texts only", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).stopInSentence).toBe("promo");
    expect(detectKeywordDetail("please stop sending these").keyword).toBe("nopromo");
  });
  it("all: a full STOP", () => {
    expect(detectKeywordDetail("please stop sending these", undefined, undefined, "all")).toEqual({ keyword: "stop", exact: false });
  });
  it("unchanged either way: the word STOP alone, a clear request, and texts without STOP", () => {
    for (const m of ["promo", "all"] as const) {
      expect(detectKeywordDetail("STOP", undefined, undefined, m)).toEqual({ keyword: "stop", exact: true });
      expect(detectKeywordDetail("stop texting me", undefined, undefined, m).keyword).toBe("stop");
      expect(detectKeywordDetail("what time is delivery", undefined, undefined, m).keyword).toBe(null);
    }
  });
  it("the incoming text reads the Admin choice", () => {
    expect(readFileSync("src/lib/sms-inbound.ts", "utf8")).toContain('(await getSettings()).stopInSentence === "all" ? "all" : "promo")');
  });
});
