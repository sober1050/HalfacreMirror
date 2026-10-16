import { entityId } from '../../../platform/database/columns.js';
import { sql } from 'drizzle-orm';
import type { ResourceType, PageKey, ActionKey, HttpMethod, IconKey } from '@halfacre/contracts';
import {
  pgTable,
  integer,
  varchar,
  text,
  timestamp,
  boolean,
  index,
  check,
  uniqueIndex,
  jsonb,
} from 'drizzle-orm/pg-core';

export const accounts = pgTable(
  'accounts',
  {
    id: entityId('id').primaryKey(),
    username: varchar('username', { length: 40 }).notNull().unique(),
    displayName: varchar('display_name', { length: 60 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    credentialRevision: integer('credential_revision').notNull().default(0),
    status: varchar('status', { length: 8 })
      .$type<'active' | 'disabled'>()
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('accounts_username_check', sql`${table.username} = lower(${table.username})`),
    check('accounts_credential_revision_check', sql`${table.credentialRevision} >= 0`),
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
export const resources = pgTable(
  'resources',
  {
    id: entityId('id').primaryKey(),
    code: varchar('code', { length: 100 }).notNull().unique(),
    name: varchar('name', { length: 100 }).notNull(),
    iconKey: varchar('icon_key', { length: 40 }).$type<IconKey>(),
    type: varchar('type', { length: 10 }).$type<ResourceType>().notNull(),
    parentId: entityId('parent_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    pageKey: varchar('page_key', { length: 40 }).$type<PageKey>(),
    path: varchar('path', { length: 240 }),
    actionKey: varchar('action_key', { length: 100 }).$type<ActionKey>(),
    method: varchar('method', { length: 10 }).$type<HttpMethod>(),
    url: varchar('url', { length: 240 }),
  },
  (table) => [
    index('resources_parent_idx').on(table.parentId),
    uniqueIndex('resources_page_key_idx')
      .on(table.pageKey)
      .where(sql`${table.pageKey} IS NOT NULL`),
    uniqueIndex('resources_path_idx')
      .on(table.path)
      .where(sql`${table.path} IS NOT NULL`),
    uniqueIndex('resources_action_key_idx')
      .on(table.actionKey)
      .where(sql`${table.actionKey} IS NOT NULL`),
    check('resources_type_check', sql`${table.type} IN ('group','menu','button','api')`),
    check('resources_api_icon_check', sql`${table.type} <> 'api' OR ${table.iconKey} IS NULL`),
  ],
);
export const roleResources = pgTable(
  'role_resources',
  {
    id: entityId('id').primaryKey(),
    roleId: entityId('role_id').notNull(),
    resourceId: entityId('resource_id').notNull(),
  },
  (table) => [
    uniqueIndex('role_resources_pair_idx').on(table.roleId, table.resourceId),
    index('role_resources_resource_idx').on(table.resourceId),
  ],
);
export const identityProjectionState = pgTable(
  'identity_projection_state',
  {
    id: entityId('id').primaryKey(),
    scope: varchar('scope', { length: 20 }).notNull().unique().default('identity'),
    revision: entityId('revision').notNull().default('0'),
  },
  (table) => [check('identity_projection_revision_check', sql`${table.revision} >= 0`)],
);
export const identityOutbox = pgTable(
  'identity_outbox',
  {
    id: entityId('id').primaryKey(),
    revision: entityId('revision').notNull().unique(),
    payload: jsonb('payload').$type<import('../projection/payload.js').ProjectionDelta>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    errorCode: varchar('error_code', { length: 60 }),
  },
  (table) => [
    index('identity_outbox_pending_idx').on(table.publishedAt, table.revision),
    check('identity_outbox_revision_check', sql`${table.revision} > 0`),
    check('identity_outbox_attempts_check', sql`${table.attempts} >= 0`),
  ],
);
