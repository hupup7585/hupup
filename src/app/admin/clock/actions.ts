"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { ROLES } from "@/lib/db/schema";

/** My Time Clock (Books Options "Staff Clock Themselves", Off to start): a staff member clocks only themselves. */
export async function selfClockAction(f: FormData) {
  const me = await requireStaff([...ROLES]);
  const P = await import("@/lib/books-staff-pay");
  const what = String(f.get("what") ?? "");
  let msg: string;
  let err = false;
  if (!(await P.selfClockOn()) || !me.userId) {
    msg = "The time clock is not open to staff.";
    err = true;
  } else if (!["in", "breakStart", "breakEnd", "out"].includes(what)) {
    msg = "Choose Clock In, Start Break, End Break or Clock Out.";
    err = true;
  } else {
    try {
      await P.clock(me.userId, what as "in" | "breakStart" | "breakEnd" | "out", me.userId);
      msg = what === "in" ? "Clocked in." : what === "out" ? "Clocked out." : what === "breakStart" ? "Break started." : "Break ended.";
    } catch (e) {
      const { BooksError } = await import("@/lib/books");
      if (!(e instanceof BooksError)) throw e;
      msg = e.message;
      err = true;
    }
  }
  redirect(`/admin/clock?${err ? "err" : "msg"}=${encodeURIComponent(msg)}`);
}
