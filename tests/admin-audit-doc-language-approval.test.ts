import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): Abraham's OK for the Spanish and French quote and invoice headings was a fixed line in
   the code (false). It is now a setting per language, approved or withdrawn by the Owner on Settings, New Plan Words,
   logged; the customer's link shows a language only once it is approved. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const auth = { calls: 0 };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => { auth.calls++; return { userId: null, role: "owner", name: "Owner" }; } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { languageWords } from "@/lib/doc-view";
import { docLanguageApprovalAction } from "@/app/admin/(app)/owner-settings/new-plan-words/actions";

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("Admin deep audit: Spanish and French headings approved in Admin", () => {
  it("starts not approved: the customer's link stays in English", async () => {
    expect(languageWords({ ...(await st()), docLanguage: "spanish" }, true)).toBeUndefined();
  });
  it("the Owner approves Spanish (logged); French stays not approved; then withdraws", async () => {
    await expect(docLanguageApprovalAction(form({ lang: "spanish", approve: "1" }))).rejects.toThrow("Spanish headings approved for customers.");
    expect(auth.calls).toBeGreaterThan(0);
    expect(languageWords({ ...(await st()), docLanguage: "spanish" }, true)?.["invoice.titleInvoice"]).toBe("Factura");
    expect(languageWords({ ...(await st()), docLanguage: "french" }, true)).toBeUndefined();
    await expect(docLanguageApprovalAction(form({ lang: "spanish", approve: "1" }))).rejects.toThrow("Already approved.");
    await expect(docLanguageApprovalAction(form({ lang: "spanish", approve: "0" }))).rejects.toThrow("withdrawn: customers see English");
    expect(languageWords({ ...(await st()), docLanguage: "spanish" }, true)).toBeUndefined();
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "settings.doc_language_approved"));
    expect(log.map((r) => r.after)).toEqual([{ approved: true }, { approved: false }]);
  });
  it("an unknown language changes nothing", async () => {
    await expect(docLanguageApprovalAction(form({ lang: "german", approve: "1" }))).rejects.toThrow("Choose a language.");
  });
  it("the page shows both languages with their words and the Owner check", () => {
    const page = readFileSync("src/app/admin/(app)/owner-settings/new-plan-words/page.tsx", "utf8");
    expect(page).toContain('data-new-plan-words="docLanguage"');
    expect(page).toContain("DOC_LANGUAGE_DRAFT[l]");
    expect(readFileSync("src/lib/doc-view.ts", "utf8")).not.toContain("DOC_LANGUAGE_APPROVED");
  });
});
