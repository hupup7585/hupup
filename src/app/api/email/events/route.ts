import { keepNotice, noticeSigned } from "@/lib/email-events";

export const dynamic = "force-dynamic";

/** O47: Resend's signed delivery notices (see src/lib/email-events.ts). No secret set, or a wrong signature: refused. */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET ?? "";
  const body = await req.text();
  const h = { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") };
  if (!secret) return new Response("not set up", { status: 503 });
  if (!noticeSigned(secret, h, body)) return new Response("refused", { status: 401 });
  let n: unknown;
  try {
    n = JSON.parse(body);
  } catch {
    return new Response("not readable", { status: 400 });
  }
  const kept = await keepNotice(h.id!, n as never);
  return Response.json({ ok: true, kept });
}
