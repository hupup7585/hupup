/** WF-215 / CR-B112 / CR-B157: writes docs/feature-register.md from the parsed checklist and the map (see src/lib/feature-register.ts). WF-224: also docs/exclusions-and-deferred.md. */
import { writeFileSync } from "node:fs";
import { EXCLUSIONS_DOC, FEATURE_REGISTER_DOC, exclusionsMarkdown, featureRegisterMarkdown, registerCounts, registerRows } from "../src/lib/feature-register";

const rows = registerRows();
writeFileSync(FEATURE_REGISTER_DOC, featureRegisterMarkdown(rows));
writeFileSync(EXCLUSIONS_DOC, exclusionsMarkdown(rows));
const { byStatus } = registerCounts(rows);
console.log(`Wrote ${FEATURE_REGISTER_DOC} and ${EXCLUSIONS_DOC}: ${rows.length} items.`, byStatus);
