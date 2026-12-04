"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

/** W2: sign from the public link. Only while safetyRulesOnline (and documents) are on; nothing is charged or sent. */
export async function signOnlineAction(fd: FormData) {
  const token = String(fd.get("token") ?? "");
  if (!/^[\w-]{20,40}$/.test(token)) redirect("/");
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const { signOnline, ipOf } = await import("@/lib/safety-rules");
  const { DocError } = await import("@/lib/sign-docs");
  const pick = (prefix: string) => Object.fromEntries([...fd.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), String(v)]));
  const agreed = Object.fromEntries(Object.keys(pick("agree:")).map((k) => [k, true]));
  const h = await headers();
  let msg = "";
  try {
    if (fd.get("agreeAll") !== "1") throw new DocError("Please tick the box to agree.");
    await signOnline(token, { name: String(fd.get("name") ?? ""), agreed, initials: pick("initials:"), fields: pick("field:"), signature: fd.get("signature"), ip: ipOf(h), userAgent: h.get("user-agent") }, s);
  } catch (e) {
    if (!(e instanceof DocError)) throw e;
    msg = e.message;
  }
  redirect(`/sign/${token}${msg ? `?m=${encodeURIComponent(msg)}` : "?done=1"}`);
}
