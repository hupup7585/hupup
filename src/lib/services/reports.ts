/**
 * Reports service (Complete Rental p5 §3.2, CR-B17; Main proof part 1, Dec 3, 2026). Owns the Reports page's list
 * and each report's rows. Channels: Admin Reports and its downloads.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

export { REPORTS, REPORT_SECTION, reportFor } from "@/lib/reports";
