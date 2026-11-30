import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EMAIL_TAGLINE } from "@/lib/email-brand";
import { SLOGAN } from "@/lib/site-copy";

/* Deep check Nov 30, 11:58 AM ET, B18 / B19 (capitals guide, Abraham, Nov 30, 12:51 AM, final): no ALL-CAPS word on
   voicemail alerts and badges; the email signature's slogan has the approved capitals. */
describe("deep check 11:58 B18 / B19", () => {
  it("the email signature slogan is the approved slogan", () => expect(EMAIL_TAGLINE).toBe(SLOGAN));
  it("voicemail alerts and badges say Urgent / New, never URGENT / NEW", () => {
    expect(readFileSync("src/lib/voicemail.ts", "utf8")).not.toMatch(/"URGENT/);
    expect(readFileSync("src/app/admin/(app)/voicemail/page.tsx", "utf8")).not.toMatch(/>(URGENT|NEW)</);
  });
});
