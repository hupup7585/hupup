"use client";
import { useEffect, useRef, useState } from "react";
import { shareLocationAction } from "./share-location-action";

/** W1 (deliveryTrackLocationOn, Off): the driver shares the phone's location while this delivery is on the way. */
export default function ShareLocation({ orderId }: { orderId: number }) {
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState("");
  const watch = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (watch.current !== null) navigator.geolocation?.clearWatch(watch.current);
    },
    [],
  );
  const stop = () => {
    if (watch.current !== null) navigator.geolocation?.clearWatch(watch.current);
    watch.current = null;
    setOn(false);
  };
  const start = () => {
    if (!navigator.geolocation) return setMsg("This phone cannot share its location.");
    setMsg("");
    watch.current = navigator.geolocation.watchPosition(
      async (p) => {
        const r = await shareLocationAction(orderId, p.coords.latitude, p.coords.longitude, p.coords.accuracy);
        if (r === "off" || r === "not_on_the_way") stop();
      },
      () => {
        setMsg("Location was not shared (the phone said no).");
        stop();
      },
      { enableHighAccuracy: true, maximumAge: 15_000 },
    );
    setOn(true);
  };
  return (
    <div className="mt-2 text-sm" data-share-location>
      <button type="button" className="btn-ghost w-full" onClick={on ? stop : start}>{on ? "Stop Sharing My Location" : "Share My Location With the Customer"}</button>
      {msg && <p className="mt-1 text-muted">{msg}</p>}
    </div>
  );
}
