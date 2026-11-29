# How MikroORM's connection settings become a PostgreJS pool configuration

`PostgrejsConnection.mapOptions()` builds the pool configuration. Each rule answers a difference
that was found by testing, between what MikroORM hands over and what PostgreJS does with it.

- **`clientUrl` is read twice.** MikroORM's `getConnectionOptions()` takes host, port, user,
  password and database from it, with its own rule that an explicit `host` (and the rest) wins
  over the URL, but it drops the query string, where `sslmode` and `application_name` live.
  PostgreJS's `parseConnectionString()` reads those, so its result goes underneath and MikroORM's
  fields go on top. Passing the URL as PostgreJS's `connectionString` instead was not an option:
  there the string wins over the fields, the opposite of MikroORM's rule.
- **`schema` is dropped.** PostgreJS turns a `schema` setting, or `?schema=` in a URL, into a
  `search_path` on every connection. `pg` never does; MikroORM reads `?schema=` itself and
  qualifies table names with it.
- **An empty password is dropped.** MikroORM answers `''` for a password nobody gave. `pg` reads
  that as none and falls back to `PGPASSWORD` and `.pgpass`; PostgreJS would send the empty string.
- **`pool.min`, `pool.max` and `pool.idleTimeoutMillis` are set only when given.** PostgreJS's pool
  takes an `undefined` as a value, not as "use the default".
- **`driverOptions` win over all of it.** They are a PostgreJS pool configuration plus `decoding`
  and `onPoolCreated`; an option this package does not know, such as `maxUses`, reaches the pool
  unchanged.

The `ssl` option `@mikro-orm/postgresql` derives from `sslmode` is `pg`'s vocabulary (`ssl: {}`,
`{ rejectUnauthorized: false }`). Here `sslmode` becomes PostgreJS's `requireSSL`, and TLS details
go in `driverOptions.ssl`. Two tests in MikroORM's suite assert `pg`'s shape and fail for that
reason.
