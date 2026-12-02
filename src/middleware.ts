import { NextResponse, type NextRequest } from "next/server";

/** Fast gate: no session cookie -> login page. The real session check happens server-side in requireAdmin(). */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/admin/login")) return NextResponse.next();
  // Sola bridge (Abraham, Nov 18, 2026): a separate admin API key in a header, checked in the route itself
  if (pathname.startsWith("/api/admin/sola/") && req.headers.get("x-admin-api-key")) return NextResponse.next();
  if (!req.cookies.get("hup_admin")) {
    if (pathname.startsWith("/api/admin")) return new NextResponse("Unauthorized", { status: 401 });
    // Abraham, Nov 30, 2026, 12:46 AM ET: the sample pages are the Owner's only; signed out they are simply not found
    if (pathname.startsWith("/admin/mockups")) return NextResponse.rewrite(new URL("/admin/mockups-not-found", req.url));
    const url = req.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  // "Keep this device signed in" (Abraham, Nov 29, 2026): browsers end any cookie after 400 days, so a kept session's
  // cookie is given a fresh 400 days on each Admin visit; it then lasts until signed out or removed (checked server-side)
  // roles and permissions (Abraham, Dec 1, 2026): the server checks the screen being opened against the person's ticks
  const fwd = new Headers(req.headers);
  fwd.set("x-admin-path", pathname);
  const res = NextResponse.next({ request: { headers: fwd } });
  if (req.cookies.get("hup_keep")?.value === "1") {
    const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 400 * 86_400 };
    res.cookies.set("hup_admin", req.cookies.get("hup_admin")!.value, opts);
    res.cookies.set("hup_keep", "1", opts);
  }
  return res;
}

export const config = { matcher: ["/admin/:path*", "/api/admin/:path*"] };
