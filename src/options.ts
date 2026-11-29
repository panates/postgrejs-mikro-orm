import type { Pool, PoolConfiguration } from 'postgrejs';

/**
 * How PostgreSQL values are handed to MikroORM.
 *
 * - `'native'` (default): PostgreJS decodes every type itself, except the
 *   few MikroORM's platform reads from strings - dates, timestamps,
 *   intervals, `time` and `numeric` (see `MIKRO_ORM_TEXT_TYPES`). Entity
 *   properties come out the same as on `@mikro-orm/postgresql`; raw rows
 *   from `em.execute()` carry PostgreJS's values, so a `count(*)` is a
 *   number rather than a string.
 * - `'pg'`: raw rows also carry the values `@mikro-orm/postgresql`
 *   gives - `int8` and `money` as strings, ranges and geometric types as
 *   the server's text. For code moving off `pg` that reads raw results.
 */
export type PostgrejsDecoding = 'native' | 'pg';

/**
 * What `driverOptions` takes with this driver: a PostgreJS pool
 * configuration, plus two options of the driver's own.
 *
 * The connection settings MikroORM knows about (`host`, `port`, `user`,
 * `password`, `dbName`, `clientUrl`, `pool.min`, `pool.max`,
 * `pool.idleTimeoutMillis`) come from MikroORM's own configuration;
 * anything set here wins over them.
 */
export interface PostgrejsDriverOptions extends PoolConfiguration {
  /** See {@link PostgrejsDecoding}. Defaults to `'native'`. */
  decoding?: PostgrejsDecoding;

  /**
   * Called with the PostgreJS pool once it is created, before any
   * connection is opened - the same hook `@mikro-orm/postgresql` offers
   * for its `pg` pool.
   */
  onPoolCreated?: (pool: Pool) => void | Promise<void>;
}
