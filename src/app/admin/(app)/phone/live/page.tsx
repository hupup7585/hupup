import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { formatPhone } from "@/lib/phone";
import { orderNumber } from "@/lib/orders";
import { TZ } from "@/lib/dates";
import { liveCallers } from "@/lib/caller-popup";
import { StatusBadge } from "@/components/StatusBadge";
import type { OrderStatus } from "@/lib/db/schema";
import { clickToCallOn, mayClickToCall } from "@/lib/click-to-call";
import ClickToCallForm from "./ClickToCallForm";
import { softphoneEnvReady, softphoneOn } from "@/lib/softphone";
import { adminTransferOn, transferLines } from "@/lib/call-transfer";
import TransferCallForm from "./TransferCallForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calls on the Line · Hup Up Attractions", robots: { index: false } };

/** New plan C2 (Rental spec 10.2, checklist #1): the caller pop-up. Admin "callerPopup" (off by default). */
export default async function LiveCallsPage() {
  const me = await requireStaff(["owner", "secretary"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const on = st.callerPopup === true;
  // New plan F8: the Owner's click-to-call (Settings "Click-to-Call", Off; costs money per call)
  const clickForm = mayClickToCall(st, me.role) && clickToCallOn(st) ? <ClickToCallForm staffPhone={me.phone ? formatPhone(me.phone) : ""} /> : null;
  // A30: the phone bar (Settings "Phone Bar in Admin", Off; costs money per minute)
  const phoneBar = mayClickToCall(st, me.role) && softphoneOn(st) ? (
    <section className="card mb-4 p-4 text-sm" data-phone-bar>
      <h2 className="mb-1 text-lg font-black">Phone Bar</h2>
      {softphoneEnvReady() ? (
        <p className="text-muted">The phone bar is switched on. It still needs the Twilio voice library added to the site before it can call (one free package, @twilio/voice-sdk); until then, use Call above.</p>
      ) : (
        <p className="text-muted">The phone bar is switched on, but it needs three Twilio values first: TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and TWILIO_TWIML_APP_SID (the TwiML App&rsquo;s voice address is /api/voice-softphone).</p>
      )}
    </section>
  ) : null;
  const callForm = clickForm || phoneBar ? <>{phoneBar}{clickForm}</> : null;
  if (!on) {
    return (
      <div className="w-full max-w-2xl">
        <h1 className="mb-2 text-2xl font-black sm:text-3xl">Calls on the Line</h1>
        {callForm}
        <p className="text-muted">This page is off. The Owner can turn it on in Settings, &ldquo;Calls on the Line (Caller Pop-Up)&rdquo;.</p>
      </div>
    );
  }
  const calls = await liveCallers();
  // A12: move a live call to another line (Settings "Move a Call to Another Line", Off)
  const moveLines = mayClickToCall(st, me.role) && adminTransferOn(st) ? transferLines(st) : null;
  const time = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  return (
    <div className="w-full max-w-3xl">
      <h1 className="mb-2 text-2xl font-black sm:text-3xl">Calls on the Line</h1>
      <p className="mb-4 text-muted">The hotline calls happening now, with the customer saved under the caller&rsquo;s number. Press Check Again to see the latest (the page does not check by itself, to keep the database asleep when no one is using it). A matching number does not prove who is calling: confirm the caller&rsquo;s identity before giving any order or address details.</p>
      <p className="mb-4"><Link href="/admin/phone/live" className="btn-ghost !py-1" data-live-again>Check Again</Link></p>
      {callForm}
      {calls.length === 0 ? (
        <p className="card p-4 text-sm text-muted" data-live-none>No calls on the line right now.</p>
      ) : (
        <ul className="space-y-3" data-live-calls>
          {calls.map((c) => (
            <li key={c.callSid} className="card p-4" data-live-call>
              <p className="font-bold">
                {c.from ? formatPhone(c.from) : "Hidden Number"} <span className="text-sm font-semibold text-muted">· Since {time(c.startedAt)}</span>
              </p>
              {c.customer ? (
                <>
                  <p className="mt-1">
                    <Link href={`/admin/customers/${c.customer.id}`} className="font-semibold text-navy underline">{c.customer.name || "Saved Customer, No Name"}</Link>{" "}
                    <span className="badge ml-1 bg-sun/20 text-xs font-semibold" data-identity-not-confirmed>Identity Not Confirmed</span>
                  </p>
                  {c.orders.length ? (
                    <ul className="mt-2 text-sm">
                      {c.orders.map((o) => (
                        <li key={o.id}>
                          <Link href={`/admin/orders/${o.id}`} className="text-navy underline">Order {orderNumber(o.id)}</Link> · {o.eventDate} <StatusBadge status={o.status as OrderStatus} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-muted">No orders yet.</p>
                  )}
                </>
              ) : (
                <p className="mt-1 text-sm text-muted">No saved customer with this number.</p>
              )}
              {moveLines ? <TransferCallForm callSid={c.callSid} lines={moveLines} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
