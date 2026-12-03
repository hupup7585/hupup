import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Abraham's Part 0 (Dec 2, 2026, 11:55 PM ET): no customer logins and no customer access to internal records, in any
   form, not even behind a switch, without his specific approval. The old customer account page (A-21: My Bookings, sign
   in by a texted code) was removed on Dec 3, 2026; it stays in git history in case he approves it. */
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));

describe("no customer sign-in anywhere (Part 0)", () => {
  it("no customer account, My Bookings or customer sign-in page or route exists", () => {
    const pages = files("src/app").filter((f) => !f.startsWith(join("src", "app", "admin")) && !f.startsWith(join("src", "app", "api", "admin")));
    const bad = pages.filter((f) => /(^|[\\/])(account|my-bookings|bookings|login|sign-?in|portal|customer)([\\/]|$)/i.test(f.replace(/^src[\\/]app[\\/]/, "")));
    expect(bad).toEqual([]);
  });
  it("no customer account settings and no customer sign-in code", () => {
    expect(Object.keys(SETTING_DEFAULTS).filter((k) => /^customerAccount|customerLogin|customerSignIn/i.test(k))).toEqual([]);
    for (const f of files("src").filter((p) => /\.tsx?$/.test(p))) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/customer-account|customerAccount|"account\.signed_in"|hup_customer/);
    }
  });
});
