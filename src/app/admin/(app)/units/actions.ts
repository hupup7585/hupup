"use server";

import { redirect } from "next/navigation";
import { msgQuery } from "@/lib/url-message";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireOwner } from "@/lib/auth";
import { UNIT_STATUSES, type UnitStatus } from "@/lib/db/schema";
import { addUnit, setUnitStatus } from "@/lib/units";

const dollars = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/[$,\s]/g, ""));
  return String(v ?? "").trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

/** Deep check Nov 29 S43: the units code's own messages show as written; a database error never shows its raw text. */
function plainError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return /failed query|syntax error|violates|relation |column |duplicate key|connect/i.test(msg) ? "Could not save. Please try again." : msg;
}

export async function addUnitAction(fd: FormData) {
  const staff = await requireAdmin();
  let m: string;
  try {
    const u = await addUnit(
      {
        productId: Number(fd.get("productId")),
        code: String(fd.get("code") ?? ""),
        serial: String(fd.get("serial") ?? ""),
        model: String(fd.get("model") ?? ""),
        purchaseDate: String(fd.get("purchaseDate") ?? ""),
        purchasePriceCents: dollars(fd.get("purchasePrice")),
        replacementValueCents: dollars(fd.get("replacementValue")),
        condition: String(fd.get("condition") ?? "good"),
        location: String(fd.get("location") ?? ""),
        notes: String(fd.get("notes") ?? ""),
      },
      { userId: staff.userId, role: staff.role },
    );
    m = `Unit ${u.code} added.${u.missingUnits.length ? ` Still without a unit of this item: ${u.missingUnits.slice(0, 10).join(", ")}${u.missingUnits.length > 10 ? "..." : ""}. Add more units or change those bookings.` : ""}`;
  } catch (e) {
    m = /unique|duplicate/i.test(String(e)) ? "That unit ID is already used." : plainError(e);
  }
  revalidatePath("/admin/units");
  redirect(`/admin/units?${msgQuery(m)}`);
}

export async function unitStatusAction(fd: FormData) {
  const staff = await requireAdmin();
  const status = String(fd.get("status")) as UnitStatus;
  let m: string;
  try {
    // WF-109 (Main proof part 1): Cleaning and Retired too, only while extraUnitStatusesOn is on
    const { allowedUnitStatuses } = await import("@/lib/stock-statuses");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (!UNIT_STATUSES.includes(status) && !allowedUnitStatuses(st).includes(status)) throw new Error("Choose a status.");
    const r = await setUnitStatus(Number(fd.get("unitId")), status, String(fd.get("reason") ?? ""), { userId: staff.userId, role: staff.role });
    m = r.conflicts.length ? `Saved. No other unit is free for: ${r.conflicts.join(", ")}. You were emailed.` : "Saved.";
  } catch (e) {
    m = plainError(e);
  }
  revalidatePath("/admin/units");
  redirect(`/admin/units?${msgQuery(m)}`);
}

/** Deep check A-17: record a cleaning, an inspection or a repair on a unit (Owner and Secretary). */
export async function recordCareAction(fd: FormData) {
  const staff = await requireAdmin();
  const unitId = Number(fd.get("unitId"));
  let m: string;
  if (!Number.isInteger(unitId) || unitId <= 0) redirect(`/admin/units?${msgQuery("Unit not found.")}`);
  try {
    const { recordCare } = await import("@/lib/unit-care");
    await recordCare(unitId, String(fd.get("kind")) as never, String(fd.get("note") ?? ""), staff.userId ?? null, String(fd.get("day") ?? ""), fd.getAll("step").map(String)); // Admin idea #4: ticked cleaning steps
    m = "Saved.";
  } catch (e) {
    m = plainError(e);
  }
  revalidatePath("/admin/units");
  redirect(`/admin/units?unit=${Number.isInteger(unitId) ? unitId : ""}&${msgQuery(m)}`);
}

/** New plan (Website-First p.6): the Owner blocks some of an item's units for a range of days (Owner only). */
export async function addStockBlockAction(fd: FormData) {
  const owner = await requireOwner("/admin/units");
  const { addStockBlock } = await import("@/lib/stock-blocks");
  const r = await addStockBlock(
    { productId: Number(fd.get("productId")), qty: Number(fd.get("qty")), fromDate: String(fd.get("fromDate") ?? ""), toDate: String(fd.get("toDate") ?? ""), reason: String(fd.get("reason") ?? "") },
    owner.userId ?? null,
  ).catch((e) => ({ ok: false as const, message: plainError(e) }));
  revalidatePath("/admin/units");
  redirect(`/admin/units?${msgQuery(r.ok ? "Blocked dates saved." : r.message)}`);
}

export async function endStockBlockAction(fd: FormData) {
  const owner = await requireOwner("/admin/units");
  const { endStockBlock } = await import("@/lib/stock-blocks");
  const ok = await endStockBlock(Number(fd.get("blockId")), owner.userId ?? null).catch(() => false);
  revalidatePath("/admin/units");
  redirect(`/admin/units?${msgQuery(ok ? "Block ended. Those units count as in stock again." : "That block was already ended.")}`);
}

/** New plan WF-5-4: spare units kept back per item (Owner only). Saved as "item ID: units" lines; 0 or blank = none. */
export async function saveStockBuffersAction(fd: FormData) {
  const owner = await requireOwner("/admin/units");
  const lines: string[] = [];
  for (const [k, v] of fd.entries()) {
    const id = /^buffer_(\d+)$/.exec(k)?.[1];
    const n = Math.floor(Number(String(v).trim() || "0"));
    if (id && Number.isFinite(n) && n > 0) lines.push(`${id}: ${Math.min(1000, n)}`);
  }
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("stockBuffers", lines.join("\n"), owner.userId ?? null, "Equipment Units, spare units kept back");
  revalidatePath("/admin/units");
  redirect(`/admin/units?${msgQuery("Spare units saved.")}`);
}
