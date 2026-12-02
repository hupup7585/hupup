import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/*
 * Website deep audit (Dec 1, 2026) of the text sign-up phone check:
 *  - Abraham's approved line after the right code is an Admin website word (like the other sign-up lines), starting
 *    as his exact words; both pages use the published value.
 *  - The code step refuses while sign-ups say "Not active yet", as step 1 does (a direct post records nothing).
 *  - The code box keeps the typed code after a wrong-code message, as the sign-up forms keep their fields (E6/E7).
 */
const h = vi.hoisted(() => ({ ip: "198.51.100.88" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": h.ip, "user-agent": "UA" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SITE_WORD_DEFAULTS, siteWordsFrom, checkSiteWords } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import { verifySignUpCode } from "@/app/text-alerts/actions";

describe("Abraham's line after the right code is editable in Admin", () => {
  it("starts as his exact words and is a customer word (Owner approval to publish)", () => {
    expect(SITE_WORD_DEFAULTS.siteSignupJoinedLine).toBe("Your phone number has successfully joined our promos.");
    expect(siteWordsFrom({}).promoJoinedLine).toBe("Your phone number has successfully joined our promos.");
    expect(specFor("siteSignupJoinedLine")).toMatchObject({ mode: "edit", wording: true });
    const e = configExplanation("siteSignupJoinedLine")!;
    expect(e.where).toContain("/text-alerts");
    expect(checkSiteWords("siteSignupJoinedLine", "")).toMatch(/cannot be empty/);
  });
  it("a published change is used; both pages pass it to their forms", () => {
    expect(siteWordsFrom({ siteSignupJoinedLine: "You are on our promos list." }).promoJoinedLine).toBe("You are on our promos list.");
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("joinedLine={c.words.promoJoinedLine}");
    expect(readFileSync("src/app/text-alerts/page.tsx", "utf8")).toContain("joinedLine={c.words.promoJoinedLine}");
  });
});

describe("the code step", () => {
  it("refuses while sign-ups say 'Not active yet' (nothing saved)", async () => {
    const env = { ...process.env };
    process.env.VERCEL_ENV = "production";
    delete process.env.TWILIO_MESSAGING_SERVICE_SID;
    try {
      const f = new FormData();
      f.set("phone", "(845) 555-2901");
      f.set("code", "123456");
      expect((await verifySignUpCode({}, f)).error).toBe("Not active yet: waiting for Twilio A2P approval");
      expect(await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455552901"))).toEqual([]);
    } finally {
      process.env = env;
    }
  });
  it("keeps the typed code after a wrong-code message (sent through onSubmit, as the sign-up forms)", () => {
    expect(readFileSync("src/components/site/SignUpCodeStep.tsx", "utf8")).toContain("<form action={action} onSubmit={keepFormSubmit(action)}");
  });
});
