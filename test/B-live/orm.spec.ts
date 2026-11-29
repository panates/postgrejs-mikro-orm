import { expect } from 'expect';
import { Pool } from 'postgrejs';
import {
  defineEntity,
  type MikroORM,
  p,
  RequestContext,
  Routine,
} from '../../src/index.js';
import { executeScript, openOrm } from '../_support/live.js';

const Author = defineEntity({
  name: 'LiveAuthor',
  tableName: 'live_author',
  properties: {
    id: p.integer().primary().autoincrement(),
    name: p.string(),
    email: p.string().columnType('citext').nullable(),
    born: p.date().nullable(),
    mood: p.enum(['happy', 'sad']).nativeEnumName('live_mood').nullable(),
    tags: p.array().nullable(),
  },
});

const Book = defineEntity({
  name: 'LiveBook',
  tableName: 'live_book',
  properties: {
    id: p.integer().primary().autoincrement(),
    title: p.string(),
    author: () => p.manyToOne(Author),
  },
});

const TwoCursors = Routine.create<Record<string, never>, unknown[][]>({
  name: 'live_two_cursors',
  type: 'procedure',
  language: 'plpgsql',
  params: {
    c1: { type: 'refcursor', direction: 'out', ref: true },
    c2: { type: 'refcursor', direction: 'out', ref: true },
  },
  body: `
    open c1 for select 1 as a union select 2 as a order by a;
    open c2 for select 'foo'::text as label union select 'bar' order by label;
  `,
});

