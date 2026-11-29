import { expect } from 'expect';
import {
  describeValues,
  type Differential,
  openDifferential,
  sameValue,
} from '../_support/differential.js';

/*
 * Every type MikroORM can hand back from a raw query, read through
 * `@mikro-orm/postgresql`'s own `pg` driver and through this one, and
 * compared value for value - class included.
 *
 * These are the measurements `src/constants.ts` is derived from: 146
 * scalar and array types, through `em.execute()` on both drivers.
 */

type Case = [type: string, literal: string];

/**
 * Types the default decoding answers exactly as `pg` does: everything
 * MikroORM's platform reads from strings, every type PostgreJS cannot
 * decode in binary (asked for as text), and every type both clients
 * decode to the same JavaScript value.
 */
const NATIVE_IDENTICAL: Case[] = [
  ['int2', '1'],
  ['int4', '1'],
  ['numeric', '12.3400'],
  ['numeric(10,2)', '1.5'],
  ['numeric', '123456789012345678901234567890.123'],
  ['float4', '1.5'],
  ['float8', '1.5'],
  ['bool', 'true'],
  ['text', "'hi'"],
  ['varchar(10)', "'hi'"],
  ['char(3)', "'hi'"],
  ['name', "'hi'"],
  ['bytea', "'\\x6869'"],
  ['uuid', "'0d9bbb4e-1c1f-4d2e-9b1a-1f0c0a0b0c0d'"],
  ['json', '\'{"a":1}\''],
  ['jsonb', '\'{"a":1}\''],
  ['xml', "'<a/>'"],
  ['date', "'2024-03-05'"],
  ['date', "'infinity'"],
  ['time', "'12:30:00'"],
  ['time(6)', "'12:30:00.123456'"],
  ['timetz', "'12:30:00+03'"],
  ['timestamp', "'2024-03-05 12:30:00'"],
  ['timestamp(6)', "'2024-03-05 12:30:00.123456'"],
  ['timestamp', "'infinity'"],
  ['timestamptz', "'2024-03-05 12:30:00+03'"],
  ['timestamptz(6)', "'2024-03-05 12:30:00.123456+03'"],
  ['timestamptz', "'-infinity'"],
  ['interval', "'1 year 2 months 3 days 4 hours'"],
  ['interval', "'-1 day 00:00:01.5'"],
  ['cidr', "'192.168.0.0/24'"],
  ['inet', "'192.168.0.1'"],
  ['macaddr', "'08:00:2b:01:02:03'"],
  ['macaddr8', "'08:00:2b:01:02:03:04:05'"],
  ['bit(3)', "B'101'"],
  ['varbit(3)', "B'101'"],
  ['oid', '42'],
  ['regclass', "'pg_class'"],
  ['tsvector', "'a b'"],
  ['tsquery', "'a & b'"],
  ['int2[]', "'{1,2}'"],
  ['int4[]', "'{1,2}'"],
  ['numeric[]', "'{1.50,2.5}'"],
  ['float4[]', "'{1.5}'"],
  ['float8[]', "'{1.5}'"],
  ['bool[]', "'{true,false}'"],
  ['text[]', "'{a,b}'"],
  ['varchar[]', "'{a,NULL}'"],
  ['char(2)[]', "'{a}'"],
  ['date[]', "'{2024-03-05}'"],
  ['time[]', "'{12:30:00}'"],
  ['timetz[]', "'{12:30:00+03}'"],
  ['timestamp[]', '\'{"2024-03-05 12:30:00"}\''],
  ['timestamptz[]', '\'{"2024-03-05 12:30:00+03"}\''],
  ['interval[]', '\'{"1 day"}\''],
  ['json[]', '\'{"{\\"a\\":1}"}\''],
  ['jsonb[]', '\'{"{\\"a\\":1}"}\''],
  ['uuid[]', "'{0d9bbb4e-1c1f-4d2e-9b1a-1f0c0a0b0c0d}'"],
  ['bytea[]', '\'{"\\\\x6869"}\''],
  ['inet[]', "'{192.168.0.1}'"],
  ['cidr[]', "'{10.0.0.0/8}'"],
  ['macaddr[]', "'{08:00:2b:01:02:03}'"],
  ['int4[][]', "'{{1,2},{3,4}}'"],
  ['text[][]', "'{{a,b},{c,d}}'"],
  ['oid[]', "'{1}'"],
  ['tid', "'(1,2)'"],
  ['pg_lsn', "'16/B374D848'"],
  ['jsonpath', "'$.a'"],
  ['refcursor', "'c1'"],
  ['pg_snapshot', "'10:20:10,14,15'"],
  ['txid_snapshot', "'10:20:10,14,15'"],
  ['"char"', "'a'"],
  ['citext', "'Ab'"],
  ['citext[]', "'{Ab}'"],
  ['hstore', "'a=>1'"],
  ['regclass[]', "'{pg_class}'"],
  ['regtype', "'int4'"],
  ['regproc', "'now'"],
  ['regnamespace', "'public'"],
];

