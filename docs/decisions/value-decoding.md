# Which values are asked for as text

PostgreJS decodes most types natively and in binary. MikroORM's PostgreSQL platform was written
against `pg`, and for a few types it expects the string `pg` hands it. The lists in
`src/constants.ts` come from measurement, not from reading the platform; the tests that produced
them are in `test/C-differential/`.

## Always: `MIKRO_ORM_TEXT_TYPES`

`@mikro-orm/postgresql` installs `pg` type parsers (`createPostgreSqlTypeParsers`) that keep
`date`, `timestamp`, `timestamptz` and `interval`, and their arrays, as raw strings, and its
platform parses them itself: `parseDate` with `postgres-date`, `convertIntervalToJSValue` with
`postgres-interval`. `time` and `numeric` are strings in `pg` without any parser, and MikroORM's
`TimeType` and `DecimalType` hold exactly those strings.

Measured with an entity that has one property of every built-in MikroORM type, written and read back
through both drivers. Decoded natively, five properties come back wrong:

- `date` arrives as a `Date` where `DateType` holds `'2024-03-05'`, and the next flush writes it back
  as a change.
- `timestamp` arrives as a `Date` already placed in the process's time zone, so MikroORM's
  `timezone` option is applied a second time (a 3-hour shift on the machine it was measured on).
- `interval` arrives as PostgreJS's `Interval`, which `postgres-interval` reads as zero.
- `time` arrives as a `Date` on 1970-01-01 where `TimeType` holds `'12:30:00'`.
- `numeric(10,2)` holding 1.50 arrives as the number 1.5, and `DecimalType` turns that into `'1.5'`.

A mutation run that empties the list fails exactly those five. `timestamptz` decodes to the right
instant either way; it is on the list because MikroORM's own driver keeps it a string.

Naming a scalar OID also brings its array columns back as an array of the server's strings, which is
what `postgres-array` makes of them on `pg`. `numeric` is named with `arrays: false`, because `pg`
decodes `numeric[]` into numbers and so does PostgreJS.

Another integration's list is not a shortcut here. TypeORM's leaves dates alone because `pg` gives
`Date` objects there; MikroORM replaces those parsers.

## `decoding: 'pg'`: `PG_TEXT_TYPES`

The default leaves every other type to PostgreJS, so raw rows from `em.execute()` differ from
`pg`'s: `int8` and `money` as numbers, ranges as `Range`, geometric types as classes. That is the
same default `knex-postgrejs` settled on: someone choosing PostgreJS is not asking for `pg`'s
values.

`decoding: 'pg'` adds every type whose `pg` value is a string while PostgreJS decodes it into
something else. The list started from the OIDs PostgreJS can decode and `pg-types` has no parser
for, and was then checked over 146 scalar and array types through `em.execute()` on both drivers.
143 come back identical. `point`, `circle` and `point[]` stay PostgreJS classes, which carry the
same fields as `pg`'s plain objects. `numrange[]` is left out because `pg` parses it into an array
of strings.

## Unknown types as text

`unknownTypesAsString: true` is always set. Without it a type PostgreJS has no binary decoder for
arrives as a raw `Buffer`. MikroORM's schema introspection selects `indrelid::regclass` and splits
it as a table name, so `orm.schema.drop()` and `update()` fail with `t.table_name.split is not a
function`; `citext`, `hstore` and native enum columns arrive as Buffers too. `pg` gives the server's text for all of them.

## On the pool, not the dialect

Both settings go on the PostgreJS pool configuration, not into `PostgrejsDialect`'s
`fetchAsString`. A list passed with each call makes PostgreJS prepare every new statement on first
sight, to learn its columns before asking for some of them as text: one more round trip and one
server-side statement per distinct SQL. MikroORM inlines its parameters, so nearly every statement
it sends is new. A list set on the connection takes the first run of a statement as whole-row text
instead and moves to per-column formats once the statement is reused.
