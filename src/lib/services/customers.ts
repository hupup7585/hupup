/**
 * Customers service (plan row 29: WF-1, WF-2, CR-1). Owns the customer record: find or create by phone, extra
 * contacts and type, the note, standing discounts, the timeline and duplicates. Channels: the phone line (caller
 * lookup), Admin (Customers, New Booking), the website booking and /api/v1/staff/customers.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

export { upsertCustomer } from "@/lib/orders";
export { listContacts, addContact, removeContact, setCustomerType } from "@/lib/customer-contacts";
export { saveCustomerNote, customerNotesFor } from "@/lib/customer-note";
export { discountForOrder, discountForPhone } from "@/lib/customer-discounts";
export { moreTimeline } from "@/lib/customer-timeline";
export { findDuplicateCustomers, mergeCustomers } from "@/lib/duplicate-customers";
