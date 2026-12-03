"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";

/** WB-51: the Owner uploads the website logo (PNG, JPG or WebP, at most 1 MB); every change is in the history. */
export async function uploadLogoAction(form: FormData) {
  const owner = await requireOwner("/admin/website");
  if (owner.role !== "owner") redirect("/admin");
  const file = form.get("logo");
  const back = (m: string, ok: boolean) => redirect(`/admin/website?${ok ? "logoOk" : "logoErr"}=${encodeURIComponent(m)}#logo-upload`);
  if (!(file instanceof File)) back("Choose a picture to upload.", false);
  const data = new Uint8Array(await (file as File).arrayBuffer());
  const { checkLogoFile } = await import("@/lib/logo-upload");
  const checked = await checkLogoFile(data);
  if ("error" in checked) return back(checked.error, false);
  const { r2Put } = await import("@/lib/r2");
  const { randomUUID } = await import("node:crypto");
  const key = `catalog/logo/${randomUUID()}.${checked.type === "image/png" ? "png" : checked.type === "image/webp" ? "webp" : "jpg"}`;
  try {
    await r2Put(key, data, checked.type);
  } catch (e) {
    return back((e as Error).message, false);
  }
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("siteLogoUploaded" as never, `/api/catalog-photo/${key}` as never, owner.userId ?? null, "Website: logo uploaded");
  revalidatePath("/", "layout");
  back("Logo uploaded.", true);
}
