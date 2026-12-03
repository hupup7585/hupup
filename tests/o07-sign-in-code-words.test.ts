import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* O-07 (deep check, Dec 2, 2026): the staff sign-in code words in All Settings > Sign-in; blank = today's words, and a
   wording without {code} (or {minutes}) is refused. */
import { CODE_WORDS_TODAY, checkCodeWords, codeWords } from "@/lib/sign-in-code-words";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

describe("sign-in code words", () => {
  it("blank (default) = today's exact words", () => {
    expect(SETTING_DEFAULTS.signInCodeTextWords).toBe("");
    expect(codeWords("signInCodeTextWords", "", "123456", 10)).toBe("Hup Up Attractions staff sign-in code: 123456. It expires in 10 minutes. If you didn't request it, ignore this message.");
    expect(codeWords("signInCodeEmailSubject", "", "123456", 10)).toBe("Hup Up Attractions sign-in code: 123456");
    expect(codeWords("signInCodeEmailWords", "", "123456", 10)).toBe("Hup Up Attractions staff sign-in code: 123456\n\nIt expires in 10 minutes. If you didn't request it, ignore this email.");
  });
  it("the Owner's words are used, with the code and minutes filled in", () => {
    expect(codeWords("signInCodeTextWords", "Your Hup Up code is {code} ({minutes} min).", "654321", 5)).toBe("Your Hup Up code is 654321 (5 min).");
  });
  it("words without {code} or {minutes}, or with another {field}, are refused (and never sent)", () => {
    expect(checkCodeWords("signInCodeTextWords", "Your code expires in {minutes} minutes")).toMatch(/\{code\}/);
    expect(checkCodeWords("signInCodeEmailWords", "Code {code}")).toMatch(/\{minutes\}/);
    expect(checkCodeWords("signInCodeEmailSubject", "Code {code}")).toBe(null);
    expect(checkCodeWords("signInCodeTextWords", "{code} {minutes} {name}")).toMatch(/\{name\}/);
    expect(validateConfig(configDef("signInCodeTextWords")!, "no code here").ok).toBe(false);
    expect(validateConfig(configDef("signInCodeTextWords")!, "").ok).toBe(true);
    expect(codeWords("signInCodeTextWords", "no code here", "111111", 10)).toBe(CODE_WORDS_TODAY.signInCodeTextWords.replace("{code}", "111111").replace("{minutes}", "10"));
  });
  it("both the text and the email use these words", () => {
    const src = readFileSync("src/lib/auth.ts", "utf8");
    for (const k of ["signInCodeTextWords", "signInCodeEmailSubject", "signInCodeEmailWords"]) expect(src).toContain(`"${k}"`);
  });
});
