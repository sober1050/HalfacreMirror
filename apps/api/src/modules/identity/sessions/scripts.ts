import { SESSION_LIFECYCLE } from './lifecycle.js';

// Preliminary lookup never establishes identity; cleanup keys are derived only after proof.
const COMMON =
  SESSION_LIFECYCLE +
  `
local function failure(status, code) return {'error', tostring(status), code} end
local function object(key)
  local raw = redis.call('GET', key)
  if not raw then return nil end
  return cjson.decode(raw)
end
local function meta(epoch)
  if redis.call('HGET', KEYS[1], 'initialized') ~= '1' or redis.call('HGET', KEYS[1], 'epoch') ~= epoch then return false end
  for i=2,6 do if redis.call('HGET', KEYS[i], '_initialized') ~= '1' then return false end end
  return true
end
local function account(session, now)
  local raw = redis.call('HGET', KEYS[2], session.accountId)
  if not raw then return nil, 'SERVICE_UNAVAILABLE', 503 end
  local a = cjson.decode(raw)
  if a.status ~= 'active' then return nil, 'ACCOUNT_DISABLED', 401 end
  local generation = redis.call('HGET', KEYS[6], session.accountId)
  if not generation then return nil, 'SERVICE_UNAVAILABLE', 503 end
  if generation ~= session.logoutGeneration or a.credentialRevision ~= session.credentialRevision then return nil, 'SESSION_REVOKED', 401 end
  if session.refreshExpiresAt <= now or session.absoluteExpiresAt <= now then return nil, 'REFRESH_TOKEN_EXPIRED', 401 end
  return a, raw
end
`;

// KEYS: meta,accounts,roles,resources,endpoints,generations,session,access-index
export const READ_SESSION =
  COMMON +
  `
local epoch, hash, now, endpoint, expected = ARGV[1], ARGV[2], tonumber(ARGV[3]), ARGV[4], ARGV[5]
if not meta(epoch) then return failure(503, 'SERVICE_UNAVAILABLE') end
local index = object(KEYS[8])
local s = object(KEYS[7])
if not s then return failure(401, 'SESSION_REVOKED') end
if not index or index.sid ~= s.id or index.accountId ~= s.accountId or s.accessHash ~= hash then return failure(401, 'ACCESS_TOKEN_INVALID') end
if expected ~= '' and expected ~= s.id then return failure(409, 'SESSION_CHANGED') end
if s.accessExpiresAt <= now then return failure(401, 'ACCESS_TOKEN_EXPIRED') end
local a, raw, status = account(s, now)
if not a then return failure(status, raw) end
local roleRows, grants, admin = {}, {}, false
for _,id in ipairs(a.roleIds) do
  local roleRaw = redis.call('HGET', KEYS[3], id)
  if roleRaw then
    local role = cjson.decode(roleRaw)
    table.insert(roleRows, roleRaw)
    if role.builtIn and role.code == 'admin' then admin = true end
    for _,resourceId in ipairs(role.resourceIds) do grants[resourceId] = true end
  end
end
if endpoint ~= '' and not admin then
  local parents = redis.call('HGET', KEYS[5], endpoint)
  local allowed = false
  if parents then for _,id in ipairs(cjson.decode(parents)) do if grants[id] then allowed = true end end end
  if not allowed then return failure(403, 'FORBIDDEN') end
end
if now - s.lastSeenAt >= 60000 then
  s.lastSeenAt = now
  redis.call('SET', KEYS[7], cjson.encode(s), 'KEEPTTL')
end
local result = {'ok', cjson.encode(s), raw, redis.call('HGET', KEYS[1], 'revision')}
for _,row in ipairs(roleRows) do table.insert(result, row) end
return result
`;

