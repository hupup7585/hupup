import { titleCase } from "@/lib/title-case";
import { jsonLdHtml } from "@/lib/json-ld";

/**
 * Ideas list Website #1, #3, #5 and #17 on one item page (each Off by default; nothing shows while Off):
 * more photos and videos, the free-days calendar, the compare link, and the product details for Google.
 */
type Item = { id: number; name: string; slug: string; description: string; imageUrl: string | null; priceCents: number };
/** Everything the extras need, loaded before the page draws (the page itself stays a plain component). */
export async function itemIdeasData(s: Record<string, unknown>, item: Item, price: string | null) {
  const W = await import("@/lib/web-ideas");
  const cal = W.calendarWords(s);
  const grid = cal ? W.monthGrid(W.calendarDays(W.calendarMonths(s))) : [];
  const free: Map<string, "free" | "booked"> = cal ? await W.freeDays(item.id, grid.flatMap((g) => g.weeks.flat()).filter((d): d is string => Boolean(d))) : new Map();
  return { item, gallery: W.itemGallery(s, item.name), cal, grid, free, cmp: W.compareWords(s), wait: (await import("@/lib/web-ideas-4")).waitlistWords(s), schema: W.productSchema(s, item, price, item.priceCents, (await import("@/lib/config")).config.siteUrl()) };
}

export default function ItemIdeas({ d }: { d: Awaited<ReturnType<typeof itemIdeasData>> }) {
  const { item, gallery, cal, grid, free, cmp, wait, schema } = d;
  const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  return (
    <>
      {schema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(schema) }} />}
      {gallery.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3" data-item-gallery>
          {gallery.map((g, i) =>
            g.video ? (
              <video key={g.url} src={g.url} controls preload="none" playsInline className="aspect-[4/3] w-full rounded-xl bg-black object-cover" aria-label={`${item.name} video ${i + 1}`} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={g.url} src={g.url} alt={`${item.name}, set up at an event (photo ${i + 1})`} loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" />
            ),
          )}
        </div>
      )}
      {cal && (
        <section className="mt-8 rounded-2xl border border-hu-deep/10 bg-white p-5" data-item-calendar>
          <h2 className="text-2xl font-extrabold">{titleCase(cal.heading)}</h2>
          {grid.map((g) => (
            <div key={g.month} className="mt-4">
              <p className="font-bold">{monthName(g.month)}</p>
              <table className="mt-2 w-full table-fixed text-center text-sm">
                <thead>
                  <tr>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <th key={d} scope="col" className="font-semibold opacity-70">{d}</th>)}</tr>
                </thead>
                <tbody>
                  {g.weeks.map((w, i) => (
                    <tr key={i}>
                      {Array.from({ length: 7 }, (_, k) => w[k] ?? null).map((d, k) => {
                        if (!d) return <td key={k} />;
                        const v = free.get(d);
                        return (
                          <td key={d} className="p-0.5">
                            <span className={`block rounded-lg py-1 ${v === "free" ? "bg-hu-tint font-bold" : "line-through opacity-50"}`} data-day={d} data-day-state={v} title={v === "free" ? cal.free : cal.booked}>
                              {Number(d.slice(8))}
                              <span className="sr-only"> {v === "free" ? cal.free : cal.booked}</span>
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p className="mt-3 text-sm opacity-80">{cal.note}</p>
          {wait && [...free.values()].includes("booked") && (
            <p className="mt-2" data-waitlist-link>
              <a className="font-bold underline" href={`/waitlist?p=${item.id}`}>{titleCase(wait.link)}</a>
            </p>
          )}
        </section>
      )}
      {cmp && (
        <p className="mt-6" data-compare-link>
          <a className="font-bold underline" href={`/compare?i=${encodeURIComponent(item.slug)}`}>{titleCase(cmp.link)}</a>
        </p>
      )}
    </>
  );
}
