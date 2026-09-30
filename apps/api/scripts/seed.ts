import { readConfig } from '../src/config.js';
import { seedDatabase } from '../src/db/seed.js';

const result = await seedDatabase(
  readConfig().databaseUrl,
  process.env.ADMIN_USERNAME ?? 'admin',
  process.env.ADMIN_PASSWORD,
);
console.log(
  result === 'created' ? '内建角色与管理员已初始化。' : '初始化完成：保留已有账户和密码。',
);
