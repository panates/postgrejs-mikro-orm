import {
  AbstractSqlConnection,
  PostgreSqlConnection,
  Utils,
} from '@mikro-orm/postgresql';
import type { DatabaseConnection, Dialect } from 'kysely';
import { PostgrejsDialect } from 'kysely-postgrejs';
import {
  type FetchAsStringItem,
  parseConnectionString,
  Pool,
  type PoolConfiguration,
} from 'postgrejs';
import { MIKRO_ORM_TEXT_TYPES, PG_TEXT_TYPES } from './constants.js';
import type { PostgrejsDecoding, PostgrejsDriverOptions } from './options.js';

type ReserveHook = (connection: DatabaseConnection) => Promise<void>;

/**
 * The members of `PostgreSqlConnection` this class reaches at runtime but
 * MikroORM declares `private`. They are plain prototype methods in the
 * published JavaScript; the interface only lets TypeScript see them.
 */
interface PostgreSqlConnectionInternals {
  composeSessionContextOnReserve(userHook?: ReserveHook): ReserveHook;
}

/*
 * `PostgreSqlConnection` declares `createKyselyDialect`, `getNativeClient`
 * and `mapOptions` with `pg`'s types, which no PostgreJS override can
 * satisfy. Its constructor is re-typed here as producing a plain
 * `AbstractSqlConnection`, so this class inherits everything else at
 * runtime - `callRoutine` and its refcursor handling, the session-context
 * statements - and declares those three members with its own types.
 */
const PostgreSqlConnectionBase =
  PostgreSqlConnection as unknown as abstract new (
    ...args: ConstructorParameters<typeof PostgreSqlConnection>
  ) => AbstractSqlConnection &
    Pick<PostgreSqlConnection, 'callRoutine'> &
    PostgreSqlConnectionInternals;

/**
 * MikroORM's PostgreSQL connection, running on PostgreJS.
 *
 * Everything but the pool is `@mikro-orm/postgresql`'s own: this class
 * extends its `PostgreSqlConnection` and replaces only the Kysely dialect,
 * which MikroORM runs every statement through. The dialect is
 * `kysely-postgrejs`'s.
 */
export class PostgrejsConnection extends PostgreSqlConnectionBase {
  protected _pool?: Pool;

  /**
   * Builds the PostgreJS pool and the Kysely dialect over it.
   *
   * @param overrides `driverOptions` from the MikroORM configuration.
   */
  createKyselyDialect(overrides?: PostgrejsDriverOptions): Dialect {
    const { onPoolCreated, ...poolOverrides } = overrides ?? {};
    const pool = this.createPool(this.mapOptions(poolOverrides));
    this._pool = pool;
    pool.on('error', (e: Error) =>
      this.logger.warn('info', `PostgreSQL pool error: ${e.message}`),
    );
    void onPoolCreated?.(pool);
    const userOnReserve =
      this.options.onReserveConnection ??
      this.config.get('onReserveConnection');
    return new PostgrejsDialect({
      pool,
      onCreateConnection:
        this.options.onCreateConnection ??
        this.config.get('onCreateConnection'),
      onReserveConnection:
        this.config.get('sessionContext') === 'connection'
          ? this.composeSessionContextOnReserve(userOnReserve)
          : userOnReserve,
    });
  }

  /** Returns the PostgreJS pool backing this connection. */
  async getNativeClient(): Promise<Pool> {
    await this.ensureConnection();
    return this.requireNativeClient(this._pool);
  }

  /**
   * Translates MikroORM's connection settings into a PostgreJS pool
   * configuration.
   *
   * @param overrides Pool options from `driverOptions`; they win over
   * anything derived here.
   */
  mapOptions(overrides: PostgrejsDriverOptions = {}): PoolConfiguration {
    const { decoding, fetchAsString, ...poolOverrides } = overrides;
    /*
     * The URL is read twice. MikroORM's `getConnectionOptions()` already
     * takes host, port, user, password and database from it, with its own
     * rule that an explicit `host` (and the rest) wins over the URL - but
     * it drops the query string, where `sslmode` and `application_name`
     * live. PostgreJS's parser reads those, so its answer goes underneath
     * and MikroORM's fields on top.
     *
     * `schema` is dropped from both. PostgreJS turns it into a
     * `search_path` on every connection, which `pg` never does; MikroORM
     * reads `?schema=` itself and qualifies table names with it.
     */
    const fromMikroOrm = this.getConnectionOptions() as PoolConfiguration;
    // Never empty here: `getConnectionOptions()` has just parsed it, and
    // MikroORM's configuration always carries the platform's default URL.
    const url = (this.options.clientUrl ?? this.config.get('clientUrl'))!;
    const ret: PoolConfiguration = {
      ...parseConnectionString(url),
      ...fromMikroOrm,
    };
    delete ret.schema;
    /*
     * MikroORM answers an empty string for a password nobody gave. `pg`
     * reads that as "none" and falls back to `PGPASSWORD` and `.pgpass`;
     * PostgreJS would send the empty string.
     */
    if (ret.password === '') delete ret.password;
    /*
     * Only what was set: PostgreJS's pool takes an `undefined` as a value
     * rather than as "use the default".
     */
    const pool = this.config.get('pool');
    if (pool?.min != null) ret.min = pool.min;
    if (pool?.max != null) ret.max = pool.max;
    if (pool?.idleTimeoutMillis != null)
      ret.idleTimeoutMillis = pool.idleTimeoutMillis;
    /*
     * Set on the pool, not passed to the dialect. A list the call carries
     * makes PostgreJS prepare every new statement on first sight, to learn
     * its columns before asking for some of them as text - one more round
     * trip and a server-side statement per distinct SQL. MikroORM inlines
     * its parameters, so nearly every statement it sends is new. A list on
     * the connection takes the whole first run as text instead, and moves
     * to per-column formats once a statement is reused.
     */
    ret.fetchAsString = textTypes(decoding, fetchAsString);
    /*
     * A type PostgreJS has no binary decoder for - `regclass`, `citext`,
     * `hstore`, an enum - otherwise arrives as a raw Buffer. MikroORM's
     * schema introspection selects `indrelid::regclass` and reads it as a
     * table name, and `pg` gives the server's text for all of them.
     */
    ret.unknownTypesAsString = true;
    return Utils.mergeConfig(ret, poolOverrides);
  }

  /**
   * Creates the PostgreJS pool. A seam for tests, which substitute a fake.
   */
  protected createPool(config: PoolConfiguration): Pool {
    return new Pool(config);
  }
}

/**
 * The `fetchAsString` list for a decoding mode, with whatever the
 * application added through `driverOptions` after it.
 */
export function textTypes(
  decoding: PostgrejsDecoding = 'native',
  extra?: FetchAsStringItem[],
): FetchAsStringItem[] {
  if (decoding !== 'native' && decoding !== 'pg')
    throw new TypeError(
      `Unknown decoding "${decoding}" - expected "native" or "pg"`,
    );
  const list =
    decoding === 'pg'
      ? [...MIKRO_ORM_TEXT_TYPES, ...PG_TEXT_TYPES]
      : [...MIKRO_ORM_TEXT_TYPES];
  if (extra?.length) list.push(...extra);
  return list;
}
