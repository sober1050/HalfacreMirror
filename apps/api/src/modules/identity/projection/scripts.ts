import { SESSION_LIFECYCLE } from '../sessions/lifecycle.js';
import type { ProjectionDelta } from './payload.js';

/** Preserve nested empty arrays; Lua cjson otherwise serializes them back as objects. */
export function serializeProjectionDelta(delta: ProjectionDelta): string {
  const fields = (values: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        value === null ? null : JSON.stringify(value),
      ]),
    );
  return JSON.stringify({
    accounts: fields(delta.accounts),
    roles: fields(delta.roles),
    resources: fields(delta.resources),
    endpoints: fields(delta.endpoints),
    revocations: delta.revocations,
  });
}

/** Validate every input/key before the first write: Redis scripts are atomic, not rollback transactions. */
export const APPLY_PROJECTION =
  SESSION_LIFECYCLE +
  `
local function fail() return redis.error_reply('IDENTITY_PROJECTION_INVALID') end
local function validRevision(value)
  return type(value) == 'string' and (value == '0' or string.match(value, '^[1-9]%d*$'))
end
local function compare(a,b)
  if #a ~= #b then return #a < #b and -1 or 1 end
  if a == b then return 0 end
  return a < b and -1 or 1
end
local function increment(value)
  local carry = 1
  local result = ''
  for i = #value, 1, -1 do
    local digit = tonumber(string.sub(value, i, i)) + carry
    carry = digit > 9 and 1 or 0
    result = tostring(digit % 10) .. result
  end
  return carry == 1 and '1' .. result or result
end
local initializing = ARGV[1] == 'initialize'
local epoch, revision = ARGV[2], ARGV[3]
if not validRevision(revision) then return fail() end
for _, key in ipairs(KEYS) do
  local kind = redis.call('TYPE', key).ok
  if kind ~= 'none' and kind ~= 'hash' then return fail() end
  if not initializing and kind == 'none' then return fail() end
end
if not initializing then
  if redis.call('HGET', KEYS[1], 'initialized') ~= '1' or redis.call('HGET', KEYS[1], 'epoch') ~= epoch then return fail() end
  local applied = redis.call('HGET', KEYS[1], 'revision')
  if not validRevision(applied) then return fail() end
  if compare(revision, applied) <= 0 then return 'duplicate' end
  if revision ~= increment(applied) then return redis.error_reply('IDENTITY_PROJECTION_GAP') end
  for i = 2, #KEYS do
    if redis.call('HGET', KEYS[i], '_initialized') ~= '1' then return fail() end
  end
end
local ok, delta = pcall(cjson.decode, ARGV[4])
if not ok or type(delta) ~= 'table' then return fail() end
local names = {'accounts','roles','resources','endpoints'}
local writes = {}
for i, name in ipairs(names) do
  if type(delta[name]) ~= 'table' then return fail() end
  writes[i] = {}
  for id, value in pairs(delta[name]) do
    if type(id) ~= 'string' or id == '_initialized' then return fail() end
    if value ~= cjson.null then
      if type(value) ~= 'string' then return fail() end
      local parsed, object = pcall(cjson.decode, value)
      if not parsed or type(object) ~= 'table' then return fail() end
    end
    local encoded = value ~= cjson.null and value or false
    table.insert(writes[i], {id, encoded})
  end
end
if type(delta.revocations) ~= 'table' then return fail() end
local logoutUpdates, sessionDeletes, clearIndexes = {}, {}, {}
local base = ARGV[5] .. ':' .. epoch .. ':'
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
-- Profile-only changes preserve devices. Credentials/status invalidate the whole old generation.
for _, entry in ipairs(writes[1]) do
  local previous = redis.call('HGET', KEYS[2], entry[1])
  local next = entry[2] and cjson.decode(entry[2]) or nil
  local old = previous and cjson.decode(previous) or nil
  if not next or next.status ~= 'active' or (old and old.credentialRevision ~= next.credentialRevision) then
    clearIndexes[entry[1]] = true
  end
end
for _, command in ipairs(delta.revocations) do
  if type(command.accountId) ~= 'string' then return fail() end
  if command.sessionId then
    if type(command.sessionId) ~= 'string' then return fail() end
    local removal = prepareRemoval(base, command.sessionId, command.accountId)
    if not removal then return fail() end
    table.insert(sessionDeletes, removal)
  else
    local generation = redis.call('HGET', KEYS[6], command.accountId)
    if not generation or not validRevision(generation) then return fail() end
    logoutUpdates[command.accountId] = increment(generation)
    clearIndexes[command.accountId] = true
  end
end
for accountId, _ in pairs(clearIndexes) do
  if not identifier(accountId) or not validIndex(base .. 'account-sessions:' .. accountId) then return fail() end
end
if initializing then
  for _, key in ipairs(KEYS) do redis.call('DEL', key) end
end
for i = 2, #KEYS do redis.call('HSET', KEYS[i], '_initialized', '1') end
for i, entries in ipairs(writes) do
  for _, entry in ipairs(entries) do
    if entry[2] then
      redis.call('HSET', KEYS[i + 1], entry[1], entry[2])
      if i == 1 then redis.call('HSETNX', KEYS[6], entry[1], '0') end
    else
      redis.call('HDEL', KEYS[i + 1], entry[1])
    end
  end
end
for accountId, generation in pairs(logoutUpdates) do redis.call('HSET', KEYS[6], accountId, generation) end
for _, removal in ipairs(sessionDeletes) do removeSession(removal, now) end
for accountId, _ in pairs(clearIndexes) do clearSessions(base, accountId) end
redis.call('HSET', KEYS[1], 'epoch', epoch, 'revision', revision, 'initialized', '1', 'protocol', '1')
return 'applied'
`;
