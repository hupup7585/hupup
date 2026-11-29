import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/directory-sheet";

/* Deep check Nov 29, 2026 05:58 U15: the Directory list download uses the shared formula guard: a cell starting with a
   tab or carriage return before = gets the apostrophe; a plain negative number stays a number. */
describe("U15: Directory CSV cells", () => {
  it("tab-formula protected, -5 a number, plain words unquoted", () => {
    const csv = toCsv({ header: ["a", "b", "c"], rows: [["\t=1+1", "-5", "Monroe"]] });
    const line = csv.split("\r\n")[1];
    expect(line).toBe(`"'\t=1+1",-5,Monroe`);
  });
});
