import { EventEmitter } from 'node:events';
import type { PoolConfiguration } from 'postgrejs';
import { PostgrejsConnection } from '../../src/index.js';

/**
 * Stands in for a PostgreJS `Pool`: remembers the configuration it was
 * built with and is an event emitter, which is all the connection touches
 * before Kysely asks it for a connection.
 */
export class FakePool extends EventEmitter {
  closed = false;

  constructor(readonly config: PoolConfiguration) {
    super();
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

/** The connection, with the pool swapped for a {@link FakePool}. */
export class FakePoolConnection extends PostgrejsConnection {
  static pools: FakePool[] = [];

  protected override createPool(config: PoolConfiguration): any {
    const pool = new FakePool(config);
    FakePoolConnection.pools.push(pool);
    return pool;
  }
}
