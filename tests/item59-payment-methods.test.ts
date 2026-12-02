import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan item 59 (Abraham, Dec 2, 2026, 1:34 AM ET): payment methods as one list (General settings > Payment
 * Methods). Today's methods as they work now; the Owner's own methods are paid by hand and recorded as "other" with
 * their name; placements not yet connected say "Needs Claude to connect". Nothing set = exactly as today.
 */
import { BUILT_IN, connected, methodFromForm, parseMethods, recordAs, recordOptions } from "@/lib/payment-methods";

describe("item 59: payment methods", () => {
  it("nothing set: Record a payment offers today's five, in today's order and words", () => {
    expect(recordOptions(parseMethods(""))).toEqual([
      { value: "cash", label: "Cash" },
      { value: "check", label: "Check" },
      { value: "zelle", label: "Zelle" },
      { value: "sola", label: "Card (Sola)" },
      { value: "other", label: "Other" },
    ]);
    expect(recordAs("sola", parseMethods(""))).toEqual({ method: "sola", name: "Card (Sola)" });
    expect(recordAs("card_link", parseMethods(""))).toBeNull(); // the card link is never recorded by hand
  });

  it("an added method shows in Record a payment and is booked as Other with its name; off or not in Bookkeeping, it is refused", () => {
    const list = [...parseMethods(""), { key: "mvenmo", name: "Venmo", on: true, builtIn: false, shows: ["bookkeeping" as const], instructions: "Send to @hupup" }];
    const saved = parseMethods(JSON.stringify(list));
    expect(recordOptions(saved).map((o) => o.value)).toContain("mvenmo");
    expect(recordAs("mvenmo", saved)).toEqual({ method: "other", name: "Venmo" });
    expect(recordAs("mvenmo", saved.map((m) => (m.key === "mvenmo" ? { ...m, on: false } : m)))).toBeNull();
    expect(recordAs("mvenmo", saved.map((m) => (m.key === "mvenmo" ? { ...m, shows: [] } : m)))).toBeNull();
    expect(recordAs("zelle", saved.map((m) => (m.key === "zelle" ? { ...m, on: false } : m)))).toBeNull();
  });

  it("order and on/off are kept; a built-in method missing from a saved list comes back turned off; odd keys are dropped", () => {
    const saved = parseMethods(JSON.stringify([{ key: "zelle", name: "Zelle", on: true, shows: ["bookkeeping"] }, { key: "cash", name: "Cash", on: false }, { key: "bad key", name: "X" }]));
    expect(saved.slice(0, 2).map((m) => [m.key, m.on])).toEqual([["zelle", true], ["cash", false]]);
    expect(saved).toHaveLength(BUILT_IN.length);
    expect(saved.find((m) => m.key === "check")!.on).toBe(false);
    expect(recordOptions(saved)[0]).toEqual({ value: "zelle", label: "Zelle" });
  });

  it("the phone, New booking and payment link page say Needs Claude to connect; Record a payment is connected", () => {
    const own = { key: "mx", builtIn: false };
    expect(connected(own, "bookkeeping")).toBe(true);
    for (const p of ["phone", "newBooking"] as const) expect(connected(own, p)).toBe(false);
    expect(connected(own, "payLink")).toBe(true); // payments audit: own methods on the link, behind the Owner's switch (off to start)
    const f = methodFromForm((k) => ({ name: "", on: "on" })[k] ?? "", () => [], "mx", false);
    expect(f).toHaveProperty("errors");
  });

  it("Record a payment reads the list (and still checks the Sola reference)", () => {
    const src = readFileSync("src/app/admin/(app)/orders/actions.ts", "utf8");
    expect(src).toContain("recordAs(method, parseMethods(");
    expect(src).toContain('method === "sola" && !/^\\d{1,20}$/.test(ref)');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("recordMethods=");
  });
});
