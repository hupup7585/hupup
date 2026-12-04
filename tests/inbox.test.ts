import { beforeAll, describe, expect, it, vi } from "vitest";

/* info@ Inbox (Abraham, Nov 12, 2026). In-memory database; nothing is sent for real. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string; attachments: unknown[]; opts?: { headers?: Record<string, string> } }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, text: string, attachments: unknown[] = [], opts?: { headers?: Record<string, string> }) => (h.emails.push({ to, subject, text, attachments, opts }), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { db, schema } from "@/lib/db";
import { fileBytes, getInboxEmail, inboxUnreadCount, listInbox, receiveRawPiece, saveReplyFileChunk, sendNewEmail, sendReply, sentNewEmails, setRead, startReplyFile } from "@/lib/inbox";
import { POST as inbound } from "@/app/api/email/inbound-raw/route";

const pdf = Buffer.from("%PDF-1.4 sample price list").toString("base64");
const MAIL = [
  "From: Sara Klein <Sara@Example.com>",
  "To: info@hupupattractions.com",
  "Subject: Question about the castle",
  "Message-ID: <abc123@example.com>",
  "Date: Thu, 12 Nov 2026 15:05:00 -0500",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b1"',
  "",
  "--b1",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Hi, is the royal castle free on December 20? Thanks, Sara",
  "--b1",
  'Content-Type: application/pdf; name="list.pdf"',
  'Content-Disposition: attachment; filename="list.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  pdf,
  "--b1--",
  "",
].join("\r\n");

beforeAll(async () => {
  process.env.ADMIN_EMAIL = "hupupattractions@gmail.com";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.INBOUND_EMAIL_SECRET = "worker-secret";
  await db.insert(schema.customers).values({ name: "Sara Klein", phone: "+18455550144", email: "sara@example.com" });
});

describe("mail in (from the Cloudflare Email Worker, in pieces)", () => {
  it("refuses a request without the shared secret", async () => {
    const res = await inbound(new Request("https://hupup.example/api/email/inbound-raw?id=aaaaaaaa1&i=0&n=1", { method: "POST", body: "x" }));
    expect(res.status).toBe(403);
  });
  it("deep check 06:00 M25: a refused piece is a 400 (never tried again); a server error is a 500 (the Worker tries again)", async () => {
    const bad = await inbound(new Request("https://hupup.example/api/email/inbound-raw?id=x&i=0&n=1", { method: "POST", body: "x", headers: { "x-inbound-secret": "worker-secret" } }));
    expect(bad.status).toBe(400);
    const src = (await import("node:fs")).readFileSync("src/app/api/email/inbound-raw/route.ts", "utf8");
    expect(src).toContain('["bad piece", "bad size", "too big"].includes(msg) ? 400 : 500');
  });
  it("puts the pieces together, keeps the email and its attachment, links the contact, and emails Abraham", async () => {
    const bytes = Buffer.from(MAIL);
    const half = Math.floor(bytes.length / 2);
    const post = (i: number, body: Buffer) =>
      inbound(new Request(`https://hupup.example/api/email/inbound-raw?id=upload-0001&i=${i}&n=2`, { method: "POST", body: new Uint8Array(body), headers: { "x-inbound-secret": "worker-secret" } }));
    expect(await (await post(1, bytes.subarray(half))).json()).toEqual({ complete: false });
    const done = await (await post(0, bytes.subarray(0, half))).json();
    expect(done.complete).toBe(true);
    const found = (await getInboxEmail(done.emailId))!;
    expect(found.email.fromAddress).toBe("sara@example.com");
    expect(found.email.subject).toBe("Question about the castle");
    expect(found.email.textBody).toContain("royal castle");
    expect(found.email.readAt).toBeNull();
    expect(found.contact?.name).toBe("Sara Klein");
    expect(found.files.map((f) => f.fileName)).toEqual(["list.pdf"]);
    expect((await fileBytes(found.files[0].id))!.data.toString()).toContain("%PDF");
    const alert = h.emails.find((e) => e.to === "hupupattractions@gmail.com");
    expect(alert?.subject).toBe("New email to info@: Question about the castle");
    expect(alert?.text).toContain("/admin/inbox/");
  });
  it("the same email twice is kept once", async () => {
    await receiveRawPiece("upload-0002", 0, 1, Buffer.from(MAIL));
    expect(await listInbox()).toHaveLength(1);
  });
});

describe("Inbox", () => {
  it("unread count, mark read and unread, search by sender, subject or text", async () => {
    expect(await inboxUnreadCount()).toBe(1);
    const [e] = await listInbox();
    await setRead(e.id, true);
    expect(await inboxUnreadCount()).toBe(0);
    await setRead(e.id, false);
    expect(await inboxUnreadCount()).toBe(1);
    expect(await listInbox("sara")).toHaveLength(1);
    expect(await listInbox("castle")).toHaveLength(1);
    expect(await listInbox("december 20")).toHaveLength(1);
    expect(await listInbox("nothing like this")).toHaveLength(0);
  });
  it("reply from info@, signed Hup Up Attractions, threaded, with an attachment; kept with the email", async () => {
    const [e] = await listInbox();
    const f = await startReplyFile("price.pdf", "application/pdf", 9, null);
    await saveReplyFileChunk(f.id, 0, Buffer.from("%PDF-1.4x"), true);
    h.emails.length = 0;
    const r = await sendReply({ emailId: e.id, body: "Yes, it's free that day!", fileIds: [f.id], userId: null });
    expect(r.sent).toBe(true);
    const sent = h.emails[0];
    expect(sent.to).toBe("sara@example.com");
    expect(sent.subject).toBe("Re: Question about the castle");
    expect(sent.text).toBe("Yes, it's free that day!"); // the logo and signature are added when sent (email-brand)
    expect(sent.attachments).toHaveLength(1);
    expect(sent.opts?.headers?.["In-Reply-To"]).toBe("<abc123@example.com>");
    const after = (await getInboxEmail(e.id))!;
    expect(after.replies).toHaveLength(1);
    expect(after.replyFiles.map((x) => x.fileName)).toEqual(["price.pdf"]);
  });
  it("attachments over 18 MB in all are refused for replies", async () => {
    await expect(startReplyFile("big.zip", "application/zip", 19 * 1024 * 1024, null)).rejects.toThrow("18 MB");
  });
  it("audit Dec 4 (Other): attached files together over 18 MB are refused before anything is sent", async () => {
    const [e] = await listInbox();
    const ids: number[] = [];
    for (const n of ["a.pdf", "b.pdf"]) {
      const size = 10 * 1024 * 1024;
      const f = await startReplyFile(n, "application/pdf", size, null);
      const piece = 2 * 1024 * 1024;
      for (let i = 0; i * piece < size; i++) await saveReplyFileChunk(f.id, i, Buffer.alloc(Math.min(piece, size - i * piece), 37), (i + 1) * piece >= size);
      ids.push(f.id);
    }
    h.emails.length = 0;
    await expect(sendReply({ emailId: e.id, body: "Two files", fileIds: ids, userId: null })).rejects.toThrow("Attachments can be up to 18 MB together");
    expect(h.emails).toHaveLength(0);
    const r = await sendReply({ emailId: e.id, body: "One file", fileIds: [ids[0]], userId: null });
    expect(r.sent).toBe(true);
  });
  it("New email (Abraham, Nov 13, 2026): from info@, signed, with an attachment; listed under Sent emails", async () => {
    const f = await startReplyFile("catalog.pdf", "application/pdf", 9, null);
    await saveReplyFileChunk(f.id, 0, Buffer.from("%PDF-1.4x"), true);
    h.emails.length = 0;
    const r = await sendNewEmail({ to: "dovid@example.com", subject: "Your rental catalog", body: "Here is our catalog.", fileIds: [f.id], userId: null });
    expect(r.sent).toBe(true);
    expect(h.emails[0]).toMatchObject({ to: "dovid@example.com", subject: "Your rental catalog", text: "Here is our catalog." }); // the logo and signature are added when sent
    expect(h.emails[0].attachments).toHaveLength(1);
    expect((await sentNewEmails()).map((x) => [x.toAddress, x.subject, x.emailId])).toEqual([["dovid@example.com", "Your rental catalog", null]]);
    await expect(sendNewEmail({ to: "not an address", subject: "x", body: "y", fileIds: [], userId: null })).rejects.toThrow("Enter one email address");
    await expect(sendNewEmail({ to: "a@b.com, c@d.com", subject: "x", body: "y", fileIds: [], userId: null })).rejects.toThrow("Enter one email address");
    await expect(sendNewEmail({ to: "a@b.com", subject: " ", body: "y", fileIds: [], userId: null })).rejects.toThrow("Write a subject first.");
    // an attachment already used can't be sent again
    await expect(sendNewEmail({ to: "a@b.com", subject: "x", body: "y", fileIds: [f.id], userId: null })).rejects.toThrow("didn't upload");
  });
  it("Compose > Add our catalog (Abraham, Nov 17, 2026): the current catalog PDF goes along; none uploaded = a clear message", async () => {
    await expect(sendNewEmail({ to: "a@b.com", subject: "x", body: "y", fileIds: [], userId: null, attachCatalog: true })).rejects.toThrow("No catalog PDF is uploaded yet");
    const { saveCatalogChunk, startCatalogUpload } = await import("@/lib/catalog-pdf");
    const c = await startCatalogUpload("Hup Up Catalog.pdf", 9, null);
    await saveCatalogChunk(c.id, 0, Buffer.from("%PDF-1.4y"), true);
    h.emails.length = 0;
    await sendNewEmail({ to: "a@b.com", subject: "Catalog - Hup Up Attractions", body: "Dear valued customer", fileIds: [], userId: null, attachCatalog: true });
    expect(h.emails[0].attachments).toEqual([{ filename: "Hup Up Catalog.pdf", content: Buffer.from("%PDF-1.4y").toString("base64") }]);
    h.emails.length = 0;
    await sendNewEmail({ to: "a@b.com", subject: "x", body: "y", fileIds: [], userId: null });
    expect(h.emails[0].attachments).toEqual([]);
  });
  it("New email is Owner only", async () => {
    const { readFileSync } = await import("node:fs");
    const a = readFileSync("src/app/admin/(app)/inbox/actions.ts", "utf8");
    expect(a.slice(a.indexOf("export async function sendNewEmailAction")).split("\n}\n")[0]).toContain("await requireOwner(");
    expect(readFileSync("src/app/admin/(app)/inbox/new/page.tsx", "utf8")).toContain("await requireOwner(");
  });
  it("never deletes: no delete anywhere in the Inbox code", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/lib/inbox.ts", "src/app/admin/(app)/inbox/actions.ts"]) expect(readFileSync(f, "utf8")).not.toMatch(/\.delete\(/);
  });
});

describe("attachment limit (Abraham, Nov 14, 2026: reach the free limit)", () => {
  it("18 MB in all per email, and new attachments stop before the free database fills up", async () => {
    const { INBOX_FILE_MAX_BYTES, ATTACHMENT_STORAGE_STOP_BYTES, databaseBytes } = await import("@/lib/inbox");
    expect(INBOX_FILE_MAX_BYTES).toBe(18 * 1024 * 1024);
    expect(ATTACHMENT_STORAGE_STOP_BYTES).toBeLessThan(1024 * 1024 * 1024);
    expect(await databaseBytes()).toBeGreaterThanOrEqual(0);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/inbox/[id]/ReplyForm.tsx", "utf8")).toContain("const MAX = 18 * 1024 * 1024;");
  });
});

describe("deep check C5: replies go to the email's Reply-To, like Gmail", () => {
  it("a form notice from a no-reply address with Reply-To: the reply goes to the customer", async () => {
    const mail = ["From: Booking Form <noreply@forms.example>", "Reply-To: Leah Gold <Leah@Example.org>", "To: info@hupupattractions.com", "Subject: New form entry", "Message-ID: <c5form@forms.example>", "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", "Leah wants a bounce house.", ""].join("\r\n");
    const r = await receiveRawPiece("upload-c5-0001", 0, 1, Buffer.from(mail));
    h.emails.length = 0;
    await sendReply({ emailId: r.emailId!, body: "Thanks Leah!", fileIds: [], userId: null });
    expect(h.emails[0].to).toBe("leah@example.org");
    const { replyToOf } = await import("@/lib/inbox");
    expect(replyToOf({ replyTo: [] }, "a@b.com")).toBe("a@b.com");
    expect(replyToOf({ replyTo: [{ address: "not an address" }] }, "a@b.com")).toBe("a@b.com");
  });
});
