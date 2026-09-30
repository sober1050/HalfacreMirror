import { readConfig } from '../src/config.js';
import { migrateDatabase } from '../src/db/migrate.js';

await migrateDatabase(readConfig().databaseUrl);
console.log('数据库迁移完成。');
