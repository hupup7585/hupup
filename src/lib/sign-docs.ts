import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { DocField, DocSection } from "@/lib/db/schema";
import { marksToHtml } from "@/lib/doc-marks";
import { orderNumber } from "@/lib/order-number";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, documents): WF-168 CR-B107 CR-B108 CR-B125 A388 A389 A390
 * A391 A394 A397 A398 A399 A400 A401 A403 A406 A409 A410 A412 A437 A438 A340 A341 A342 A299 A578. Switch signDocsOn
 * (Off = none of this shows). The Owner writes every template (the words are the Owner's). Each document keeps its exact
 * words with a fingerprint, so what was signed can be proven. Signing happens in person on the staff screen; a signing
 * link for customers is made here but the public page that opens it is not built (customer-facing: a question for
 * Abraham and the Website session). Nothing is sent by this code, nothing is charged, nothing is deleted.
 */
type St = Record<string, unknown> | null | undefined;
export const signDocsOn = (st: St) => st?.signDocsOn === true;

export const DOC_KINDS = [
  ["contract", "Contract"],
  ["waiver", "Waiver"],
  ["quote", "Quote Acceptance"],
  ["proof", "Design Proof"],
  ["other", "Other"],
] as const;
export class DocError extends Error {}
type Who = { userId: number | null; role: string };
const owner = (w: Who) => {
  if (w.role !== "owner") throw new DocError("Only the Owner can do this.");
};
const manager = (w: Who) => {
  if (w.role !== "owner" && w.role !== "secretary") throw new DocError("Only the Owner or the Secretary can do this.");
};
const plain = (v: unknown, max: number) => {
  const t = String(v ?? "").slice(0, max);
  if (/[<>]/.test(t)) throw new DocError("Plain words only (no < or >).");
  return t;
};

/**
 * A389 A390 A410: the template text. Each section starts with a line "## Title", and may end with marks in square
 * brackets: [initials] (the signer initials it), [required] (a tick box to agree), [cancellation] (can be left out of
 * one contract, A409), [only if: Item name] (only when that item is on the order).
 */
export function parseTemplateText(text: string): DocSection[] {
  const out: DocSection[] = [];
  let cur: DocSection | null = null;
  for (const line of plain(text, 30000).split(/\r?\n/)) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      let title = h[1];
      const marks = [...title.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim());
      title = title.replace(/\[[^\]]+\]/g, "").trim().slice(0, 120);
      cur = { title, body: "" };
      for (const m of marks) {
        if (/^initials$/i.test(m)) cur.initials = true;
        else if (/^required$/i.test(m)) cur.required = true;
        else if (/^cancellation$/i.test(m)) cur.cancellation = true;
        else if (/^only if:/i.test(m)) cur.onlyIfItem = m.replace(/^only if:/i, "").trim().slice(0, 80);
      }
      out.push(cur);
    } else if (cur) cur.body += (cur.body ? "\n" : "") + line;
    else if (line.trim()) {
      cur = { title: "", body: line };
      out.push(cur);
    }
  }
  return out.map((s) => ({ ...s, body: s.body.trim() })).slice(0, 40);
}
export function templateText(sections: DocSection[]): string {
  return sections.map((s) => `## ${s.title}${s.initials ? " [initials]" : ""}${s.required ? " [required]" : ""}${s.cancellation ? " [cancellation]" : ""}${s.onlyIfItem ? ` [only if: ${s.onlyIfItem}]` : ""}\n${s.body}`).join("\n\n");
}
/** A398: optional waiver fields, one a line; a line ending in * must be filled. */
export function parseFields(text: string): DocField[] {
  return plain(text, 2000).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 15).map((l) => (l.endsWith("*") ? { label: l.slice(0, -1).trim().slice(0, 60), required: true } : { label: l.slice(0, 60) }));
}

export type DocOptions = { itemsHeading?: string; showPhotos?: boolean; showSizes?: boolean; hideDates?: boolean; attachmentUrl?: string };

