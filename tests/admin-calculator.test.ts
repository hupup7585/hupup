import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { keyFor, run, screen, type Key } from "@/lib/calculator";

/* Plain calculator in Admin (Abraham, Dec 1, 2026, 4:07 PM ET: "Make sure by admin, I should have also a plain
   calculator."). */
const keys = (s: string): Key[] => s.split(" ").map((k) => k);
const show = (s: string) => screen(run(keys(s)));

describe("the calculator's math", () => {
  it("12 + 7 = 19", () => expect(show("1 2 + 7 =")).toBe("19"));
  it("90 + 35 + 35 = 160 (and the running calculation shows it)", () => {
    expect(show("9 0 + 3 5 + 3 5 =")).toBe("160");
    expect(run(keys("9 0 + 3 5 + 3 5 =")).tape).toBe("90 + 35 + 35 =");
    expect(show("9 0 + 3 5 +")).toBe("125"); // the total so far after each +
  });
  it("105 × 3 = 315", () => expect(show("1 0 5 x 3 =")).toBe("315"));
  it("10 ÷ 4 = 2.5", () => expect(show("1 0 ÷ 4 =")).toBe("2.5"));
  it("200 × 15% = 30; 200 + 10% = 220", () => {
    expect(show("2 0 0 x 1 5 % =")).toBe("30");
    expect(show("2 0 0 + 1 0 % =")).toBe("220");
  });
  it("divide by 0 shows Error without crashing, and C or a new number starts again", () => {
    expect(show("5 ÷ 0 =")).toBe("Error");
    expect(show("5 ÷ 0 = C")).toBe("0");
    expect(show("5 ÷ 0 = 7 + 1 =")).toBe("8");
    expect(show("5 ÷ 0 = +")).toBe("Error");
  });
  it("no rounding errors: 0.1 + 0.2 = 0.3; 1.1 × 3 = 3.3", () => {
    expect(show(". 1 + . 2 =")).toBe("0.3");
    expect(show("1 . 1 x 3 =")).toBe("3.3");
  });
  it("money-friendly: commas for thousands, at most 2 decimals", () => {
    expect(show("1 2 3 4 5 6 7 x 1 =")).toBe("1,234,567");
    expect(show("1 0 ÷ 3 =")).toBe("3.33");
    expect(show("2 ÷ 3 =")).toBe("0.67");
    expect(show("1 2 3 4 . 5")).toBe("1,234.5"); // while typing: as typed
  });
  it("backspace, +/− and C", () => {
    expect(show("1 2 3 back")).toBe("12");
    expect(show("5 neg")).toBe("-5");
    expect(show("5 neg - 3 =")).toBe("-8");
    expect(show("9 9 + 1 C")).toBe("0");
  });
  it("a new number after = starts a new calculation; an operator after = goes on from the result", () => {
    expect(show("2 + 2 = 5")).toBe("5");
    expect(show("2 + 2 = x 3 =")).toBe("12");
  });
});

describe("the keyboard", () => {
  it("digits, + - * /, Enter = equals, Backspace, Esc = clear", () => {
    const typed = (ks: string[]) => screen(run(ks.map((k) => keyFor(k)!)));
    expect(typed(["1", "0", "5", "*", "3", "Enter"])).toBe("315");
    expect(typed(["1", "0", "/", "4", "="])).toBe("2.5");
    expect(typed(["1", "2", "-", "2", "Enter"])).toBe("10");
    expect(typed(["1", "2", "3", "Backspace"])).toBe("12");
    expect(typed(["1", "2", "Escape"])).toBe("0");
    expect(keyFor("a")).toBeNull();
  });
  it("the panel listens to the keyboard and leaves typing in the page's own boxes alone", () => {
    const src = readFileSync("src/components/Calculator.tsx", "utf8");
    expect(src).toContain('window.addEventListener("keydown"');
    expect(src).toContain("INPUT|TEXTAREA|SELECT");
  });
});

describe("it opens on every Admin page, staff only, and saves nothing", () => {
  it("the side menu (every Admin page and Tasks) and the phone top bar have the Calculator button; the Delivery screen too", () => {
    const side = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(side).toContain("<CalculatorButton bar quote={role !== \"delivery\"} />");
    expect(side).toContain("<CalculatorButton quote={role !== \"delivery\"} />");
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain("<Sidebar");
    expect(readFileSync("src/app/admin/tasks/layout.tsx", "utf8")).toContain("<Sidebar");
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("<CalculatorButton bar />");
  });
  it("it is a panel over the page (the page stays open), and it never calls the server", () => {
    const src = readFileSync("src/components/Calculator.tsx", "utf8");
    expect(src).toContain("fixed bottom-4 right-4");
    // the big number is navy on the white screen (it was white on white in the first local check)
    expect(src).toMatch(/bg-white[^"]*text-navy/);
    expect(src).not.toMatch(/fetch\(|Action\(|use server/);
    expect(readFileSync("src/lib/calculator.ts", "utf8")).not.toMatch(/import /);
  });
  it("no customer page uses it", async () => {
    const { execSync } = await import("node:child_process");
    const users = execSync("grep -rl 'components/Calculator' src || true").toString().trim().split("\n").sort();
    expect(users).toEqual(["src/app/admin/deliveries/page.tsx", "src/components/Sidebar.tsx"]);
  });
});
