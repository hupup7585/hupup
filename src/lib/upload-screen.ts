/**
 * WF-75 (register proof pass, Dec 3, 2026): a basic screen for uploaded files, behind uploadScreenOn (Off by
 * default). Not a full virus scanner (none is free for us to run on Vercel); it refuses the things a rental business
 * never needs to receive and that carry most attacks:
 * programs (Windows .exe/.dll, Linux, Mac), scripts that start with "#!", the standard EICAR test file, web pages or
 * pictures with a <script> inside, PDFs that run code (/JavaScript, /Launch, /EmbeddedFile), and Office files with
 * macros (vbaProject.bin). It runs on Admin uploads: Inbox attachments, receipts in Books, and tax-exempt
 * certificates. A refused file is not saved; the reason is shown and written to the problems log.
 */
import { getSettings } from "@/lib/settings";

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
export const SCREEN_REFUSED = (why: string) => `This file was refused by the upload check (${why}). Send a PDF or a photo instead.`;

/** Why these bytes are refused, or null. `first` = this is the start of the file (program headers are checked). */
export function screenBytes(b: Uint8Array, first = true): string | null {
  const head = (n: number) => Buffer.from(b.subarray(0, n));
  if (first) {
    if (b[0] === 0x4d && b[1] === 0x5a) return "a Windows program";
    if (head(4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return "a Linux program";
    const m = head(4).toString("hex");
    if (["feedface", "feedfacf", "cefaedfe", "cffaedfe", "cafebabe"].includes(m)) return "a Mac program";
    if (b[0] === 0x23 && b[1] === 0x21) return "a script";
  }
  const text = Buffer.from(b).toString("latin1");
  if (text.includes(EICAR)) return "a virus test file";
  if (/<script[\s>]/i.test(text)) return "a page with a script";
  if (/%PDF-/.test(text.slice(0, 1024)) && /\/(JavaScript|Launch|EmbeddedFile)\b/.test(text)) return "a PDF that runs code";
  if (text.includes("vbaProject.bin")) return "an Office file with macros";
  return null;
}

export async function uploadScreenOn(): Promise<boolean> {
  return ((await getSettings().catch(() => null)) as Record<string, unknown> | null)?.uploadScreenOn === true;
}

/** The check used by the upload paths: null while the switch is Off or the file passes; else the message to show. */
export async function screenUpload(b: Uint8Array, where: string, first = true): Promise<string | null> {
  if (!(await uploadScreenOn())) return null;
  const why = screenBytes(b, first);
  if (!why) return null;
  await (await import("@/lib/error-log")).logProblem(`Upload refused (${where})`, why).catch(() => null);
  return SCREEN_REFUSED(why);
}
