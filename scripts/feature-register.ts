/** WF-215 / CR-B112 / CR-B157: writes docs/feature-register.md from the parsed checklist and the map (see src/lib/feature-register.ts). */
import { writeFileSync } from "node:fs";
import { FEATURE_REGISTER_DOC, featureRegisterMarkdown, registerCounts, registerRows } from "../src/lib/feature-register";

const rows = registerRows();
writeFileSync(FEATURE_REGISTER_DOC, featureRegisterMarkdown(rows));
const { byStatus } = registerCounts(rows);
console.log(`Wrote ${FEATURE_REGISTER_DOC}: ${rows.length} items.`, byStatus);
