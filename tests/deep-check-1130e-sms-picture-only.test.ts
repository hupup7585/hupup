import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A26: a picture-only text (no words; the catalog pictures) whose picture Twilio refused was
   resent as an EMPTY plain text, which Twilio refuses (21602): a second, false failure. */
const h = vi.hoisted(() => ({ calls: [] as { body: string; media?: string[] }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: {
      create: async (p: { body: string; mediaUrl?: string[] }) => {
        h.calls.push({ body: p.body, media: p.mediaUrl });
        if (p.mediaUrl?.length) throw Object.assign(new Error("Media fetch failed"), { code: 11200, status: 400 });
        if (!p.body) throw Object.assign(new Error("Message body is required"), { code: 21602, status: 400 });
        return { sid: `SMa26x${h.calls.length}`, status: "queued" };
      },
      list: async () => [],
    },
  }),
}));

import { sendMessage } from "@/lib/sms";

describe("A26: picture-only text, picture refused", () => {
  it("no empty plain text is sent after the picture is refused", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    const r = await sendMessage({ to: "+18455550181", body: "", mediaUrls: ["https://hupup.example/api/catalog-photo/catalog/page1.jpg"], kind: "system", event: "owner_alert" });
    expect(r.sent).toBe(false);
    expect(h.calls).toHaveLength(1);
  });
  it("a picture text with words is still resent as the words", async () => {
    h.calls.length = 0;
    const r = await sendMessage({ to: "+18455550182", body: "Our catalog", mediaUrls: ["https://hupup.example/api/catalog-photo/catalog/page1.jpg"], kind: "system", event: "owner_alert" });
    expect(h.calls.map((c) => c.body)).toEqual(["Our catalog", "Our catalog"]);
    expect(r.sent).toBe(true);
  });
});
