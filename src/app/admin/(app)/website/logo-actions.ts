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

/** Decided item W2: the Owner adds a website photo (PNG, JPG or WebP, at most 3 MB) with words saying what it shows. */
export async function uploadPhotoAction(form: FormData) {
  const owner = await requireOwner("/admin/website");
  if (owner.role !== "owner") redirect("/admin");
  const back = (m: string, ok: boolean) => redirect(`/admin/website?${ok ? "logoOk" : "logoErr"}=${encodeURIComponent(m)}#site-photos`);
  const alt = String(form.get("alt") ?? "").trim().replace(/\|/g, " ");
  if (!alt || alt.length > 150 || /[<>]/.test(alt)) back("Write plain words saying what the photo shows (up to 150 letters).", false);
  const file = form.get("photo");
  if (!(file instanceof File)) back("Choose a picture to upload.", false);
  const data = new Uint8Array(await (file as File).arrayBuffer());
  const { checkPictureFile, PHOTO_MAX_BYTES } = await import("@/lib/logo-upload");
  const checked = await checkPictureFile(data, PHOTO_MAX_BYTES, "Keep each photo under 3 MB.");
  if ("error" in checked) return back(checked.error, false);
  const { r2Put } = await import("@/lib/r2");
  const { randomUUID } = await import("node:crypto");
  const key = `catalog/photos/${randomUUID()}.${checked.type === "image/png" ? "png" : checked.type === "image/webp" ? "webp" : "jpg"}`;
  try {
    await r2Put(key, data, checked.type);
  } catch (e) {
    return back((e as Error).message, false);
  }
  const { getBaseSettings, saveSetting } = await import("@/lib/settings");
  const now = String(((await getBaseSettings()) as Record<string, unknown>).sitePhotos ?? "").trim();
  await saveSetting("sitePhotos" as never, `${now ? now + "\n" : ""}/api/catalog-photo/${key} | ${alt}` as never, owner.userId ?? null, "Website: photo added");
  // New plan P1-16: the picture's details for the media library (kept whether or not the library is shown)
  const { mediaLine, pictureSize } = await import("@/lib/media-library");
  const { todayISO } = await import("@/lib/dates");
  const size = pictureSize(data);
  const title = String(form.get("title") ?? "").trim().slice(0, 80) || alt.slice(0, 80);
  const details = String(((await getBaseSettings()) as Record<string, unknown>).siteMediaDetails ?? "").trim();
  const line = mediaLine({ url: `/api/catalog-photo/${key}`, type: checked.type, bytes: data.length, width: size?.width ?? null, height: size?.height ?? null, uploaded: todayISO(), title });
  await saveSetting("siteMediaDetails" as never, `${details ? details + "\n" : ""}${line}` as never, owner.userId ?? null, "Website: photo details");
  revalidatePath("/", "layout");
  back("Photo added.", true);
}

/** Decided item W2: the Owner takes a photo off the website (the stored file stays, as for the catalog photos). */
export async function removePhotoAction(form: FormData) {
  const owner = await requireOwner("/admin/website");
  if (owner.role !== "owner") redirect("/admin");
  const url = String(form.get("url") ?? "");
  const { getBaseSettings, saveSetting } = await import("@/lib/settings");
  const now = String(((await getBaseSettings()) as Record<string, unknown>).sitePhotos ?? "");
  const next = now.split("\n").filter((l) => l.split("|")[0].trim() !== url).join("\n");
  await saveSetting("sitePhotos" as never, next as never, owner.userId ?? null, "Website: photo removed");
  revalidatePath("/", "layout");
  redirect(`/admin/website?logoOk=${encodeURIComponent("Photo removed.")}#site-photos`);
}
