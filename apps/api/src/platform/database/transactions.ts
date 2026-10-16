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
  run<T>(action: (context: OperationContext) => Promise<T>): Promise<T> {
    return this.execute(action);
  }
  readSnapshot<T>(action: (context: OperationContext) => Promise<T>): Promise<T> {
    return this.execute(action, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }
  private execute<T>(
    action: (context: OperationContext) => Promise<T>,
    options?: Parameters<Database['transaction']>[1],
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      const context = Object.freeze({}) as OperationContext;
      this.active.set(context, tx);
      try {
        return await action(context);
      } finally {
        this.active.delete(context);
      }
    }, options);
  }
}