/**
 * Types the default decoding answers in PostgreJS's own way, where `pg`
 * hands back a string or a plain object: `int8` and `money` as numbers,
 * ranges as `Range`, geometric types as classes, system types as numbers,
 * and arrays `pg` has no parser for as real arrays.
 */
const NATIVE_DIFFERENT: Case[] = [
  ['int8', '9007199254740993'],
  ['int8', '42'],
  ['money', '12.34'],
  ['point', "'(1,2)'"],
  ['line', "'{1,2,3}'"],
  ['lseg', "'[(1,2),(3,4)]'"],
  ['box', "'((1,2),(3,4))'"],
  ['path', "'[(1,2),(3,4)]'"],
  ['polygon', "'((1,2),(3,4))'"],
  ['circle', "'<(1,2),3>'"],
  ['int4range', "'[1,5)'"],
  ['numrange', "'[1.5,5.5)'"],
  ['tsrange', "'[2024-01-01,2024-02-01)'"],
  ['tstzrange', "'[2024-01-01,2024-02-01)'"],
  ['daterange', "'[2024-01-01,2024-02-01)'"],
  ['int8range', "'[1,5)'"],
  ['int4multirange', "'{[1,5)}'"],
  ['int8[]', "'{1,2}'"],
  ['money[]', "'{12.34}'"],
  ['point[]', '\'{"(1,2)"}\''],
  ['circle[]', '\'{"<(1,2),3>"}\''],
  ['box[]', '\'{"(1,2),(3,4)"}\''],
  ['int4range[]', '\'{"[1,5)"}\''],
  ['xml[]', "'{<a/>}'"],
  ['bit(3)[]', "'{101}'"],
  ['tsvector[]', "'{a}'"],
  ['xid8', "'5'"],
  ['xid', "'5'"],
  ['cid', "'5'"],
  ['int2vector', "'1 2'"],
  ['oidvector', "'1 2'"],
  ['nummultirange', "'{[1.5,2)}'"],
  ['datemultirange', "'{[2024-01-01,2024-02-01)}'"],
  ['tsmultirange', '\'{["2024-01-01","2024-02-01")}\''],
  ['tstzmultirange', '\'{["2024-01-01","2024-02-01")}\''],
  ['int8multirange', "'{[1,5)}'"],
  ['xid8[]', "'{5}'"],
  ['xid[]', "'{5}'"],
  ['cid[]', "'{5}'"],
  ['tid[]', '\'{"(1,2)"}\''],
  ['pg_lsn[]', "'{16/B374D848}'"],
  ['jsonpath[]', '\'{"$.a"}\''],
  ['refcursor[]', "'{c1}'"],
  ['int2vector[]', '\'{"1 2"}\''],
  ['oidvector[]', '\'{"1 2"}\''],
  ['pg_snapshot[]', '\'{"10:20:10,14"}\''],
  ['txid_snapshot[]', '\'{"10:20:10,14"}\''],
  ['"char"[]', "'{a}'"],
  ['name[]', "'{a,b}'"],
  ['macaddr8[]', "'{08:00:2b:01:02:03:04:05}'"],
  ['line[]', '\'{"{1,2,3}"}\''],
  ['lseg[]', '\'{"[(1,2),(3,4)]"}\''],
  ['path[]', '\'{"[(1,2),(3,4)]"}\''],
  ['polygon[]', '\'{"((1,2),(3,4))"}\''],
  ['varbit[]', "'{101}'"],
  ['tsquery[]', '\'{"a & b"}\''],
  ['numrange[]', '\'{"[1.5,2)"}\''],
  ['tsrange[]', '\'{"[2024-01-01,2024-02-01)"}\''],
  ['tstzrange[]', '\'{"[2024-01-01,2024-02-01)"}\''],
  ['daterange[]', '\'{"[2024-01-01,2024-02-01)"}\''],
  ['int8range[]', '\'{"[1,5)"}\''],
  ['int4multirange[]', '\'{"{[1,5)}"}\''],
  ['nummultirange[]', '\'{"{[1,5)}"}\''],
  ['datemultirange[]', '\'{"{[2024-01-01,2024-02-01)}"}\''],
  ['int8multirange[]', '\'{"{[1,5)}"}\''],
  ['tsmultirange[]', '\'{"{[2024-01-01,2024-02-01)}"}\''],
  ['tstzmultirange[]', '\'{"{[2024-01-01,2024-02-01)}"}\''],
];

