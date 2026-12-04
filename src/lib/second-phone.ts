/**
 * A43 (Complete Rental System checklist p.24): text more than one number per customer. Today a customer's extra phone
 * (Customer > More Contacts, when that is on) is only stored, and a text from it starts a new customer. With Settings
 * "Texts: a Customer's Extra Phones" (secondPhoneTextsOn, Off) on: a text from a saved extra phone is filed under that
 * customer (no new customer), a reply to it is saved on the same customer, and each extra phone on the customer's page
 * has a Texts link to its conversation in Messages. Nothing is sent by itself.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export function secondPhoneTextsOn(s: Record<string, unknown>): boolean {
  return (s.secondPhoneTextsOn === true || s.secondPhoneTextsOn === "true") && s.customerContactsOn === true;
}

/** The customer who saved this number as an extra phone (the oldest one, if several did; removed ones skipped), or null. */
export async function customerBySecondPhone(phone: string): Promise<number | null> {
  const [row] = await db
    .select({ customerId: schema.customerContacts.customerId })
    .from(schema.customerContacts)
    .where(and(eq(schema.customerContacts.kind, "phone"), eq(schema.customerContacts.value, phone), isNull(schema.customerContacts.removedAt))) // audit Dec 4: a removed phone no longer counts
    .orderBy(schema.customerContacts.id)
    .limit(1);
  return row?.customerId ?? null;
}
