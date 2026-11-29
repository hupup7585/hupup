import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V14 (= N5 still open): an info@ email whose second attachment failed to save
   kept the email, so the worker's retry found it and stopped: the second attachment, the Owner's email and the Catalog
   reply were lost. Now the email and its attachments are saved together: a failure saves nothing, and the retry files
   the email with both attachments and tells the Owner once. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { fileEmail } from "@/lib/inbox";

const b64 = (t: string) => Buffer.from(t).toString("base64");
const part = (name: string, body: string) => ["--b1", `Content-Type: application/pdf; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`, "Content-Transfer-Encoding: base64", "", b64(body)];
const MAIL = Buffer.from(
  ["From: Rivky <rivky@example.com>", "To: info@hupupattractions.com", "Subject: Two files", "Message-ID: <v14@example.com>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b1"', "", "--b1", "Content-Type: text/plain", "", "See attached.", ...part("a.pdf", "%PDF a"), ...part("b.pdf", "%PDF b"), "--b1--", ""].join("\r\n"),
);

describe("V14 an attachment that fails once", () => {
  it("the first try saves nothing; the retry files the email with both attachments and one Owner email", async () => {
    process.env.ADMIN_EMAIL = "owner@test.invalid";
    await db.execute(sql`CREATE TABLE IF NOT EXISTS v14_fail (n int)`);
    await db.execute(sql`INSERT INTO v14_fail VALUES (0)`);
    await db.execute(sql`CREATE OR REPLACE FUNCTION v14_boom() RETURNS trigger AS $$ BEGIN
      IF NEW.file_name = 'b.pdf' AND (SELECT n FROM v14_fail) = 0 THEN UPDATE v14_fail SET n = 1; RAISE EXCEPTION 'disk hiccup'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await db.execute(sql`CREATE TRIGGER v14_boom BEFORE INSERT ON inbox_files FOR EACH ROW EXECUTE FUNCTION v14_boom()`);
    await expect(fileEmail(MAIL, "upload-v14")).rejects.toThrow();
    expect(await db.select().from(schema.inboxEmails)).toHaveLength(0);
    expect(h.emails).toHaveLength(0);
    // the trigger's own flag was rolled back with the failed try, so let the retry through
    await db.execute(sql`DROP TRIGGER v14_boom ON inbox_files`);
    const e = await fileEmail(MAIL, "upload-v14");
    const files = await db.select().from(schema.inboxFiles).where(eq(schema.inboxFiles.emailId, e.id));
    expect(files.map((f) => f.fileName).sort()).toEqual(["a.pdf", "b.pdf"]);
    expect(files.every((f) => f.complete)).toBe(true);
    expect(h.emails.filter((s) => s.startsWith("New email to info@"))).toHaveLength(1);
  });
});

describe("V14 keeps the 800 MB stop", () => {
  it("an email filed when the database is past the stop: its attachment is listed but not kept", async () => {
    const inbox = await import("@/lib/inbox");
    const { ATTACHMENT_STORAGE_STOP_BYTES } = inbox as unknown as { ATTACHMENT_STORAGE_STOP_BYTES?: number };
    const stop = ATTACHMENT_STORAGE_STOP_BYTES ?? 800 * 1024 * 1024;
    const spy = vi.spyOn(db, "execute");
    spy.mockImplementationOnce((async () => ({ rows: [{ n: stop }] })) as never);
    const mail = Buffer.from(MAIL.toString().replace("<v14@example.com>", "<v14b@example.com>"));
    const e = await fileEmail(mail, "upload-v14b");
    spy.mockRestore();
    const files = await db.select().from(schema.inboxFiles).where(eq(schema.inboxFiles.emailId, e.id));
    expect(files).toHaveLength(2);
    expect(files.every((f) => f.tooBig && !f.complete)).toBe(true);
  });
});
