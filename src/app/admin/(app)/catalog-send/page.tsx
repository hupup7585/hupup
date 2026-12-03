import { requireOwner } from "@/lib/auth";
import { catalogHistory, currentCatalog } from "@/lib/catalog-pdf";
import { getSettings } from "@/lib/settings";
import CatalogPdf from "../catalog/CatalogPdf";
import PhotoUpload from "../catalog/PhotoUpload";
import CatalogEmailForm from "./CatalogEmailForm";
import CatalogTextItems from "./CatalogTextItems";
import { CATALOG_EMAIL_BODY_DEFAULT, CATALOG_EMAIL_SUBJECT_DEFAULT, parseCatalogTextItems } from "@/lib/catalog-send";

/**
 * What callers get when they ask for the catalog (Abraham, Nov 17, 2026): the PDF for email and the two pictures for
 * text, on their own page in the side menu so Catalog holds only categories and items.
 */
export default async function CatalogSendPage() {
  await requireOwner("/admin/catalog-send");
  const pdf = await currentCatalog();
  const history = await catalogHistory();
  const stamp = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const settings = await getSettings();
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Catalog Email &amp; Text</h1>
      <p className="mb-5 mt-1 text-muted">What a caller gets after asking for the catalog (phone key 8): the PDF by email, the pictures by text.</p>
      <CatalogPdf
        current={
          pdf
            ? {
                id: pdf.id,
                fileName: pdf.fileName,
                sizeMb: (pdf.sizeBytes / 1024 / 1024).toFixed(1),
                uploaded: pdf.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }),
              }
            : null
        }
        history={history.filter((h) => h.id !== pdf?.id).map((h) => ({ id: h.id, fileName: h.fileName, sizeMb: (h.sizeBytes / 1024 / 1024).toFixed(1), uploaded: stamp(h.createdAt) }))}
      />
      <section className="card mb-5 p-5">
        <h2 className="text-xl font-black">Catalog Email</h2>
        <CatalogEmailForm
          name={String(settings.catalogName ?? "")}
          auto={settings.catalogAutoAttach !== false}
          subject={String(settings.catalogEmailSubjectText ?? "").trim() || CATALOG_EMAIL_SUBJECT_DEFAULT}
          body={String(settings.catalogEmailBodyText ?? "").trim() || CATALOG_EMAIL_BODY_DEFAULT}
        />
      </section>
      <section className="card mb-5 p-5" data-catalog-text-pictures>
        <h2 className="text-xl font-black">Catalog by Text (Photos)</h2>
        {String(settings.catalogTextMissingAt ?? "") && !parseCatalogTextItems(settings.catalogTextItems).length && (
          <p className="mt-2 rounded-xl bg-[#FFE6E4] p-3 text-sm font-semibold text-[#B3261E]" data-catalog-missing>
            A customer asked for the catalog by text on {new Date(String(settings.catalogTextMissingAt)).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "full", timeStyle: "short" })}, but no catalog photos are uploaded, so nothing was sent. Add the photos below.
          </p>
        )}
        <p className="mb-3 mt-1 text-sm text-muted">A caller who asks for the catalog by text gets each photo in its own message, with its own text, in this order (up to 10). JPG, PNG or WebP, under 4 MB. No photos here: the photo of each item in Catalog is sent instead, in the catalog order; with no photos at all, nothing is sent and a warning shows here.</p>
        <CatalogTextItems initial={parseCatalogTextItems(settings.catalogTextItems)} />
      </section>
    </div>
  );
}
