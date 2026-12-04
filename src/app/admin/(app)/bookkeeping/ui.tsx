import { formatMoney } from "@/lib/money";
import { METHODS, ownBookMethods } from "@/lib/books";

/** Small shared pieces for the Bookkeeping screens (server components, plain forms). */

export const money = (c: number) => (c < 0 ? `-${formatMoney(-c)}` : formatMoney(c));

/** A labeled field; `hint` is a short line under it saying what to type (for a representative using the books). */
export function Field({ label, children, wide, hint }: { label: string; children: React.ReactNode; wide?: boolean; hint?: string }) {
  return (
    <label className={`block min-w-0 text-sm ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block font-semibold text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted" data-field-hint>{hint}</span>}
    </label>
  );
}

export function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6">{children}</div>;
}

/** "How to use this page": numbered steps at the top of each Bookkeeping page. */
export function Steps({ steps }: { steps: string[] }) {
  return (
    <section className="card mb-5 border-l-4 border-navy p-5" data-book-steps>
      <h2 className="mb-2 text-base font-bold">How to Use This Page</h2>
      <ol className="grid list-decimal gap-x-8 gap-y-1 pl-5 text-sm md:grid-cols-2 2xl:grid-cols-3">
        {steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
    </section>
  );
}

export function Card({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="card mb-5 min-w-0 p-5">
      <h2 className="mb-1 text-lg font-bold">{title}</h2>
      {note && <p className="mb-3 text-sm text-muted">{note}</p>}
      {!note && <div className="mb-2" />}
      {children}
    </section>
  );
}

/** The Owner's own payment methods for Bookkeeping (General settings > Payment Methods; none set = none). */
export async function ownMethodOptions() {
  const { parseMethods } = await import("@/lib/payment-methods");
  const { getSettings } = await import("@/lib/settings");
  return ownBookMethods(parseMethods((await getSettings()).paymentMethodList));
}

/** The order page's record methods the Owner turned off (or hid from Bookkeeping); none set = none. */
export async function recordMethodsOff(): Promise<string[]> {
  const { parseMethods, RECORD_KEYS } = await import("@/lib/payment-methods");
  const { getSettings } = await import("@/lib/settings");
  const list = parseMethods((await getSettings()).paymentMethodList);
  return RECORD_KEYS.filter((k) => !list.some((m) => m.key === k && m.on && m.shows.includes("bookkeeping")));
}

export async function MethodSelect({ defaultValue }: { defaultValue?: string }) {
  const own = await ownMethodOptions();
  return (
    <select aria-label="Payment Method" name="method" defaultValue={defaultValue ?? ""} className="input">
      <option value="">Choose How It Was Paid</option>
      {METHODS.map((m) => (
        <option key={m} value={m}>
          {m === "zelle" ? "Zelle" : m[0].toUpperCase() + m.slice(1)}
        </option>
      ))}
      {own.map((m) => (
        <option key={m.value} value={m.value} data-own-method>
          {m.label}
        </option>
      ))}
    </select>
  );
}

export function CategorySelect({ categories, name = "category", defaultValue }: { categories: string[]; name?: string; defaultValue?: string }) {
  return (
    <select aria-label="Category" name={name} defaultValue={defaultValue ?? ""} className="input">
      <option value="">Choose a Category</option>
      {categories.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

/**
 * Books #2 (Dec 4, 2026), Books Options "Receipt Camera", off to start: "" the file picker (today; phones offer the
 * camera there too); "expense" the receipt on Add Expense opens the back camera first; "all" every Books file field does.
 */
export async function FileInput({ expense = false }: { expense?: boolean } = {}) {
  const mode = await (await import("@/lib/books-dec4")).receiptCameraMode();
  const camera = mode === "all" || (mode === "expense" && expense);
  return <input type="file" name="file" accept={camera ? "image/*" : "application/pdf,image/*"} {...(camera ? { capture: "environment" as const, "data-receipt-camera": "" } : {})} className="input py-2 text-sm" />;
}

export function Table({ head, rows, empty, minWidth = 640 }: { head: string[]; rows: React.ReactNode[][]; empty: string; minWidth?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead>
          <tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-bg">
              {r.map((c, j) => (
                <td key={j} className="td">{c}</td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="py-6 text-center text-muted">{empty}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Save({ label = "Save" }: { label?: string }) {
  return <button className="btn-dark">{label}</button>;
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-sm font-semibold text-muted">{label}</div>
      <div className="text-2xl font-black">{value}</div>
      {note && <div className="text-xs text-muted">{note}</div>}
    </div>
  );
}
