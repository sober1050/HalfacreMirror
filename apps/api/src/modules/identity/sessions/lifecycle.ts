/** Private session primitives shared by credentials and projection application.
 * Prepare every removal before any write: Redis Lua has atomic isolation, not rollback.
 */
export const SESSION_LIFECYCLE = `
local function kind(key, expected)
  local actual = redis.call('TYPE', key).ok
  return actual == 'none' or actual == expected
end
local function identifier(value)
  return type(value) == 'string' and string.match(value, '^[1-9]%d*$') ~= nil
    and (#value < 19 or (#value == 19 and value <= '9223372036854775807'))
end
local function digest(value)
  return type(value) == 'string' and #value == 64 and string.match(value, '^[a-f0-9]+$') ~= nil
end
local function deadline(value)
  return type(value) == 'number' and value > 0 and value <= 8640000000000000 and value == math.floor(value)
end
local function sessionRecord(key)
  if not kind(key, 'string') then return nil, false end
  local raw = redis.call('GET', key)
  if not raw then return nil, true end
  local ok, s = pcall(cjson.decode, raw)
  if not ok or type(s) ~= 'table' or not identifier(s.id) or not identifier(s.accountId)
    or not digest(s.accessHash) or not digest(s.refreshHash)
    or not deadline(s.accessExpiresAt) or not deadline(s.refreshExpiresAt) or not deadline(s.absoluteExpiresAt)
    or not deadline(s.createdAt) or not deadline(s.lastSeenAt) or type(s.userAgent) ~= 'string'
    or type(s.tokenRevision) ~= 'number' or s.tokenRevision < 1 or s.tokenRevision ~= math.floor(s.tokenRevision)
    or s.accessExpiresAt > s.refreshExpiresAt or s.refreshExpiresAt > s.absoluteExpiresAt
    or type(s.logoutGeneration) ~= 'string' or not string.match(s.logoutGeneration, '^%d+$')
    or type(s.credentialRevision) ~= 'number' or s.credentialRevision < 0 or s.credentialRevision ~= math.floor(s.credentialRevision) then return nil, false end
  return s, true
end
local function validIndex(key)
  if not kind(key, 'zset') then return false end
  local last = redis.call('ZRANGE', key, -1, -1, 'WITHSCORES')
  return #last == 0 or deadline(tonumber(last[2]))
end
local function expireIndex(key, now)
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
  local last = redis.call('ZRANGE', key, -1, -1, 'WITHSCORES')
  if #last > 0 then redis.call('PEXPIREAT', key, string.format('%.0f', tonumber(last[2]))) end
end
local function prepareRemoval(base, sid, accountId)
  if not identifier(sid) or not identifier(accountId) then return nil end
  local index = base .. 'account-sessions:' .. accountId
  if not validIndex(index) then return nil end
  local key = base .. 'session:' .. sid
  local s, valid = sessionRecord(key)
  if not valid then return nil end
  if s and s.id ~= sid then return nil end
  local remove = {index=index, sid=sid, keys={}}
  if s and s.accountId == accountId then
    for _, suffix in ipairs({'access:' .. s.accessHash, 'refresh:' .. s.refreshHash}) do
      local tokenKey = base .. suffix
      if not kind(tokenKey, 'string') then return nil end
      local raw = redis.call('GET', tokenKey)
      if raw then
        local ok, token = pcall(cjson.decode, raw)
        if not ok or type(token) ~= 'table' or token.sid ~= sid or token.accountId ~= accountId then return nil end
      end
      table.insert(remove.keys, tokenKey)
    end
    if not kind(base .. 'refresh-limit:' .. sid, 'string') then return nil end
    table.insert(remove.keys, base .. 'refresh-limit:' .. sid)
    table.insert(remove.keys, key)
  end
  return remove
end
local function removeSession(remove, now)
  for _, key in ipairs(remove.keys) do redis.call('DEL', key) end
  redis.call('ZREM', remove.index, remove.sid)
  expireIndex(remove.index, now)
end
local function clearSessions(base, accountId)
  redis.call('DEL', base .. 'account-sessions:' .. accountId)
end
`;
