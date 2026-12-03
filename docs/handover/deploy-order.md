# Deploy Order: Database Updates and the Build

Written by hand (not generated). Plan item WF-6, second half (Website-First p2: "run migrations only after the build
check"); open decision #22. Built Dec 3, 2026 by Main as a choice, not turned on.

## How It Works

`package.json` `vercel-build` runs `node scripts/check-migrations.mjs` (refuses a migration that drops, renames or
changes a type) and then `node scripts/vercel-build.mjs`, which runs the remaining steps in one of two orders, chosen
by the Vercel environment variable **`MIGRATE_AFTER_BUILD`**:

| `MIGRATE_AFTER_BUILD` | Order |
| --- | --- |
| not set (today; any value other than `on`) | migrate → seed → data fixes → deploy set-up → `next build` |
| `on` | `next build` → migrate → seed → data fixes → deploy set-up |

Data fixes and deploy set-up never stop a deploy (as before). Migrate, seed and the build stop it when they fail.
Nothing in the repository sets the variable. To turn it on: Vercel, Settings, Environment Variables, add
`MIGRATE_AFTER_BUILD` = `on` for Production (and the preview, if wanted), then the next deploy uses it. To go back,
delete the variable.

## The Trade-Off

**Today's order (not set).** The database is updated first, then the new code is built against the new database. If
the build then fails, the live site keeps running the old code on the **already updated** database. That is safe only
because every migration only adds (the migration check enforces it), and it is why the check runs first.

**`on`.** The new code is **built against the old database** and migrates just before going live:

- A broken build (type error, failed page) stops before anything touches the live database. Nothing to clean up.
- The migrations run after the build passed, still inside the same deploy, before Vercel switches traffic to the new
  code. If a migration then fails, the deploy fails and the old code keeps running; the old code works with a database
  that has only part of the new additions (each migration only adds).
- Pages that are made during the build read the **old** database: the home page (`revalidate = 60`) and the sitemap
  (`revalidate = 3600`). If such a page reads a column or table the new migrations add, it fails while building (the
  deploy stops, the database is untouched), or, where the page falls back to defaults on a database error, it is built
  with the defaults and corrected at its next refresh (60 seconds for the home page, one hour for the sitemap).
  Whole-row reads (`select()` of a table that just got a new column) count as reading the new column.
- A setting or row the seed adds is not there yet while the build runs, so pages made during the build show its
  default until their next refresh.
- The deploy takes the same time; only the order changes.

## Recommendation

Keep it unset until Abraham decides (#22). If turned on, watch the first two deploys in Vercel (`list_deployments`,
`get_deployment` READY) and the home page right after each.
