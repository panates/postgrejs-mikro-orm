import { expect } from 'expect';
import { PostgrejsDialect } from 'kysely-postgrejs';
import { DataTypeOIDs } from 'postgrejs';
import {
  Configuration,
  MIKRO_ORM_TEXT_TYPES,
  PostgrejsConnection,
  PostgrejsDriver,
  PostgreSqlConnection,
  textTypes,
} from '../../src/index.js';
import { FakePool, FakePoolConnection } from '../_support/fakes.js';

function configure(options: Record<string, any> = {}): Configuration {
  return new Configuration(
    { driver: PostgrejsDriver, dbName: 'db1', ...options } as any,
    false,
  );
}

function connect(options?: Record<string, any>, connectionOptions?: any) {
  return new FakePoolConnection(configure(options), connectionOptions);
}

describe('PostgrejsConnection', () => {
  afterEach(() => {
    FakePoolConnection.pools.length = 0;
  });

  it("is @mikro-orm/postgresql's connection underneath", () => {
    expect(connect()).toBeInstanceOf(PostgreSqlConnection);
  });

  describe('mapOptions', () => {
    it("takes MikroORM's connection settings", () => {
      const options = connect({
        host: 'db.local',
        port: 6543,
        user: 'app',
        password: 'secret',
      }).mapOptions();
      expect(options).toMatchObject({
        host: 'db.local',
        port: 6543,
        user: 'app',
        password: 'secret',
        database: 'db1',
      });
    });

    it('reads sslmode and application_name from clientUrl', () => {
      const options = connect({
        dbName: undefined,
        clientUrl:
          'postgresql://u:p%40ss@h:6000/x?sslmode=require&application_name=app',
      }).mapOptions();
      expect(options).toMatchObject({
        host: 'h',
        port: 6000,
        user: 'u',
        password: 'p@ss',
        database: 'x',
        requireSSL: true,
        applicationName: 'app',
      });
    });

    it("lets MikroORM's explicit fields win over clientUrl", () => {
      const options = connect({
        clientUrl: 'postgresql://u@h:6000/x?application_name=app',
        host: 'other',
        dbName: 'db1',
      }).mapOptions();
      expect(options).toMatchObject({
        host: 'other',
        database: 'db1',
        applicationName: 'app',
      });
    });

    it('takes the replica URL of a read connection', () => {
      const connection = new FakePoolConnection(
        configure(),
        { clientUrl: 'postgresql://r@replica:7000/rdb?application_name=ro' },
        'read',
      );
      expect(connection.mapOptions()).toMatchObject({
        host: 'replica',
        port: 7000,
        user: 'r',
        database: 'rdb',
        applicationName: 'ro',
      });
    });

    it('never passes a schema, which PostgreJS would turn into a search_path', () => {
      const fromUrl = connect({
        clientUrl: 'postgresql://u@h/x?schema=tenant',
      }).mapOptions();
      expect(fromUrl).not.toHaveProperty('schema');
      const fromConfig = connect({ schema: 'tenant' }).mapOptions();
      expect(fromConfig).not.toHaveProperty('schema');
    });

    it('drops the empty password MikroORM answers when none was given', () => {
      expect(connect().mapOptions()).not.toHaveProperty('password');
    });

    it("takes MikroORM's pool settings, and only those that were set", () => {
      const all = connect({
        pool: { min: 1, max: 3, idleTimeoutMillis: 500 },
      }).mapOptions();
      expect(all).toMatchObject({ min: 1, max: 3, idleTimeoutMillis: 500 });
      const none = connect().mapOptions();
      expect(none).not.toHaveProperty('min');
      expect(none).not.toHaveProperty('max');
      expect(none).not.toHaveProperty('idleTimeoutMillis');
    });

    it('lets driverOptions win over everything', () => {
      const options = connect({
        host: 'a',
        pool: { max: 3 },
      }).mapOptions({ host: 'b', max: 9, unknownTypesAsString: false });
      expect(options).toMatchObject({
        host: 'b',
        max: 9,
        unknownTypesAsString: false,
      });
    });

    it('passes pool options it does not know through, such as maxUses', () => {
      // MikroORM's Cloudflare Workers guide sets `maxUses: 1`; PostgreJS
      // forwards it to lightning-pool, which retires a connection on release.
      const options = connect().mapOptions({
        max: Number.POSITIVE_INFINITY,
        maxUses: 1,
      } as any);
      expect(options).toMatchObject({
        max: Number.POSITIVE_INFINITY,
        maxUses: 1,
      });
    });

    it('asks for the native text types and unknown types as text', () => {
      const options = connect().mapOptions();
      expect(options.fetchAsString).toEqual([...MIKRO_ORM_TEXT_TYPES]);
      expect(options.unknownTypesAsString).toBe(true);
    });

    it("asks for pg's text types in 'pg' mode", () => {
      const options = connect().mapOptions({ decoding: 'pg' });
      expect(options.fetchAsString).toEqual(textTypes('pg'));
      expect(options).not.toHaveProperty('decoding');
    });

    it('adds the fetchAsString of driverOptions to the list', () => {
      const options = connect().mapOptions({
        fetchAsString: [DataTypeOIDs.int8],
      });
      expect(options.fetchAsString).toEqual([
        ...MIKRO_ORM_TEXT_TYPES,
        DataTypeOIDs.int8,
      ]);
    });
  });

  describe('createKyselyDialect', () => {
    it('returns the kysely-postgrejs dialect over a PostgreJS pool', () => {
      const connection = connect();
      const dialect = connection.createKyselyDialect({ max: 2 });
      expect(dialect).toBeInstanceOf(PostgrejsDialect);
      const pool = FakePoolConnection.pools[0];
      expect(pool.config).toMatchObject({ max: 2, database: 'db1' });
      expect((dialect as any)._config.pool).toBe(pool);
    });

    it('calls onPoolCreated with the pool, and keeps it out of the pool config', () => {
      let seen: unknown;
      connect().createKyselyDialect({
        onPoolCreated: pool => {
          seen = pool;
        },
      });
      const pool = FakePoolConnection.pools[0];
      expect(seen).toBe(pool);
      expect(pool.config).not.toHaveProperty('onPoolCreated');
    });

    it('works without driverOptions', () => {
      expect(connect().createKyselyDialect()).toBeInstanceOf(PostgrejsDialect);
    });

    it("logs the pool's errors instead of leaving them unheard", () => {
      const warnings: string[] = [];
      const connection = connect();
      (connection as any).logger = {
        warn: (_ns: string, message: string) => warnings.push(message),
      };
      connection.createKyselyDialect();
      FakePoolConnection.pools[0].emit('error', new Error('terminated'));
      expect(warnings).toEqual(['PostgreSQL pool error: terminated']);
    });

    it('passes the connection hooks of the MikroORM config', () => {
      const onCreateConnection = async () => undefined;
      const onReserveConnection = async () => undefined;
      const dialect: any = connect({
        onCreateConnection,
        onReserveConnection,
      }).createKyselyDialect();
      expect(dialect._config.onCreateConnection).toBe(onCreateConnection);
      expect(dialect._config.onReserveConnection).toBe(onReserveConnection);
    });

    it('prefers the hooks of a replica connection', () => {
      const onReserveConnection = async () => undefined;
      const dialect: any = new FakePoolConnection(
        configure({ onReserveConnection: async () => undefined }),
        { onReserveConnection },
        'read',
      ).createKyselyDialect();
      expect(dialect._config.onReserveConnection).toBe(onReserveConnection);
    });

    it("wraps the reserve hook in MikroORM's session context statements", async () => {
      const seen: string[] = [];
      const dialect: any = connect({
        sessionContext: 'connection',
        onReserveConnection: async () => {
          seen.push('user hook');
        },
      }).createKyselyDialect();
      const fake = {
        executeQuery: async (q: any) => {
          seen.push(q.sql);
          return { rows: [] };
        },
      };
      await dialect._config.onReserveConnection(fake);
      expect(seen).toEqual(['reset all', 'reset role', 'user hook']);
    });
  });

  describe('getNativeClient', () => {
    it('answers the PostgreJS pool', async () => {
      const connection = connect();
      (connection as any).ensureConnection = async () => {
        connection.createKyselyDialect();
      };
      expect(await connection.getNativeClient()).toBe(
        FakePoolConnection.pools[0],
      );
    });

    it('refuses when the pool came from somewhere else', async () => {
      const connection = connect();
      (connection as any).ensureConnection = async () => undefined;
      await expect(connection.getNativeClient()).rejects.toThrow(
        'The native client is not available',
      );
    });
  });

  it('builds a real PostgreJS pool outside the tests', async () => {
    const connection = new PostgrejsConnection(configure());
    connection.createKyselyDialect({ min: 0 });
    const pool: any = (connection as any)._pool;
    expect(pool).not.toBeInstanceOf(FakePool);
    expect(pool.constructor.name).toBe('Pool');
    await pool.close();
  });
});
