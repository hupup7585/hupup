import { driverAppInstallOn, driverManifest } from "@/lib/driver-app";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Main proof CR-B102 / CR-B140: the Deliveries web app manifest (404 while driverAppInstallOn is Off). */
export async function GET() {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  if (!driverAppInstallOn(s)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(driverManifest(), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
