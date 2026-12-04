import { currentStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Recording Studio approve-by-email link (signed, one time, 7 days, Owner signed in). Off unless studioEmailApproveOn. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const { useLink } = await import("@/lib/studio/email-approve");
  const r = await useLink(t, staff);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Recording Studio | Hup Up Attractions</title></head><body style="font-family:sans-serif;background:#fff;color:#123d73;padding:24px"><h1 style="font-size:1.4rem">Recording Studio</h1><p>${esc(r.message)}</p><p><a href="/admin/phone/studio?tab=files">Open the Recording Studio</a></p></body></html>`;
  return new Response(body, { status: r.ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
