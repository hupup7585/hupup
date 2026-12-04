/**
 * Domain services (plan row 29: WF-1, WF-2, CR-1). One module per area, each a thin re-export of the existing
 * functions in src/lib/*.ts, so the phone line, Admin, the website and /api/v1/staff call the same code. No logic
 * lives here. What each owns and the migration plan: docs/services-layer.md.
 *
 * Callers should import the one module they need (e.g. "@/lib/services/orders"), not this index, so a route only
 * loads its own area.
 */
export * as orders from "./orders";
export * as availability from "./availability";
export * as pricing from "./pricing";
export * as payments from "./payments";
export * as customers from "./customers";
export * as deliveries from "./deliveries";
// CR-B17 (Main proof part 1): the rest of the document's modules
export * as inventory from "./inventory";
export * as documents from "./documents";
export * as notifications from "./notifications";
export * as routing from "./routing";
export * as reports from "./reports";
export * as audit from "./audit";
