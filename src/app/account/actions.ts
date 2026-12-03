"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSettings } from "@/lib/settings";

/** Deep check A-21: the customer account page's forms (nothing works while the page is off). */
async function settings() {
  return (await getSettings()) as unknown as Record<string, unknown>;
}

export async function sendCodeAction(fd: FormData) {
  const st = await settings();
  const acct = await import("@/lib/customer-account");
  if (!acct.accountOn(st)) redirect("/");
  const phone = String(fd.get("phone") ?? "");
  const { sendSms } = await import("@/lib/notify");
  const r = await acct.requestCode(phone, st, async (to, body) => Boolean((await sendSms(to, body, { kind: "transactional", event: "account_code" })).sent));
  redirect(`/account?step=${r.ok ? "code" : r.message}&phone=${encodeURIComponent(phone)}`);
}

export async function verifyCodeAction(fd: FormData) {
  const st = await settings();
  const acct = await import("@/lib/customer-account");
  if (!acct.accountOn(st)) redirect("/");
  const phone = String(fd.get("phone") ?? "");
  const id = await acct.verifyCode(phone, String(fd.get("code") ?? ""));
  if (!id) redirect(`/account?step=wrong&phone=${encodeURIComponent(phone)}`);
  (await cookies()).set(acct.ACCOUNT_COOKIE, acct.accountToken(id), { httpOnly: true, secure: true, sameSite: "lax", path: "/account", maxAge: 86_400 });
  redirect("/account");
}

export async function updateAddressAction(fd: FormData) {
  const st = await settings();
  const acct = await import("@/lib/customer-account");
  if (!acct.accountOn(st)) redirect("/");
  const id = acct.readAccountToken((await cookies()).get(acct.ACCOUNT_COOKIE)?.value);
  if (!id) redirect("/account");
  const ok = await acct.updateAddress(id, String(fd.get("address") ?? ""));
  redirect(`/account?saved=${ok ? "1" : "0"}`);
}

export async function signOutAction() {
  (await cookies()).delete({ name: "hu_acct", path: "/account" });
  redirect("/account");
}
