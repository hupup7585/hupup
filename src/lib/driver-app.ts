/*
 * Main proof CR-B102 / CR-B140 (Complete Rental p13 §12: "drivers receive a mobile-first worker portal/PWA"; p16 §19:
 * "the driver portal should be installable as a PWA before building native iOS/Android apps"; Hark's option for Q-5).
 * The Deliveries screen already works on a phone (jobs in route order, free Google Maps and Waze links, customer
 * phone, delivery notes, packing list, photos, the stop steps). This adds the one missing piece: a web app manifest,
 * so a driver can save Deliveries to the home screen and open it like an app. No app store, no fee, no new login (the
 * same staff sign-in), nothing customers see.
 * Owner switch driverAppInstallOn, Off to start: no manifest link on Deliveries and the manifest address answers 404.
 */
export const DRIVER_MANIFEST_PATH = "/staff-app.webmanifest";

export function driverAppInstallOn(s: Record<string, unknown>): boolean {
  return s.driverAppInstallOn === true || s.driverAppInstallOn === "true";
}

/** The manifest (staff words only; Title Case names). */
export function driverManifest() {
  return {
    name: "Hup Up Attractions Deliveries",
    short_name: "Deliveries",
    description: "Staff only: today's delivery and pickup stops.",
    start_url: "/admin/deliveries",
    scope: "/admin/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [{ src: "/logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
