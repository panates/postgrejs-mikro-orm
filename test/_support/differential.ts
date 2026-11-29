import { inspect, isDeepStrictEqual } from 'node:util';
import {
  type MikroORM,
  type Options,
  PostgreSqlDriver,
} from '../../src/index.js';
import { openOrm } from './live.js';

/**
 * The same MikroORM configuration on `@mikro-orm/postgresql`'s own `pg`
 * driver and on this one, against the same database.
 */
export interface Differential {
  pg: MikroORM<any>;
  pgjs: MikroORM<any>;
  close(): Promise<void>;
}

export async function openDifferential(
  options: Partial<Options<any>>,
  pgjsOptions: Partial<Options<any>> = {},
): Promise<Differential> {
  const pg = await openOrm({ ...options, driver: PostgreSqlDriver } as any);
  const pgjs = await openOrm({ ...options, ...pgjsOptions } as any);
  return {
    pg,
    pgjs,
    async close() {
      await pg.close(true);
      await pgjs.close(true);
    },
  };
}

/**
 * A value as a comparison should see it: the value itself, and the name of
 * the class it is an instance of - `isDeepStrictEqual` alone would take
 * PostgreJS's `Point` for `pg`'s plain object.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  return (
    isDeepStrictEqual(a, b) &&
    (a as any)?.constructor?.name === (b as any)?.constructor?.name
  );
}

/** A failure message showing both values and their classes. */
export function describeValues(a: unknown, b: unknown): string {
  const show = (v: unknown) =>
    `${inspect(v, { depth: 5 })} (${(v as any)?.constructor?.name})`;
  return `pg: ${show(a)}, postgrejs: ${show(b)}`;
}