describe('live: MikroORM on PostgreJS', () => {
  let orm: MikroORM;

  before(async () => {
    orm = await openOrm({ entities: [Author, Book], routines: [TwoCursors] });
    await orm.schema.refresh();
  });

  after(async () => {
    await orm?.schema.drop();
    await orm?.close(true);
  });

  beforeEach(async () => {
    await orm.em.execute('truncate live_book, live_author restart identity');
  });

  it('runs on a PostgreJS pool', async () => {
    const pool = await orm.em.getConnection().getNativeClient();
    expect(pool).toBeInstanceOf(Pool);
    expect(await orm.isConnected()).toBe(true);
  });

  it('reads back the schema it created without a diff', async () => {
    // The introspection reads `indrelid::regclass`, a citext column and a
    // native enum - all types PostgreJS has no binary decoder for.
    expect(await orm.schema.getUpdateSchemaSQL({ wrap: false })).toBe('');
  });

  it('writes, reads, updates and deletes entities', async () => {
    const em = orm.em.fork();
    const author = em.create(Author, {
      name: 'Jon',
      email: 'Jon@Example.com',
      born: '1990-02-03',
      mood: 'happy',
      tags: ['a', 'b,c'],
    });
    em.create(Book, { title: 'One', author });
    em.create(Book, { title: 'Two', author });
    await em.flush();

    const read = await orm.em
      .fork()
      .findOneOrFail(Author, { email: 'jon@example.com' });
    expect(read).toMatchObject({
      name: 'Jon',
      email: 'Jon@Example.com',
      born: '1990-02-03',
      mood: 'happy',
      tags: ['a', 'b,c'],
    });

    const em2 = orm.em.fork();
    const book = await em2.findOneOrFail(
      Book,
      { title: 'One' },
      { populate: ['author'] },
    );
    expect(book.author.name).toBe('Jon');
    book.title = 'Uno';
    em2.remove(em2.getReference(Book, 2));
    await em2.flush();
    const titles = (await orm.em.fork().find(Book, {})).map(b => b.title);
    expect(titles).toEqual(['Uno']);
    expect(await orm.em.fork().count(Book)).toBe(1);
  });

  it('commits a transaction', async () => {
    await orm.em.transactional(async em => {
      em.create(Author, { name: 'Committed' });
    });
    expect(await orm.em.fork().count(Author)).toBe(1);
  });

  it('rolls a transaction back when the callback throws', async () => {
    await expect(
      orm.em.transactional(async em => {
        em.create(Author, { name: 'Gone' });
        await em.flush();
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await orm.em.fork().count(Author)).toBe(0);
  });

  it('rolls back to a savepoint and keeps the outer transaction', async () => {
    await orm.em.transactional(async em => {
      em.create(Author, { name: 'Outer' });
      await em.flush();
      await expect(
        em.transactional(async inner => {
          inner.create(Author, { name: 'Inner' });
          await inner.flush();
          throw new Error('inner');
        }),
      ).rejects.toThrow('inner');
    });
    const names = (await orm.em.fork().find(Author, {})).map(a => a.name);
    expect(names).toEqual(['Outer']);
  });

  it('fails a COMMIT that PostgreSQL answered with ROLLBACK', async () => {
    // kysely-postgrejs 1.2.3 reported that COMMIT as a commit; 1.2.4 throws
    // Kysely's AbortedTransactionError, as Kysely's own pg dialect does.
    await expect(
      orm.em.transactional(async em => {
        await em.execute(`insert into live_author (name) values ('lost')`);
        await em.execute('select 1/0').catch(() => undefined);
      }),
    ).rejects.toThrow();
    expect(await orm.em.fork().count(Author)).toBe(0);
  });

  it('keeps a failed statement fatal to its transaction, as PostgreSQL does', async () => {
    await expect(
      orm.em.transactional(async em => {
        await em.execute('select 1/0').catch(() => undefined);
        await em.execute('select 1');
      }),
    ).rejects.toThrow(/current transaction is aborted/);
  });

  it('streams rows through a cursor', async () => {
    const rows: number[] = [];
    const connection = orm.em.getConnection();
    for await (const row of connection.stream(
      'select generate_series(1, 250) as n',
    ))
      rows.push((row as any).n);
    expect(rows.length).toBe(250);
    expect(rows[249]).toBe(250);
  });

  it('streams entities', async () => {
    const em = orm.em.fork();
    for (let i = 0; i < 5; i++) em.create(Author, { name: `A${i}` });
    await em.flush();
    const names: string[] = [];
    for await (const author of orm.em
      .fork()
      .stream(Author, { orderBy: { id: 'asc' } }))
      names.push(author.name);
    expect(names).toEqual(['A0', 'A1', 'A2', 'A3', 'A4']);
  });

  it('reads the refcursors a procedure opens', async () => {
    const sets = await orm.em.transactional(em =>
      em.callRoutine(TwoCursors, {}),
    );
    expect(sets).toEqual([
      [{ a: 1 }, { a: 2 }],
      [{ label: 'bar' }, { label: 'foo' }],
    ]);
  });

  it('cancels a running query on abort and keeps the pool usable', async () => {
    const ac = new AbortController();
    const fork = orm.em.fork({
      signal: ac.signal,
      inflightQueryAbortStrategy: 'cancel query',
    });
    const started = Date.now();
    setTimeout(() => ac.abort(new Error('user-cancelled')), 200);
    await expect(fork.execute('select pg_sleep(30)')).rejects.toThrow(
      'user-cancelled',
    );
    expect(Date.now() - started).toBeLessThan(10000);
    const [row] = await orm.em.execute('select 1 as one');
    expect(row.one).toBe(1);
    const running = await orm.em.execute(
      `select count(*)::int as n from pg_stat_activity
       where query = 'select pg_sleep(30)' and state = 'active'`,
    );
    expect(running[0].n).toBe(0);
  });

  it('decodes a count natively by default', async () => {
    const [row] = await orm.em.execute('select count(*) as n from pg_class');
    expect(typeof row.n).toBe('number');
  });
});

describe('live: schema generator', () => {
  const Owner = defineEntity({
    name: 'LiveOwner',
    tableName: 'live_owner',
    properties: {
      id: p.integer().primary().autoincrement(),
      name: p.string().index(),
    },
  });
  const Pet = defineEntity({
    name: 'LivePet',
    tableName: 'live_pet',
    properties: {
      id: p.integer().primary().autoincrement(),
      owner: () => p.manyToOne(Owner),
    },
  });

  it('creates and drops the schema with orm.schema.refresh()', async () => {
    // Two tables, an index and a foreign key: MikroORM batches that DDL into
    // multi-statement SQL with no parameters, which kysely-postgrejs sends
    // over the simple protocol since 1.2.4 (before that, PostgreSQL refused it
    // with 42601).
    const orm = await openOrm({ entities: [Owner, Pet] });
    try {
      await orm.schema.refresh();
      await orm.schema.refresh();
      const tables = await orm.em.execute(
        `select tablename from pg_tables where tablename in ('live_owner', 'live_pet') order by 1`,
      );
      expect(tables.map(t => t.tablename)).toEqual(['live_owner', 'live_pet']);
      await orm.schema.drop();
    } finally {
      await orm.close(true);
    }
  });
});

describe('live: session context on the connection', () => {
  let orm: MikroORM;

  before(async () => {
    orm = await openOrm({ entities: [Author], sessionContext: 'connection' });
  });

  after(async () => {
    await orm?.close(true);
  });

  /*
   * The 'connection' strategy reads the session context of the entity
   * manager in the current request context, so the queries run inside one.
   */
  function inContext<T>(cb: (em: any) => Promise<T>): Promise<T> {
    return RequestContext.create(orm.em, () =>
      cb(RequestContext.getEntityManager()),
    );
  }

  it("sets the context's variables and role on each connection it reserves", async () => {
    const row = await inContext(async em => {
      em.setSessionContext({
        role: 'pg_read_all_data',
        variables: { 'app.tenant': 'acme' },
      });
      const [r] = await em.execute(
        `select current_setting('app.tenant', true) as v, current_user as role`,
      );
      return r;
    });
    expect(row).toEqual({ v: 'acme', role: 'pg_read_all_data' });
  });

  it('resets them for a context that does not set them', async () => {
    await inContext(async em => {
      em.setSessionContext({ variables: { 'app.tenant': 'acme' } });
      await em.execute('select 1');
    });
    const row = await inContext(async em => {
      const [r] = await em.execute(
        `select coalesce(current_setting('app.tenant', true), '') as v,
                current_user = session_user as same_role`,
      );
      return r;
    });
    expect(row).toEqual({ v: '', same_role: true });
  });
});

describe('live: connection settings', () => {
  it('connects from a clientUrl alone', async () => {
    const { PGUSER, PGPASSWORD, PGHOST, PGPORT } = process.env;
    const orm = await openOrm({
      clientUrl:
        `postgresql://${PGUSER}:${PGPASSWORD}@${PGHOST}:${PGPORT}` +
        '/mikro_orm_postgrejs_test?application_name=mikro-live',
      entities: [Author],
      host: undefined,
      port: undefined,
      user: undefined,
      password: undefined,
      dbName: undefined,
    });
    try {
      const [row] = await orm.em.execute(
        `select current_database() as db, current_setting('application_name') as app`,
      );
      expect(row).toEqual({
        db: 'mikro_orm_postgrejs_test',
        app: 'mikro-live',
      });
    } finally {
      await orm.close(true);
    }
  });

  it('runs the onCreateConnection and onReserveConnection hooks', async () => {
    const calls: string[] = [];
    const orm = await openOrm({
      entities: [Author],
      pool: { min: 0, max: 1 },
      onCreateConnection: async () => {
        calls.push('create');
      },
      onReserveConnection: async () => {
        calls.push('reserve');
      },
    });
    try {
      await orm.em.execute('select 1');
      await orm.em.execute('select 1');
      // One physical connection, so one create; a reserve for every acquire.
      expect(calls.filter(c => c === 'create')).toEqual(['create']);
      expect(calls.filter(c => c === 'reserve').length).toBeGreaterThan(1);
      expect(calls[0]).toBe('create');
    } finally {
      await orm.close(true);
    }
  });

  it("retires each connection on release with MikroORM's Workers setting", async () => {
    // `{ max: Infinity, maxUses: 1 }` is what MikroORM's Cloudflare Workers
    // guide configures, so no request reuses another request's connection.
    // PostgreJS honours `maxUses` from 3.16.
    const orm = await openOrm({
      entities: [Author],
      driverOptions: { max: Number.POSITIVE_INFINITY, maxUses: 1 },
    });
    try {
      const pids = new Set<number>();
      for (let i = 0; i < 3; i++) {
        const [row] = await orm.em
          .fork()
          .execute('select pg_backend_pid() as pid');
        pids.add(row.pid);
      }
      expect(pids.size).toBe(3);
      const pool = await orm.em.getConnection().getNativeClient();
      expect(pool.totalConnections).toBe(0);
    } finally {
      await orm.close(true);
    }
  });

  it("decodes a count as pg's string with decoding: 'pg'", async () => {
    const orm = await openOrm({
      entities: [Author],
      driverOptions: { decoding: 'pg' },
    });
    try {
      const [row] = await orm.em.execute('select count(*) as n from pg_class');
      expect(typeof row.n).toBe('string');
    } finally {
      await orm.close(true);
    }
  });

  it('runs scripts over the simple protocol through the native pool', async () => {
    const orm = await openOrm({ entities: [Author] });
    try {
      await executeScript(orm, 'select 1; select 2');
    } finally {
      await orm.close(true);
    }
  });
});
