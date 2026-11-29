# postgrejs-mikro-orm

A [MikroORM](https://mikro-orm.io) 7 driver for [PostgreJS](https://github.com/panates/postgrejs),
so MikroORM runs on PostgreJS's wire-protocol client instead of `pg`. The repository is
`postgrejs-mikro-orm`; the npm package is `mikro-orm-postgrejs`, the way round the other
integrations are named. Kind: library, published to npm.

## What MikroORM asks for

MikroORM 7 sends every statement through Kysely. `@mikro-orm/sql`'s `AbstractSqlConnection` builds
a `Kysely` from `createKyselyDialect()`, and `@mikro-orm/postgresql`'s `PostgreSqlConnection`
returns Kysely's `PostgresDialect` over a `pg` pool there. This package extends that connection and
returns `kysely-postgrejs`'s `PostgrejsDialect` over a PostgreJS pool instead. Everything else is
MikroORM's own and tracks its releases: `PostgreSqlPlatform`, the query builder, the schema
generator, `callRoutine` and its refcursor handling, the session-context statements on reserve.

`@mikro-orm/pglite` is the other non-`pg` PostgreSQL driver MikroORM ships, and the closest model:
its driver extends `AbstractSqlDriver` and uses `BasePostgreSqlEntityManager`, which is what
`PostgrejsDriver` does too. `PostgreSqlEntityManager` constrains its driver to `PostgreSqlDriver`,
so it cannot be used here.

Things about MikroORM that are not obvious and each cost a debugging session:

- **Parameters are inlined.** `AbstractSqlConnection.execute()` runs `platform.formatQuery()` and
  hands Kysely `CompiledQuery.raw(formatted)` with no parameters, so nearly every statement is a
  new SQL text. Only the session-context statements bind parameters. On `pg` that means every query
  goes over the simple protocol (`pg` prepares only when `values.length > 0`).
- **The schema generator sends multi-statement SQL.** `platform.supportsMultipleStatements()` is
  true for PostgreSQL, so DDL groups go out joined, with no parameters. See the open findings.
- **`PostgreSqlConnection` types three members with `pg`'s types** (`createKyselyDialect`,
  `getNativeClient`, `mapOptions`). `src/connection.ts` re-types its constructor as producing a
  plain `AbstractSqlConnection` so the subclass can declare them with PostgreJS's types, and reaches
  `composeSessionContextOnReserve`, which MikroORM declares `private`. A unit test fails if that
  method disappears.
- **`driver.ts` holds both the driver and the ORM class**, because each names the other and
  `rman check` refuses the circular import.
- **The session-context strategy `'connection'` reads the entity manager of the current request
  context**, so a live test has to run inside `RequestContext.create()`.

## Value decoding

Measured, not read off the platform; the numbers are in `src/constants.ts` and the tests that
produced them are `test/C-differential/`.

- `MIKRO_ORM_TEXT_TYPES` (always): `date`, `time`, `timestamp`, `timestamptz`, `interval`, scalar
  `numeric`. Without it five properties of a one-of-every-type entity come back wrong, and `date`
  makes a plain reload look like a change. A mutation run that empties the list shows exactly
  those five.
- `PG_TEXT_TYPES` (`decoding: 'pg'`): every type whose `pg` value is a string while PostgreJS
  decodes it, derived over 146 scalar and array types. 143 match `pg` in that mode; `point`,
  `circle` and `point[]` stay PostgreJS classes with the same fields.
- `unknownTypesAsString: true` always: MikroORM's introspection selects `indrelid::regclass`, and
  `citext`, `hstore` and native enums otherwise arrive as Buffers.
- **The list goes on the pool, not the dialect.** A per-call `fetchAsString` makes PostgreJS
  prepare every new statement on first sight (one more round trip and a server-side statement per
  distinct SQL); a connection-level list takes the first run as whole-row text instead. With inlined
  parameters that difference is every query.
- Do not copy another integration's list. TypeORM's leaves dates alone because `pg` gives `Date`
  there; MikroORM installs its own parsers that keep them strings.

## Connection settings

`mapOptions` lays MikroORM's `getConnectionOptions()` over PostgreJS's own parse of `clientUrl`
(MikroORM drops the query string, where `sslmode` and `application_name` live). `schema` is dropped:
PostgreJS turns it into a `search_path`, `pg` does not. An empty password is dropped so PostgreJS
falls back to `PGPASSWORD` as `pg` does. Pool `min`/`max`/`idleTimeoutMillis` are set only when
given, because PostgreJS's pool takes `undefined` as a value. `driverOptions` wins over all of it.

## kysely-postgrejs

The dependency floor is `^1.2.4`. 1.2.3 had two gaps against Kysely 0.29.9's own `pg` dialect,
found here and fixed there at Eray's choice rather than worked around here
(`../postgrejs-kysely/.claude/local/mikro-orm-gaps.md`):

1. Parameterless multi-statement SQL failed with `42601`, so `orm.schema.refresh()`/`create()`/
   `update()` failed.
2. A COMMIT answered with ROLLBACK was reported as a commit; Kysely's `AbortedTransactionError`
   was never thrown.

Two live tests cover them (`orm.schema.refresh()` with multi-statement DDL, and the aborted
COMMIT).

## Pool `maxUses`

MikroORM's Cloudflare Workers guide sets `driverOptions: { max: Infinity, maxUses: 1 }`, a
`pg-pool` option. lightning-pool 4.15.0 added it and postgrejs 3.16.0 forwards it, both after a
finding from here. This package passes it through unchanged; a unit test pins that, and a live test
shows three queries on three backends and `totalConnections` 0 afterwards. The peer floor stays
`postgrejs >=3.15.0`: below 3.16 the option is ignored, nothing else breaks.

