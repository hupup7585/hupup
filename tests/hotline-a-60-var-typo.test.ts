import { describe, expect, it } from "vitest";
import { promptText, unknownParts } from "@/lib/ivr/prompts";

/* Hotline Deep Check A item 60 (Dec 2026): an Admin wording with a mistyped changing part ("{dtae}" for "{date}") was
   spoken aloud with its braces and the real date was never said. Such a wording is not used: the line's own words play
   until it is corrected in Admin. A correct Admin wording still plays as before. */
describe("item 60: a mistyped {part} in an Admin wording is never spoken", () => {
  it("'You entered {dtae}.' from Admin: the caller hears the line's own words with the date", () => {
    const said = promptText({ book_date_entered: { text: "You entered {dtae}.", audioUrl: null } }, "book_date_entered", { date: "Tuesday, December fifteenth" });
    expect(said).toBe("You entered Tuesday, December fifteenth.");
    expect(said).not.toContain("{");
  });
  it("a correct Admin wording still plays", () => {
    expect(promptText({ book_date_entered: { text: "The date you entered is {date}.", audioUrl: null } }, "book_date_entered", { date: "Tuesday, December fifteenth" })).toBe("The date you entered is Tuesday, December fifteenth.");
  });
  it("a line with no changing parts: any {part} in its Admin wording is a typo", () => {
    expect(unknownParts("not_valid", "Sorry {name}, that is not a valid selection.")).toEqual(["name"]);
    expect(promptText({ not_valid: { text: "Sorry {name}, that is not a valid selection.", audioUrl: null } }, "not_valid")).toBe("Sorry, that is not a valid selection.");
  });
});
