# Running MikroORM's own suite

`scripts/run-mikro-orm-suite.sh` runs every MikroORM test file that uses PostgreSQL against this
driver, with a control run on `pg` in the same invocation.

## The redirect

MikroORM's tests import `PostgreSqlDriver` from `@mikro-orm/postgresql`; there is no driver switch.
`scripts/mikro-orm-suite.patch` adds one resolver to `vitest.config.ts`, active when
`MIKRO_ORM_SUITE_DRIVER=postgrejs`, which answers that import with
`tests/postgrejs/postgresql-redirect.ts`. The redirect exports this driver under
`@mikro-orm/postgresql`'s names. The driver's own imports, and the redirect's, keep the real
package. The build is copied into the checkout outside `node_modules`, so vite applies MikroORM's
alias to its imports too and the run has one copy of MikroORM, from `packages/*/src`. Without the
variable the suite runs unchanged, which is the control run. `POSTGREJS_DECODING` picks the
driver's decoding for a whole run.

The driver's dependencies are installed into that directory before the build is copied in, with a
manifest of its own and without peers. With the build's manifest present npm takes `postgrejs` for
one of its peers and leaves it out, and without a manifest it walks up to MikroORM's workspace root.
A local kysely-postgrejs (`KYSELY_POSTGREJS`) is installed as a copy, because Node resolves a linked
package's imports from where the link points.

## Isolation

MikroORM's `globalSetup` drops databases on `127.0.0.1:5432` and `5433` (`DROP DATABASE ... WITH
(FORCE)`), and some tests name those ports. Nothing runs on the host: a throwaway PostgreSQL
container owns a network namespace, a PostGIS container joins it on 5433, and the tests run in a
Node container that joins it too. Inside, `127.0.0.1:5432` is the throwaway server. The images are
the ones MikroORM's own `docker-compose.yml` names.

## Counting

`scripts/compare-mikro-orm-suite.mjs` counts a test as failed only when `pg` passes it and this
driver does not. Anything short of a pass counts, skipped included: vitest marks a file's tests
skipped when its `beforeAll` throws, which is how most failures showed on kysely-postgrejs 1.2.3.

## The result

MikroORM 7.2.13, 347 test files, default decoding: the control run passes 1558 tests. On this
driver 8 of them do not pass, and all 8 test `pg`'s own API rather than behaviour:

- `onPoolCreated` receiving a `pg.Pool`;
- mocks of `pg.Pool.prototype.connect` (2);
- `pg-connection-string`'s `ssl` option shape (2);
- a reset of the `pg` client's socket;
- `pg-pool`'s `totalCount` and `idleCount` (2). On postgrejs 3.16 these two single-use tests get as
  far as those counters: 18 acquires, all distinct connections, as on `pg`.

Some tests pass for the wrong reason: `pool.totalCount === pool.idleCount` holds because both are
`undefined` on a PostgreJS pool.

`EXPECTED_FAILURES: 8` in `.github/workflows/mikro-orm-suite.yml` is that count.
