import Link from "next/link";
import { asc } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { BOX56_CLIPS, CATEGORY_KINDS, CATEGORY_KIND_LABEL, LASER_ROLES, LASER_ROLE_LABEL, categoryKind, categoryTypeId, guessCategoryKind, guessLaserRole, parseItemTypes, typeDefs } from "@/lib/item-types";
import TypesForm from "./TypesForm";
import TypeListEditor from "./TypeListEditor";
import BookingWindowForm from "./BookingWindowForm";
import { PHONE_WINDOW_CONNECTED, parseWindowByCategory } from "@/lib/phone-booking-window";

const CLIP_LABEL: Record<(typeof BOX56_CLIPS)[number], string> = { jumping_balloon: "Jumping Balloon", laser_tag_set: "Laser Tag Set", paddle_boat: "Paddle Boat", paddle_boat_package: "Paddle Boat Package" };

export const dynamic = "force-dynamic";

/**
 * Catalog > Item types (Owner, Admin handoff Phase 4, Nov 27, 2026): what each category and laser tag item is, instead
 * of guessing from words in the names. Every choice starts at what the name gives today.
 */
export default async function ItemTypesPage() {
  await requireOwner("/admin/catalog/types");
  const [cats, prods, s] = await Promise.all([
    db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id)),
    db.select().from(schema.products).orderBy(asc(schema.products.sortOrder), asc(schema.products.id)),
    getSettings(),
  ]);
  const types = parseItemTypes((s as { itemTypes?: unknown }).itemTypes);
  const defs = typeDefs(types);
  const st = s as unknown as Record<string, unknown>;
  const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  const windowInitial = {
    months: str(st.phoneBookAheadMonths) || "3",
    days: str(st.phoneBookAheadDays),
    earliest: str(st.phoneBookEarliestDays) || "0",
    byCategory: Object.fromEntries(Object.entries(parseWindowByCategory(st.phoneBookWindowByCategory)).map(([id, r]) => [id, { months: str(r.months), days: str(r.days), earliest: str(r.earliest) }])),
  };
  return (
    <div className="w-full space-y-5">
      <div>
        <Link href="/admin/catalog" className="text-sm font-bold text-navy">&larr; Catalog</Link>
        <h1 className="text-2xl font-black sm:text-3xl">Item Types</h1>
        <p className="mt-1 text-sm text-muted">
          Until now the system worked out what an item is from words in its name (for example &ldquo;laser&rdquo;, &ldquo;maze&rdquo;, &ldquo;6&rdquo;). Here you can
          say it directly, so renaming an item never changes how it is booked. Each choice starts at what the name gives today; leave it as it is
          and nothing changes. New booking uses these now; the phone line and the prices still work it out from the names until they are
          connected to this list.
        </p>
      </div>
      {st.itemTypesLocked === true && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold" data-types-locked>
          Item types are locked in All Settings until the phone line and the prices read them. Saving is turned off; unlock them there to make changes.
        </p>
      )}
      <section className="space-y-3">
        <h2 className="text-xl font-black">The Types</h2>
        <p className="text-sm text-muted">
          Add, rename, reorder or turn off types. Each category below picks one. A type that works in a new way is marked
          &ldquo;Needs Claude to Connect&rdquo; and works like Other until then. The spoken names, the Box 56 clip, the add-ons and whether
          offers cover it are kept here now and are used once the phone line and the offers are connected to this list.
        </p>
        <TypeListEditor initial={defs} kinds={CATEGORY_KINDS.map((k) => ({ value: k, label: CATEGORY_KIND_LABEL[k] }))} clips={BOX56_CLIPS.map((c) => ({ value: c, label: CLIP_LABEL[c] }))} />
      </section>
      <h2 className="text-xl font-black">Each Category&rsquo;s Type</h2>
      <TypesForm>
        {cats.map((c) => {
          const guess = guessCategoryKind(c.name);
          const kind = categoryKind(c, types);
          const picked = categoryTypeId(c, types);
          const laser = kind === "laser_tag" || kind === "laser_addons";
          const items = prods.filter((p) => p.categoryId === c.id);
          return (
            <div key={c.id} className="card p-4" data-type-category={c.id}>
              <label className="block">
                <span className="label">{c.name}{!c.active ? " (Hidden)" : ""}</span>
                <select name={`cat:${c.id}`} defaultValue={picked} className="input">
                  {defs.filter((d) => d.on || d.id === picked).map((d) => (
                    <option key={d.id} value={d.id}>{d.name}{d.id === guess ? " (From the Name)" : ""}{d.on ? "" : " (Off)"}{d.worksLike === "new" ? " (Needs Claude to Connect)" : ""}</option>
                  ))}
                </select>
              </label>
              {laser && items.length > 0 && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {items.map((p) => {
                    const g = guessLaserRole(p.name, kind);
                    return (
                      <label key={p.id} className="block" data-type-product={p.id}>
                        <span className="label">{p.name}{!p.active ? " (Hidden)" : ""}</span>
                        <select name={`prod:${p.id}`} defaultValue={types.products[String(p.id)] ?? g} className="input">
                          {LASER_ROLES.map((r) => (
                            <option key={r} value={r}>{LASER_ROLE_LABEL[r]}{r === g ? " (From the Name)" : ""}</option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </TypesForm>
      <section className="space-y-3">
        <h2 className="text-xl font-black">Phone Booking Window</h2>
        <BookingWindowForm initial={windowInitial} categories={cats.map((c) => ({ id: c.id, name: c.name }))} connected={PHONE_WINDOW_CONNECTED} />
      </section>
    </div>
  );
}
