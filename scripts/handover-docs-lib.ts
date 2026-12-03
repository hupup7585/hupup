/*
 * Handover documents (Phase 1 items O61-O63; Website-First p11 §17 "Database ERD, data dictionary and migration
 * history", "environment variable inventory without exposing secret values"; Complete Rental System p18 §23
 * "role/permission matrix"). Generated from the code and the migrations, never written by hand, so they stay true:
 * tests/o61-handover-docs.test.ts fails when one is out of date. Regenerate with: npx tsx scripts/handover-docs.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

type Q = (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;

const HEAD = (title: string, what: string) =>
  `# ${title}\n\nGenerated from the code by \`npx tsx scripts/handover-docs.ts\` (do not edit by hand). ${what}\n`;

/** Every table and column, with types, required fields, defaults and links to other tables. */
export async function databaseDictionary(q: Q): Promise<string> {
  const cols = (await q(`select c.table_name t, c.column_name c, c.data_type d, c.is_nullable n, c.column_default f
    from information_schema.columns c where c.table_schema = 'public' order by c.table_name, c.ordinal_position`)).rows;
  const fks = await foreignKeys(q);
  const pks = (await q(`select tc.table_name t, kcu.column_name c from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
    where tc.table_schema = 'public' and tc.constraint_type = 'PRIMARY KEY'`)).rows;
  const pk = new Set(pks.map((r) => `${r.t}.${r.c}`));
  const tables = [...new Set(cols.map((r) => String(r.t)))];
  let out = HEAD("Database Dictionary", `${tables.length} tables. "Required" means the column can never be empty.`);
  for (const t of tables) {
    out += `\n## ${t}\n\n| Column | Type | Required | Default | Links to |\n| --- | --- | --- | --- | --- |\n`;
    for (const r of cols.filter((x) => x.t === t)) {
      const key = `${t}.${r.c}`;
      const link = fks.find((f) => f.from === t && f.col === r.c);
      const def = r.f == null ? "" : String(r.f).replace(/\|/g, "\\|").replace(/::[a-z ]+/g, "").slice(0, 60);
      out += `| ${r.c}${pk.has(key) ? " (key)" : ""} | ${r.d} | ${r.n === "NO" ? "yes" : ""} | ${def} | ${link ? `${link.to}.${link.toCol}` : ""} |\n`;
    }
  }
  return out;
}

async function foreignKeys(q: Q) {
  const r = await q(`select tc.table_name f, kcu.column_name c, ccu.table_name t, ccu.column_name tc
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
    join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
    where tc.table_schema = 'public' and tc.constraint_type = 'FOREIGN KEY' order by 1, 2`);
  return r.rows.map((x) => ({ from: String(x.f), col: String(x.c), to: String(x.t), toCol: String(x.tc) }));
}

/** The diagram of how tables link (Mermaid, which GitHub draws as a picture). */
export async function databaseDiagram(q: Q): Promise<string> {
  const fks = await foreignKeys(q);
  const seen = new Set<string>();
  let out = HEAD("Database Diagram", "Each line is a link from one table to another (many to one). GitHub shows it as a picture.");
  out += "\n```mermaid\nerDiagram\n";
  for (const f of fks) {
    const line = `  ${f.to} ||--o{ ${f.from} : "${f.col}"`;
    if (!seen.has(line)) (seen.add(line), (out += `${line}\n`));
  }
  return `${out}\`\`\`\n`;
}

/** The migration history, in the order they run. */
export function migrationHistory(root = "."): string {
  const j = JSON.parse(readFileSync(join(root, "drizzle/meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
  let out = HEAD("Migration History", "Every database change, in the order it runs. Each one only adds (scripts/check-migrations.mjs).");
  out += "\n| # | Migration |\n| --- | --- |\n";
  for (const e of j.entries) out += `| ${e.idx} | ${e.tag} |\n`;
  return out;
}

function files(dir: string, re: RegExp): string[] {
  return readdirSync(dir).sort().flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, re) : re.test(n) ? [p] : [];
  });
}

