/**
 * Audit service (Complete Rental p5 §3.2, CR-B17; Main proof part 1, Dec 3, 2026). Owns the order's field-by-field
 * history (who changed what and when). The append-only activity log itself is the audit_log table, written by each
 * service in the same database step as its change. Channels: Admin (the order page, Activity log).
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

export { fieldHistoryOn, orderSnapshot, diffSnapshots, writeFieldChanges, trackOrderFields, listOrderFieldHistory } from "@/lib/order-field-history";
