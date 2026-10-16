import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  actionKeys,
  endpointKey,
  frontendResourceNodeSchema,
  type FrontendResourceNode,
  type Resource,
  type SessionDevice,
  type SessionSnapshot,
  type SessionUser,
} from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { RedisConnection } from '../../../platform/redis/index.js';
import { ApiFailure } from '../../../platform/http/errors.js';
import { hashToken } from '../../../platform/security/password.js';
import type { AuthenticatedActor, PermissionRequirement } from '../public.js';
import {
  IdentityProjection,
  type ProjectionAccount,
  type ProjectionRole,
} from '../projection/index.js';
import { CREATE_SESSION, LOGOUT, READ_SESSION, REVOKE_OWN, ROTATE_SESSION } from './scripts.js';

export interface SessionRecord {
  id: string;
  accountId: string;
  accessHash: string;
  refreshHash: string;
  tokenRevision: number;
  credentialRevision: number;
  logoutGeneration: string;
  createdAt: number;
  lastSeenAt: number;
  accessExpiresAt: number;
  refreshExpiresAt: number;
  absoluteExpiresAt: number;
  userAgent: string;
}
interface TokenIndex {
  sid: string;
  accountId: string;
}
interface SessionIdentity {
  actor: AuthenticatedActor;
  session: SessionRecord;
  revision: string;
  epoch: string;
}
export interface CookieTokens {
  access?: string;
  refresh?: string;
}
export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  snapshot: SessionSnapshot;
}

const iso = (time: number) => new Date(time).toISOString();
export class SessionStore {
  private readonly builds = new Map<string, Promise<SessionUser>>();
  constructor(
    private readonly runtime: Runtime,
    private readonly redis: RedisConnection,
    private readonly projection: IdentityProjection,
  ) {}

