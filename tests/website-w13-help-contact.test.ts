import { describe, expect, it, vi } from "vitest";

/* Deep check W-13 (Dec 2, 2026): the HELP reply's phone and email can follow Website > Business details (Off = today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { HELP_EMAIL, HELP_REPLY, helpContact, helpReply } from "@/lib/sms-inbound";

describe("W-13: HELP reply contact", () => {
  it("Off (default): today's fixed reply", async () => {
    expect(await helpContact({})).toBeNull();
    expect(helpReply(null, null)).toBe(HELP_REPLY);
  });
  it("On: the same sentence with the website's phone and email", async () => {
    const c = await helpContact({ helpReplyUsesSiteContact: true });
    expect(c?.phoneDisplay).toBeTruthy();
    const r = helpReply(null, { phoneDisplay: "(845) 555-0101", email: "hello@example.com" });
    expect(r).toBe(HELP_REPLY.replace("(845) 777-7585", "(845) 555-0101").replace(HELP_EMAIL, "hello@example.com"));
    expect(r).toContain("Reply STOP to opt out.");
  });
  it("the error page: not found uses Admin's contact; a crash keeps the fixed number (database may be down)", () => {
    const src = readFileSync("src/components/site/ErrorScreen.tsx", "utf8");
    expect(src).toContain("contact?.phoneDisplay ?? config.hotlineDisplay");
    expect(readFileSync("src/lib/sms-inbound.ts", "utf8")).toContain("helpReply(settings.helpReplyText, helpTo)");
  });
});
