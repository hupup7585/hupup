import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { bad, ok, staffRoute } from "@/lib/api-v1";
import { customerView } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * New plan WF-8: GET /api/v1/staff/customers/{id}, one customer and their last 50 orders (number, status, day). Office
 * keys with the Customers tick only; never a customer login. Read only.
 */
const handler = staffRoute<{ id: string }>("customers:read", async (_c, _req, { id }) => {
  const customerId = Number(id);
  if (!isDbId(customerId)) return bad("customer not found", 404);
  const [cu] = await db.select().from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  if (!cu) return bad("customer not found", 404);
  const orders = await db
    .select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate })
    .from(schema.orders)
    .where(eq(schema.orders.customerId, customerId))
    .orderBy(desc(schema.orders.eventDate), desc(schema.orders.id))
    .limit(50);
  return ok({ customer: customerView(cu, orders) });
});

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handler(req, ctx);
}
