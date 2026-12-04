import { firstParams } from "@/lib/filter-params";
import { invoiceLinkState, verifyInvoiceLink } from "@/lib/signed-link";

export const dynamic = "force-dynamic";

/** Ideas list Website #20 (siteInvoicePdfOn, Off): the invoice as a PDF, from the same signed link as the page only. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const { t, v, e } = firstParams(Object.fromEntries(new URL(req.url).searchParams));
  const nope = () => new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex" } });
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!(await import("@/lib/web-ideas-2")).invoicePdfLabel(s)) return nope();
  if (!Number.isInteger(id) || !verifyInvoiceLink(id, t, v, e)) return nope();
  const { invoiceLinkVersion } = await import("@/lib/invoice-link");
  if (invoiceLinkState(id, { t, v, e }, await invoiceLinkVersion(id)) !== "ok") return nope();
  const p = await (await import("@/lib/books-doc-pdf")).docPdfLines(id);
  if (!p) return nope();
  const pdf = (await import("@/lib/paid-extras")).receiptPdf(p.lines, p.title);
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${p.fileName.replace(/"/g, "")}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
