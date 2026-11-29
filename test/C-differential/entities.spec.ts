import { expect } from 'expect';
import { defineEntity, type MikroORM, p, types } from '../../src/index.js';
import {
  describeValues,
  type Differential,
  openDifferential,
  sameValue,
} from '../_support/differential.js';

/**
 * One property of every built-in MikroORM type, written and read back
 * through `@mikro-orm/postgresql`'s own `pg` driver and through this one.
 *
 * This is the measurement `MIKRO_ORM_TEXT_TYPES` comes from: decoded
 * natively, `date`, `time`, `timestamp`, `interval` and a scaled
 * `numeric` come back wrong here, and `date` turns a plain reload into a
 * change the next flush writes.
 */
const TypeRow = defineEntity({
  name: 'DiffTypeRow',
  tableName: 'diff_type_row',
  properties: {
    id: p.integer().primary().autoincrement(),
    big: p.bigint().nullable(),
    bigNumber: p.bigint('number').nullable(),
    dec: p.decimal().precision(10).scale(2).nullable(),
    decNumber: p.decimal('number').precision(10).scale(2).nullable(),
    dbl: p.double().nullable(),
    flt: p.float().nullable(),
    small: p.smallint().nullable(),
    bool: p.boolean().nullable(),
    str: p.string().nullable(),
    txt: p.text().nullable(),
    chr: p.character().length(3).nullable(),
    uuid: p.uuid().nullable(),
    date: p.date().nullable(),
    time: p.time().nullable(),
    datetime: p.datetime().nullable(),
    timestamp: p.datetime().columnType('timestamp(6)').nullable(),
    interval: p.type(types.interval).nullable(),
    json: p.json<Record<string, unknown>>().nullable(),
    blob: p.blob().nullable(),
    bytes: p.type(types.uint8array).nullable(),
    arr: p.array().nullable(),
    intArr: p
      .array(i => +i)
      .columnType('int[]')
      .nullable(),
    enumArr: p.enum(['a', 'b']).array().nullable(),
    en: p.enum(['a', 'b']).nullable(),
    citext: p.string().columnType('citext').nullable(),
    tsvector: p.string().columnType('tsvector').nullable(),
  },
});

const VALUES = {
  big: 9007199254740993n,
  bigNumber: 42,
  dec: '1.50',
  decNumber: 2.25,
  dbl: '1.5',
  flt: 1.25,
  small: 3,
  bool: true,
  str: 'hi',
  txt: 'long text',
  chr: 'abc',
  uuid: '0d9bbb4e-1c1f-4d2e-9b1a-1f0c0a0b0c0d',
  date: '2024-03-05',
  time: '12:30:00',
  datetime: new Date('2024-03-05T09:30:00.123Z'),
  timestamp: new Date('2024-03-05T09:30:00.123Z'),
  interval: '1 day 02:00:00',
  json: { a: 1, b: [1, 2] },
  blob: Buffer.from('hi'),
  bytes: new Uint8Array([1, 2]),
  arr: ['a', 'b,c', ''],
  intArr: [1, 2],
  enumArr: ['a', 'b'],
  en: 'b',
  citext: 'AbC',
  tsvector: "'a' 'b'",
} as const;

const PROPS = Object.keys(VALUES) as (keyof typeof VALUES)[];

interface Snapshot {
  entity: Record<string, unknown>;
  raw: Record<string, unknown>;
  changes: unknown[];
}

/** Writes the row through `orm`, then reads it back through a fresh EM. */
async function roundTrip(
  orm: MikroORM<any>,
  ddl: MikroORM<any>,
): Promise<Snapshot> {
  await ddl.schema.refresh();
  const em = orm.em.fork();
  em.create(TypeRow, VALUES as any);
  await em.flush();
  const reader = orm.em.fork();
  const row: any = await reader.findOneOrFail(TypeRow, { id: 1 });
  const entity: Record<string, unknown> = {};
  for (const k of PROPS) entity[k] = row[k];
  // A reload that the unit of work sees as changed would be written back.
  const uow = reader.getUnitOfWork();
  uow.computeChangeSets();
  const changes = uow.getChangeSets().map(c => c.payload);
  const [raw] = await reader.execute('select * from diff_type_row');
  return { entity, raw, changes };
}

function compare(
  a: Snapshot,
  b: Snapshot,
  keys: string[],
  from: 'entity' | 'raw',
) {
  const differing = keys
    .filter(k => !sameValue(a[from][k], b[from][k]))
    .map(k => `${k}: ${describeValues(a[from][k], b[from][k])}`);
  expect(differing).toEqual([]);
}

for (const timezone of [undefined, '+02:00']) {
  describe(`differential: entities${timezone ? `, timezone ${timezone}` : ''}`, function () {
    this.timeout(120000);
    let native: Differential;
    let pgMode: Differential;
    let pg: Snapshot;
    let pgjs: Snapshot;
    let pgjsPgMode: Snapshot;

    before(async () => {
      const options = {
        entities: [TypeRow],
        ...(timezone ? { timezone } : {}),
      };
      native = await openDifferential(options);
      pgMode = await openDifferential(options, {
        driverOptions: { decoding: 'pg' },
      });
      pg = await roundTrip(native.pg, native.pgjs);
      pgjs = await roundTrip(native.pgjs, native.pgjs);
      pgjsPgMode = await roundTrip(pgMode.pgjs, native.pgjs);
    });

    after(async () => {
      await native?.pgjs.schema.drop();
      await native?.close();
      await pgMode?.close();
    });

    it('hydrates every property as the pg driver does', () => {
      compare(pg, pgjs, PROPS, 'entity');
    });

    it('finds nothing to write after a reload', () => {
      expect(pg.changes).toEqual([]);
      expect(pgjs.changes).toEqual([]);
    });

    it('keeps the values that were written', () => {
      expect(pgjs.entity).toMatchObject({
        dec: '1.50',
        date: '2024-03-05',
        time: '12:30:00',
        big: 9007199254740993n,
        citext: 'AbC',
      });
      expect(pgjs.entity.datetime).toEqual(VALUES.datetime);
    });

    it('stores the same row', () => {
      // Read through pg both times, so this compares what was written.
      expect(Object.keys(pgjs.raw).sort()).toEqual(Object.keys(pg.raw).sort());
    });

    it('answers raw rows as pg does except int8, by default', () => {
      const keys = Object.keys(pg.raw).filter(
        k => k !== 'big' && k !== 'big_number',
      );
      compare(pg, pgjs, keys, 'raw');
      expect(pgjs.raw.big).toBe(9007199254740993n);
      expect(pgjs.raw.big_number).toBe(42);
    });

    it("answers raw rows exactly as pg does with decoding: 'pg'", () => {
      compare(pg, pgjsPgMode, Object.keys(pg.raw), 'raw');
      compare(pg, pgjsPgMode, PROPS, 'entity');
    });
  });
}
