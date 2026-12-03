import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 64 (new plan, Abraham, Dec 2, 2026): sign-in numbers and the ways each role may sign in, from the Staff page.
   With nothing changed everything is as today (R5); the Owner may always use every way (R7). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { parseWays, roleMayUse, signInNumbers } from "@/lib/sign-in-rules";
import { saveSignInRulesAction, undoSignInRulesAction, type SignInForm } from "@/app/admin/(app)/staff/sign-in-actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const today: SignInForm = { lockMinutes: "15", codeMinutes: "10", codeTries: "5", sessionHours: "12", ways: { secretary: ["password", "email", "text"], delivery: ["text"] } };

describe("Item 64: sign-in rules", () => {
  it("with nothing changed works as today", async () => {
    const s = await st();
    expect(signInNumbers(s)).toEqual({ lockMinutes: 15, codeMinutes: 10, codeTries: 5, sessionHours: 12, codeSends: 5, passwordMin: 10 });
    expect(roleMayUse("secretary", "password", s)).toBe(true);
    expect(roleMayUse("secretary", "email", s)).toBe(true);
    expect(roleMayUse("delivery", "text", s)).toBe(true);
    expect(roleMayUse("delivery", "password", s)).toBe(false);
    expect(roleMayUse("delivery", "email", s)).toBe(false);
  });

  it("keeps numbers in safe limits and the Owner always may use every way", () => {
    expect(signInNumbers({ signInLockMinutes: "1", signInCodeMinutes: "999", signInCodeTries: "x", signInSessionHours: "-3", signInCodeSends: "2" })).toEqual({ lockMinutes: 5, codeMinutes: 30, codeTries: 5, sessionHours: 12, codeSends: 3, passwordMin: 10 });
    expect(readFileSync("src/lib/auth.ts", "utf8")).toContain("(await signInNums()).codeSends");
    const s = { signInWays: JSON.stringify({ owner: [], secretary: ["text"], delivery: [] }) };
    expect(parseWays(s.signInWays)).toEqual({ secretary: ["text"] });
    expect(roleMayUse("owner", "password", s)).toBe(true);
    expect(roleMayUse("secretary", "password", s)).toBe(false);
    expect(roleMayUse("delivery", "text", s)).toBe(true); // an empty list keeps today's ways
  });

  it("is saved by the Owner with checks, logged, and undone", async () => {
    expect((await saveSignInRulesAction({ ...today, lockMinutes: "500" })).ok).toBe(false);
    expect((await saveSignInRulesAction({ ...today, codeTries: "1" })).ok).toBe(false);
    expect((await saveSignInRulesAction({ ...today, ways: { secretary: [], delivery: ["text"] } })).ok).toBe(false);
    expect((await saveSignInRulesAction({ ...today, ways: { ...today.ways } })).message).toBe("No changes.");
    expect((await saveSignInRulesAction({ ...today, lockMinutes: "", sessionHours: " " })).message).toBe("No changes."); // blank = today's
    expect((await saveSignInRulesAction({ ...today, codeMinutes: "20", ways: { secretary: ["password", "email", "text"], delivery: ["text", "password"] } })).ok).toBe(true);
    const s = await st();
    expect(signInNumbers(s).codeMinutes).toBe(20);
    expect(roleMayUse("delivery", "password", s)).toBe(true);
    expect((await undoSignInRulesAction()).ok).toBe(true); // one undo puts back the whole save
    const back = await st();
    expect(signInNumbers(back).codeMinutes).toBe(10);
    expect(roleMayUse("delivery", "password", back)).toBe(false);
  });

  it("wrong-password and wrong-code limits are on the same form, checked and undone", async () => {
    const { signInTryLimits } = await import("@/lib/auth");
    expect(await signInTryLimits()).toEqual({ password: 5, code: 20 });
    expect((await saveSignInRulesAction({ ...today, passTries: "2" })).ok).toBe(false);
    expect((await saveSignInRulesAction({ ...today, codeTriesDay: "500" })).ok).toBe(false);
    expect((await saveSignInRulesAction({ ...today, passTries: "7", codeTriesDay: "30" })).ok).toBe(true);
    expect(await signInTryLimits()).toEqual({ password: 7, code: 30 });
    expect((await undoSignInRulesAction()).ok).toBe(true);
    expect(await signInTryLimits()).toEqual({ password: 5, code: 20 });
    expect(readFileSync("src/app/admin/(app)/staff/SignInRulesForm.tsx", "utf8")).toContain("Wrong Passwords Before the Lock");
  });

  it("sign-in reads the rules and the Staff page shows them", () => {
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    expect(auth).toContain("roleMayUse(u.role, \"password\"");
    expect(auth).toContain("codeTries");
    expect(auth).toContain("lockMinutes");
    const page = readFileSync("src/app/admin/(app)/staff/page.tsx", "utf8");
    expect(page).toContain("Sign-in Rules");
    expect(readFileSync("src/app/admin/(app)/staff/SignInRulesForm.tsx", "utf8")).toContain("Undo the Last Change");
  });
});
