import { describe, expect, it, vi } from "vitest";

/* O38 (Phase 1): one number's consent records as one file, oldest first; read only. Off = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { consentEvidence } from "@/lib/consent-evidence";

describe("O38 consent evidence", () => {
  it("off by default", () => {
    expect(SETTING_DEFAULTS.consentEvidenceExport).toBe(false);
    expect(configDef("consentEvidenceExport")).toMatchObject({ type: "bool" });
  });
  it("every record for the number, oldest first, with the words and how; other numbers left out", async () => {
    const phone = "+18455550991";
    await db.insert(schema.smsConsents).values({ phone, scope: "transactional", action: "opt_in", source: "phone", method: "keypad", wording: "Press 1 to get texts about your order.", wordingVersion: "2026-11-05", response: "1", callSid: "CA123", createdAt: new Date("2026-11-20T15:00:00Z") });
    await db.insert(schema.smsConsents).values({ phone, scope: "marketing", action: "opt_out", source: "keyword", method: "keyword", keyword: "STOP", createdAt: new Date("2026-11-25T15:00:00Z") });
    await db.insert(schema.smsConsents).values({ phone: "+18455550992", scope: "marketing", action: "opt_in", source: "web", createdAt: new Date("2026-11-21T15:00:00Z") });
    const r = await consentEvidence(phone);
    expect(r.rows).toBe(2);
    expect(r.text).toContain("Press 1 to get texts about your order.");
    expect(r.text).toContain("Keyword: STOP");
    expect(r.text.indexOf("transactional opt in")).toBeLessThan(r.text.indexOf("marketing opt out"));
    expect(r.text).not.toContain("0992");
  });
});
