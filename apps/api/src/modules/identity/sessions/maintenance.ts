import type { RedisConnection } from '../../../platform/redis/index.js';
import { SESSION_LIFECYCLE } from './lifecycle.js';

// Listing and repair share an atomic reread, so a concurrent rotation cannot lose its index member.
// ponytail: one pass blocks Redis for one account's index size; batch by cursor if measured counts require it.
export const INSPECT_SESSION_INDEX =
  SESSION_LIFECYCLE +
  `
local epoch, indexEpoch, prefix, accountId = ARGV[1], ARGV[2], ARGV[3], ARGV[4]
local now, apply, listing = tonumber(ARGV[5]), ARGV[6] == '1', ARGV[7] == '1'
if not identifier(accountId) then return {'invalid','key-name'} end
if not kind(KEYS[1], 'hash') or redis.call('HGET', KEYS[1], 'initialized') ~= '1'
  or redis.call('HGET', KEYS[1], 'protocol') ~= '1'
  or redis.call('HGET', KEYS[1], 'epoch') ~= epoch then return {'epoch-changed'} end
if not kind(KEYS[4], 'zset') then return {'invalid','index-type'} end
if epoch ~= indexEpoch then
  local count = redis.call('ZCARD', KEYS[4])
  if apply then redis.call('DEL', KEYS[4]) end
  return {'ok', tostring(count), '0', '0', '1'}
end
for i=2,3 do
  if not kind(KEYS[i], 'hash') or redis.call('HGET', KEYS[i], '_initialized') ~= '1' then return {'invalid','projection'} end
end
local raw = redis.call('HGET', KEYS[2], accountId)
local generation = redis.call('HGET', KEYS[3], accountId)
local account
if raw then
  local ok
  ok, account = pcall(cjson.decode, raw)
  if not ok or type(account) ~= 'table' or account.id ~= accountId
    or (account.status ~= 'active' and account.status ~= 'disabled')
    or type(account.credentialRevision) ~= 'number' or account.credentialRevision < 0
    or account.credentialRevision ~= math.floor(account.credentialRevision)
    or not generation or not string.match(generation, '^%d+$') then return {'invalid','account'} end
end
local base = prefix .. ':' .. epoch .. ':'
local members = redis.call('ZRANGE', KEYS[4], 0, -1, 'WITHSCORES')
local stale, valid, corrected, last = {}, {}, 0, 0
for i=1,#members,2 do
  local id = members[i]
  if not identifier(id) then return {'invalid','member'} end
  local s, parsed = sessionRecord(base .. 'session:' .. id)
  if not parsed or (s and s.id ~= id) then return {'invalid','record'} end
  if not s or not account or account.status ~= 'active' or s.accountId ~= accountId
    or s.logoutGeneration ~= generation or s.credentialRevision ~= account.credentialRevision
    or s.refreshExpiresAt <= now or s.absoluteExpiresAt <= now then
    table.insert(stale, id)
  else
    table.insert(valid, s)
    if tonumber(members[i+1]) ~= s.refreshExpiresAt then corrected = corrected + 1 end
    last = math.max(last, s.refreshExpiresAt)
  end
end
local expiry = redis.call('PEXPIRETIME', KEYS[4])
local ttlChanged = last > 0 and expiry ~= last and 1 or 0
if apply then
  for _, id in ipairs(stale) do redis.call('ZREM', KEYS[4], id) end
  for _, s in ipairs(valid) do redis.call('ZADD', KEYS[4], s.refreshExpiresAt, s.id) end
  expireIndex(KEYS[4], now)
end
local result = {'ok', tostring(#stale), tostring(corrected), tostring(ttlChanged), '0'}
if listing then for _, s in ipairs(valid) do table.insert(result, cjson.encode(s)) end end
return result
`;

/** Redis-only, explicit namespace, dry run by default; never initializes or restores identity. */
export async function repairSessionIndexes(redis: RedisConnection, prefix: string, apply = false) {
  if (!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,99}$/.test(prefix))
    throw new Error('INVALID_REDIS_KEY_PREFIX');
  const metaKey = `${prefix}:projection:meta`;
  const meta = await redis.hGetAll(metaKey);
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  if (
    meta.initialized !== '1' ||
    meta.protocol !== '1' ||
    !new RegExp(`^${uuid}$`).test(meta.epoch ?? '')
  )
    throw new Error('IDENTITY_PROJECTION_UNINITIALIZED');
  const pattern = new RegExp(`^(${uuid}):account-sessions:([1-9][0-9]*)$`);
  const summary = {
    apply,
    indexes: 0,
    removed: 0,
    corrected: 0,
    expiryChanged: 0,
    oldEpochs: 0,
    skipped: 0,
    anomalies: {} as Record<string, number>,
  };
  const seen = new Set<string>();
  for await (const batch of redis.scanIterator({
    MATCH: `${prefix}:*:account-sessions:*`,
    COUNT: 100,
  })) {
    for (const key of batch) {
      if (seen.has(key)) continue;
      seen.add(key);
      const match = pattern.exec(key.slice(prefix.length + 1));
      const result = match
        ? (
            (await redis.eval(INSPECT_SESSION_INDEX, {
              keys: [
                metaKey,
                `${prefix}:projection:accounts`,
                `${prefix}:projection:logout-generations`,
                key,
              ],
              arguments: [
                meta.epoch!,
                match[1]!,
                prefix,
                match[2]!,
                String(Date.now()),
                apply ? '1' : '0',
                '0',
              ],
            })) as Array<string>
          ).map(String)
        : ['invalid', 'key-name'];
      if (result[0] === 'epoch-changed') throw new Error('IDENTITY_EPOCH_CHANGED');
      if (result[0] !== 'ok') {
        summary.skipped++;
        const reason = result[1] ?? 'unknown';
        summary.anomalies[reason] = (summary.anomalies[reason] ?? 0) + 1;
        continue;
      }
      summary.indexes++;
      summary.removed += Number(result[1]);
      summary.corrected += Number(result[2]);
      summary.expiryChanged += Number(result[3]);
      summary.oldEpochs += Number(result[4]);
    }
  }
  if ((await redis.hGet(metaKey, 'epoch')) !== meta.epoch)
    throw new Error('IDENTITY_EPOCH_CHANGED');
  return summary;
}
