import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signingSecret } from "@/lib/secret";

/**
 * Recording Studio item 38: approve a clip's words by email. Switch studioEmailApproveOn (Off today). The email goes
 * to the Owner's own address through the free Resend account. Each link is signed, works once, for 7 days, and only for
 * the Owner signed in. Confirming the words never puts audio on the line. A Use This One link is added only with the
 * second switch studioEmailUseButtonOn (Off) and only for a clip already saved into a slot.
 *
 * The email's words are Admin-only (to the Owner, never to customers).
 */
export const LINK_DAYS = 7;
export type LinkAction = "words" | "use";
type Payload = { a: LinkAction; f: number; r?: number; s?: string; e: number; n: string };

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const sign = (body: string, secret: string) => crypto.createHmac("sha256", `studio-approve:${secret}`).update(body).digest("base64url");

export function makeLinkToken(p: Omit<Payload, "e" | "n">, now = new Date(), secret = signingSecret()): string {
  const body = b64(JSON.stringify({ ...p, e: now.getTime() + LINK_DAYS * 86_400_000, n: crypto.randomBytes(9).toString("base64url") }));
  return `${body}.${sign(body, secret)}`;
}

export function readLinkToken(t: string, now = new Date(), secret = signingSecret()): { ok: true; p: Payload } | { ok: false; why: string } {
  const [body, sig] = String(t ?? "").split(".");
  if (!body || !sig) return { ok: false, why: "That link is not complete." };
  const want = sign(body, secret);
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return { ok: false, why: "That link is not valid." };
  let p: Payload;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload; } catch { return { ok: false, why: "That link is not valid." }; }
  if (!(p.a === "words" || p.a === "use") || !Number.isInteger(p.f)) return { ok: false, why: "That link is not valid." };
  if (now.getTime() > p.e) return { ok: false, why: `That link is more than ${LINK_DAYS} days old. Send a new one from the Recording Studio.` };
  return { ok: true, p };
}

const tokenId = (t: string) => crypto.createHash("sha256").update(t).digest("hex").slice(0, 40);

async function used(t: string) {
  const [r] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "studio.email_link_used"), eq(schema.auditLog.entityId, tokenId(t)))).limit(1);
  return Boolean(r);
}

/** The approval email: the exact words, a Confirm Words link, and (second switch) a Use This One link. */
export async function sendApprovalEmail(fileId: number, baseUrl: string, userId: number | null, deps: { send?: (to: string, subject: string, text: string, html: string) => Promise<unknown>; to?: string } = {}) {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.studioEmailApproveOn !== true) throw new Error("Approve by email is off (Settings, Recording Studio: Approve Words by Email).");
  const { getStudioFile } = await import("@/lib/studio/store");
  const f = await getStudioFile(fileId);
  if (!f?.text) throw new Error("That clip has no words to approve.");
  const to = deps.to ?? (await import("@/lib/config")).config.adminEmail();
  if (!to) throw new Error("The Owner's email (ADMIN_EMAIL) is not set.");
  const words = makeLinkToken({ a: "words", f: f.id });
  const lines = [`Words for the clip "${f.name}":`, "", f.text, "", `Confirm these words: ${baseUrl}/api/admin/studio/approve?t=${words}`];
  let use: string | null = null;
  if (st.studioEmailUseButtonOn === true) {
    const [save] = await db.select().from(schema.studioSlotSaves).where(eq(schema.studioSlotSaves.fileId, f.id)).limit(1);
    if (save) {
      use = makeLinkToken({ a: "use", f: f.id, r: save.recordingId, s: save.slotKey });
      lines.push("", `Use This One on ${save.slotKey} (callers hear it right away): ${baseUrl}/api/admin/studio/approve?t=${use}`);
    }
  }
  lines.push("", `Each link works once, for ${LINK_DAYS} days, and only when you are signed in to Admin. Confirming the words does not put the recording on the phone line.`);
  const text = lines.join("\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const html = text.split("\n").map((l) => esc(l).replace(/(https?:\/\/\S+)/g, '<a href="$1">$1</a>')).join("<br>");
  const send = deps.send ?? (async (t: string, s: string, x: string, h: string) => (await import("@/lib/notify")).sendEmail(t, s, x, [], { bodyHtml: h }));
  await send(to, `Recording Studio: please confirm the words for ${f.name}`, text, html);
  await db.insert(schema.auditLog).values({ userId, action: "studio.approval_emailed", entityType: "studio_file", entityId: String(f.id), after: { useLink: Boolean(use) } });
  return { useLink: Boolean(use) };
}

/** A link opened by the signed-in Owner: confirm the words, or (second switch) Use This One. Each link works once. */
export async function useLink(t: string, staff: { userId: number | null; role: string } | null, now = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!staff || staff.role !== "owner") return { ok: false, message: "Sign in to Admin as the Owner, then open the link again." };
  const r = readLinkToken(t, now);
  if (!r.ok) return { ok: false, message: r.why };
  if (await used(t)) return { ok: false, message: "That link was already used." };
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.studioEmailApproveOn !== true) return { ok: false, message: "Approve by email is off." };
  const S = await import("@/lib/studio/store");
  if (r.p.a === "words") {
    await S.approveClipText(r.p.f, staff.userId);
  } else {
    if (st.studioEmailUseButtonOn !== true) return { ok: false, message: "The Use This One link is off." };
    if (!r.p.s || !r.p.r) return { ok: false, message: "That link is not valid." };
    await S.useThisOne(r.p.s, r.p.r, staff.userId);
  }
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "studio.email_link_used", entityType: "studio_link", entityId: tokenId(t), after: { action: r.p.a, fileId: r.p.f } });
  return { ok: true, message: r.p.a === "words" ? "The words are confirmed. The recording is not on the phone line until you press Use This One." : "Callers hear this recording now." };
}
