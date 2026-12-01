import { refuseBadInboundSecret } from "@/lib/inbound-email-health";
import { receiveRawPiece } from "@/lib/inbox";

export const dynamic = "force-dynamic";

/**
 * info@ mail from the Cloudflare Email Worker (cloudflare/info-inbox-worker.js): the full original email, sent in
 * pieces of up to 3 MB (?id=<upload id>&i=<piece>&n=<pieces>). Needs the shared INBOUND_EMAIL_SECRET header.
 */
export async function POST(req: Request) {
  // A missing or wrong secret is logged loudly and shown in Admin > Inbox (src/lib/inbound-email-health.ts)
  const refused = await refuseBadInboundSecret(req, "/api/email/inbound-raw");
  if (refused) return refused;
  const q = new URL(req.url).searchParams;
  try {
    const r = await receiveRawPiece(q.get("id") ?? "", Number(q.get("i")), Number(q.get("n")), Buffer.from(await req.arrayBuffer()), req.headers.get("x-envelope-from"));
    // One line per piece, so a test email can be confirmed in the logs; no sender, subject or text is logged
    console.log(`[inbound email] piece ${q.get("i")} of ${q.get("n")} received${r.complete ? (r.duplicate ? ", already in the Admin inbox" : ", saved to the Admin inbox") : ""}`);
    return Response.json(r);
  } catch (e) {
    const msg = (e as Error).message;
    console.error("[inbound email] failed:", msg);
    // Deep check 06:00 M25: only a refused piece (bad piece, bad size, too big) is a 400, which the Worker never tries
    // again; a server error (database, storage) is a 500, so the Worker tries again and the email is not lost
    return new Response(msg, { status: ["bad piece", "bad size", "too big"].includes(msg) ? 400 : 500 });
  }
}
