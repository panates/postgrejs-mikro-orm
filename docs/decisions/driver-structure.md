# How the driver is built on MikroORM

MikroORM 7 sends every statement through Kysely. `@mikro-orm/sql`'s `AbstractSqlConnection` builds a
`Kysely` from `createKyselyDialect()`, and `@mikro-orm/postgresql`'s `PostgreSqlConnection` returns
Kysely's `PostgresDialect` over a `pg` pool there. This package extends `PostgreSqlConnection` and
returns `kysely-postgrejs`'s `PostgrejsDialect` over a PostgreJS pool instead.

## What stays MikroORM's

Everything but the pool: `PostgreSqlPlatform`, the query builder, the schema generator, the
migrator, `callRoutine` and its refcursor handling, and the session-context statements run on
reserve (`reset all`, `set_config`, `set role`). Extending `PostgreSqlConnection` rather than
`AbstractSqlConnection` is what keeps `callRoutine` and the session context MikroORM's own code;
writing the connection from `AbstractSqlConnection` would mean copying both and following their
changes by hand.

The cost is that `@mikro-orm/postgresql` is a peer dependency, so `pg` is installed and imported
even though no query goes through it.

## `@mikro-orm/pglite` as the model

`@mikro-orm/pglite` is the other PostgreSQL driver MikroORM ships that does not run on `pg`. Its
driver extends `AbstractSqlDriver` and uses `BasePostgreSqlEntityManager`, and `PostgrejsDriver`
does the same. `PostgreSqlEntityManager` constrains its driver type to `PostgreSqlDriver`, so it
cannot be this driver's entity manager.

## Typing the subclass

`PostgreSqlConnection` declares `createKyselyDialect`, `getNativeClient` and `mapOptions` with
`pg`'s types (`PostgresDialect`, `pg.Pool`, `pg.PoolConfig`), which no PostgreJS override can
satisfy. `src/connection.ts` re-types its constructor as producing a plain `AbstractSqlConnection`
and declares those three with PostgreJS's types. It also calls `composeSessionContextOnReserve`,
which MikroORM declares `private` but publishes as an ordinary prototype method; a unit test fails
if a MikroORM release renames it. The peer range stops at 7.3 for the same reason.

## One file for the driver and the ORM class

`PostgrejsDriver.getORMClass()` answers `PostgrejsMikroORM`, and `PostgrejsMikroORM`'s
configuration preselects `PostgrejsDriver`. `@mikro-orm/postgresql` keeps the two in separate files
that import each other; `rman check` refuses that cycle, so `src/driver.ts` holds both.

## The package exports `@mikro-orm/postgresql`

`src/index.ts` re-exports everything `@mikro-orm/postgresql` does and shadows `MikroORM`,
`defineConfig`, `Options` and `EntityManager` with this package's own, so an application can switch
its import from one package to the other. `PostgreSqlDriver` stays reachable under its own name.
