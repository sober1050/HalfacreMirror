import type { AppConfig } from '../config/index.js';
import type { Clock } from '../clock/index.js';
import type { IdGenerator } from '../identifiers/index.js';
import type { Transactions } from './transactions.js';
export interface Runtime {
  config: AppConfig;
  clock: Clock;
  ids: IdGenerator;
  transactions: Transactions;
}
