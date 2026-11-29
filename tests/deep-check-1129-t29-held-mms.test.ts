import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T29: a picture text held for Shabbes / quiet hours (a voicemail MMS alert, a
   campaign photo) whose picture fails when it goes out is sent again as plain text, like a live one (extra check J4);
   before, it was only marked failed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { setTwilioForTests } from "@/lib/twilio-client";
import { processHeldPromotions } from "@/lib/sms";

describe("deep check Nov 29 T29", () => {
  it("a held picture alert whose picture fails goes out as plain text", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    process.env.ADMIN_PHONE = "+18457777585";
    const sent: Record<string, unknown>[] = [];
    setTwilioForTests({
      messages: {
        create: async (p: Record<string, unknown>) => {
          if (Array.isArray(p.mediaUrl) && p.mediaUrl.length) throw Object.assign(new Error("Media fetch failed"), { code: 11200 });
          sent.push(p);
          return { sid: `SMt29${sent.length}`, status: "queued" };
        },
      },
    } as never);
    await db.insert(schema.messages).values({ direction: "out", toNumber: "+18457777585", contactPhone: "+18457777585", body: "New voicemail from (845) 555-0129", mediaUrls: ["https://hupup.example/api/voicemail/1/audio"], kind: "system", event: "owner_alert", status: "held", sendAfter: new Date("2026-12-01T17:00:00Z") } as never);
    await processHeldPromotions(new Date("2026-12-01T17:05:00Z")); // a Tuesday noon: nothing held any more
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toBe("New voicemail from (845) 555-0129");
    expect(sent[0].mediaUrl).toBeUndefined();
    setTwilioForTests(undefined);
  });
});