/** What `decoding: "pg"` still answers differently - the same fields, in a class. */
const PG_SAME_FIELDS = new Set(['point', 'circle', 'point[]']);

describe('differential: raw values', function () {
  this.timeout(120000);

  let native: Differential;
  let pgMode: Differential;

  before(async () => {
    await ensureExtensions();
    native = await openDifferential({
      entities: [],
      discovery: { warnWhenNoEntities: false },
    });
    pgMode = await openDifferential(
      { entities: [], discovery: { warnWhenNoEntities: false } },
      { driverOptions: { decoding: 'pg' } },
    );
  });

  after(async () => {
    await native?.close();
    await pgMode?.close();
  });

  /** One raw query through both drivers of a differential. */
  async function readBack(d: Differential, [type, literal]: Case) {
    const sql = `select ${literal}::${type} as v`;
    const [pg] = await d.pg.em.execute(sql);
    const [pgjs] = await d.pgjs.em.execute(sql);
    return { pg: pg.v, pgjs: pgjs.v };
  }

  async function ensureExtensions() {
    const d = await openDifferential({
      entities: [],
      discovery: { warnWhenNoEntities: false },
    });
    try {
      await d.pg.em.execute('create extension if not exists hstore');
    } finally {
      await d.close();
    }
  }

  describe('default decoding', () => {
    for (const c of NATIVE_IDENTICAL)
      it(`${c[0]} ${c[1]} reads back as pg reads it`, async () => {
        const { pg, pgjs } = await readBack(native, c);
        expect({
          same: sameValue(pg, pgjs),
          values: describeValues(pg, pgjs),
        }).toMatchObject({ same: true });
      });

    for (const c of NATIVE_DIFFERENT)
      it(`${c[0]} ${c[1]} is decoded by PostgreJS itself`, async () => {
        const { pg, pgjs } = await readBack(native, c);
        expect({
          same: sameValue(pg, pgjs),
          values: describeValues(pg, pgjs),
        }).toMatchObject({ same: false });
      });

    it('answers int8 as a number, and as a BigInt past 2^53', async () => {
      expect((await readBack(native, ['int8', '42'])).pgjs).toBe(42);
      expect((await readBack(native, ['int8', '9007199254740993'])).pgjs).toBe(
        9007199254740993n,
      );
    });
  });

  describe("decoding: 'pg'", () => {
    for (const c of [...NATIVE_IDENTICAL, ...NATIVE_DIFFERENT]) {
      if (PG_SAME_FIELDS.has(c[0])) continue;
      it(`${c[0]} ${c[1]} reads back as pg reads it`, async () => {
        const { pg, pgjs } = await readBack(pgMode, c);
        expect({
          same: sameValue(pg, pgjs),
          values: describeValues(pg, pgjs),
        }).toMatchObject({ same: true });
      });
    }

    for (const type of PG_SAME_FIELDS) {
      const c = NATIVE_DIFFERENT.find(x => x[0] === type)!;
      it(`${c[0]} ${c[1]} carries the same fields as pg's answer, in a class`, async () => {
        const { pg, pgjs } = await readBack(pgMode, c);
        expect(JSON.stringify(pgjs)).toBe(JSON.stringify(pg));
        expect(sameValue(pg, pgjs)).toBe(false);
      });
    }
  });
});
