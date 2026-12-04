"use server";

import { requireStaff } from "@/lib/auth";

/** W1: save one location point from the driver's phone (switch deliveryTrackLocationOn; only while Out for Delivery). */
export async function shareLocationAction(orderId: number, lat: number, lng: number, acc: number) {
  const me = await requireStaff(["owner", "secretary", "delivery"]);
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return (await import("@/lib/delivery-track")).saveDriverLocation(Number(orderId), me.userId ?? null, lat, lng, acc, s);
}
