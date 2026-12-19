# Database changes without losing business data

This project intentionally uses Prisma `db push`. It has no complete migration baseline. Do not run `prisma migrate dev`, `migrate reset`, `db push --force-reset`, or `--accept-data-loss` against development or production data. Package reset aliases now refuse execution.

## Production schema workflow

1. Identify the running release and database. Record the current commit and retain the previous application bundle and private environment file for rollback.
2. Take a full `pg_dump --format=custom` backup. Verify it with `pg_restore --list` and store a protected copy outside the release folder, preferably in the backup bucket. Do not print database passwords; pass them privately through the environment.
3. Record counts/content fingerprints of existing business tables when a strict preservation check is needed. Normal concurrent customer writes may legitimately change these, so inspect any difference.
4. Run `npm run deploy:preflight` with the host's runtime environment. During isolated build preparation, use `--skip-build-check`.
5. Inspect the actual proposed SQL with `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script`. This command compares schemas; it does not apply a migration. Keep the output in the protected deployment record. If it proposes deleting/recreating tables or columns, changing existing types, or removing data, stop and prepare a reviewed additive change instead.
6. Apply only the reviewed change with `npm run db:push`. Never add reset/data-loss flags or run the seed script as deployment preparation. If Prisma reports data-loss warnings, stop.
7. Build in an isolated release directory or on the local PC. Keep persistent media and partner documents outside release directories. Verify the standalone app, database health, page chunks and authenticated routes on a separate port, then switch the process manager to the verified release.
8. Recheck health and preservation evidence. Roll back the application to the retained release if its checks fail. Additive tables may remain in place; do not delete data to roll back application code. A database restore requires a separate incident decision because it can overwrite customer activity since the backup.

## Imports and seeds

`db:seed` replaces imported variants and order items, cascading into carts, price tiers and history. It now fails before any write unless `HAMI_ALLOW_DESTRUCTIVE_SEED=1` is deliberately set, and always refuses when `NODE_ENV=production`. Use it only on a disposable local database.

For a reviewed catalog reconciliation, `npm run db:import-catalog` is the existing additive importer. Back up and review its input first; it is not a routine deployment step. Do not substitute the destructive seed for it.

## Tests

Use a separate, clearly named local test database and private `.env.test`. Test reset commands must validate that target before executing. Never point test cleanup at the development database, even through a different schema. Pure unit tests use `npm run test:unit` and need no database.
