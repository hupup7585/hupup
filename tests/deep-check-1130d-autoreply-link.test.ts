import { describe, expect, it } from "vitest";
import { messageFileLink, verifyMessageFileLink } from "@/lib/signed-link";
/* Deep check Nov 30 03:00 Z12: a file link in an auto-reply's text body still opens days later (30 days); the MMS link stays 24 hours. */
describe("Z12: auto-reply file link", () => {
  process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret";
  const parse = (u: string) => { const x = new URL(u); return { exp: Number(x.searchParams.get("exp")), sig: x.searchParams.get("sig") }; };
  it("body link: valid after 2 days and after 29 days, not after 31", () => {
    const now = Date.UTC(2026, 11, 1);
    const { exp, sig } = parse(messageFileLink(7, now, 30 * 86_400));
    expect(verifyMessageFileLink(7, exp, sig, now + 2 * 86_400_000)).toBe(true);
    expect(verifyMessageFileLink(7, exp, sig, now + 29 * 86_400_000)).toBe(true);
    expect(verifyMessageFileLink(7, exp, sig, now + 31 * 86_400_000)).toBe(false);
  });
  it("the MMS link is still 24 hours", () => {
    const now = Date.UTC(2026, 11, 1);
    const { exp, sig } = parse(messageFileLink(7, now));
    expect(verifyMessageFileLink(7, exp, sig, now + 2 * 86_400_000)).toBe(false);
  });
  it("the auto-reply uses the 30-day link for a file MMS cannot carry", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/sms-auto-replies.ts", "utf8")).toContain("messageFileLink(f.id, Date.now(), 30 * 86_400)");
  });
});