/** A388: save a template (a change makes a new version; documents already made keep their own words). record: auditLog "doc.template". */
export async function saveTemplate(input: { id?: number | null; kind: string; name: string; text: string; fieldsText: string; options: DocOptions }, who: Who): Promise<number> {
  owner(who);
  if (!DOC_KINDS.some(([k]) => k === input.kind)) throw new DocError("Choose the kind of document.");
  const name = plain(input.name, 80).trim();
  if (!name) throw new DocError("Give the template a name.");
  const sections = parseTemplateText(input.text);
  if (!sections.length) throw new DocError("Write at least one section.");
  const attachmentUrl = plain(input.options.attachmentUrl ?? "", 500).trim();
  if (attachmentUrl && !/^https:\/\/\S+$/.test(attachmentUrl)) throw new DocError("The attached file link must start with https://");
  const options: DocOptions = { itemsHeading: plain(input.options.itemsHeading ?? "", 60).trim() || undefined, showPhotos: !!input.options.showPhotos, showSizes: !!input.options.showSizes, hideDates: !!input.options.hideDates, attachmentUrl: attachmentUrl || undefined };
  const fields = parseFields(input.fieldsText);
  if (input.id) {
    const [t] = await db.select().from(schema.docTemplates).where(eq(schema.docTemplates.id, input.id)).limit(1);
    if (!t || t.removedAt) throw new DocError("Template not found.");
    await db.update(schema.docTemplates).set({ kind: input.kind, name, sections, fields, options, version: t.version + 1, updatedAt: new Date() }).where(eq(schema.docTemplates.id, t.id));
    await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.template", entityType: "doc_template", entityId: String(t.id), before: { version: t.version }, after: { version: t.version + 1, name } });
    return t.id;
  }
  const [r] = await db.insert(schema.docTemplates).values({ kind: input.kind, name, sections, fields, options, createdBy: who.userId }).returning({ id: schema.docTemplates.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.template", entityType: "doc_template", entityId: String(r.id), after: { version: 1, name } });
  return r.id;
}
export async function removeTemplate(id: number, who: Who) {
  owner(who);
  await db.update(schema.docTemplates).set({ removedAt: new Date() }).where(and(eq(schema.docTemplates.id, id), isNull(schema.docTemplates.removedAt)));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.template_remove", entityType: "doc_template", entityId: String(id) });
}
export const listTemplates = () => db.select().from(schema.docTemplates).where(isNull(schema.docTemplates.removedAt)).orderBy(schema.docTemplates.name);

/** A399: a waiver sign-up link token for a template (made once; the public page is not built). */
export async function templateLinkToken(id: number, who: Who): Promise<string> {
  owner(who);
  const [t] = await db.select().from(schema.docTemplates).where(eq(schema.docTemplates.id, id)).limit(1);
  if (!t || t.removedAt) throw new DocError("Template not found.");
  if (t.linkToken) return t.linkToken;
  const token = crypto.randomBytes(18).toString("base64url");
  await db.update(schema.docTemplates).set({ linkToken: token }).where(eq(schema.docTemplates.id, id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.template_link", entityType: "doc_template", entityId: String(id) });
  return token;
}

/** Keys sorted, so the fingerprint is the same after the database stores the words (it reorders keys). */
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v);
export const hashOf = (sections: DocSection[], fields: DocField[]) => crypto.createHash("sha256").update(JSON.stringify(canon({ sections, fields }))).digest("hex");

/** Fill a template for an order: placeholders, the rental list (A391 A437 A438 A299), item-only sections (A410). */
export async function renderFor(t: typeof schema.docTemplates.$inferSelect, orderId: number | null, leaveOut: string[]): Promise<DocSection[]> {
  const o = orderId ? (await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1))[0] : null;
  if (orderId && !o) throw new DocError("Order not found.");
  const [c] = o?.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const items = o
    ? await db.select({ name: schema.products.name, qty: schema.orderItems.qty, size: schema.products.dimensions, photo: schema.products.imageUrl }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, o.id))
    : [];
  const opt = (t.options ?? {}) as DocOptions;
  const names = new Set(items.map((i) => i.name.toLowerCase()));
  const list = items.map((i) => `${i.qty} × ${i.name}${opt.showSizes && i.size ? ` (${i.size})` : ""}`).join("\n");
  const fill = (s: string) =>
    s
      .replaceAll("{{customer}}", c?.name ?? "")
      .replaceAll("{{order}}", o ? `Order number ${orderNumber(o.id)}` : "")
      .replaceAll("{{event_date}}", o && !opt.hideDates ? o.eventDate : "")
      .replaceAll("{{pickup_date}}", o && !opt.hideDates ? o.pickupDate : "")
      .replaceAll("{{address}}", o?.deliveryAddress ?? "")
      .replaceAll("{{items}}", list);
  const out: DocSection[] = [];
  for (const s of t.sections) {
    if (s.onlyIfItem && !names.has(s.onlyIfItem.toLowerCase())) continue;
    if (s.cancellation && leaveOut.includes(s.title)) continue;
    out.push({ ...s, body: fill(s.body), title: fill(s.title) });
  }
  if (o && items.length && opt.itemsHeading) {
    const sec: DocSection & { photos?: string[] } = { title: opt.itemsHeading, body: list };
    if (opt.showPhotos) sec.photos = items.map((i) => i.photo).filter((p): p is string => Boolean(p));
    out.unshift(sec);
  }
  if (opt.attachmentUrl) out.push({ title: "Attached File", body: opt.attachmentUrl });
  return out;
}

/** A401 / A394 / A412 / A397: make a document for an order (or a guest waiver with no order). record: auditLog "doc.make". */
export async function makeDoc(templateId: number, orderId: number | null, leaveOut: string[], who: Who): Promise<{ id: number; token: string }> {
  manager(who);
  if (leaveOut.length) owner(who); // A409: only the Owner leaves a cancellation section out of one contract
  const [t] = await db.select().from(schema.docTemplates).where(eq(schema.docTemplates.id, templateId)).limit(1);
  if (!t || t.removedAt) throw new DocError("Template not found.");
  const sections = await renderFor(t, orderId, leaveOut);
  const token = crypto.randomBytes(18).toString("base64url");
  const [r] = await db.insert(schema.signedDocs).values({ templateId: t.id, templateVersion: t.version, orderId, kind: t.kind, title: t.name, sections, fields: t.fields, contentHash: hashOf(sections, t.fields), token, createdBy: who.userId }).returning({ id: schema.signedDocs.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.make", entityType: "signed_doc", entityId: String(r.id), after: { templateId: t.id, version: t.version, orderId, leftOut: leaveOut } });
  return { id: r.id, token };
}

export async function docById(id: number) {
  return (await db.select().from(schema.signedDocs).where(eq(schema.signedDocs.id, id)).limit(1))[0] ?? null;
}
export async function docByToken(token: string) {
  if (!/^[\w-]{20,40}$/.test(token)) return null;
  return (await db.select().from(schema.signedDocs).where(eq(schema.signedDocs.token, token)).limit(1))[0] ?? null;
}
export const docsForOrders = (ids: number[]) => (ids.length ? db.select().from(schema.signedDocs).where(inArray(schema.signedDocs.orderId, ids)).orderBy(desc(schema.signedDocs.createdAt)) : Promise.resolve([]));

/** CR-B108 / A390 / A398: sign. Everything required must be filled; the words must be the ones made. record: auditLog "doc.sign". */
export async function signDoc(id: number, input: { name: string; initials: Record<string, string>; agreed: Record<string, boolean>; fields: Record<string, string> }, how: "in_person" | "link", who: { userId: number | null }) {
  const d = await docById(id);
  if (!d || d.voidedAt) throw new DocError("This document is not open for signing.");
  if (d.status !== "waiting") throw new DocError("This document is already signed.");
  if (hashOf(d.sections, d.fields) !== d.contentHash) throw new DocError("The words of this document changed. Make it again.");
  const name = plain(input.name, 120).trim();
  if (name.length < 2) throw new DocError("Type the full name.");
  const initials: Record<string, string> = {};
  const agreed: Record<string, boolean> = {};
  d.sections.forEach((s, i) => {
    if (s.initials) {
      const v = plain(input.initials[String(i)] ?? "", 6).trim();
      if (!v) throw new DocError(`Initials are needed for "${s.title}".`);
      initials[String(i)] = v;
    }
    if (s.required) {
      if (input.agreed[String(i)] !== true) throw new DocError(`Please tick to agree to "${s.title}".`);
      agreed[String(i)] = true;
    }
  });
  const fields: Record<string, string> = {};
  for (const f of d.fields) {
    const v = plain(input.fields[f.label] ?? "", 200).trim();
    if (f.required && !v) throw new DocError(`Please fill "${f.label}".`);
    if (v) fields[f.label] = v;
  }
  await db.update(schema.signedDocs).set({ status: "signed", signerName: name, signerData: { initials, agreed, fields }, signedAt: new Date(), signedHow: how }).where(and(eq(schema.signedDocs.id, id), eq(schema.signedDocs.status, "waiting")));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.sign", entityType: "signed_doc", entityId: String(id), after: { name, how, hash: d.contentHash } });
}

/** A341: signed on paper in person (recorded by staff). */
export async function recordPaperSigned(id: number, signerName: string, who: Who) {
  manager(who);
  const d = await docById(id);
  if (!d || d.voidedAt || d.status !== "waiting") throw new DocError("This document is not waiting for a signature.");
  const name = plain(signerName, 120).trim();
  if (name.length < 2) throw new DocError("Type who signed the paper.");
  await db.update(schema.signedDocs).set({ status: "signed", signerName: name, signedAt: new Date(), signedHow: "paper" }).where(eq(schema.signedDocs.id, id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.paper_signed", entityType: "signed_doc", entityId: String(id), after: { name } });
}
/** A342: the paper copy came back to the office. */
export async function recordPaperReceived(id: number, note: string, who: Who) {
  manager(who);
  const d = await docById(id);
  if (!d || d.voidedAt) throw new DocError("Not found.");
  await db.update(schema.signedDocs).set({ paperReceivedAt: new Date(), paperNote: plain(note, 300).trim() || null }).where(eq(schema.signedDocs.id, id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.paper_received", entityType: "signed_doc", entityId: String(id), after: { note } });
}
/** A340: the company countersigns (Owner), only after the customer signed. */
export async function countersign(id: number, who: Who) {
  owner(who);
  const d = await docById(id);
  if (!d || d.voidedAt || d.status !== "signed") throw new DocError("Only a signed document can be countersigned.");
  await db.update(schema.signedDocs).set({ status: "countersigned", countersignedBy: who.userId, countersignedAt: new Date() }).where(eq(schema.signedDocs.id, id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.countersign", entityType: "signed_doc", entityId: String(id) });
}
/** Void (kept, never deleted). */
export async function voidDoc(id: number, who: Who) {
  owner(who);
  await db.update(schema.signedDocs).set({ voidedAt: new Date() }).where(and(eq(schema.signedDocs.id, id), isNull(schema.signedDocs.voidedAt)));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "doc.void", entityType: "signed_doc", entityId: String(id) });
}

/** CR-B125: the documents that need someone. */
export async function docsNeedingAction() {
  const open = await db.select().from(schema.signedDocs).where(isNull(schema.signedDocs.voidedAt)).orderBy(desc(schema.signedDocs.createdAt)).limit(500);
  return {
    waitingSignature: open.filter((d) => d.status === "waiting"),
    waitingCountersign: open.filter((d) => d.status === "signed" && d.kind === "contract"),
    paperNotBack: open.filter((d) => d.signedHow === "paper" && !d.paperReceivedAt),
  };
}

export const statusLabel = (d: Pick<typeof schema.signedDocs.$inferSelect, "status" | "voidedAt" | "signedHow">) =>
  d.voidedAt ? "Voided" : d.status === "waiting" ? "Waiting for Signature" : d.status === "countersigned" ? "Signed and Countersigned" : d.signedHow === "paper" ? "Signed on Paper" : "Signed";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A403: every document of an order in one file to save or print. */
/** A405: `marks` (docMarksOn) shows **bold** and ==highlight==; false = exactly as before. */
export function bundleHtml(docs: (typeof schema.signedDocs.$inferSelect)[], heading: string, marks = false): string {
  const one = (d: (typeof docs)[number]) =>
    `<section style="page-break-after:always"><h2>${esc(d.title)}</h2><p><b>${esc(statusLabel(d))}</b>${d.signerName ? `, ${esc(d.signerName)}` : ""}${d.signedAt ? `, ${esc(d.signedAt.toISOString())}` : ""}</p>` +
    d.sections.map((s, i) => `<h3>${esc(s.title)}</h3><p style="white-space:pre-wrap">${marksToHtml(s.body, marks)}</p>${(d.signerData as { initials?: Record<string, string> }).initials?.[String(i)] ? `<p>Initials: ${esc(String((d.signerData as { initials: Record<string, string> }).initials[String(i)]))}</p>` : ""}`).join("") +
    `<p style="font-size:11px;color:#555">Fingerprint ${esc(d.contentHash)}</p></section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(heading)}</title></head><body style="font-family:sans-serif"><h1>${esc(heading)}</h1>${docs.map(one).join("")}</body></html>`;
}
