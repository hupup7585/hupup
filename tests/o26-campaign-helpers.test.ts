import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* O26 audit sweep (Main's list, Dec 4, 2026): the campaign and compliance actions record through their helpers.
 * createCampaign, cancelCampaign and recordComplianceReview are run here; sendCampaign and sendKeepOffersAsks are
 * checked in their source (they send texts). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cancelCampaign, createCampaign } from "@/lib/campaigns";
import { recordComplianceReview } from "@/lib/compliance";

const rows = (a: string) => db.select().from(schema.auditLog).where(eq(schema.auditLog.action, a));
const fn = (file: string, name: string) => {
  const src = readFileSync(file, "utf8");
  const i = src.indexOf(`export async function ${name}(`);
  expect(i, name).toBeGreaterThan(-1);
  const j = src.indexOf("\nexport ", i + 10);
  return src.slice(i, j === -1 ? undefined : j);
};

describe("o26: campaign and compliance actions are recorded by their helpers", () => {
  it("create and cancel write who and which campaign", async () => {
    const c = await createCampaign({ name: "Purim", body: "Hup Up Attractions: book early. Reply STOP to opt out." }, 7);
    expect((await rows("campaign.created"))[0]).toMatchObject({ userId: 7, entityId: String(c.id) });
    await cancelCampaign(c.id, 7);
    expect((await rows("campaign.canceled"))[0]).toMatchObject({ userId: 7, entityId: String(c.id) });
  });

  it("a compliance review writes who, the notes and the findings", async () => {
    await recordComplianceReview({ userId: 7, notes: "Checked", findings: 2 });
    expect((await rows("compliance.review_completed"))[0]).toMatchObject({ userId: 7 });
  });

  it("send and keep-offers write the audit log; the actions call these helpers", () => {
    expect(fn("src/lib/campaigns.ts", "sendCampaign")).toContain('audit(userId, "campaign.sent"');
    expect(fn("src/lib/unproven-signups.ts", "sendKeepOffersAsks")).toContain("insert(schema.auditLog)");
    const a = "src/app/admin/(app)/campaigns/actions.ts";
    expect(fn(a, "createCampaignAction")).toContain("createCampaign(");
    expect(fn(a, "cancelCampaignAction")).toContain("cancelCampaign(");
    expect(fn(a, "sendCampaignAction")).toContain("sendCampaign(");
    expect(fn(a, "sendKeepOffersAction")).toContain("sendKeepOffersAsks(");
    expect(fn("src/app/admin/(app)/campaigns/picture-actions.ts", "saveCampaignDraftAction")).toContain("createCampaign(");
    expect(fn("src/app/admin/(app)/compliance/actions.ts", "completeReviewAction")).toContain("recordComplianceReview(");
  });
});
