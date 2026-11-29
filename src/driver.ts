import {
  type AnyEntity,
  type Configuration,
  type Constructor,
  defineConfig,
  type EntityClass,
  type EntityManager as CoreEntityManager,
  EntityManagerType,
  type EntitySchema,
  type IDatabaseDriver,
  type MikroORM,
  type Options,
} from '@mikro-orm/core';
import {
  AbstractSqlDriver,
  BasePostgreSqlEntityManager,
  PostgreSqlPlatform,
  SqlMikroORM,
} from '@mikro-orm/postgresql';
import { PostgrejsConnection } from './connection.js';

/*
 * The driver and the ORM class live in one file because each names the
 * other: the driver answers `getORMClass()`, and the ORM's configuration
 * preselects the driver.
 */

/**
 * MikroORM's PostgreSQL driver on PostgreJS.
 *
 * The platform, the schema generator and the query builder are
 * `@mikro-orm/postgresql`'s; only the connection differs. The entity
 * manager is the PostgreSQL one every MikroORM PostgreSQL driver shares,
 * `BasePostgreSqlEntityManager`.
 *
 * ```ts
 * import { MikroORM } from 'mikro-orm-postgrejs';
 *
 * const orm = await MikroORM.init({ dbName: 'app', entities: [User] });
 * ```
 */
export class PostgrejsDriver extends AbstractSqlDriver<PostgrejsConnection> {
  declare [EntityManagerType]: BasePostgreSqlEntityManager<this>;

  constructor(config: Configuration) {
    super(config, new PostgreSqlPlatform(), PostgrejsConnection, [
      'kysely',
      'postgrejs',
    ]);
  }

  createEntityManager(useContext?: boolean): this[typeof EntityManagerType] {
    const EntityManagerClass = this.config.get(
      'entityManager',
      BasePostgreSqlEntityManager,
    );
    return new EntityManagerClass(
      this.config,
      this,
      this.metadata,
      useContext,
    ) as this[typeof EntityManagerType];
  }

  /** @inheritDoc */
  getORMClass(): Constructor<PostgrejsMikroORM> {
    return PostgrejsMikroORM;
  }
}

/**
 * The entity manager of an ORM on this driver - `@mikro-orm/postgresql`'s
 * `EntityManager` under the name it has there.
 */
export type EntityManager<Driver extends AbstractSqlDriver = PostgrejsDriver> =
  BasePostgreSqlEntityManager<Driver>;
export const EntityManager = BasePostgreSqlEntityManager;

type EntityItem = string | EntityClass<AnyEntity> | EntitySchema;

/** MikroORM options with this driver. */
export type PostgrejsOptions<
  EM extends BasePostgreSqlEntityManager<PostgrejsDriver> =
    BasePostgreSqlEntityManager<PostgrejsDriver>,
  Entities extends readonly EntityItem[] = EntityItem[],
> = Partial<Options<PostgrejsDriver, EM, Entities>>;

/**
 * A type-safe MikroORM configuration with this driver - the counterpart
 * of `@mikro-orm/postgresql`'s `defineConfig`.
 */
export function definePostgrejsConfig<
  EM extends BasePostgreSqlEntityManager<PostgrejsDriver> =
    BasePostgreSqlEntityManager<PostgrejsDriver>,
  Entities extends readonly EntityItem[] = EntityItem[],
>(options: PostgrejsOptions<EM, Entities>): PostgrejsOptions<EM, Entities> {
  return defineConfig({ driver: PostgrejsDriver, ...options });
}

/**
 * `MikroORM` with this driver preselected - the counterpart of
 * `@mikro-orm/postgresql`'s `MikroORM`.
 */
export class PostgrejsMikroORM<
  EM extends BasePostgreSqlEntityManager<PostgrejsDriver> =
    BasePostgreSqlEntityManager<PostgrejsDriver>,
  Entities extends readonly EntityItem[] = EntityItem[],
> extends SqlMikroORM<PostgrejsDriver, EM, Entities> {
  /** @inheritDoc */
  static async init<
    D extends IDatabaseDriver = PostgrejsDriver,
    EM extends CoreEntityManager<D> = D[typeof EntityManagerType] &
      CoreEntityManager<D>,
    Entities extends readonly EntityItem[] = EntityItem[],
  >(
    options: Partial<Options<D, EM, Entities>>,
  ): Promise<MikroORM<D, EM, Entities>> {
    return super.init(definePostgrejsConfig(options as any) as any) as any;
  }

  /** @inheritDoc */
  constructor(options: PostgrejsOptions<EM, Entities>) {
    super(definePostgrejsConfig(options));
  }
}
