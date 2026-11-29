import { afterEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026:
 * S34 two seasonal sign-ups at the same moment (a JOIN text and Line 8 press 1) send the sign-up confirmation once.
 * S39 the preview site writes nothing to the live database: not even the audit note for a number under STOP. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA", referer: "https://hupupattractions.com/" }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SEASONAL_JOIN_CONFIRM_EVENT, sendSeasonalJoinConfirm } from "@/lib/seasonal-confirm";
import { textCatalogAction } from "@/app/catalog-actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
afterEach(() => {
  delete process.env.VERCEL_ENV;
});

describe("deep check Nov 29 S34: the seasonal sign-up confirmation at the same moment", () => {
  it("two at once: one text; and no claim marker is left behind", async () => {
    const phone = "+18455550801";
    await Promise.all([sendSeasonalJoinConfirm(phone), sendSeasonalJoinConfirm(phone), sendSeasonalJoinConfirm(phone)]);
    const sent = await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.event, SEASONAL_JOIN_CONFIRM_EVENT)));
    expect(sent).toHaveLength(1);
    expect((await db.select().from(schema.appSettings)).filter((s) => s.key.startsWith("lock:"))).toHaveLength(0);
  });
});

describe("deep check Nov 29 S39: the preview site and a number under STOP", () => {
  it("no audit row is written from the preview site; the live site still notes it", async () => {
    const phone = "+18455550802";
    await db.insert(schema.customers).values({ phone, name: "S39", smsOptOut: true });
    const notes = async () => (await db.select().from(schema.auditLog)).filter((r) => r.action === "catalog.website_text_request" && r.entityId === phone).length;
    process.env.VERCEL_ENV = "preview";
    await textCatalogAction(null, form({ phone: "8455550802", consent: "yes" }));
    expect(await notes()).toBe(0);
    process.env.VERCEL_ENV = "production";
    await textCatalogAction(null, form({ phone: "8455550802", consent: "yes" }));
    expect(await notes()).toBe(1);
  });
});