// KEYS common + new-session, access-index, refresh-index, account-sessions, old-session (or unused key)
export const CREATE_SESSION =
  COMMON +
  `
if not meta(ARGV[1]) then return failure(503, 'SERVICE_UNAVAILABLE') end
local s = cjson.decode(ARGV[2])
local raw = redis.call('HGET', KEYS[2], s.accountId)
if not raw then return failure(503, 'SERVICE_UNAVAILABLE') end
local a = cjson.decode(raw)
if a.status ~= 'active' or a.credentialRevision ~= s.credentialRevision then return failure(503, 'SERVICE_UNAVAILABLE') end
local generation = redis.call('HGET', KEYS[6], s.accountId)
if not generation then return failure(503, 'SERVICE_UNAVAILABLE') end
if redis.call('EXISTS', KEYS[7], KEYS[8], KEYS[9]) > 0 then return failure(503, 'SERVICE_UNAVAILABLE') end
if not validIndex(KEYS[10]) then return failure(503, 'SERVICE_UNAVAILABLE') end
local base = ARGV[5] .. ':' .. ARGV[1] .. ':'
local old, valid = sessionRecord(KEYS[11])
if not valid then return failure(503, 'SERVICE_UNAVAILABLE') end
local removal
if old and (old.accessHash == ARGV[3] or old.refreshHash == ARGV[4]) then
  if KEYS[11] ~= base .. 'session:' .. old.id then return failure(503, 'SERVICE_UNAVAILABLE') end
  removal = prepareRemoval(base, old.id, old.accountId)
  if not removal then return failure(503, 'SERVICE_UNAVAILABLE') end
end
if removal then removeSession(removal, s.createdAt) end
s.logoutGeneration = generation
redis.call('SET', KEYS[7], cjson.encode(s), 'PXAT', s.refreshExpiresAt)
local index = cjson.encode({sid=s.id,accountId=s.accountId})
redis.call('SET', KEYS[8], index, 'PXAT', s.accessExpiresAt)
redis.call('SET', KEYS[9], index, 'PXAT', s.refreshExpiresAt)
redis.call('ZADD', KEYS[10], s.refreshExpiresAt, s.id)
expireIndex(KEYS[10], s.createdAt)
return {'ok', cjson.encode(s)}
`;

// common + session,input-index,receipt,retired-old-index,new-access,new-refresh,old-access,old-refresh,account-sessions,retired-input-index,refresh-limit
export const ROTATE_SESSION =
  COMMON +
  `
local epoch, hash, now, rotationId, expected = ARGV[1], ARGV[2], tonumber(ARGV[3]), ARGV[4], ARGV[5]
if not meta(epoch) then return failure(503, 'SERVICE_UNAVAILABLE') end
local s = object(KEYS[7])
local index = object(KEYS[8]) or object(KEYS[16])
if not s or not index or index.sid ~= s.id or index.accountId ~= s.accountId then return failure(401, 'REFRESH_TOKEN_INVALID') end
if expected ~= '' and expected ~= s.id then return failure(409, 'SESSION_CHANGED') end
local a, reason, status = account(s, now)
if not a then return failure(status, reason) end
local previous = object(KEYS[9])
if previous then
  if previous.rotationId == rotationId and (hash == previous.oldHash or hash == previous.newHash)
    and previous.newRevision == s.tokenRevision and previous.newHash == s.refreshHash then
    return {'replay', previous.encrypted, cjson.encode(s)}
  end
  return failure(409, 'REFRESH_STALE')
end
if s.refreshHash ~= hash then return failure(409, 'REFRESH_STALE') end
local next = cjson.decode(ARGV[6])
local receipt = cjson.decode(ARGV[7])
if next.tokenRevision ~= s.tokenRevision + 1 or receipt.oldHash ~= hash or receipt.oldRevision ~= s.tokenRevision
  or receipt.newHash ~= next.refreshHash or next.accessExpiresAt <= now or next.refreshExpiresAt <= now
  or next.refreshExpiresAt > s.absoluteExpiresAt then return failure(409, 'REFRESH_STALE') end
if redis.call('EXISTS', KEYS[11], KEYS[12]) > 0 then return failure(503, 'SERVICE_UNAVAILABLE') end
if not validIndex(KEYS[15]) then return failure(503, 'SERVICE_UNAVAILABLE') end
local limitType = redis.call('TYPE', KEYS[17]).ok
if limitType ~= 'none' and limitType ~= 'string' then return failure(503, 'SERVICE_UNAVAILABLE') end
local limitRaw = redis.call('GET', KEYS[17])
if limitRaw and ((limitRaw ~= '0' and not string.match(limitRaw, '^[1-9]%d*$')) or redis.call('PTTL', KEYS[17]) < 0) then return failure(503, 'SERVICE_UNAVAILABLE') end
local count = tonumber(limitRaw or '0')
if count >= 30 then return failure(429, 'RATE_LIMITED') end
local retiredUntil = math.min(tonumber(ARGV[8]), next.refreshExpiresAt)
s.accessHash, s.refreshHash = next.accessHash, next.refreshHash
s.accessExpiresAt, s.refreshExpiresAt = next.accessExpiresAt, next.refreshExpiresAt
s.tokenRevision, s.lastSeenAt = next.tokenRevision, now
redis.call('INCR', KEYS[17])
if not limitRaw then redis.call('PEXPIRE', KEYS[17], 60000) end
redis.call('DEL', KEYS[13], KEYS[14])
redis.call('SET', KEYS[10], cjson.encode({sid=s.id,accountId=s.accountId,rotationId=rotationId}), 'PXAT', retiredUntil)
redis.call('SET', KEYS[7], cjson.encode(s), 'PXAT', s.refreshExpiresAt)
local nextIndex = cjson.encode({sid=s.id,accountId=s.accountId})
redis.call('SET', KEYS[11], nextIndex, 'PXAT', s.accessExpiresAt)
redis.call('SET', KEYS[12], nextIndex, 'PXAT', s.refreshExpiresAt)
redis.call('SET', KEYS[9], ARGV[7], 'PXAT', math.min(tonumber(ARGV[8]), s.refreshExpiresAt))
redis.call('ZADD', KEYS[15], s.refreshExpiresAt, s.id)
expireIndex(KEYS[15], now)
return {'ok', cjson.encode(s)}
`;

