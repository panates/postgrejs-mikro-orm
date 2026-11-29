import { Connection, escapeIdentifier } from 'postgrejs';
import { MikroORM, type Options } from '../../src/index.js';

/**
 * The database the live and differential tests own. A database of its own
 * rather than a schema in `postgres`, because MikroORM's schema tools drop
 * and recreate tables freely.
 */
export const LIVE_DB = 'mikro_orm_postgrejs_test';

/** Where `test/_support/env.ts` points, as MikroORM options. */
export function serverOptions() {
  return {
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT),
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
  };
}

let ensured: Promise<void> | undefined;

/**
 * Creates {@link LIVE_DB} afresh once per run, with the extensions the
 * tests use. Afresh, because MikroORM's drop SQL also drops the native
 * enum types it finds, and one left behind by a failed run is still
 * referenced by that run's tables.
 */
export function ensureLiveDatabase(): Promise<void> {
  ensured ??= (async () => {
    const admin = new Connection({ ...serverOptions(), database: 'postgres' });
    await admin.connect();
    try {
      await admin.query(
        `drop database if exists ${escapeIdentifier(LIVE_DB)} with (force)`,
      );
      await admin.query(`create database ${escapeIdentifier(LIVE_DB)}`);
    } finally {
      await admin.close();
    }
    const db = new Connection({ ...serverOptions(), database: LIVE_DB });
    await db.connect();
    try {
      await db.query('create extension if not exists citext');
      // The local server is a TimescaleDB image, which installs its
      // extension into every new database; its views would otherwise show
      // up in every schema diff the tests take.
      await db.query('drop extension if exists timescaledb cascade');
    } finally {
      await db.close();
    }
  })();
  return ensured;
}

/** A MikroORM instance on this driver, on {@link LIVE_DB}. */
export async function openOrm(
  options: Partial<Options> & Record<string, any>,
): Promise<MikroORM> {
  await ensureLiveDatabase();
  return (await MikroORM.init({
    ...serverOptions(),
    dbName: LIVE_DB,
    ...options,
  } as Options)) as MikroORM;
}

/** Runs a script over the simple protocol on one of the ORM's connections. */
export async function executeScript(
  orm: MikroORM<any>,
  sql: string,
): Promise<void> {
  const pool = await orm.em.getConnection().getNativeClient();
  const connection = await pool.acquire();
  try {
    await connection.execute(sql);
  } finally {
    await pool.release(connection);
  }
}
