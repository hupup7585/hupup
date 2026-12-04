/**
 * Routing service (Complete Rental p5 §3.2, CR-B17; Main proof part 1, Dec 3, 2026). Owns the day's delivery run
 * links (Google Maps and Waze links; no paid map service) and the next leg of a run. Channels: Admin Deliveries.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

export { googleDirections, wazeTo, googleRunLinks, routable, nextLeg, firstLeg, dayRunLinks } from "@/lib/delivery-route";
