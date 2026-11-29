import * as pgPackage from '@mikro-orm/postgresql';
import { expect } from 'expect';
import * as index from '../../src/index.js';
import {
  BasePostgreSqlEntityManager,
  Configuration,
  defineConfig,
  EntityManager,
  EntitySchema,
  MikroORM,
  PostgrejsConnection,
  PostgrejsDriver,
  PostgrejsMikroORM,
  PostgreSqlPlatform,
} from '../../src/index.js';

const Thing = new EntitySchema<any>({
  name: 'Thing',
  properties: { id: { type: 'integer', primary: true } },
});

describe('PostgrejsDriver', () => {
  const config = () =>
    new Configuration(
      { driver: PostgrejsDriver, dbName: 'db1', entities: [Thing] } as any,
      false,
    );

  it("runs on this package's connection and @mikro-orm/postgresql's platform", () => {
    const driver = new PostgrejsDriver(config());
    expect(driver.getConnection()).toBeInstanceOf(PostgrejsConnection);
    expect(driver.getPlatform()).toBeInstanceOf(PostgreSqlPlatform);
    expect(driver.getDependencies()).toEqual(['kysely', 'postgrejs']);
  });

  it('builds read replicas on the same connection class', () => {
    const driver = new PostgrejsDriver(
      new Configuration(
        {
          driver: PostgrejsDriver,
          dbName: 'db1',
          replicas: [{ host: 'replica' }],
        } as any,
        false,
      ),
    );
    expect(driver.getConnection('read')).toBeInstanceOf(PostgrejsConnection);
    expect(driver.getConnection('read')).not.toBe(driver.getConnection());
  });

  it("answers PostgreSQL's entity manager", () => {
    const driver = new PostgrejsDriver(config());
    expect(driver.createEntityManager()).toBeInstanceOf(
      BasePostgreSqlEntityManager,
    );
  });

  it('answers the entity manager the config names', () => {
    class MyEntityManager extends BasePostgreSqlEntityManager {}
    const driver = new PostgrejsDriver(
      new Configuration(
        {
          driver: PostgrejsDriver,
          dbName: 'db1',
          entityManager: MyEntityManager,
        } as any,
        false,
      ),
    );
    expect(driver.createEntityManager()).toBeInstanceOf(MyEntityManager);
  });

  it('answers its own ORM class', () => {
    expect(new PostgrejsDriver(config()).getORMClass()).toBe(PostgrejsMikroORM);
  });
});

describe('PostgrejsMikroORM', () => {
  it('preselects the driver', () => {
    expect(defineConfig({ dbName: 'db1' }).driver).toBe(PostgrejsDriver);
    expect(index.definePostgrejsConfig).toBe(defineConfig);
  });

  it('lets a config name another driver', () => {
    class OtherDriver extends PostgrejsDriver {}
    expect(defineConfig({ driver: OtherDriver }).driver).toBe(OtherDriver);
  });

  it('builds an ORM on this driver synchronously', async () => {
    const orm = new MikroORM({ dbName: 'db1', entities: [Thing] });
    expect(orm.driver).toBeInstanceOf(PostgrejsDriver);
    expect(orm.em).toBeInstanceOf(BasePostgreSqlEntityManager);
    await orm.close();
  });

  it('builds one through init(), which connects lazily', async () => {
    const orm = await MikroORM.init({ dbName: 'db1', entities: [Thing] });
    expect(orm).toBeInstanceOf(PostgrejsMikroORM);
    expect(orm.driver).toBeInstanceOf(PostgrejsDriver);
    await orm.close();
  });
});

describe('package exports', () => {
  it('can stand in for @mikro-orm/postgresql in an import', () => {
    const missing = Object.keys(pgPackage).filter(k => !(k in index));
    expect(missing).toEqual([]);
  });

  it('shadows the ORM entry points with its own', () => {
    expect(index.MikroORM).toBe(PostgrejsMikroORM);
    expect(index.MikroORM).not.toBe(pgPackage.MikroORM);
    expect(index.defineConfig).not.toBe(pgPackage.defineConfig);
    expect(EntityManager).toBe(BasePostgreSqlEntityManager);
  });

  it("keeps @mikro-orm/postgresql's own driver reachable", () => {
    expect(index.PostgreSqlDriver).toBe(pgPackage.PostgreSqlDriver);
  });
});
