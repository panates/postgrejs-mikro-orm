# postgrejs-mikro-orm

A [MikroORM](https://mikro-orm.io) 7 driver for [PostgreJS](https://github.com/panates/postgrejs),
so MikroORM runs on PostgreJS's wire-protocol client instead of `pg`. The repository is
`postgrejs-mikro-orm`; the npm package is `mikro-orm-postgrejs`, the way round the other
integrations are named. Kind: library, published to npm.

## What MikroORM asks for

MikroORM 7 sends every statement through Kysely. This package extends `@mikro-orm/postgresql`'s
`PostgreSqlConnection` and returns `kysely-postgrejs`'s `PostgrejsDialect` over a PostgreJS pool
from `createKyselyDialect()`; everything else is MikroORM's own. Why it is built this way, and why
`driver.ts` holds both the driver and the ORM class: `docs/decisions/driver-structure.md`.

Traps, each of which cost a debugging session:

- **Parameters are inlined.** MikroORM hands Kysely `CompiledQuery.raw(formatted)` with no
  parameters, so nearly every statement is a new SQL text. Only the session-context statements bind
  parameters.
- **The schema generator sends multi-statement SQL** with no parameters. kysely-postgrejs handles
  it from 1.2.4; do not lower the floor (`docs/decisions/kysely-postgrejs.md`).
- **`composeSessionContextOnReserve` is a MikroORM `private`** this package calls. A unit test fails
  if a MikroORM release renames it; check it before widening the peer range past 7.2.
- **The session-context strategy `'connection'` reads the entity manager of the current request
  context**, so a test of it has to run inside `RequestContext.create()`.

## Values and connection settings

- `MIKRO_ORM_TEXT_TYPES` in `src/constants.ts` is what MikroORM's platform needs as text; changing
  it needs a run of `test/C-differential/entities.spec.ts`. `PG_TEXT_TYPES` is `decoding: 'pg'`,
  held to `pg` by `test/C-differential/values.spec.ts`. Do not copy another integration's list.
- Both lists and `unknownTypesAsString` go on the pool configuration, never into the dialect: a
  per-call list costs a round trip per new statement. Reasoning and measurements:
  `docs/decisions/value-decoding.md`.
- `mapOptions` rules (the URL read twice, `schema` and an empty password dropped, pool settings only
  when given): `docs/decisions/connection-settings.md`.
- `driverOptions` reach the pool unchanged, which is how MikroORM's `maxUses: 1` Workers setting
  works on postgrejs 3.16 (`docs/decisions/pool-max-uses.md`).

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

`pnpm run test:mikro-orm-suite` runs MikroORM's PostgreSQL tests on `pg` and on this driver in one
invocation and counts a test as failed only when `pg` passes it. How the redirect, the isolation and
the counting work, and what the 8 expected failures are: `docs/decisions/mikro-orm-suite.md`.

- **Never run MikroORM's suite against the local server.** Its `globalSetup` drops databases on
  `127.0.0.1:5432` and `5433`; the script runs everything in containers of their own.
- **Do not run `pnpm citest` while the suite runs.** `precitest` cleans `build/`; the script copies
  the build away at once, but only after its own `rman build`.
- `EXPECTED_FAILURES: 8` in `.github/workflows/mikro-orm-suite.yml` is the measured count. A run that
  moves it fails; go through `regressions.txt` in `$WORK_DIR`, then fix what regressed or update the
  number and the decision record with the reason.
- `KYSELY_POSTGREJS` points a run at a local kysely-postgrejs build, `POSTGREJS_DECODING` picks the
  decoding, `SKIP_CONTROL=1` reuses an earlier control result.

## Build and release

Single-package: the repository is the package. `.rmanrc.yml` inherits `@panates/rman-preset`.
`private: true` stays in the source manifest; rman drops it in the build. `CHANGELOG.md` is rman's.

- **A release commit made by hand pushes its tag too** (`rman version <bump> --yes --push`). The
  release workflow runs `rman version --yes` on `main` and reads released versions from the remote's
  tags; without the tag it bumps again. That is how the first release came out as 1.1.0: the
  `v1.0.0` commit reached `main`, its tag stayed local, and 1.0.0 was never published.
- Releases publish through npm Trusted Publishing (OIDC) from `release.yml`, with provenance. There
  is no npm token; a manual `npm publish` is not part of the flow.

## Working conventions

- **No fixups here. A gap in PostgreJS is reported, not worked around.** Write it up in
  `../postgrejs/.claude/local/<short-name>.md` - what was asked of the client, what it answered,
  the evidence, what `pg` does - and tell the `postgrejs` session. A gap in kysely-postgrejs goes to
  `../postgrejs-kysely/.claude/local/`. A workaround only with Eray's yes, carrying a comment naming
  the task file.
- Adapting to MikroORM is not a fixup: the connection-settings translation and the decoding lists
  are this package's job.
- A design decision gets a file in `docs/decisions/`; this file keeps the rule and links to it.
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