// A short-lived retired refresh proves the same terminal even if rotation wins the race.
// Keys for removal and short-lived proof are derived only after the atomic credential check.
export const LOGOUT =
  SESSION_LIFECYCLE +
  `
if redis.call('HGET', KEYS[1], 'initialized') ~= '1' or redis.call('HGET', KEYS[1], 'epoch') ~= ARGV[1] then return {'error','503','SERVICE_UNAVAILABLE'} end
local raw = redis.call('GET', KEYS[2])
if not raw then return {'ok'} end
local s = cjson.decode(raw)
if ARGV[4] ~= '' and s.id ~= ARGV[4] then return {'error','409','SESSION_CHANGED'} end
local proven = s.accessHash == ARGV[2] or s.refreshHash == ARGV[3]
if not proven and ARGV[3] ~= '' then
  local retiredRaw = redis.call('GET', KEYS[3])
  if retiredRaw then
    local retired = cjson.decode(retiredRaw)
    if retired.sid == s.id and retired.accountId == s.accountId and type(retired.rotationId) == 'string' then
      local receiptKey = ARGV[5] .. ':' .. ARGV[1] .. ':rotation:' .. s.id .. ':' .. retired.rotationId
      local receiptRaw = redis.call('GET', receiptKey)
      if receiptRaw then
        local receipt = cjson.decode(receiptRaw)
        proven = receipt.rotationId == retired.rotationId and receipt.oldHash == ARGV[3]
          and type(receipt.oldRevision) == 'number' and type(receipt.newRevision) == 'number'
          and receipt.newRevision == receipt.oldRevision + 1 and receipt.newRevision <= s.tokenRevision
          and (receipt.newRevision < s.tokenRevision or receipt.newHash == s.refreshHash)
      end
    end
  end
end
if not proven then return {'error','401','REFRESH_TOKEN_INVALID'} end
local base = ARGV[5] .. ':' .. ARGV[1] .. ':'
if KEYS[2] ~= base .. 'session:' .. s.id then return {'error','503','SERVICE_UNAVAILABLE'} end
local removal = prepareRemoval(base, s.id, s.accountId)
if not removal then return {'error','503','SERVICE_UNAVAILABLE'} end
removeSession(removal, tonumber(ARGV[6]))
return {'ok'}
`;

// common + actor-session,access-index,target-session,account-session-index
export const REVOKE_OWN =
  COMMON +
  `
if not meta(ARGV[1]) then return failure(503, 'SERVICE_UNAVAILABLE') end
local s = object(KEYS[7])
local index = object(KEYS[8])
if not s or not index or index.sid ~= s.id or s.accessHash ~= ARGV[2] then return failure(401,'ACCESS_TOKEN_INVALID') end
if ARGV[4] ~= '' and ARGV[4] ~= s.id then return failure(409,'SESSION_CHANGED') end
if s.accessExpiresAt <= tonumber(ARGV[3]) then return failure(401,'ACCESS_TOKEN_EXPIRED') end
local a, reason, status = account(s, tonumber(ARGV[3]))
if not a then return failure(status, reason) end
local base = ARGV[6] .. ':' .. ARGV[1] .. ':'
if KEYS[10] ~= base .. 'account-sessions:' .. s.accountId or not validIndex(KEYS[10]) then return failure(503, 'SERVICE_UNAVAILABLE') end
if ARGV[5] == 'all' then
  redis.call('HINCRBY', KEYS[6], s.accountId, 1)
  clearSessions(base, s.accountId)
else
  local target, valid = sessionRecord(KEYS[9])
  if not valid then return failure(503, 'SERVICE_UNAVAILABLE') end
  if target and target.accountId ~= s.accountId then return failure(404,'NOT_FOUND') end
  local removal = prepareRemoval(base, ARGV[5], s.accountId)
  if not removal then return failure(503, 'SERVICE_UNAVAILABLE') end
  removeSession(removal, tonumber(ARGV[3]))
end
return {'ok'}
`;
