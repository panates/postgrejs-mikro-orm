import { expect } from 'expect';
import { DataTypeOIDs } from 'postgrejs';
import {
  MIKRO_ORM_TEXT_TYPES,
  PG_TEXT_TYPES,
  textTypes,
} from '../../src/index.js';

describe('textTypes', () => {
  it('asks for the types MikroORM parses from strings by default', () => {
    expect(textTypes()).toEqual([...MIKRO_ORM_TEXT_TYPES]);
    expect(textTypes('native')).toEqual([...MIKRO_ORM_TEXT_TYPES]);
  });

  it('names date, time, the timestamps, interval and scalar numeric', () => {
    expect(MIKRO_ORM_TEXT_TYPES).toEqual([
      DataTypeOIDs.date,
      DataTypeOIDs.time,
      DataTypeOIDs.timestamp,
      DataTypeOIDs.timestamptz,
      DataTypeOIDs.interval,
      { oid: DataTypeOIDs.numeric, arrays: false },
    ]);
  });

  it("adds pg's string types in 'pg' mode", () => {
    expect(textTypes('pg')).toEqual([
      ...MIKRO_ORM_TEXT_TYPES,
      ...PG_TEXT_TYPES,
    ]);
    expect(PG_TEXT_TYPES).toContain(DataTypeOIDs.int8);
    expect(PG_TEXT_TYPES).toContain(DataTypeOIDs.money);
  });

  it('leaves numrange[] out, which pg parses into an array', () => {
    expect(PG_TEXT_TYPES).not.toContain(3907);
    expect(PG_TEXT_TYPES).toContain(DataTypeOIDs.numrange);
  });

  it('names every OID once', () => {
    const all = textTypes('pg').map(x => (typeof x === 'number' ? x : x.oid));
    expect(new Set(all).size).toBe(all.length);
    expect(all.every(x => typeof x === 'number')).toBe(true);
  });

  it('appends what the application adds', () => {
    expect(textTypes('native', [DataTypeOIDs.int8])).toEqual([
      ...MIKRO_ORM_TEXT_TYPES,
      DataTypeOIDs.int8,
    ]);
    expect(textTypes('native', [])).toEqual([...MIKRO_ORM_TEXT_TYPES]);
  });

  it('returns a new list each time', () => {
    const list = textTypes();
    list.push(1);
    expect(textTypes()).toEqual([...MIKRO_ORM_TEXT_TYPES]);
  });

  it('refuses an unknown mode', () => {
    expect(() => textTypes('text' as any)).toThrow(
      'Unknown decoding "text" - expected "native" or "pg"',
    );
  });
});
