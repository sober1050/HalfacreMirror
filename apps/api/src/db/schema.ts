import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  primaryKey,
  boolean,
  index,
  check,
} from 'drizzle-orm/pg-core';

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    username: varchar('username', { length: 40 }).notNull().unique(),
    displayName: varchar('display_name', { length: 60 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    status: varchar('status', { length: 8 })
      .$type<'active' | 'disabled'>()
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('accounts_username_check', sql`${table.username} = lower(${table.username})`),
    check('accounts_status_check', sql`${table.status} IN ('active', 'disabled')`),
  ],
);
export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 40 }).notNull(),
  description: varchar('description', { length: 200 }).notNull().default(''),
  builtIn: boolean('built_in').notNull().default(false),
});
export const accountRoles = pgTable(
  'account_roles',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.roleId] }),
    index('account_roles_role_idx').on(table.roleId),
  ],
);
export const roleMenus = pgTable(
  'role_menus',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    menuId: varchar('menu_id', { length: 40 })
      .$type<'workspace' | 'accounts' | 'roles' | 'authorization'>()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.menuId] }),
    check(
      'role_menus_menu_id_check',
      sql`${table.menuId} IN ('workspace', 'accounts', 'roles', 'authorization')`,
    ),
  ],
);
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sessions_account_idx').on(table.accountId),
    index('sessions_expiration_idx').on(table.expiresAt),
  ],
);
