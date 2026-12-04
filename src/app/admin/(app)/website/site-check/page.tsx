import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Website Check | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Ideas list Website #16 and #17 (siteAuditOn, Off): the Owner checks the public pages for accessibility, SEO and speed. Read only. */
export default async function SiteCheckPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireOwner("/admin/website/site-check");
  if (me.role !== "owner") redirect("/admin");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const A = await import("@/lib/site-audit");
  if (!A.auditOn(s)) redirect("/admin/website");
  const sp = await searchParams;
  let pages: Awaited<ReturnType<typeof A.runAudit>> | null = null;
  if (sp.run) {
    const h = await headers();
    const host = h.get("x-forwarded-host") || h.get("host");
    const proto = h.get("x-forwarded-proto") || "https";
    pages = host ? await A.runAudit(`${proto}://${host}`, s) : [];
  }
  const issues = pages?.reduce((n, p) => n + p.issues.length, 0) ?? 0;
  const KIND = { a11y: "Accessibility", seo: "Search", speed: "Speed" } as const;
  return (
    <div className="mx-auto max-w-4xl" data-site-check>
      <h1 className="text-2xl font-bold">Website Check</h1>
      <p className="mt-2 text-sm text-muted">Loads each public page the way a visitor does and checks accessibility, search and speed. Nothing on the website changes. A page that is turned off shows as not found.</p>
      <form method="get" className="mt-4"><input type="hidden" name="run" value="1" /><button className="btn-primary" type="submit">Check the Pages Now</button></form>
      {pages && (
        <>
          <p className="mt-4 font-bold" role="status">{pages.length} pages checked, {issues === 0 ? "no problems found" : `${issues} things to look at`}.</p>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left"><th className="py-1">Page</th><th>Load</th><th>Size</th><th>What to Look At</th></tr></thead>
            <tbody>
              {pages.map((p) => (
                <tr key={p.path} className="border-t align-top" data-check-page={p.path}>
                  <td className="py-1 font-semibold"><a href={p.path} target="_blank" rel="noopener noreferrer" className="hover:underline">{p.path}</a></td>
                  <td>{p.status === 200 ? `${(p.ms / 1000).toFixed(1)} s` : p.status === 404 ? "off" : p.status || "-"}</td>
                  <td>{p.kb ? `${p.kb} KB` : ""}</td>
                  <td>{p.status !== 200 ? <span className="text-muted">{p.status === 404 ? "Not shown (switch off)" : "Could not load"}</span> : p.issues.length ? <ul className="list-disc pl-4">{p.issues.map((i, k) => <li key={k}><b>{KIND[i.kind]}:</b> {i.text}</li>)}</ul> : <span className="text-[#1F7A3A]">All good</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
