import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham, Dec 2, 2026 ("It should work even they have questions"): the deposit words and how customers see the
   order number wait as a draft for his OK. Empty to start (R5), Owner only, logged, approved by hand, undone. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { draftWordsState } from "@/lib/draft-words";
import { approveDraftWordsAction, saveDraftWordsAction, undoDraftWordsAction } from "@/app/admin/(app)/owner-settings/draft-words-actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("draft words waiting for Abraham's OK", () => {
  it("start empty, so nothing changes for customers", async () => {
    expect(draftWordsState("deposit", await st())).toEqual({ draft: "", approved: "", waiting: false });
    expect(draftWordsState("orderPrefix", await st())).toEqual({ draft: "", approved: "", waiting: false });
  });

  it("a draft waits, approval copies it, and undo puts it back", async () => {
    expect((await approveDraftWordsAction("deposit")).ok).toBe(false); // nothing to approve
    expect((await saveDraftWordsAction("nope", "x")).ok).toBe(false);
    expect((await saveDraftWordsAction("deposit", "  Test draft {deposit}  ")).ok).toBe(true);
    expect(draftWordsState("deposit", await st())).toEqual({ draft: "Test draft {deposit}", approved: "", waiting: true });
    expect((await saveDraftWordsAction("deposit", "Test draft {deposit}")).message).toBe("No changes.");
    expect((await approveDraftWordsAction("deposit")).ok).toBe(true);
    expect(draftWordsState("deposit", await st())).toEqual({ draft: "Test draft {deposit}", approved: "Test draft {deposit}", waiting: false });
    expect((await undoDraftWordsAction("deposit")).ok).toBe(true);
    expect(draftWordsState("deposit", await st()).approved).toBe("");
  });

  it("both pages show the box", () => {
    expect(readFileSync("src/app/admin/(app)/owner-settings/deposit/page.tsx", "utf8")).toContain('<DraftWordsForm id="deposit"');
    expect(readFileSync("src/app/admin/(app)/owner-settings/order-number/page.tsx", "utf8")).toContain('<DraftWordsForm id="orderPrefix"');
  });
});
