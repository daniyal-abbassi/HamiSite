console.error("Database reset/migrate shortcuts are disabled: there is no migration baseline. Back up, review the schema diff, then use npm run db:push without reset/data-loss flags. See docs/database-operations.md. Disposable tests use npm run db:test:reset.");
process.exitCode = 1;
