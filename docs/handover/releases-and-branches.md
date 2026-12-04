# Releases and Branches

New-plan item CR-B16 (Complete Rental System p5: "branch protection, reviewed pull requests, deployment checks, release
tags"). How code reaches the live site today, and the document's stricter version, which is ready but not turned on.

## Today (Abraham's rules, CLAUDE.md and docs/vercel-rules.md)
- Each section works on its own branch and runs `npm run typecheck`, the whole test suite and `npm run build` first.
- Only the main phone session merges to the live branch, once every 2 hours, and checks that the deployment is READY.
- Deployment checks in the code: the migration check (`node scripts/check-migrations.mjs`), the generated-file checks
  and the whole test suite. Never a force-push; never a manual deployment.

## Release tags (ready, off until Abraham says yes)
`node scripts/release-tag.mjs` prints the tag for the live branch's newest commit (for example
`release-2026-12-03-2046`) and the command to add it. It changes nothing unless run with `--apply`, which adds the
tag locally; pushing the tag is a separate, manual step.

## Branch protection and reviewed pull requests (conflict, not turned on)
GitHub can refuse direct pushes to the live branch and require a reviewed pull request. That conflicts with today's
2-hourly merge by the main session, so it stays off. To turn it on later (free on GitHub): repository Settings >
Branches > add a rule for the live branch with "Require a pull request before merging" and "Require status checks".
