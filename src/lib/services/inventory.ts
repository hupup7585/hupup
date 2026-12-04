/**
 * Inventory service (Complete Rental p5 §3.2, CR-B17; Main proof part 1, Dec 3, 2026). Owns the physical stock: units
 * and their statuses and history, blocked dates, limited accessories, packages, cleaning buffers and unit care
 * (inspection). Availability (what is free on a day) is the availability service. Channels: Admin (Units, Catalog,
 * Stock Blocks, Deliveries), the phone line and the website through availability.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

// Units
export { syncQuantity, listUnits, addUnit, holdsUnits, setUnitStatus, assignUnits, releaseUnits, unitHistory } from "@/lib/units";
// Blocked dates
export { stockBlockProblem, addStockBlock, endStockBlock, currentStockBlocks } from "@/lib/stock-blocks";
// Limited accessories, packages and buffers
export { accessoryNeedsInEffect, accessoryIdsFor, accessoryCheck } from "@/lib/accessory-stock";
export { packagesInEffect, packageDemand, packageItemIdsFor, packageCheck } from "@/lib/packages";
export { rentalBuffersInEffect, bufferDaysFor } from "@/lib/rental-buffers";
// Unit care and inspection
export { recordCare, careStates, overdueUnitIds, awaitingInspection, awaitingCleaning } from "@/lib/unit-care";
