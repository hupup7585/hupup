/**
 * Deliveries service (plan row 29: WF-1, WF-2, CR-1). Owns the delivery and pickup stops: which stops a day has,
 * whose stop it is, the stop's steps and marking a step done through the Deliveries screen's own checks
 * (src/lib/delivery-stop-steps.ts). Channels: Admin (Deliveries) and /api/v1/staff/deliveries.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

// Stop steps
export { markStopDone, setStopStage, undoStopDone } from "@/lib/delivery-stop-steps";
export type { DeliveryResult, DeliveryStaff } from "@/lib/delivery-stop-steps";
export { stagesFor, recordStage } from "@/lib/delivery-stages";
export type { Stage, Stop, StageNow } from "@/lib/delivery-stages";

// Which stops, and whose
export { toDeliver, onDeliveries } from "@/lib/delivery-stops";
export { isMyStop, hasAnyStop } from "@/lib/drivers";
export { staffDeliveryDay, staffToday } from "@/lib/mutze-night";
