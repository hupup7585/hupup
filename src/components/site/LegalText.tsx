import type { LegalBlock } from "@/lib/legal-pages";
import { titleCase } from "@/lib/title-case";
import MarkedText from "@/components/MarkedText";

/** The Owner's legal page text (website plan item 69): headings (in Title Case: only the capitals change) and paragraphs, plain words. */
/** New plan A405: `marks` (docMarksOn, Terms only) shows **bold** and ==highlight==; false = the words as typed. */
export default function LegalText({ blocks, marks = false }: { blocks: LegalBlock[]; marks?: boolean }) {
  return (
    <>
      {blocks.map((b, i) => ("heading" in b ? <h2 key={i}>{titleCase(b.heading)}</h2> : <p key={i}><MarkedText text={b.paragraph} on={marks} /></p>))}
    </>
  );
}
