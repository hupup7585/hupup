import Link from "next/link";
import { inboundQuiet, quietAlertOn } from "@/lib/inbound-quiet";
import { dualDateTime } from "@/lib/dual-date";

/** O-13: Dashboard warning while no email reached info@ for the days set; shown only when the Owner's alert is on. */
export default async function InboundQuietWarning() {
  try {
    if (!(await quietAlertOn())) return null;
    const q = await inboundQuiet();
    if (!q.quiet) return null;
    return (
      <div role="alert" className="mb-4 rounded-xl border-2 border-[#b3261e] bg-[#ffe6e4] p-4 text-[#b3261e]" data-inbound-quiet>
        <p className="font-black">No email has reached info@ for {q.days} days.</p>
        <p className="mt-1 text-sm font-semibold">
          The last one arrived on {dualDateTime(q.lastReceivedAt!)}. Check the domain&apos;s email settings and the Cloudflare email Worker. <Link href="/admin/inbox" className="underline">Open the Inbox</Link>
        </p>
      </div>
    );
  } catch {
    return null;
  }
}
