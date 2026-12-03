import { describe, expect, it, vi } from "vitest";

/* Deep check A-29 (Abraham, Dec 2, 2026, 8:40 PM ET): the sign-in numbers live in Admin. The last one still fixed in
   code, the shortest password, is now on Staff > Sign-In Rules: 10 to start (today), 10 to 64, never fewer. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { saveSetting } from "@/lib/settings";
import { passwordMinimum, signInNumbers } from "@/lib/sign-in-rules";
import { hashPassword } from "@/lib/auth";
import { saveSignInRulesAction } from "@/app/admin/(app)/staff/sign-in-actions";

const form = { lockMinutes: "15", codeMinutes: "10", codeTries: "5", sessionHours: "12", codeSends: "5", passTries: "5", codeTriesDay: "20", ways: { secretary: ["password", "email", "text"], delivery: ["text"] } } as never;

describe("A-29: the shortest password is set in Admin", () => {
  it("10 to start, as today; never below 10 even if a lower number were stored", async () => {
    expect(await passwordMinimum()).toBe(10);
    expect(signInNumbers({ signInMinChars: "4" }).passwordMin).toBe(10);
    await expect(hashPassword("123456789")).rejects.toThrow("Passwords need at least 10 characters.");
    await expect(hashPassword("1234567890")).resolves.toBeTruthy();
  });
  it("the Owner raises it on Sign-In Rules; new passwords then need that many", async () => {
    expect(await saveSignInRulesAction({ ...(form as object), passwordMin: "9" } as never)).toEqual({ ok: false, message: "Shortest password: a whole number from 10 to 64." });
    expect((await saveSignInRulesAction({ ...(form as object), passwordMin: "14" } as never)).ok).toBe(true);
    expect(await passwordMinimum()).toBe(14);
    await expect(hashPassword("1234567890")).rejects.toThrow("Passwords need at least 14 characters.");
    await saveSetting("signInMinChars", "10" as never);
  });
});

describe("A-29: the API Keys page numbers are set in Admin", () => {
  it("today's 10 / 5 / 30 to start; a saved number within its limits is used, one outside them is not", async () => {
    const { keysNumbers } = await import("@/lib/api-keys");
    expect(await keysNumbers()).toEqual({ unlock: 10, tries: 5, lockout: 30 });
    await saveSetting("keysUnlockMinutes" as never, "20" as never);
    await saveSetting("keysTries" as never, "3" as never);
    await saveSetting("keysLockMinutes" as never, "5" as never); // below 15: today's 30
    expect(await keysNumbers()).toEqual({ unlock: 20, tries: 3, lockout: 30 });
    for (const k of ["keysUnlockMinutes", "keysTries", "keysLockMinutes"]) await saveSetting(k as never, "" as never);
  });
});
