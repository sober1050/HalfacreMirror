import type { Connection, Database } from './client.js';

import type { OperationContext } from './context.js';

export class Transactions {
  private readonly active = new WeakMap<OperationContext, Connection>();
  constructor(private readonly db: Database) {}
  connection(context?: OperationContext): Connection {
    if (!context) return this.db;
    const connection = this.active.get(context);
    if (!connection) throw new Error('TRANSACTION_CONTEXT_EXPIRED');
    return connection;
  }
  async run<T>(action: (context: OperationContext) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const context = Object.freeze({}) as OperationContext;
      this.active.set(context, tx);
      try {
        return await action(context);
      } finally {
        this.active.delete(context);
      }
    });
  }
}
