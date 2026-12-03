import { requireOwner } from "@/lib/auth";
import { listCatalog } from "@/lib/service-catalog";
import ServicesList from "./ServicesList";

export const dynamic = "force-dynamic";
export const metadata = { title: "Services · Hup Up Attractions", robots: { index: false } };

/**
 * The Services list (Abraham, Nov 30, 2026, 10:38 PM ET): Owner only. Services that can be added to any order (for
 * example Delivery or Setup), each with its price, taxable yes or no, and on or off. Every service that is on shows in
 * Add Service on the order page and on Edit Order, with its price.
 */
export default async function ServicesPage() {
  await requireOwner("/admin/services");
  const rows = await listCatalog();
  return (
    <div className="w-full" data-services-page>
      <h1 className="text-2xl font-black sm:text-3xl">Services</h1>
      <p className="mb-5 mt-1 text-muted">
        Services staff can add to any order, for example Setup. Each has a price and is taxable or not. Turned off, it no longer shows in Add Service; orders that already
        have it keep the price they were given. A service is never deleted.
      </p>
      {/* Setup (Abraham, Dec 1, 2026): the boxes on New booking and the pay page follow the service named "Setup" */}
      <p className="mb-5 text-sm text-muted" data-services-setup-note>
        The service whose name has the word Setup is also offered as a Setup box on New booking and on the customer&rsquo;s pay page, at its price for the first item, plus the
        additional item price for each additional item and, outside Kiryas Joel, the outside KJ extra. Rename it without the word Setup, or turn it off, and the box is not shown.
      </p>
      <ServicesList rows={rows.map((r) => ({ id: r.id, name: r.name, priceCents: r.priceCents, additionalPriceCents: r.additionalPriceCents, outsideKjExtraCents: r.outsideKjExtraCents, taxable: r.taxable, active: r.active }))} />
    </div>
  );
}
