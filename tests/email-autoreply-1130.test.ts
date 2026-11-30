import { describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 12:47 PM ET (HIGH): "The automatic reply by email is not working." The info@ "Catalog" reply,
 * end to end from a real email (the raw message the Cloudflare worker posts) through fileEmail to the reply:
 *  - a sender whose mail server uses its own return address (same domain, or a forwarder's SRS address) gets the reply
 *    (it was skipped); another person's address is still refused (no catalog to a spoofed From line);
 *  - a reply cut off midway ("sending") no longer blocks that sender for the rest of the day;
 *  - a failed send is logged and alerts the Owner (it was silent).
 */
const h = vi.hoisted(() => ({ out: [] as { to: string; subject: string }[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string) => (h.out.push({ to, subject }), h.fail && to !== "owner@example.com" ? { sent: false, error: "Resend 422: test" } : { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { catalogReplyAllowed, fileEmail } from "@/lib/inbox";

process.env.ADMIN_EMAIL = "owner@example.com";
process.env.AUTH_SECRET = "test-secret";
let n = 0;
const raw = (from: string, subject: string) =>
  Buffer.from([`From: Customer <${from}>`, "To: info@hupupattractions.com", `Subject: ${subject}`, `Message-ID: <t${++n}@example.com>`, "MIME-Version: 1.0", "Content-Type: text/plain", "", "", ""].join("\r\n"));
const repliesTo = (to: string) => h.out.filter((m) => m.to === to && m.to !== "owner@example.com").length;

describe("info@ Catalog automatic reply", () => {
  it("a real email with the subject Catalog gets the catalog reply (once that day)", async () => {
    await fileEmail(raw("sara@example.org", "Catalog"), null, new Date(), "sara@example.org");
    expect(repliesTo("sara@example.org")).toBe(1);
    await fileEmail(raw("sara@example.org", "catalog"), null, new Date(), "sara@example.org");
    expect(repliesTo("sara@example.org")).toBe(1); // once per sender per day, as before
  });

  it("a sender whose server uses its own return address still gets it; another person's address does not", async () => {
    await fileEmail(raw("dov@school.org", "Catalog"), null, new Date(), "bounces+123@mail.school.org");
    expect(repliesTo("dov@school.org")).toBe(1);
    await fileEmail(raw("leah@shul.org", "Catalog"), null, new Date(), "SRS0=ab12=X7=shul.org=leah@forwarder.net");
    expect(repliesTo("leah@shul.org")).toBe(1);
    expect(catalogReplyAllowed("victim@example.com", "spammer@bad.example")).toBe(false);
    expect(catalogReplyAllowed("victim@gmail.com", "spammer@gmail.com")).toBe(false); // shared mail service
  });

  it("a reply cut off midway does not block the sender for the rest of the day", async () => {
    const at = new Date();
    await db.insert(schema.catalogEmailRequests).values({ sender: "rivky@example.net", subject: "Catalog", replied: false, reason: "sending", createdAt: new Date(at.getTime() - 30 * 60_000) });
    await fileEmail(raw("rivky@example.net", "Catalog"), null, at, "rivky@example.net");
    expect(repliesTo("rivky@example.net")).toBe(1);
  });

  it("a failed send is saved as failed and the Owner is told", async () => {
    h.fail = true;
    const before = h.out.filter((m) => m.to === "owner@example.com" && m.subject === "Catalog failed to send").length;
    await fileEmail(raw("moshe@example.com", "Catalog"), null, new Date(), "moshe@example.com");
    h.fail = false;
    const [row] = await db.select().from(schema.catalogEmailRequests).where(eq(schema.catalogEmailRequests.sender, "moshe@example.com"));
    expect(row.replied).toBe(false);
    expect(row.reason).toBe("send_failed");
    expect(h.out.filter((m) => m.to === "owner@example.com" && m.subject === "Catalog failed to send").length).toBe(before + 1);
  });
});
