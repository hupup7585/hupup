"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan scanning (Dec 3, 2026): every action checks scanOn. Scans are records only (staff_entries "scan"). */
async function start(fd: FormData) {
  const me = await requireStaff(["owner", "secretary", "delivery"]);
  const lib = await import("@/lib/scan");
  // Admin deep audit (Dec 4, 2026): the Order Number box takes the order number people see (11001), as everywhere else
  // (before, it took the inside id, so a typed order number found the wrong order or none); an old plain id still works
  const orderId = (await import("@/lib/order-path")).orderIdFromParam(String(fd.get("orderId") ?? ""));
  const mode = String(fd.get("mode") ?? "out");
  const { orderNumber } = await import("@/lib/order-number");
  const q = (extra: Record<string, string>) => `/admin/scan?${new URLSearchParams({ ...(isDbId(orderId) ? { order: orderNumber(orderId) } : {}), mode, ...extra }).toString()}`;
  if (!lib.scanOn((await getSettings()) as unknown as Record<string, unknown>)) redirect(`/admin/scan?${msgQuery("Scanning is turned off in Settings.", "sm")}`);
  return { lib, who: { userId: me.userId ?? null, role: me.role }, orderId: isDbId(orderId) ? orderId : null, mode, q };
}
const fail = (lib: typeof import("@/lib/scan"), e: unknown) => {
  if (!(e instanceof lib.ScanError)) throw e;
  return e.message;
};

export async function scanAction(fd: FormData) {
  const { lib, who, orderId, mode, q } = await start(fd);
  let to: string;
  try {
    // record: scan writes a staff_entries "scan" row (Look Up writes nothing)
    const r = await lib.scan(String(fd.get("code") ?? ""), mode, orderId, who);
    to = q({ state: r.state, ...(r.scanId ? { last: String(r.scanId) } : {}), ...(mode === "view" && r.unit ? { code: r.unit.code } : {}) }) + `&${msgQuery(r.message, "sm")}`;
  } catch (e) {
    to = q({ state: "wrong" }) + `&${msgQuery(fail(lib, e), "sm")}`;
  }
  redirect(to);
}
export async function manualCountAction(fd: FormData) {
  const { lib, who, orderId, mode, q } = await start(fd);
  let m = "Count saved.";
  try {
    // record: manualCount writes a staff_entries "scan" row with the reason
    await lib.manualCount(orderId ?? 0, Number(fd.get("productId") || 0), Number(fd.get("qty") || 0), mode, String(fd.get("reason") ?? ""), who);
  } catch (e) {
    m = fail(lib, e);
  }
  redirect(q({}) + `&${msgQuery(m, "sm")}`);
}
export async function undoScanAction(fd: FormData) {
  const { lib, who, q } = await start(fd);
  const id = Number(fd.get("scanId") || 0);
  let m = "Scan undone.";
  try {
    // record: undoScan marks the staff_entries row removed (kept)
    await lib.undoScan(isDbId(id) ? id : 0, who);
  } catch (e) {
    m = fail(lib, e);
  }
  redirect(q({}) + `&${msgQuery(m, "sm")}`);
}
export async function importBarcodesAction(fd: FormData) {
  const { lib, who } = await start(fd);
  let m: string;
  try {
    // record: importBarcodes writes staff_entries "unit_barcode" rows and auditLog "scan.barcodes"
    const r = await lib.importBarcodes(String(fd.get("lines") ?? ""), who);
    m = `${r.saved} barcode${r.saved === 1 ? "" : "s"} matched.${r.unknown.length ? ` No unit with the code: ${r.unknown.slice(0, 10).join(", ")}.` : ""}`;
  } catch (e) {
    m = fail(lib, e);
  }
  redirect(`/admin/scan/labels?${msgQuery(m, "sm")}`);
}