  private key(epoch: string, suffix: string) {
    return `${this.runtime.config.redisKeyPrefix}:${epoch}:${suffix}`;
  }
  private commonKeys() {
    const k = this.projection.keys;
    return [k.meta, k.accounts, k.roles, k.resources, k.endpoints, k.logoutGenerations];
  }
  private async available<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof ApiFailure) throw error;
      throw new ApiFailure(503, 'SERVICE_UNAVAILABLE');
    }
  }
  private async epoch() {
    const status = await this.projection.getStatus();
    if (!status.initialized) throw new ApiFailure(503, 'SERVICE_UNAVAILABLE');
    return status.epoch;
  }
  private result(value: unknown): string[] {
    if (!Array.isArray(value)) throw new ApiFailure(503, 'SERVICE_UNAVAILABLE');
    const result = value.map(String);
    if (result[0] === 'error') throw new ApiFailure(Number(result[1]), result[2]!);
    return result;
  }
  private async locate(
    epoch: string,
    kind: 'access' | 'refresh' | 'retired-refresh',
    hash?: string,
  ) {
    if (!hash) return null;
    const raw = await this.redis.get(this.key(epoch, `${kind}:${hash}`));
    if (!raw) return null;
    return JSON.parse(raw) as TokenIndex;
  }
  private async locateTokens(epoch: string, tokens: CookieTokens) {
    return (
      (await this.locate(epoch, 'access', tokens.access)) ??
      (await this.locate(epoch, 'refresh', tokens.refresh))
    );
  }
  async read(
    hash?: string,
    requirement: PermissionRequirement = null,
    expected = '',
  ): Promise<SessionIdentity> {
    return this.available(async () => {
      const epoch = await this.epoch();
      if (!hash) throw new ApiFailure(401, 'ACCESS_TOKEN_MISSING');
      const index = await this.locate(epoch, 'access', hash);
      if (!index) throw new ApiFailure(401, 'ACCESS_TOKEN_INVALID');
      const result = this.result(
        await this.redis.eval(READ_SESSION, {
          keys: [
            ...this.commonKeys(),
            this.key(epoch, `session:${index.sid}`),
            this.key(epoch, `access:${hash}`),
          ],
          arguments: [
            epoch,
            hash,
            String(this.runtime.clock.now().getTime()),
            requirement ? endpointKey(requirement.method, requirement.url) : '',
            expected,
          ],
        }),
      );
      const session = JSON.parse(result[1]!) as SessionRecord;
      const account = JSON.parse(result[2]!) as ProjectionAccount;
      const roles = result.slice(4).map((row) => JSON.parse(row) as ProjectionRole);
      const isAdmin = roles.some((role) => role.builtIn && role.code === 'admin');
      return {
        epoch,
        session,
        revision: result[3]!,
        actor: {
          id: account.id,
          username: account.username,
          displayName: account.displayName,
          roles: roles.map(({ id, code, name, builtIn }) => ({ id, code, name, builtIn })),
          isAdmin,
          resourceIds: [...new Set(roles.flatMap((role) => role.resourceIds))],
          resources: [],
          actionKeys: isAdmin ? [...actionKeys] : [],
          sessionId: session.id,
        },
      };
    });
  }

  private async view(identity: SessionIdentity): Promise<SessionUser> {
    const key = this.key(identity.epoch, `view:${identity.actor.id}:${identity.revision}`);
    const cached = await this.redis.get(key);
    if (cached) return JSON.parse(cached) as SessionUser;
    const existing = this.builds.get(key);
    if (existing) return existing;
    while (this.builds.size >= 16) await Promise.race(this.builds.values()).catch(() => undefined);
    const joined = this.builds.get(key);
    if (joined) return joined;
    const operation = (async () => {
      const values = await this.redis.hGetAll(this.projection.keys.resources);
      const status = await this.projection.getStatus();
      if (status.epoch !== identity.epoch || status.revision !== identity.revision)
        throw new ApiFailure(409, 'PROJECTION_CHANGED');
      const all = Object.entries(values)
        .filter(([id]) => id !== '_initialized')
        .map(([, value]) => JSON.parse(value) as Resource)
        .filter((resource) => resource.type !== 'api')
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const owned = new Set(identity.actor.resourceIds);
      const build = (parentId: string | null, ancestors: Set<string>): FrontendResourceNode[] =>
        all
          .filter((resource) => resource.parentId === parentId && !ancestors.has(resource.id))
          .flatMap((resource) => {
            const granted = identity.actor.isAdmin || owned.has(resource.id);
            const children = build(resource.id, new Set([...ancestors, resource.id]));
            return granted || children.length
              ? [frontendResourceNodeSchema.parse({ ...resource, granted, children })]
              : [];
          });
      const { id, username, displayName, roles, isAdmin } = identity.actor;
      const user: SessionUser = {
        id,
        username,
        displayName,
        roles,
        isAdmin,
        resources: build(null, new Set()),
        actionKeys: isAdmin
          ? [...actionKeys]
          : all.flatMap((resource) =>
              resource.type === 'button' && resource.actionKey && owned.has(resource.id)
                ? [resource.actionKey]
                : [],
            ),
      };
      await this.redis.set(key, JSON.stringify(user), { EX: 60 });
      return user;
    })().finally(() => this.builds.delete(key));
    this.builds.set(key, operation);
    return operation;
  }
  async snapshot(hash?: string, expected = ''): Promise<SessionSnapshot> {
    return this.available(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const identity = await this.read(hash, null, expected);
        try {
          const user = await this.view(identity);
          const s = identity.session;
          return {
            user,
            authorizationRevision: identity.revision,
            session: {
              id: s.id,
              tokenRevision: s.tokenRevision,
              accessExpiresAt: iso(s.accessExpiresAt),
              refreshExpiresAt: iso(s.refreshExpiresAt),
              absoluteExpiresAt: iso(s.absoluteExpiresAt),
            },
          };
        } catch (error) {
          if (!(error instanceof ApiFailure) || error.code !== 'PROJECTION_CHANGED') throw error;
        }
      }
      throw new ApiFailure(503, 'SERVICE_UNAVAILABLE');
    });
  }
  private issue(absoluteExpiresAt: number) {
    const now = this.runtime.clock.now().getTime();
    const refreshExpiresAt = Math.min(
      now + this.runtime.config.refreshTokenTtlSeconds * 1000,
      absoluteExpiresAt,
    );
    const accessExpiresAt = Math.min(
      now + this.runtime.config.accessTokenTtlSeconds * 1000,
      refreshExpiresAt,
    );
    if (accessExpiresAt - now < 1000) throw new ApiFailure(401, 'REFRESH_TOKEN_EXPIRED');
    const accessToken = randomBytes(32).toString('hex');
    const refreshToken = randomBytes(32).toString('hex');
    return {
      accessToken,
      refreshToken,
      accessHash: hashToken(accessToken),
      refreshHash: hashToken(refreshToken),
      accessExpiresAt,
      refreshExpiresAt,
    };
  }
  async create(
    accountId: string,
    credentialRevision: number,
    id: string,
    previous: CookieTokens,
    userAgent: string,
  ): Promise<IssuedSession> {
    return this.available(async () => {
      const epoch = await this.epoch();
      const now = this.runtime.clock.now().getTime();
      const absoluteExpiresAt = now + this.runtime.config.sessionAbsoluteTtlSeconds * 1000;
      const issued = this.issue(absoluteExpiresAt);
      const session: SessionRecord = {
        id,
        accountId,
        credentialRevision,
        logoutGeneration: '',
        tokenRevision: 1,
        createdAt: now,
        lastSeenAt: now,
        absoluteExpiresAt,
        accessHash: issued.accessHash,
        refreshHash: issued.refreshHash,
        accessExpiresAt: issued.accessExpiresAt,
        refreshExpiresAt: issued.refreshExpiresAt,
        userAgent: userAgent.slice(0, 240),
      };
      const old = await this.locateTokens(epoch, previous);
      this.result(
        await this.redis.eval(CREATE_SESSION, {
          keys: [
            ...this.commonKeys(),
            this.key(epoch, `session:${id}`),
            this.key(epoch, `access:${issued.accessHash}`),
            this.key(epoch, `refresh:${issued.refreshHash}`),
            this.key(epoch, `account-sessions:${accountId}`),
            this.key(epoch, old ? `session:${old.sid}` : 'unused'),
          ],
          arguments: [
            epoch,
            JSON.stringify(session),
            previous.access ?? '',
            previous.refresh ?? '',
          ],
        }),
      );
      return {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        snapshot: await this.snapshot(issued.accessHash),
      };
    });
  }
  private encrypt(tokens: { accessToken: string; refreshToken: string }, context: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(
      'aes-256-gcm',
      Buffer.from(this.runtime.config.rotationReceiptKey, 'base64'),
      iv,
    );
    cipher.setAAD(Buffer.from(context));
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(tokens), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
  }
  private decrypt(value: string, context: string): { accessToken: string; refreshToken: string } {
    const bytes = Buffer.from(value, 'base64');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(this.runtime.config.rotationReceiptKey, 'base64'),
      bytes.subarray(0, 12),
    );
    cipher.setAAD(Buffer.from(context));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'),
    );
  }
  async refresh(
    hash: string | undefined,
    rotationId: string,
    expected = '',
  ): Promise<IssuedSession> {
    return this.available(async () => {
      const epoch = await this.epoch();
      if (!hash) throw new ApiFailure(401, 'REFRESH_TOKEN_INVALID');
      const active = await this.locate(epoch, 'refresh', hash);
      const index = active ?? (await this.locate(epoch, 'retired-refresh', hash));
      if (!index) throw new ApiFailure(401, 'REFRESH_TOKEN_INVALID');
      const sessionKey = this.key(epoch, `session:${index.sid}`);
      const raw = await this.redis.get(sessionKey);
      if (!raw) throw new ApiFailure(401, 'SESSION_REVOKED');
      const s = JSON.parse(raw) as SessionRecord;
      const next = this.issue(s.absoluteExpiresAt);
      const now = this.runtime.clock.now().getTime();
      const context = (newRevision: number) =>
        `${epoch}:${s.id}:${rotationId}:${newRevision - 1}:${newRevision}`;
      const receipt = {
        rotationId,
        oldHash: s.refreshHash,
        newHash: next.refreshHash,
        oldRevision: s.tokenRevision,
        newRevision: s.tokenRevision + 1,
        encrypted: this.encrypt(
          { accessToken: next.accessToken, refreshToken: next.refreshToken },
          context(s.tokenRevision + 1),
        ),
      };
      const result = this.result(
        await this.redis.eval(ROTATE_SESSION, {
          keys: [
            ...this.commonKeys(),
            sessionKey,
            this.key(epoch, `refresh:${hash}`),
            this.key(epoch, `rotation:${s.id}:${rotationId}`),
            this.key(epoch, `retired-refresh:${s.refreshHash}`),
            this.key(epoch, `access:${next.accessHash}`),
            this.key(epoch, `refresh:${next.refreshHash}`),
            this.key(epoch, `access:${s.accessHash}`),
            this.key(epoch, `refresh:${s.refreshHash}`),
            this.key(epoch, `account-sessions:${s.accountId}`),
            this.key(epoch, `retired-refresh:${hash}`),
            this.key(epoch, `refresh-limit:${s.id}`),
          ],
          arguments: [
            epoch,
            hash,
            String(now),
            rotationId,
            expected,
            JSON.stringify({
              ...next,
              accessToken: undefined,
              refreshToken: undefined,
              tokenRevision: s.tokenRevision + 1,
            }),
            JSON.stringify(receipt),
            String(now + this.runtime.config.rotationReceiptTtlSeconds * 1000),
          ],
        }),
      );
      const tokens =
        result[0] === 'replay'
          ? this.decrypt(
              result[1]!,
              context((JSON.parse(result[2]!) as SessionRecord).tokenRevision),
            )
          : next;
      return {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        snapshot: await this.snapshot(hashToken(tokens.accessToken), expected),
      };
    });
  }
  async logout(tokens: CookieTokens, expected = '') {
    return this.available(async () => {
      const epoch = await this.epoch();
      const index =
        (await this.locateTokens(epoch, tokens)) ??
        (await this.locate(epoch, 'retired-refresh', tokens.refresh));
      if (!index) return;
      this.result(
        await this.redis.eval(LOGOUT, {
          keys: [
            this.projection.keys.meta,
            this.key(epoch, `session:${index.sid}`),
            this.key(epoch, tokens.refresh ? `retired-refresh:${tokens.refresh}` : 'unused'),
          ],
          arguments: [
            epoch,
            tokens.access ?? '',
            tokens.refresh ?? '',
            expected,
            this.runtime.config.redisKeyPrefix,
          ],
        }),
      );
    });
  }
  async revokeOwn(hash: string | undefined, target: string | 'all', expected = '') {
    return this.available(async () => {
      const identity = await this.read(hash, null, expected);
      this.result(
        await this.redis.eval(REVOKE_OWN, {
          keys: [
            ...this.commonKeys(),
            this.key(identity.epoch, `session:${identity.session.id}`),
            this.key(identity.epoch, `access:${hash}`),
            this.key(identity.epoch, `session:${target}`),
            this.key(identity.epoch, `account-sessions:${identity.actor.id}`),
          ],
          arguments: [
            identity.epoch,
            hash!,
            String(this.runtime.clock.now().getTime()),
            expected,
            target,
          ],
        }),
      );
    });
  }
  /** Management already checked database scope; bind the requested terminal before enqueueing. */
  async assertOwned(accountId: string, sessionId: string): Promise<void> {
    return this.available(async () => {
      const epoch = await this.epoch();
      const raw = await this.redis.get(this.key(epoch, `session:${sessionId}`));
      if (!raw) return;
      const session = JSON.parse(raw) as SessionRecord;
      if (session.accountId !== accountId) throw new ApiFailure(404, 'NOT_FOUND');
    });
  }

  async list(accountId: string, currentSessionId?: string): Promise<SessionDevice[]> {
    return this.available(async () => {
      const epoch = await this.epoch();
      const key = this.key(epoch, `account-sessions:${accountId}`);
      const now = this.runtime.clock.now().getTime();
      await this.redis.zRemRangeByScore(key, '-inf', now);
      const ids = await this.redis.zRange(key, 0, -1);
      if (!ids.length) return [];
      const [raw, generation, records] = await Promise.all([
        this.redis.hGet(this.projection.keys.accounts, accountId),
        this.redis.hGet(this.projection.keys.logoutGenerations, accountId),
        this.redis.mGet(ids.map((id) => this.key(epoch, `session:${id}`))),
      ]);
      if (!raw || generation === null) throw new ApiFailure(503, 'SERVICE_UNAVAILABLE');
      const account = JSON.parse(raw) as ProjectionAccount;
      const stale: string[] = [];
      const result = records.flatMap((value, i): SessionDevice[] => {
        const s = value ? (JSON.parse(value) as SessionRecord) : null;
        if (
          !s ||
          account.status !== 'active' ||
          s.accountId !== accountId ||
          s.logoutGeneration !== generation ||
          s.credentialRevision !== account.credentialRevision ||
          s.refreshExpiresAt <= now ||
          s.absoluteExpiresAt <= now
        ) {
          stale.push(ids[i]!);
          return [];
        }
        return [
          {
            id: s.id,
            current: s.id === currentSessionId,
            createdAt: iso(s.createdAt),
            lastSeenAt: iso(s.lastSeenAt),
            expiresAt: iso(s.refreshExpiresAt),
            absoluteExpiresAt: iso(s.absoluteExpiresAt),
            userAgent: s.userAgent,
          },
        ];
      });
      if (stale.length) await this.redis.zRem(key, stale);
      return result.sort(
        (a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt),
      );
    });
  }
}
