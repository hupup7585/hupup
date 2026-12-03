import { currentStaff } from "@/lib/auth";
import { canAny } from "@/lib/staff-perms";
import { r2Get } from "@/lib/r2";
import { PHOTO_CONTENT_TYPE, PHOTO_KEY } from "@/lib/inquiry-photos";

export const dynamic = "force-dynamic";

/** New plan (switch siteInquiryPhotosOn): a customer's inquiry photo, for signed-in staff who may open Website Inquiries. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (!(await canAny(staff, ["/admin/inquiries"]))) return new Response("Forbidden", { status: 403 });
  const key = new URL(req.url).searchParams.get("k") ?? "";
  if (!PHOTO_KEY.test(key)) return new Response("Not found", { status: 404 });
  const r = await r2Get(key);
  if (!r.ok || !r.body) return new Response("Photo not available", { status: 502 });
  const ext = key.slice(key.lastIndexOf(".") + 1) as keyof typeof PHOTO_CONTENT_TYPE;
  return new Response(r.body, { headers: { "Content-Type": PHOTO_CONTENT_TYPE[ext], "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
