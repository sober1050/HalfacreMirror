import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, hashToken } from '../src/platform/security/password.js';

test('password hashing uses fresh salts and verifies Unicode passwords', async () => {
  const password = '半亩方塘密码-2026!';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
  assert.equal(await verifyPassword(password, 'corrupted'), false);
  assert.equal(hashToken('opaque-token').length, 64);
  assert.ok(!first.includes(password));
});
