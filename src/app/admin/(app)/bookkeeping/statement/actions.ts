"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { BooksError, requireBooksWrite } from "@/lib/books";
import { msgQuery } from "@/lib/url-message";

/** Books B-27: Email Statement, only once Abraham approves the words (Settings, New Plan Words). Owner and Secretary. */
export async function sendStatementEmailAction(fd: FormData) {
  const name = String(fd.get("c") ?? "").slice(0, 200);
  const back = `/admin/bookkeeping/statement?c=${encodeURIComponent(name)}`;
  let msg: string;
  try {
    const s = await requireBooksWrite();
    if (s.role !== "owner" && s.role !== "secretary") throw new BooksError("Only the Owner or the Secretary can email a statement.");
    const { sendStatementEmail } = await import("@/lib/invoices");
    const r = await sendStatementEmail(name, s.userId ?? null);
    const when = r.held?.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", hour: "numeric", minute: "2-digit" });
    msg = r.held ? `It is Shabbos or Yom Tov: the statement goes to ${r.to} by itself ${when}.` : `Statement emailed to ${r.to}.`;
  } catch (e) {
    if (!(e instanceof BooksError)) console.error("statement email failed", e);
    msg = `Not sent: ${e instanceof BooksError ? e.message : "something went wrong. Please try again."}`;
  }
  revalidatePath("/admin/bookkeeping/statement");
  redirect(`${back}&${msgQuery(msg, "se")}`);
}
