/**
 * Deep check AD-10 (Abraham, Q55; Dec 2, 2026, 8:40 PM ET): the simpler Staff page (with Lift Sign-In Lock and Can
 * Refund). staffPageVersion: "full" (default, today's page; the simpler one with ?new=1), "simple" (the simpler page
 * opens; the full one with ?new=0) or "per_person" (the simpler page for the people named in staffPageSimpleFor, by
 * name or staff id, comma separated). The Owner with no staff row counts as "owner".
 */
export function useSimpleStaffPage(st: Record<string, unknown>, me: { id: number | null; name: string | null }, query?: string): boolean {
  if (query === "1") return true;
  if (query === "0") return false;
  const v = st.staffPageVersion;
  if (v === "simple") return true;
  if (v !== "per_person") return false;
  const list = String(st.staffPageSimpleFor ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const keys = [me.id ? String(me.id) : "owner", (me.name ?? "").trim().toLowerCase()].filter(Boolean);
  return keys.some((k) => list.includes(k));
}
