/**
 * Books Spec (Abraham, Dec 3, 2026) P2-9: a parent customer with child locations (a school district and its schools).
 * Books Options, "Customer Groups": one line each, "Parent = Child One; Child Two" (names as on the bookings and
 * invoices). Empty (today): no groups. Reports then shows each group's money paid in the dates and what its members
 * still owe on open invoices, with each member's line. Read only; customer records are not changed or merged.
 */
export function parseGroups(text: string): { groups: { parent: string; members: string[] }[]; error: string | null } {
  const groups: { parent: string; members: string[] }[] = [];
  const seen = new Map<string, string>();
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^(.{1,80}?)\s*=\s*(.+)$/.exec(l);
    if (!m) return { groups: [], error: `Write each line as Parent = Member; Member: "${l.slice(0, 40)}".` };
    const members = m[2].split(";").map((x) => x.trim()).filter(Boolean);
    if (!members.length) return { groups: [], error: `${m[1].trim()} has no members.` };
    for (const x of members) {
      const k = x.toLowerCase();
      if (seen.has(k)) return { groups: [], error: `${x} is in two groups (${seen.get(k)} and ${m[1].trim()}).` };
      seen.set(k, m[1].trim());
    }
    groups.push({ parent: m[1].trim(), members });
  }
  return { groups, error: null };
}

export async function groupReport(from: string, to: string) {
  const { booksOptionNow } = await import("@/lib/books-options");
  const { groups } = parseGroups(await booksOptionNow("booksCustomerGroups"));
  if (!groups.length) return null;
  const { db, schema } = await import("@/lib/db");
  const { and, gte, inArray, lte } = await import("drizzle-orm");
  const { openInvoices } = await import("@/lib/books");
  const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
  const entries = await db.select().from(schema.bookEntries).where(and(gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to), inArray(schema.bookEntries.kind, ["income", "deposit", "cancellation_fee", "refund"])));
  const orderIds = [...new Set(entries.map((e) => e.orderId).filter((x): x is number => x != null))];
  const orderCust = new Map<number, string>();
  if (orderIds.length) {
    const rows = await db.select({ id: schema.orders.id, customerId: schema.orders.customerId }).from(schema.orders).where(inArray(schema.orders.id, orderIds));
    const cids = [...new Set(rows.map((r) => r.customerId).filter((x): x is number => x != null))];
    const names = new Map(cids.length ? (await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(inArray(schema.customers.id, cids))).map((c) => [c.id, c.name]) : []);
    for (const r of rows) if (r.customerId) orderCust.set(r.id, names.get(r.customerId) ?? "");
  }
  const open = await openInvoices();
  return groups.map((g) => {
    const members = g.members.map((name) => {
      const k = norm(name);
      const paid = entries.filter((e) => norm(e.orderId ? orderCust.get(e.orderId) : e.party) === k).reduce((t, e) => t + (e.kind === "refund" ? -e.amountCents : e.amountCents), 0);
      const owed = open.filter((i) => norm(i.customerName) === k && i.balanceCents > 0).reduce((t, i) => t + i.balanceCents, 0);
      return { name, paidCents: paid, owedCents: owed };
    });
    return { parent: g.parent, members, paidCents: members.reduce((t, m) => t + m.paidCents, 0), owedCents: members.reduce((t, m) => t + m.owedCents, 0) };
  });
}
