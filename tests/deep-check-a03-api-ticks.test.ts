import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check A-03 (Abraham, Dec 2, 2026, 8:40 PM ET): downloads under /api/admin went by role name only, so a custom role
   could download the Customers list, Call log, voicemail audio and more without those screens ticked. Each download now
   also needs the tick for the screen it belongs to (Staff > Roles); the Owner is unchanged. */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string, name: "Owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ ...who, phone: "", sessionId: 1 }) }));
vi.mock("@/lib/export-audit", () => ({ logExport: async () => undefined }));

import { db, schema } from "@/lib/db";
import { GET as exportGet } from "@/app/api/admin/export/[report]/route";
import { GET as ordersCsv } from "@/app/api/admin/orders.csv/route";
import { GET as tasksExport } from "@/app/api/admin/tasks/export/route";
import { GET as vmAudio } from "@/app/api/admin/voicemail/[id]/audio/route";
import { GET as photo } from "@/app/api/admin/photos/[id]/route";
import { GET as spoken } from "@/app/api/admin/spoken/[id]/route";
import { GET as msgFile } from "@/app/api/admin/message-files/[id]/route";
import { REPORT_SECTION } from "@/lib/reports";

let ordersOnly = 0;
let wide = 0;
const as = (id: number) => Object.assign(who, { userId: id, role: "secretary", name: "Staff" });
const report = (k: string) => exportGet(new Request(`https://x/api/admin/export/${k}?format=csv`), { params: Promise.resolve({ report: k }) });
const idCtx = { params: Promise.resolve({ id: "999999" }) };

beforeAll(async () => {
  const [r1] = await db.insert(schema.staffRoles).values({ name: "Orders Only A03", perms: ["/admin/orders", "/admin/deliveries"] }).returning();
  const [r2] = await db.insert(schema.staffRoles).values({ name: "Wide A03", perms: ["/admin/orders", "/admin/customers", "/admin/calls", "/admin/voicemail", "/admin/tasks", "/admin/bookkeeping", "/admin/messages"] }).returning();
  [{ id: ordersOnly }] = await db.insert(schema.adminUsers).values({ name: "Orders A03", phone: "+18455550403", role: "secretary", roleId: r1.id }).returning();
  [{ id: wide }] = await db.insert(schema.adminUsers).values({ name: "Wide A03", phone: "+18455550404", role: "secretary", roleId: r2.id }).returning();
});

describe("A-03: downloads follow the screen ticks", () => {
  it("every built-in report belongs to a screen", () => {
    for (const k of ["bookings", "payments", "customers", "deliveries", "calls", "dashboard"]) expect(REPORT_SECTION[k], k).toMatch(/^\/admin/);
  });
  it("a role without Customers or Call Log is refused those reports; its own screen's report still downloads", async () => {
    as(ordersOnly);
    expect((await report("customers")).status).toBe(403);
    expect((await report("calls")).status).toBe(403);
    expect((await report("deliveries")).status).toBe(200);
  });
  it("with the ticks, the same reports download", async () => {
    as(wide);
    expect((await report("customers")).status).toBe(200);
    expect((await report("calls")).status).toBe(200);
  });
  it("voicemail audio, tasks export, spoken answers, text files and photos need their screens", async () => {
    as(ordersOnly);
    expect((await vmAudio(new Request("https://x/a"), idCtx)).status).toBe(403);
    expect((await tasksExport(new Request("https://x/api/admin/tasks/export?report=tasks"))).status).toBe(403);
    // Orders is ticked: past the tick, the made-up id is simply not found
    expect((await spoken(new Request("https://x/a"), idCtx)).status).toBe(404);
    expect((await msgFile(new Request("https://x/a"), idCtx)).status).toBe(404);
    expect((await photo(new Request("https://x/a"), idCtx)).status).toBe(404);
    as(wide);
    expect((await vmAudio(new Request("https://x/a"), idCtx)).status).toBe(404);
    expect((await tasksExport(new Request("https://x/api/admin/tasks/export?report=tasks"))).status).toBe(200);
  });
  it("a role with none of the screens is refused photos, spoken answers and text files", async () => {
    const [r] = await db.insert(schema.staffRoles).values({ name: "Calendar A03", perms: ["/admin/calendar"] }).returning();
    const [{ id }] = await db.insert(schema.adminUsers).values({ name: "Cal A03", phone: "+18455550405", role: "secretary", roleId: r.id }).returning();
    as(id);
    expect((await photo(new Request("https://x/a"), idCtx)).status).toBe(403);
    expect((await spoken(new Request("https://x/a"), idCtx)).status).toBe(403);
    expect((await msgFile(new Request("https://x/a"), idCtx)).status).toBe(403);
  });
  it("orders.csv: the Owner, or someone ticked for Books; not anyone else", async () => {
    as(ordersOnly);
    expect((await ordersCsv(new Request("https://x/api/admin/orders.csv"))).status).toBe(403);
    as(wide);
    expect((await ordersCsv(new Request("https://x/api/admin/orders.csv"))).status).toBe(200);
    Object.assign(who, { userId: null, role: "owner", name: "Owner" });
    expect((await ordersCsv(new Request("https://x/api/admin/orders.csv"))).status).toBe(200);
    expect((await report("customers")).status).toBe(200);
  });
});
