"use client";
import { useRef, useState } from "react";
import { MAX_PHOTOS, MAX_PHOTO_BYTES_TOTAL } from "@/lib/inquiry-photos";

/** Shrinks one photo to at most 1600 pixels as a JPEG in the browser (a phone photo is often 3 to 8 MB). */
async function shrink(file: File): Promise<File> {
  if (file.size <= 700 * 1024) return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/**
 * Audit Dec 3 (customer photos, switch siteInquiryPhotosOn, Off): the photos are made smaller before the form is sent,
 * so a phone photo never makes the whole inquiry fail on the size limit; still too many or too big = the box is
 * cleared and the Owner's "too big" words show (the server checks again).
 */
export default function InquiryPhotoField({ className, invalid, tooBig }: { className: string; invalid?: boolean; tooBig: string }) {
  const [err, setErr] = useState(false);
  const pick = useRef(0); // audit Dec 4: only the latest pick counts (a slow earlier one never overwrites it)
  return (
    <>
      <input
        type="file"
        name="xPhotos"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className={className}
        aria-invalid={invalid || err || undefined}
        onChange={async (e) => {
          const input = e.currentTarget;
          const mine = ++pick.current;
          const picked = [...(input.files ?? [])];
          setErr(false);
          if (!picked.length) return;
          const small = picked.length > MAX_PHOTOS ? [] : await Promise.all(picked.map(shrink));
          if (mine !== pick.current) return;
          const total = small.reduce((n, f) => n + f.size, 0);
          if (!small.length || total > MAX_PHOTO_BYTES_TOTAL) {
            input.value = "";
            setErr(true);
            return;
          }
          try {
            const dt = new DataTransfer();
            small.forEach((f) => dt.items.add(f));
            input.files = dt.files;
          } catch {
            /* an old browser keeps the originals; the server still checks */
          }
        }}
      />
      {err && <span role="alert" className="mt-1 block font-normal text-red-700" data-inquiry-photos-error>{tooBig}</span>}
    </>
  );
}
