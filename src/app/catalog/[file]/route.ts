import { catalogPdfBytes, currentCatalog } from "@/lib/catalog-pdf";

export const dynamic = "force-dynamic";

/**
 * The catalog PDF on hupupattractions.com (Abraham, Nov 23, 2026): the "View our catalog" button in every catalog
 * email opens it in the browser, no sign-in.
 *
 * Abraham, Nov 27, 2026: every catalog link (/catalog/<n>.pdf, old or new, and any other /catalog/<anything> link in
 * past emails and texts) opens the CURRENT catalog, right away after a new one is uploaded in Admin. Old files stay
 * stored for the Owner (Admin, Catalog email & text, history) and are never served here. Not cached, so a replaced
 * catalog shows at once.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params; // any old link (any number or name) opens the current catalog
  // Deep check Nov 30 17:58 D13: the database or file storage down gives this link's own "Not found", never a bare error page
  const f = await currentCatalog().catch(() => null);
  // W23 (decided items): the Owner can show old links a short notice with the new link instead (current = today)
  if (f?.complete && file !== `${f.id}.pdf`) {
    const mode = await (async () => {
      try {
        const { getSettings } = await import("@/lib/settings");
        return (await import("@/lib/decided-alternatives")).catalogOldLinkMode((await getSettings()) as never);
      } catch {
        return "current" as const;
      }
    })();
    if (mode === "notice") return oldLinkNotice(`/catalog/${f.id}.pdf`);
  }
  const data = f?.complete ? await catalogPdfBytes(f.id).catch(() => null) : null;
  if (!f || !data) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const name = f.fileName.replace(/[^\w .()-]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex",
    },
  });
}

/** W23 notice: our catalog was updated, with the link to the new one (plain page, not indexed). */
function oldLinkNotice(href: string) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Our Catalog Was Updated | Hup Up Attractions</title></head><body style="font-family:system-ui,sans-serif;color:#123D73;background:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:16px"><main style="max-width:32rem;text-align:center" data-catalog-notice><h1 style="font-size:1.6rem">Our Catalog Was Updated</h1><p style="font-size:1.1rem;line-height:1.6">This link is for an older catalog. Please open our newest catalog below.</p><p><a href="${href}" style="display:inline-block;background:#FFD84D;color:#123D73;font-weight:700;padding:12px 24px;border-radius:999px;text-decoration:none">Open the New Catalog</a></p></main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
