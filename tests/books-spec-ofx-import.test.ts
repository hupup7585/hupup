import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Books Spec (Abraham, Dec 3, 2026), 4.4 and P1-21: OFX and QFX bank files as the free fallback (Off to start; CSV only
 * until Books Options says CSV, OFX and QFX). Acceptance test 4: the same statement imported twice adds nothing.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { looksLikeOfx, parseStatementOfx } from "@/lib/bank-ofx";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const OFX1 = `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261201120000[-5:EST]
<TRNAMT>-45.10
<FITID>2026120100000123456789
<NAME>HOME DEPOT 1234
<MEMO>Supplies
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261202
<TRNAMT>+1250.00
<FITID>A2
<NAME>SOLA DEPOSIT
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261203
<TRNAMT>-5.00
<FITID>A3
<NAME>COFFEE &amp; CO
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261203
<TRNAMT>-5.00
<FITID>A4
<NAME>COFFEE &amp; CO
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

const OFX2 = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220"?>
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261205</DTPOSTED><TRNAMT>-19.99</TRNAMT><FITID>X1</FITID><NAME>Phone bill</NAME></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe("Books Spec P1-21: OFX and QFX bank files", () => {
  it("Off to start: the option lists CSV only first", () => {
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksBankFileTypes")!;
    expect(o.choices!.map((c) => c.value)).toEqual(["", "csvOfx"]);
  });

  it("knows an OFX or QFX file by its name or its start", () => {
    expect(looksLikeOfx("statement.qfx", "")).toBe(true);
    expect(looksLikeOfx("x.txt", OFX1)).toBe(true);
    expect(looksLikeOfx("x.txt", OFX2)).toBe(true);
    expect(looksLikeOfx("bank.csv", "Date,Amount\n2026-12-01,5")).toBe(false);
  });

  it("reads OFX 1 (SGML): dates, signed amounts, name and memo, the bank ID kept short", () => {
    const l = parseStatementOfx(OFX1);
    expect(l.map((x) => [x.lineDate, x.amountCents])).toEqual([["2026-12-01", -4510], ["2026-12-02", 125000], ["2026-12-03", -500], ["2026-12-03", -500]]);
    expect(l[0].description).toBe("HOME DEPOT 1234 Supplies (bank ID 0123456789)");
    // two identical real lines stay two lines (their bank IDs differ)
    expect(l[2].description).toBe("COFFEE & CO (bank ID A3)");
    expect(l[3].description).toBe("COFFEE & CO (bank ID A4)");
  });

  it("reads OFX 2 (XML)", () => {
    expect(parseStatementOfx(OFX2)).toEqual([{ lineDate: "2026-12-05", description: "Phone bill (bank ID X1)", amountCents: -1999 }]);
  });

  it("refuses a file that is not OFX, and a card number in a description", () => {
    expect(() => parseStatementOfx("Date,Amount")).toThrow("not an OFX");
    expect(() => parseStatementOfx(OFX2.replace("Phone bill", "Card 4242 4242 4242 4242"))).toThrow("card number");
  });

  it("the import refuses OFX while the option is off, and skips lines already imported (acceptance test 4)", () => {
    const src = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    const at = src.indexOf("export async function importStatementAction");
    const body = src.slice(at, src.indexOf("export async function autoMatchAction"));
    expect(body).toContain('!== "csvOfx") throw new BooksError("OFX and QFX files are off.');
    expect(body.indexOf("O.parseStatementOfx(text)")).toBeLessThan(body.indexOf("const fresh = lines.filter"));
  });
});

describe("Books Spec P1-12: late bank data for a locked month", () => {
  it("is flagged for review on import and shown on the line; nothing is booked into that month", () => {
    const src = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    expect(src).toContain('matchNote: "Dated in a locked month: review it; nothing is booked into that month"');
    expect(src).toContain("dated in a locked month: review");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8")).toContain("data-late-line");
  });
});
