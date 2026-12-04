"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { invoiceSender, requireBooks } from "@/lib/books";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan quotes (Dec 3, 2026): every action checks quoteToolsOn and the Books access of the quote page. Nothing is sent. */
async function start(fd: FormData) {
  const me = (await invoiceSender()) ?? (await requireBooks());
  const lib = await import("@/lib/quote-tools");
  const id = Number(fd.get("quoteId") || 0);
  const back = isDbId(id) ? `/admin/quote-tools?id=${id}` : "/admin/quote-tools";
  if (!lib.quoteToolsOn((await getSettings()) as unknown as Record<string, unknown>)) redirect(`${back}${back.includes("?") ? "&" : "?"}${msgQuery("Quote Tools are turned off in Settings.", "qm")}`);
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: string, fn: () => Promise<unknown>) => {
    let m = ok;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof lib.QuoteToolError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    revalidatePath("/admin/quote-tools");
    redirect(`${back}${back.includes("?") ? "&" : "?"}${msgQuery(m, "qm")}`);
  };
  return { lib, who, id, run };
}

export async function quoteEventAction(fd: FormData) {
  const { lib, who, id, run } = await start(fd);
  // record: recordEvent writes staff_entries "quote_event" and auditLog "quote.event"
  await run("Recorded.", () => lib.recordEvent(id, String(fd.get("event") ?? ""), String(fd.get("note") ?? ""), who));
}
export async function quoteGroupAction(fd: FormData) {
  const { lib, who, id, run } = await start(fd);
  const others = String(fd.get("others") ?? "").split(/[\s,]+/).map((s) => Number(s.replace(/^Q-?/i, ""))).filter((n) => isDbId(n));
  // record: groupOptions writes staff_entries "quote_group" and auditLog "quote.options"
  await run("Options grouped.", () => lib.groupOptions([id, ...others], String(fd.get("label") ?? ""), who));
}
export async function quoteChooseAction(fd: FormData) {
  const { lib, who, run } = await start(fd);
  const g = Number(fd.get("groupId") || 0), pick = Number(fd.get("pick") || 0);
  // record: chooseOption updates the group and records "accepted"
  await run("Choice recorded.", () => lib.chooseOption(isDbId(g) ? g : 0, isDbId(pick) ? pick : 0, who));
}
export async function quoteOptionalAction(fd: FormData) {
  const { lib, who, id, run } = await start(fd);
  const ids = fd.getAll("line").map(Number).filter((n) => isDbId(n));
  // record: setOptional writes staff_entries "quote_optional" and auditLog "quote.optional"
  await run("Optional lines saved.", () => lib.setOptional(id, ids, who));
}
export async function quoteMoveAction(fd: FormData) {
  const { lib, who, id, run } = await start(fd);
  const line = Number(fd.get("line") || 0);
  // record: moveLine writes auditLog "quote.line_order"
  await run("Moved.", () => lib.moveLine(id, isDbId(line) ? line : 0, fd.get("dir") === "up" ? "up" : "down", who));
}
export async function quotePlannerAction(fd: FormData) {
  const { lib, who, id, run } = await start(fd);
  // record: setPlanner writes staff_entries "quote_planner" and auditLog "quote.planner"
  await run("Planner saved.", () => lib.setPlanner(id, String(fd.get("name") ?? ""), String(fd.get("contact") ?? ""), who));
}
export async function quoteOnlineAcceptAction(fd: FormData) {
  const { who, id, run } = await start(fd);
  const A = await import("@/lib/quote-accept");
  // record: setNoOnlineAccept writes staff_entries "quote_no_online" and auditLog "quote.online_accept"
  await run("Saved.", async () => {
    try {
      await A.setNoOnlineAccept(id, fd.get("off") === "1", who);
    } catch (e) {
      if (e instanceof A.QuoteAcceptError) throw new (await import("@/lib/quote-tools")).QuoteToolError(e.message);
      throw e;
    }
  });
}

/** Turn a quote-extras error into the Quote Tools message (anything else is a real failure). */
async function extra(fn: () => Promise<unknown>) {
  const X = await import("@/lib/quote-extras");
  try {
    await fn();
  } catch (e) {
    if (e instanceof X.QuoteExtraError) throw new (await import("@/lib/quote-tools")).QuoteToolError(e.message);
    throw e;
  }
}
/** A427 (quoteHoldsInquiryOn): link or unlink a website inquiry this quote holds. */
export async function quoteHoldInquiryAction(fd: FormData) {
  const { who, id, run } = await start(fd);
  const X = await import("@/lib/quote-extras");
  if (!X.quoteHoldsInquiryOn((await getSettings()) as unknown as Record<string, unknown>)) return run("Not saved: linking inquiries is turned off in Settings.", async () => {});
  const inq = Number(String(fd.get("inquiryId") ?? "").replace(/\D/g, "") || 0);
  // record: setQuoteHoldsInquiry writes staff_entries "doc_quote_inquiry" and auditLog "quote.holds_inquiry"
  await run(fd.get("hold") === "0" ? "Inquiry unlinked." : "Inquiry linked.", () => extra(() => X.setQuoteHoldsInquiry(id, isDbId(inq) ? inq : 0, fd.get("hold") !== "0", who)));
}
/** A430 (eventPlanFormOn): staff mark the customer's event details reviewed (the order is not changed). */
export async function quoteEventPlanReviewedAction(fd: FormData) {
  const { who, id, run } = await start(fd);
  const X = await import("@/lib/quote-extras");
  if (!X.eventPlanFormOn((await getSettings()) as unknown as Record<string, unknown>)) return run("Not saved: the event planning form is turned off in Settings.", async () => {});
  // record: markEventPlanReviewed writes auditLog "quote.event_plan_reviewed"
  await run("Marked as reviewed.", () => extra(() => X.markEventPlanReviewed(id, who)));
}
