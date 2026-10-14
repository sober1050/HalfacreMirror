import { entityId } from '../../../platform/database/columns.js';
import { sql } from 'drizzle-orm';
import type { MenuId } from '@halfacre/contracts';
import {
  pgTable,
  varchar,
  text,
  timestamp,
  boolean,
  index,
  check,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const accounts = pgTable(
  'accounts',
  {
    id: entityId('id').primaryKey(),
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
  id: entityId('id').primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 40 }).notNull(),
  description: varchar('description', { length: 200 }).notNull().default(''),
  builtIn: boolean('built_in').notNull().default(false),
});
export const accountRoles = pgTable(
  'account_roles',
  {
    id: entityId('id').primaryKey(),
    accountId: entityId('account_id').notNull(),
    roleId: entityId('role_id').notNull(),
  },
  (table) => [
    uniqueIndex('account_roles_pair_idx').on(table.accountId, table.roleId),
    index('account_roles_role_idx').on(table.roleId),
  ],
);
export const roleMenus = pgTable(
  'role_menus',
  {
    id: entityId('id').primaryKey(),
    roleId: entityId('role_id').notNull(),
    menuId: varchar('menu_id', { length: 40 }).$type<MenuId>().notNull(),
  },
  (table) => [
    uniqueIndex('role_menus_pair_idx').on(table.roleId, table.menuId),
    check(
      'role_menus_menu_id_check',
      sql`${table.menuId} IN ('workspace', 'classes', 'attendance', 'random-roll-call', 'accounts', 'roles', 'authorization')`,
    ),
  ],
);
export const sessions = pgTable(
  'sessions',
  {
    id: entityId('id').primaryKey(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    accountId: entityId('account_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sessions_account_idx').on(table.accountId),
    index('sessions_expiration_idx').on(table.expiresAt),
  ],
);
