# Test Evidence and Open Defects

Generated from the code by `npx tsx scripts/handover-docs.ts` (do not edit by hand). Every change is tested before it goes live: `npm run typecheck`, `npx vitest run` (the whole suite, in shards on a small machine: `npx vitest run --shard=1/4` up to `4/4`) and `npm run build`. The test results are the evidence for each merge; the problems found live are in Admin > System Status (the problems log).

## Open Defects

Tests switched off (skip) or written down to do (todo). Each is a known gap until it runs again.

| Where | Kind | Test |
| --- | --- | --- |
| tests/phone-random-keys-fuzz-holidays.test.ts:47 | skip | customer service closed, no key (in phone-random-keys-fuzz) |
