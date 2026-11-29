# kysely-postgrejs was fixed, not worked around

The driver's dialect is `kysely-postgrejs`. Version 1.2.3 had two gaps against Kysely 0.29.9's own
`pg` dialect that MikroORM hits. PostgreJS itself answered correctly in both cases. Eray chose to
fix them in kysely-postgrejs and depend on the release rather than patch around them here; 1.2.4
carries both fixes, and the dependency floor is `^1.2.4`.

1. **Parameterless multi-statement SQL failed with `42601`.** MikroORM's schema generator joins
   each group of DDL statements and sends it as one statement with no parameters, because
   `supportsMultipleStatements()` is true for PostgreSQL. `pg` sends a query with no parameters over
   the simple protocol, where several statements are allowed; kysely-postgrejs always used the
   extended protocol. `orm.schema.refresh()`, `create()` and `update()` all failed.
2. **A COMMIT answered with ROLLBACK was reported as a commit.** PostgreSQL completes the COMMIT of
   an aborted transaction with a `ROLLBACK` tag. Kysely's `pg` dialect throws
   `AbortedTransactionError` on it, and MikroORM relies on that; kysely-postgrejs ignored the tag, so
   the application was told a transaction committed while nothing had been written.

Measured on MikroORM's own suite: with 1.2.3, 1018 of the 1558 tests that pass on `pg` did not pass;
with the fixes, 8, all of them tests of `pg`'s own API. The write-up is
`../postgrejs-kysely/.claude/local/mikro-orm-gaps.md`. Each gap has a live test here:
`orm.schema.refresh()` with multi-statement DDL, and the aborted COMMIT.
