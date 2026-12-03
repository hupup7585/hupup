import { describe, expect, it, vi } from "vitest";

/* WB-46 (Dec 2, 2026): the sign-up and catalog forms' line when something fails; default = as today (error passed on). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { readFileSync } from "node:fs";
import { formDownLine, withDownLine } from "@/lib/form-down-line";
import { saveSetting } from "@/lib/settings";

const boom = async (): Promise<{ error?: string }> => {
  throw new Error("database down");
};

describe("WB-46: form failure line", () => {
  it("today (default): the error goes on to the error page, as today", async () => {
    expect(await formDownLine()).toBeNull();
    await expect(withDownLine(boom, (l) => ({ error: l }))).rejects.toThrow("database down");
  });
  it("draft and errorpage: the visitor stays on the form with the line", async () => {
    await saveSetting("siteFormDownLine" as never, "draft" as never);
    expect((await withDownLine(boom, (l) => ({ error: l }))).error).toMatch(/^Sorry, we could not finish that right now\. Please try again in a few minutes or call us at \(845\) \d{3}-\d{4}\.$/);
    await saveSetting("siteFormDownLine" as never, "errorpage" as never);
    expect(await formDownLine()).toMatch(/^Please try again in a few minutes\. For reservations or any questions, please call us at \(845\)/);
    await saveSetting("siteFormDownLine" as never, "today" as never);
  });
  it("Next's own redirects still pass; all four form steps use it", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/x;307;" });
    await expect(withDownLine(async () => { throw redirect; }, (l) => ({ error: l }))).rejects.toBe(redirect);
    const a = readFileSync("src/app/text-alerts/actions.ts", "utf8");
    const c = readFileSync("src/app/catalog-actions.ts", "utf8");
    for (const n of ["signUpForTexts", "verifySignUpCode"]) expect(a).toContain(`withDownLine(() => ${n}Inner(_prev, form)`);
    for (const n of ["requestCatalogAction", "textCatalogAction"]) expect(c).toContain(`withDownLine(() => ${n}Inner(_prev, form)`);
  });
});