/** Every environment variable the code reads: names and where, never a value. */
export function environmentVariables(root = "."): string {
  const used = new Map<string, Set<string>>();
  for (const f of files(join(root, "src"), /\.(ts|tsx)$/)) {
    for (const m of readFileSync(f, "utf8").matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) {
      const area = relative(join(root, "src"), f).split("/").slice(0, 2).join("/");
      (used.get(m[1]) ?? used.set(m[1], new Set()).get(m[1])!).add(area);
    }
  }
  let out = HEAD("Environment Variables", "Names only; the values live in Vercel (Settings > Environment Variables) and are never in the code.");
  out += "\n| Name | Read in |\n| --- | --- |\n";
  for (const [k, v] of [...used].sort(([a], [b]) => a.localeCompare(b))) out += `| ${k} | ${[...v].sort().join(", ")} |\n`;
  return out;
}

/** Which roles may open each Admin screen, read from each page's own check. */
export function rolesAndScreens(root = "."): string {
  const base = join(root, "src/app/admin/(app)");
  let out = HEAD(
    "Roles and Screens",
    "Who may open each Admin screen, from the check at the top of each page. The Owner can also tick an Owner screen for a Secretary (Admin > Staff > Roles); the server checks every action again (tests/o13-every-action-refuses-signed-out.test.ts).",
  );
  out += "\n| Screen | Owner | Secretary | Delivery |\n| --- | --- | --- | --- |\n";
  for (const f of files(base, /^page\.tsx$/)) {
    const src = readFileSync(f, "utf8");
    const route = `/admin/${relative(base, f).replace(/\/?page\.tsx$/, "")}`.replace(/\/$/, "") || "/admin";
    let roles: string[] = [];
    if (/requireOwner\(/.test(src)) roles = ["owner"];
    const m = src.match(/requireStaff\(\[([^\]]*)\]/);
    if (m) roles = [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1]);
    if (!roles.length && /requireAdmin\(/.test(src)) roles = ["owner", "secretary"];
    if (!roles.length && /requireBooks(Write)?\(/.test(src)) roles = ["owner", "books"];
    if (!roles.length && /^\s*redirect\(/m.test(src) && !/export default async function[^{]*\{[\s\S]*\breturn\b/.test(src)) continue; // a moved page
    if (!roles.length && /currentStaff\(|requireSignedIn|requireUser/.test(src)) roles = ["owner", "secretary", "delivery"];
    const mark = (r: string) => (roles.includes(r) ? "yes" : "");
    const sec = roles.includes("books") ? "if given Books" : mark("secretary");
    out += `| ${route} | ${roles.length ? mark("owner") : "(see page)"} | ${sec} | ${mark("delivery")} |\n`;
  }
  return out;
}

/** O65: every API address, its methods and how it checks the caller (read from each route file). */
export function apiRoutes(root = "."): string {
  const base = join(root, "src/app/api");
  let out = HEAD(
    "API Routes",
    "Every address under /api, the methods it answers, and how it checks who is calling, read from each route file. There is no public API for customers (Abraham's rule): these serve the website, Admin, the phone line, payment and email providers, and the scheduler.",
  );
  out += "\n| Address | Methods | Caller check |\n| --- | --- | --- |\n";
  const checks: [RegExp, string][] = [
    [/cronAuthorized\(/, "scheduler secret"],
    [/bridgeKeyOk\(|x-admin-api-key|apiKeyOk\(/i, "API key header"],
    [/readTwilioRequest\(/, "Twilio signature"],
    [/refuseBadInboundSecret\(/, "inbound email secret"],
    [/verifyWatch\(|verifyPayToken\(|unsubscribe\(u\./, "signed link"],
    [/unguessable token/i, "unguessable token"],
    [/state.*cookie|googleState|oauth/i, "Google sign-in (state check)"],
    [/validateRequest|twilioSignature|verifyTwilio|twilioValid/i, "Twilio signature"],
    [/noticeSigned\(|svix/i, "Resend signature"],
    [/stripe.*(constructEvent|signature)|webhooks\.constructEvent/i, "Stripe signature"],
    [/sola.*(verify|signature|secret)|SOLA_WEBHOOK/i, "Sola check"],
    [/require(Owner|Staff|Admin|Books)\(|currentStaff\(/, "staff sign-in"],
    [/verify\w*Link\(|verifySigned|signedLink|verifyToken|hmac\(|signed-link/i, "signed link"],
  ];
  for (const f of files(base, /^route\.ts$/).sort()) {
    const src = readFileSync(f, "utf8");
    const addr = `/api/${relative(base, f).replace(/\/?route\.ts$/, "")}`;
    const methods = [...src.matchAll(/export (?:async )?(?:function|const) (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
    const how = checks.filter(([re]) => re.test(src)).map(([, w]) => w);
    out += `| ${addr} | ${[...new Set(methods)].join(", ") || "(none)"} | ${how.join(", ") || "open (public)"} |\n`;
  }
  return out;
}

/** Plan O62 (Dec 3, 2026): every settings key, by name only (never a value), with its Admin label and group, as All Settings lists them. */
export async function settingsKeys(): Promise<string> {
  const { configDefs } = await import("../src/lib/config-registry");
  const defs = configDefs().sort((x, y) => x.key.localeCompare(y.key));
  const cell = (t: string) => t.replace(/\|/g, "\\|").replace(/\s+/g, " ");
  const how: Record<string, string> = { edit: "All Settings", page: "its own page", locked: "not changeable" };
  let out = HEAD("Settings Keys", "Every setting by its key, names only: the values live in the database and are changed in Admin (All Settings, or the setting's own page), where each has its history and Undo. Secret keys are never listed.");
  out += `\n${defs.length} keys.\n\n| Key | Admin label | Group | Changed in |\n| --- | --- | --- | --- |\n`;
  for (const d of defs) out += `| ${d.key} | ${cell(d.label)} | ${cell(d.group)} | ${how[d.mode] ?? d.mode} |\n`;
  return out;
}

/**
 * WF-227 (register proof pass, Dec 3, 2026): the Owner's launch checklist, made from the code so it never goes out of
 * date: the fixed approval areas, every customer-words approval tick still unticked by default, and every switch that
 * starts Off (with the ones that cost money marked). Tick each in Admin when Abraham decides; nothing turns on by itself.
 */
export async function launchChecklist(): Promise<string> {
  const { SETTING_DEFAULTS } = await import("../src/lib/settings");
  const { CONFIG_EXPLANATIONS } = await import("../src/lib/config-explanations");
  const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
  const cell = (t: string) => t.replace(/\s+/g, " ").trim();
  let out = HEAD("Launch Checklist", "What the Owner approves before each part goes live. New customer words stay drafts and new features stay Off until the Owner says yes; this list is made from the code, so it is always current.");
  out += "\n## Approval Areas\n\n";
  for (const a of ["Website wording", "Fees and money rules (deposits, refunds, discounts, damage waiver)", "Terms, SMS Terms and Privacy", "Phone prompts (IVR)", "Text and email templates", "Sales tax", "Paid services (see services-and-costs.md)", "Feature switches (below)", "Launch date"]) out += `- [ ] ${a}\n`;
  const approve = Object.keys(d).filter((k) => /Approved$/.test(k) && d[k] === false).sort();
  out += `\n## Customer Words Waiting for a Yes (${approve.length})\n\n`;
  for (const k of approve) out += `- [ ] ${k}${CONFIG_EXPLANATIONS[k] ? `: ${cell(CONFIG_EXPLANATIONS[k].what)}` : ""}\n`;
  const off = Object.keys(d).filter((k) => d[k] === false && !/Approved$/.test(k) && CONFIG_EXPLANATIONS[k]).sort();
  const costs = (k: string) => /\$\d|costs? (about|money)|paid plan/i.test(`${CONFIG_EXPLANATIONS[k].what} ${CONFIG_EXPLANATIONS[k].ifChanged}`);
  out += `\n## Switches That Start Off (${off.length}; money or costs: ${off.filter(costs).length})\n\n`;
  for (const k of off) out += `- [ ] ${k}${costs(k) ? " (money or costs)" : ""}: ${cell(CONFIG_EXPLANATIONS[k].what).slice(0, 220)}\n`;
  // CR-B163 (Other, Dec 3, 2026): the final handover check: no developer-only logins, no unlisted paid service, no
  // hidden automation, no unapproved message. Made from the code, so nothing can be left off the list.
  const { JOB_LIST } = await import("../src/lib/job-settings");
  const { CURRENT_VENDORS } = await import("../src/lib/paid-services");
  const envNames = [...new Set([...readFileSync(".env.example", "utf8").matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]))].sort();
  out += "\n## Final Handover Check (CR-B163)\n\n";
  out += "Before the handover, the Owner ticks each line: every login and key is the business's own, every paid service is listed, every automation is on Admin > Automations, and no message goes out with words the Owner has not approved (the list above).\n\n";
  out += `### Keys and Logins (${envNames.length})\n\nEach is saved in Vercel under the business's own account (not a developer's), and its service's login is the business's own.\n\n`;
  for (const n of envNames) out += `- [ ] ${n}\n`;
  out += `\n### Services in Use (${CURRENT_VENDORS.length})\n\nEach is listed on Admin > Paid Services with its cost (see services-and-costs.md), in the business's name.\n\n`;
  for (const v of CURRENT_VENDORS) out += `- [ ] ${v.name}: ${cell(v.purpose)}\n`;
  out += `\n### Timed Jobs (${JOB_LIST.length})\n\nEvery automation the system runs; each is on Admin > Automations and Admin > System Status > Jobs, with who is emailed when it fails.\n\n`;
  for (const j of JOB_LIST) out += `- [ ] ${j.name}\n`;
  return out;
}

/** Plan O66 (Dec 3, 2026): how to produce the test evidence, and the open defects (every skipped or to-do test). */
export function testEvidence(root = "."): string {
  let out = HEAD(
    "Test Evidence and Open Defects",
    "Every change is tested before it goes live: `npm run typecheck`, `npx vitest run` (the whole suite, in shards on a small machine: `npx vitest run --shard=1/4` up to `4/4`) and `npm run build`. The test results are the evidence for each merge; the problems found live are in Admin > System Status (the problems log).",
  );
  const open: string[] = [];
  for (const f of files(join(root, "tests"), /\.test\.tsx?$/)) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      const m = line.match(/\b(it|test|describe)\.(skip|todo)\(\s*(["'`])(.*?)\3/);
      if (m) open.push(`| ${relative(root, f)}:${i + 1} | ${m[2]} | ${m[4].replace(/\|/g, "\\|")} |`);
    });
  }
  out += "\n## Open Defects\n\nTests switched off (skip) or written down to do (todo). Each is a known gap until it runs again.\n\n";
  out += open.length ? `| Where | Kind | Test |\n| --- | --- | --- |\n${open.join("\n")}\n` : "None.\n";
  return out;
}

/** Plan O30/O31/O64 (Dec 3, 2026): the guides staff open in Admin > Guides, copied from docs/handover into the code. */
export const GUIDE_FILES = [
  ["incident-plan", "docs/handover/incident-plan.md"],
  ["outage-guide", "docs/handover/outage-guide.md"],
  ["safety-switches", "docs/handover/guide-safety-switches.md"],
  ["owner-guide", "docs/handover/owner-guide.md"],
  ["office-staff-guide", "docs/handover/office-staff-guide.md"],
  ["driver-guide", "docs/handover/driver-guide.md"],
  ["admin-setup-guide", "docs/handover/admin-setup-guide.md"],
  ["training-walkthrough", "docs/handover/training-walkthrough.md"],
  ["releases-and-branches", "docs/handover/releases-and-branches.md"],
] as const;
export function guidesModule(root = "."): string {
  const guides = Object.fromEntries(GUIDE_FILES.map(([id, path]) => [id, readFileSync(join(root, path), "utf8")]));
  return `/* Generated by npx tsx scripts/handover-docs.ts from docs/handover (do not edit by hand). Shown in Admin > Guides. */\nexport const GUIDES: Record<string, string> = ${JSON.stringify(guides, null, 2)};\n`;
}

export async function allHandoverDocs(q: Q, root = "."): Promise<Record<string, string>> {
  return {
    "docs/handover/database-dictionary.md": await databaseDictionary(q),
    "docs/handover/database-diagram.md": await databaseDiagram(q),
    "docs/handover/migration-history.md": migrationHistory(root),
    "docs/handover/environment-variables.md": environmentVariables(root),
    "docs/handover/roles-and-screens.md": rolesAndScreens(root),
    "docs/handover/api-routes.md": apiRoutes(root),
    "docs/handover/settings-keys.md": await settingsKeys(),
    "docs/handover/launch-checklist.md": await launchChecklist(),
    "docs/handover/test-evidence.md": testEvidence(root),
    "src/lib/guides.generated.ts": guidesModule(root),
  };
}
