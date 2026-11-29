import { DataTypeOIDs, type FetchAsStringItem } from 'postgrejs';

/**
 * The types MikroORM's PostgreSQL platform reads from strings, asked for
 * as the text the server renders. Every decoding mode uses this list.
 *
 * `@mikro-orm/postgresql` installs `pg` type parsers that keep `date`,
 * `timestamp`, `timestamptz` and `interval` (and their arrays) as raw
 * strings, and its platform parses them itself: `parseDate` with
 * `postgres-date`, `convertIntervalToJSValue` with `postgres-interval`.
 * `time` and `numeric` are strings in `pg` without any parser, and
 * MikroORM's `TimeType` and `DecimalType` hold exactly those strings.
 *
 * Measured, not read off the platform: an entity with one property of
 * every built-in MikroORM type, written and read back through both
 * drivers (`test/C-differential/entities.spec.ts`). Natively decoded,
 * five of them come back wrong:
 *
 * - `date` arrives as a `Date` where `DateType` holds `'2024-03-05'`, and
 *   the next flush writes it back as a change.
 * - `timestamp` arrives as a `Date` already placed in the process's time
 *   zone, so MikroORM's `timezone` option is applied a second time.
 * - `interval` arrives as PostgreJS's `Interval`, which `postgres-interval`
 *   reads as zero.
 * - `time` arrives as a `Date` on 1970-01-01 where `TimeType` holds
 *   `'12:30:00'`.
 * - `numeric(10,2)` holding 1.50 arrives as the number 1.5, and
 *   `DecimalType` turns that into `'1.5'`, losing the scale.
 *
 * `timestamptz` decodes to the right instant either way; it is here
 * because MikroORM's own driver keeps it a string, so raw results and
 * `parseDate` see what they see on `pg`.
 *
 * Naming a scalar OID also brings that type's array columns back as an
 * array of the server's strings, which is what `postgres-array` makes of
 * them for MikroORM on `pg`. `numeric` is the exception: `pg` decodes a
 * `numeric[]` into numbers, and so does PostgreJS, so its arrays are left
 * alone.
 */
export const MIKRO_ORM_TEXT_TYPES: readonly FetchAsStringItem[] = Object.freeze(
  [
    DataTypeOIDs.date,
    DataTypeOIDs.time,
    DataTypeOIDs.timestamp,
    DataTypeOIDs.timestamptz,
    DataTypeOIDs.interval,
    { oid: DataTypeOIDs.numeric, arrays: false },
  ],
);

/**
 * What `decoding: 'pg'` asks for as text on top of
 * {@link MIKRO_ORM_TEXT_TYPES}: every type whose `pg` value is a string
 * while PostgreJS decodes it into something else.
 *
 * Derived by measurement over 146 scalar and array types through
 * MikroORM's own `em.execute()` on both drivers, starting from the OIDs
 * PostgreJS can decode and `pg-types` has no parser for - see
 * `test/C-differential/values.spec.ts`, which holds every entry to `pg`'s
 * answer. Three types still differ in that mode, by design: `point`,
 * `circle` and `point[]` come back as PostgreJS's `Point` and `Circle`,
 * which carry the same fields `pg`'s plain objects do.
 *
 * Two rules decide which OID is named:
 *
 * - A scalar OID also selects its array columns, as an array of strings.
 *   That is `pg`'s answer for `int8[]` and `money[]`, so neither array is
 *   listed.
 * - An array OID means the whole literal comes back as one string. `pg`
 *   answers that way for every array type it has no parser for, so those
 *   are listed by their array OID. `numrange[]` is not one of them: `pg`
 *   parses it into an array of strings.
 */
export const PG_TEXT_TYPES: readonly FetchAsStringItem[] = Object.freeze([
  DataTypeOIDs.int8,
  // `pg-types` has no parser for `money`, so `pg` hands back the server's
  // own rendering, symbol and grouping included. PostgreJS decodes it to
  // a number.
  DataTypeOIDs.money,
  DataTypeOIDs.line,
  DataTypeOIDs.lseg,
  DataTypeOIDs.box,
  DataTypeOIDs.path,
  DataTypeOIDs.polygon,
  // System types PostgreJS decodes to numbers or arrays
  DataTypeOIDs.xid,
  DataTypeOIDs.cid,
  DataTypeOIDs.xid8,
  DataTypeOIDs.int2vector,
  DataTypeOIDs.oidvector,
  // Ranges and multiranges, which PostgreJS decodes to `Range`
  DataTypeOIDs.int4range,
  DataTypeOIDs.numrange,
  DataTypeOIDs.tsrange,
  DataTypeOIDs.tstzrange,
  DataTypeOIDs.daterange,
  DataTypeOIDs.int8range,
  DataTypeOIDs.int4multirange,
  DataTypeOIDs.nummultirange,
  DataTypeOIDs.tsmultirange,
  DataTypeOIDs.tstzmultirange,
  DataTypeOIDs.datemultirange,
  DataTypeOIDs.int8multirange,
  // Arrays `pg` returns as the literal
  DataTypeOIDs._xml,
  DataTypeOIDs._xid8,
  DataTypeOIDs._line,
  DataTypeOIDs._circle,
  DataTypeOIDs._macaddr8,
  DataTypeOIDs._char,
  DataTypeOIDs._name,
  DataTypeOIDs._int2vector,
  DataTypeOIDs._tid,
  DataTypeOIDs._xid,
  DataTypeOIDs._cid,
  DataTypeOIDs._oidvector,
  DataTypeOIDs._lseg,
  DataTypeOIDs._path,
  DataTypeOIDs._box,
  DataTypeOIDs._polygon,
  DataTypeOIDs._bit,
  DataTypeOIDs._varbit,
  DataTypeOIDs._refcursor,
  DataTypeOIDs._txid_snapshot,
  DataTypeOIDs._pg_lsn,
  DataTypeOIDs._tsvector,
  DataTypeOIDs._tsquery,
  DataTypeOIDs._int4range,
  DataTypeOIDs._tsrange,
  DataTypeOIDs._tstzrange,
  DataTypeOIDs._daterange,
  DataTypeOIDs._int8range,
  DataTypeOIDs._jsonpath,
  DataTypeOIDs._pg_snapshot,
  DataTypeOIDs._int4multirange,
  DataTypeOIDs._nummultirange,
  DataTypeOIDs._tsmultirange,
  DataTypeOIDs._tstzmultirange,
  DataTypeOIDs._datemultirange,
  DataTypeOIDs._int8multirange,
]);