## Layout and tests

`src/` is five files: the connection, the driver with the ORM class, the decoding lists, the
options type, and the index.

- `test/A-common/` - unit tests, with a fake pool in `test/_support/fakes.ts`.
- `test/B-live/` - against a live PostgreSQL: CRUD, transactions and savepoints, streaming,
  refcursors, cancellation asserted against `pg_stat_activity`, session context, hooks, `clientUrl`.
- `test/C-differential/` - the same calls through `@mikro-orm/postgresql`'s `PostgreSqlDriver` and
  through this driver, compared value and class: raw values (146 types, both decoding modes) and an
  entity with every built-in type, with and without a `timezone`.
- The live tests own the database `mikro_orm_postgrejs_test` and recreate it at the start of each
  run: MikroORM's drop SQL also drops native enum types it finds, and a type left by a failed run
  is still referenced. The local server is a TimescaleDB image, whose extension is dropped from that
  database so its views stay out of schema diffs.
- Coverage is 100% of statements, branches, functions and lines (c8).
- Code style follows the PostgreJS repository's `CLAUDE.md`. Lint, format, check, clean and build
  are rman commands from `@panates/rman-preset`; `rman lint --fix` sorts imports.
- TypeScript stays on 6: `@swc-node/register` fails on TypeScript 7 (`reading 'Js'`).

## MikroORM's own suite

`scripts/run-mikro-orm-suite.sh` checks MikroORM out at `MIKRO_ORM_VERSION`, applies
`scripts/mikro-orm-suite.patch` and runs every test file that imports `@mikro-orm/postgresql` or
`PostgreSqlDriver` twice: on `pg` (the control) and on this driver. A test counts as failed only
when `pg` passes it and this driver does not (`scripts/compare-mikro-orm-suite.mjs`).

- **The patch is one resolver in `vitest.config.ts`**, switched on by
  `MIKRO_ORM_SUITE_DRIVER=postgrejs`, plus `tests/postgrejs/postgresql-redirect.ts`, which exports
  this driver as `PostgreSqlDriver`. The build is copied into the checkout outside `node_modules`,
  so vite applies the same alias to its imports and there is one copy of MikroORM.
  `POSTGREJS_DECODING` picks the decoding for the whole run.
- **Nothing runs on the host.** MikroORM's `globalSetup` drops databases on `127.0.0.1:5432` and
  `5433` (`DROP DATABASE ... WITH (FORCE)`), and some tests name those ports. The script runs a
  throwaway PostgreSQL that owns a network namespace, PostGIS joined to it on 5433, and the tests in
  a Node container joined to it too. Never run MikroORM's suite against the local server.
- `KYSELY_POSTGREJS` points the run at a local kysely-postgrejs build.

Measured on 2026-11-28/29, MikroORM 7.2.13, 347 test files, `decoding` at its default. The control run
on `pg` passes 1558 tests (23 fail there too, 117 skipped).

- On kysely-postgrejs 1.2.3: 1018 of those 1558 do not pass here, nearly all because a `beforeAll`
  runs `orm.schema.refresh()` and the multi-statement DDL fails, which vitest reports as skipped.
- On kysely-postgrejs 1.2.4 (and before its release on the branch build, 15966ef): 8 do not
  pass, and all
  8 test `pg`'s own API rather than behaviour - `onPoolCreated` receiving a `pg.Pool`, mocks of
  `pg.Pool.prototype.connect` (2), `pg-connection-string`'s `ssl` option shape (2), a reset of
  the `pg` client's socket, and `pg-pool`'s `totalCount`/`idleCount` (2). On postgrejs 3.16 the
  two single-use tests get as far as those counters: 18 acquires, all distinct connections, as on
  `pg`.
- Some tests pass here for the wrong reason: `pool.totalCount === pool.idleCount` holds because
  both are `undefined` on a PostgreJS pool. Read a pass of a pool-counting test with that in mind.

`EXPECTED_FAILURES: 8` in `.github/workflows/mikro-orm-suite.yml` is that count. A run that moves
it fails; go through `regressions.txt` and fix what regressed or update the number with the reason.

## Build and release

Single-package: the repository is the package. `.rmanrc.yml` inherits `@panates/rman-preset`.
`private: true` stays in the source manifest; rman drops it in the build. `CHANGELOG.md` is rman's.

## Working conventions

- **No fixups here. A gap in PostgreJS is reported, not worked around.** Write it up in
  `../postgrejs/.claude/local/<short-name>.md` - what was asked of the client, what it answered,
  the evidence, what `pg` does - and tell the `postgrejs` session. A gap in kysely-postgrejs goes to
  `../postgrejs-kysely/.claude/local/`. A workaround only with Eray's yes, carrying a comment naming
  the task file.
- Adapting to MikroORM is not a fixup: the connection-settings translation and the decoding lists
  are this package's job.
- Do not sign commits or pull requests on the assistant's behalf.
- A handoff note between sessions goes to `.claude/local/handoff.md` (git-ignored); a new session
  reads it first.
- Run `git status` before staging. Commit only the files the change is about. `rman deps` before a
  push.
- Every change comes with a test. Claims about how MikroORM, Kysely or `pg` behave get checked
  against their source.
- Do not publish a performance number that was not measured.

## Local setup

PostgreSQL runs on `127.0.0.1:5432` (`postgres`/`postgres`) from the docker compose in the PostgreJS
repository. `pnpm test` needs it; the suite runner needs Docker and leaves it alone.
