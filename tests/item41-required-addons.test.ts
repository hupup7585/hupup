import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { missingRequiredAddOns, parseItemTypes } from "@/lib/item-types";

/* Item 41 (Dec 2, 2026): add-ons marked Required on a type remind staff on New Booking when they are missing. */
describe("Item 41: required add-ons", () => {
  const balloons = { id: 1, name: "Jumping Balloons" };
  const ocean = { id: 2, name: "Ocean Balls" };
  it("nothing is required as today", () => {
    expect(missingRequiredAddOns([balloons], parseItemTypes(""))).toEqual([]);
  });
  it("names a required add-on type that is not chosen, and is quiet once it is", () => {
    const types = parseItemTypes(JSON.stringify({ defs: [{ id: "jumping_balloon", name: "Jumping balloons", worksLike: "jumping_balloon", spokenOne: "", spokenMany: "", clip: "jumping_balloon", addOns: ["ocean_balls"], required: ["ocean_balls"], offers: true, on: true }] }));
    expect(missingRequiredAddOns([balloons], types)).toEqual(["Ocean balls"]);
    expect(missingRequiredAddOns([balloons, ocean], types)).toEqual([]);
    expect(missingRequiredAddOns([], types)).toEqual([]);
  });
  it("audit Dec 3: a required type that is turned off or removed is never asked for", () => {
    const def = { id: "jumping_balloon", name: "Jumping balloons", worksLike: "jumping_balloon", spokenOne: "", spokenMany: "", clip: "jumping_balloon", offers: true, on: true };
    const off = parseItemTypes(JSON.stringify({ defs: [{ ...def, addOns: ["ocean_balls"], required: ["ocean_balls"] }, { id: "ocean_balls", name: "Ocean balls", worksLike: "ocean_balls", spokenOne: "", spokenMany: "", clip: "", offers: true, on: false }] }));
    expect(missingRequiredAddOns([balloons], off)).toEqual([]);
    const gone = parseItemTypes(JSON.stringify({ defs: [{ ...def, addOns: ["no_such_type"], required: ["no_such_type"] }] }));
    expect(missingRequiredAddOns([balloons], gone)).toEqual([]);
  });
  it("New Booking shows it as a staff note", () => {
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("data-pos-required-addons");
    expect(form).toContain("missingRequiredAddOns(chosenCats, types)");
  });
});
