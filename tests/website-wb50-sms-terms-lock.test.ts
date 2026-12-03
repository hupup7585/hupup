import { describe, expect, it, vi } from "vitest";

/* WB-50 (deep check website, Dec 2, 2026): the texting terms page lock: editable (today), locked, or Owner confirm. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { publishDraft, saveDraft, undoLast } from "@/lib/config-versions";
import { SMS_TERMS_CONFIRM } from "@/lib/sms-terms-lock";

const K = "legalSmsTermsText";
const TEXT = (n: string) => `## Texts\nVersion ${n}. Message frequency varies. Message and data rates may apply. Reply STOP to stop, HELP for help.`;
const draftId = async () => (await db.select().from(schema.configVersions).where(and(eq(schema.configVersions.key, K), eq(schema.configVersions.status, "draft"))).orderBy(desc(schema.configVersions.id)))[0]?.id;
const live = async () => ((await getSettings()) as Record<string, unknown>)[K];

describe("WB-50: texting terms page lock", () => {
  it("(a) editable (default): saved and published with versions", async () => {
    await saveDraft(K, TEXT("one"), null, "test change");
    await publishDraft(K, (await draftId())!, null, { approveWords: true });
    expect(await live()).toBe(TEXT("one"));
  });
  it("(b) locked: no draft, no Undo; the live text stays", async () => {
    await saveSetting("smsTermsLock" as never, "locked" as never);
    await expect(saveDraft(K, TEXT("two"), null, "test change")).rejects.toThrow(/locked.*re-submission/);
    await expect(undoLast(K, null)).rejects.toThrow(/locked/);
    expect(await live()).toBe(TEXT("one"));
  });
  it("(c) confirm: publish only with the typed words; Undo off", async () => {
    await saveSetting("smsTermsLock" as never, "confirm" as never);
    await saveDraft(K, TEXT("two"), null, "test change");
    const id = (await draftId())!;
    await expect(publishDraft(K, id, null, { approveWords: true, confirmPhrase: "yes" })).rejects.toThrow(/Type "Change the texting terms"/);
    expect(await live()).toBe(TEXT("one"));
    await publishDraft(K, id, null, { approveWords: true, confirmPhrase: SMS_TERMS_CONFIRM.toLowerCase() });
    expect(await live()).toBe(TEXT("two"));
    await expect(undoLast(K, null)).rejects.toThrow(/Undo is off/);
  });
  it("the version history keeps every published text", async () => {
    const rows = await db.select().from(schema.configVersions).where(eq(schema.configVersions.key, K));
    expect(rows.filter((r) => r.status !== "draft").length).toBeGreaterThanOrEqual(2);
    await saveSetting("smsTermsLock" as never, "editable" as never);
  });
});
