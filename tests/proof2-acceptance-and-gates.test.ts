import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";

/*
 * Main proof CR-B154 (Complete Rental p17-18 §21, acceptance tests 1-24) and CR-B155 (p18 §22, release gates): every
 * row of docs/proof/cr-acceptance-and-gates.md names test files that exist and contain the named phrase, and every
 * switch it names is a real Admin setting (or the preview guard's environment variable, read in the code).
 */
const DOC = readFileSync("docs/proof/cr-acceptance-and-gates.md", "utf8");
const rows = (heading: string) => {
  const part = DOC.split(heading)[1].split("\n## ")[0];
  return part
    .split("\n")
    .filter((l) => /^\| \d/.test(l))
    .map((l) => l.split("|").map((c) => c.trim()));
};
const proofs = (cell: string) =>
  cell.split(";").map((p) => {
    const i = p.indexOf(":");
    return { file: p.slice(0, i).trim(), phrase: p.slice(i + 1).trim() };
  });

describe("CR-B154: acceptance tests 1-24, each proved by a test", () => {
  const acc = rows("## Acceptance Tests 1-24");
  it("all 24 are listed, in order, each with a status", () => {
    expect(acc.map((r) => Number(r[1]))).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    for (const r of acc) expect(["BUILT", "BUILT-OFF-SWITCH", "CONFLICT-SWITCH"]).toContain(r[3]);
  });
  it.each(acc.map((r) => [r[1], r]))("test %s: its test files exist and check it", (_n, r) => {
    for (const { file, phrase } of proofs(r[4])) {
      const p = `tests/${file}`;
      expect(existsSync(p), p).toBe(true);
      expect(readFileSync(p, "utf8"), `${p} has "${phrase}"`).toContain(phrase);
    }
  });
  it("every switch named is a real Admin setting, Off or today's value by default; the preview guard is read from the environment", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const r of acc) {
      for (const s of r[5].split(",").map((x) => x.trim()).filter((x) => x && x !== "none")) {
        if (s.startsWith("env ")) {
          expect(readFileSync("src/lib/preview-write-guard.ts", "utf8")).toContain(s.slice(4));
          continue;
        }
        expect(Object.hasOwn(d, s), s).toBe(true);
        if (r[3] !== "BUILT") expect([false, "instant", "5"], s).toContain(d[s]);
      }
    }
    // conflict rows keep today's behavior: each one's switch starts at today's value
    expect(d.startJoinMode).toBe("instant");
    expect(d.blockPickupDay).toBe(false);
    expect(d.uniformTenMinutePaymentHold).toBe(false);
    expect(d.inspectOnReturnOn).toBe(false);
    expect(d.previewNoMoney).toBe(false);
  });
});

describe("CR-B155: release gates per phase, each checked by a test", () => {
  const gates = rows("## Release Gates by Phase");
  it("phases 0 to 7 are all there", () => {
    expect(gates.map((r) => Number(r[1].split(" ")[0]))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it.each(gates.map((r) => [r[1], r]))("phase %s: its test files exist and check the gate", (_n, r) => {
    for (const { file, phrase } of proofs(r[4])) {
      const p = `tests/${file}`;
      expect(existsSync(p), p).toBe(true);
      expect(readFileSync(p, "utf8"), `${p} has "${phrase}"`).toContain(phrase);
    }
  });
});
