import { notFound } from "next/navigation";
import { firstParams } from "@/lib/filter-params";
import { PUBLIC_PHONE_DISPLAY } from "@/lib/config";

export const dynamic = "force-dynamic";
// W1 (Dec 4, 2026): a private page opened only from the signed on-the-way link; never indexed
export const metadata = { title: "Your Delivery · Hup Up Attractions", description: null, robots: { index: false, follow: false } };

/** W1: the delivery-day page. Off (deliveryOnTheWayText) or a wrong link: the not-found page, as today. */
export default async function TrackPage({ params, searchParams }: { params: Promise<{ order: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = Number((await params).order);
  const { e, s } = firstParams(await searchParams);
  const t = await import("@/lib/delivery-track");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const words = t.trackWords(st);
  if (!words) notFound();
  const valid = t.verifyTrack(id, e, s);
  let state: ReturnType<typeof t.trackState> = { kind: "expired" };
  if (valid) {
    const { getOrderWithItems } = await import("@/lib/services/orders");
    const o = (await getOrderWithItems(id))?.order ?? null;
    const { stageOf } = await import("@/lib/delivery-stages");
    state = t.trackState(o ? { status: String(o.status), deliveryTime: o.deliveryTime } : null, o ? (await stageOf(id, "delivery")) === "out_for_delivery" : false);
  }
  // live location (deliveryTrackLocationOn, Off): a point from the last 15 minutes, only while on the way
  const where = state.kind === "onWay" && t.trackLocationOn(st) ? await t.lastDriverLocation(id) : null;
  return (
    <main className="min-h-screen bg-bg px-4 py-8" data-track={state.kind}>
      <div className="mx-auto max-w-md rounded-2xl bg-white p-6 text-center">
        <h1 className="text-xl font-bold">{words.heading}</h1>
        {state.kind === "onWay" && (
          <>
            <p className="mt-3">{words.onWay}</p>
            {state.eta && <p className="mt-2 font-semibold" data-track-eta>{words.eta.replace("{eta}", state.eta)}</p>}
            {where && (
              <p className="mt-3">
                <a className="font-semibold text-navy underline" href={t.mapLink(where)} target="_blank" rel="noopener noreferrer" data-track-map>{words.map}</a>
              </p>
            )}
          </>
        )}
        {state.kind === "delivered" && <p className="mt-3">{words.delivered}</p>}
        {state.kind === "expired" && <p className="mt-3">{words.expired.replace("{phone}", PUBLIC_PHONE_DISPLAY)}</p>}
      </div>
    </main>
  );
}
