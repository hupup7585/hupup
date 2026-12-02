import { describe, expect, it } from "vitest";
import { parseUploadCsv, slotForFile } from "@/lib/upload-map";

/* New plan 3F item 7 (Abraham, Dec 2, 2026): many recordings at once, with a CSV that names which file goes into
   which slot; without a CSV row, the file name decides, as before. */
const slots = [
  { key: "street:acres_road", label: "Streets - Acres Road", text: "Acres Road", lookup: "Acres Road" },
  { key: "book_back", label: "Go back line", text: "To go back, press star." },
];

describe("Upload many recordings", () => {
  it("reads file, slot rows; skips the header; allows quotes", () => {
    const m = parseUploadCsv('file,slot\n"take 1.mp3",book_back\nTAKE2.WAV, Streets - Acres Road\n\n');
    expect(m.get("take 1.mp3")).toBe("book_back");
    expect(m.get("take2.wav")).toBe("Streets - Acres Road");
    expect(m.size).toBe(2);
  });
  it("the CSV decides first, by key or by name; otherwise the file name matches as before", () => {
    const csv = parseUploadCsv("take 1.mp3,book_back\ntake2.wav,Streets - Acres Road\nbad.mp3,nope");
    expect(slotForFile("take 1.mp3", slots, csv)?.key).toBe("book_back");
    expect(slotForFile("TAKE2.wav", slots, csv)?.key).toBe("street:acres_road");
    expect(slotForFile("bad.mp3", slots, csv)).toBeNull();
    expect(slotForFile("Acres Road.mp3", slots)?.key).toBe("street:acres_road");
    expect(slotForFile("unknown.mp3", slots)).toBeNull();
  });
});
