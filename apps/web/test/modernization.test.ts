import { ResourceIcon, resourceIcons } from '../src/components/ResourceIcon.tsx';
import { API_NAMES, iconKeys } from '@halfacre/contracts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createInstance } from 'i18next';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { formatDateTime } from '../src/common/date-time.ts';
import { resolveLocale, i18n } from '../src/locales/index.ts';
import { ErrorContent } from '../src/components/ErrorContent.tsx';
import { contractRule } from '../src/components/form-validation.tsx';
import {
  auditActions,
  PAGE_BINDINGS,
  ACTION_BINDINGS,
  classSchema,
  passwordSchema,
  resourceInputSchema,
} from '@halfacre/contracts';
import { isValidElement } from 'react';
import {
  readStudentWorkbook,
  writeStudentWorkbook,
} from '../src/pages/classes/transfer/workbook.ts';
import { utils, write } from 'xlsx';
import {
  createRandomRollCallState,
  readRandomRollCallState,
  randomRollCallStorageKey,
  saveRandomRollCallState,
} from '../src/pages/random-roll-call/state.ts';

const languages = ['zh-CN', 'en-US', 'ja-JP'] as const;
const resources = Object.fromEntries(
  languages.map((language) => [
    language,
    JSON.parse(
      readFileSync(new URL(`../src/locales/${language}/messages.json`, import.meta.url), 'utf8'),
    ),
  ]),
);
function flatten(value: Record<string, unknown>, prefix = ''): Record<string, string> {
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, item]) =>
      typeof item === 'string'
        ? { [prefix + key]: item }
        : flatten(item as Record<string, unknown>, prefix + key + '.'),
    ),
  );
}
test('all language resources have matching semantic keys and interpolation contracts', () => {
  const chinese = flatten(resources['zh-CN']);
  for (const language of languages) {
    const translated = flatten(resources[language]);
    assert.deepEqual(Object.keys(translated).sort(), Object.keys(chinese).sort());
    for (const key of Object.keys(chinese)) {
      const params = (text: string) =>
        [...text.matchAll(/{{([^}]+)}}/g)].map((match) => match[1]).sort();
      assert.deepEqual(params(translated[key]), params(chinese[key]), `${language}:${key}`);
      assert.ok(translated[key].trim(), `${language}:${key} is empty`);
    }
  }
});
test('locale preference precedes browser preferences and unsupported languages fall back to Chinese', () => {
  assert.equal(resolveLocale('ja-JP', ['en-US']), 'ja-JP');
  assert.equal(resolveLocale(null, ['fr-FR', 'en-GB']), 'en-US');
  assert.equal(resolveLocale('unsupported', ['ja']), 'ja-JP');
  assert.equal(resolveLocale(null, ['fr-FR']), 'zh-CN');
});
test('the real import and random draw messages use English singular and plural forms', async () => {
  const instance = createInstance();
  await instance.init({ lng: 'en-US', resources });
  assert.equal(instance.t('classes:importStudents2', { count: 1 }), 'Import 1 student');
  assert.equal(instance.t('classes:importStudents2', { count: 2 }), 'Import 2 students');
  assert.equal(
    instance.t('random-roll-call:eachDrawIncludesStudents', { count: 1 }),
    'Each draw includes 1 student',
  );
  assert.equal(
    instance.t('random-roll-call:eachDrawIncludesStudents', { count: 2 }),
    'Each draw includes 2 students',
  );
});
test('formatter uses fixed local timestamps without time-zone labels, including DST and midnight', () => {
  const instant = '2026-10-14T00:00:00.000Z';
  assert.equal(formatDateTime(instant, 'UTC'), '2026:10:14 00:00:00');
  assert.equal(formatDateTime(instant, 'Asia/Shanghai'), '2026:10:14 08:00:00');
  assert.equal(formatDateTime(instant, 'Asia/Tokyo'), '2026:10:14 09:00:00');
  assert.equal(formatDateTime(instant, 'America/New_York'), '2026:10:13 20:00:00');
  assert.equal(formatDateTime(instant, 'Asia/Kathmandu'), '2026:10:14 05:45:00');
  assert.equal(formatDateTime('2026-03-08T06:59:59Z', 'America/New_York'), '2026:03:08 01:59:59');
  assert.equal(formatDateTime('2026-03-08T07:00:00Z', 'America/New_York'), '2026:03:08 03:00:00');
  assert.equal(formatDateTime('2026-12-31T16:00:00Z', 'Asia/Shanghai'), '2027:01:01 00:00:00');
  assert.equal(formatDateTime(instant, 'invalid'), '2026:10:14 00:00:00');
  assert.equal(formatDateTime(null), '—');
  assert.equal(formatDateTime(undefined), '—');
  assert.equal(formatDateTime(''), '—');
  assert.equal(formatDateTime('invalid'), '—');
});
test('error objects are translated at rendering time, with unknown codes and fields kept safe', async () => {
  const error = {
    code: 'VALIDATION_FAILED',
    issues: [{ path: ['name'], code: 'STRING_TOO_LONG', params: { max: 60 } }],
  };
  await i18n.changeLanguage('en-US');
  assert.match(renderToStaticMarkup(createElement(ErrorContent, { error })), /at most 60/);
  await i18n.changeLanguage('ja-JP');
  assert.match(renderToStaticMarkup(createElement(ErrorContent, { error })), /60文字以内/);
  assert.match(
    renderToStaticMarkup(createElement(ErrorContent, { error: { code: 'UNKNOWN_SERVER_CODE' } })),
    /操作を完了/,
  );
  await i18n.changeLanguage('zh-CN');
});
test('class capacity and sort validation errors retain machine data and render in all languages', async () => {
  const capacity = { code: 'CLASS_STUDENT_LIMIT_EXCEEDED', params: { max: 1000 } };
  const sort = {
    code: 'VALIDATION_FAILED',
    issues: [{ path: ['sort'], code: 'INVALID_SORT' }],
  };
  for (const [language, capacityText, sortText] of [
    ['zh-CN', '每个班级最多 1000 名学生。', '排序条件无效'],
    ['en-US', 'A class can have at most 1000 students.', 'Invalid sort conditions'],
    ['ja-JP', '1クラスに登録できる生徒は1000人までです。', '並べ替え条件が無効'],
  ]) {
    await i18n.changeLanguage(language);
    assert.ok(
      renderToStaticMarkup(createElement(ErrorContent, { error: capacity })).includes(capacityText),
    );
    assert.ok(
      renderToStaticMarkup(createElement(ErrorContent, { error: sort })).includes(sortText),
    );
  }
  assert.deepEqual(capacity, { code: 'CLASS_STUDENT_LIMIT_EXCEEDED', params: { max: 1000 } });
  assert.deepEqual(sort.issues, [{ path: ['sort'], code: 'INVALID_SORT' }]);
  await i18n.changeLanguage('zh-CN');
});
test('Ant contract rules reject blank names and short passwords with live translated errors', async () => {
  const rule = contractRule(classSchema.shape.name, true);
  assert.ok(typeof rule === 'object' && 'validator' in rule && rule.validator);
  assert.equal(rule.required, true);
  // Ant calls validators with a rule and the raw field value; it owns the callback.
  const validate = (value: unknown) => Promise.resolve(rule.validator!(rule, value, () => {}));
  await validate('  班级 / Class / クラス  ');
  let errorNode: unknown;
  await assert.rejects(validate('   '), (error: unknown) => {
    errorNode = error;
    return isValidElement(error);
  });
  assert.ok(isValidElement(errorNode));
  await i18n.changeLanguage('en-US');
  assert.match(renderToStaticMarkup(errorNode), /Enter 1 or more characters/);
  await i18n.changeLanguage('ja-JP');
  assert.match(renderToStaticMarkup(errorNode), /1文字以上/);
  await i18n.changeLanguage('zh-CN');
  await assert.rejects(validate(undefined), isValidElement);

  const password = contractRule(passwordSchema, true);
  assert.ok(typeof password === 'object' && 'validator' in password && password.validator);
  await assert.rejects(
    Promise.resolve(password.validator(password, 'short', () => {})),
    isValidElement,
  );
  await password.validator(password, ' 1234567890 ', () => {});
});
test('nullable resource fields preserve null and defaults without accepting invalid identifiers', async () => {
  for (const schema of [resourceInputSchema.shape.parentId, resourceInputSchema.shape.pageKey]) {
    const rule = contractRule(schema);
    assert.ok(typeof rule === 'object' && 'validator' in rule && rule.validator);
    await rule.validator(rule, null, () => {});
    await rule.validator(rule, undefined, () => {});
    await assert.rejects(
      Promise.resolve(rule.validator(rule, 'invalid value', () => {})),
      isValidElement,
    );
  }
});
test('all three Excel exports round trip independently of UI locale and alias collisions are rejected', () => {
  const rows = [
    { studentNumber: '000012345678901234567890', name: '张三 / Alex / 太郎', notes: '=1+1' },
  ];
  for (const language of languages)
    assert.deepEqual(readStudentWorkbook(writeStudentWorkbook(rows, language)).students, rows);
  const workbook = utils.book_new();
  utils.book_append_sheet(
    workbook,
    utils.aoa_to_sheet([
      ['姓名', 'Name'],
      ['张三', 'Alex'],
    ]),
    'Mixed',
  );
  assert.throws(
    () => readStudentWorkbook(write(workbook, { type: 'array', bookType: 'xlsx' })),
    /WORKBOOK_DUPLICATE_HEADER/,
  );
});
test('fresh random state ignores and preserves legacy namespaces and round trips 64 bit identifiers exactly', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const legacyKey = 'halfacre:random-roll-call:v1:old-account:old-class';
  values.set(legacyKey, 'legacy-progress');
  const account = '9223372036854775807',
    classroom = '9223372036854775806';
  assert.deepEqual(
    readRandomRollCallState(storage, account, classroom),
    createRandomRollCallState(),
  );
  const state = {
    ...createRandomRollCallState(),
    history: [
      {
        id: '9223372036854775805',
        name: '张三',
        studentNumber: '001',
        drawId: crypto.randomUUID(),
        drawnAt: '2026-10-14T00:00:00.000Z',
      },
    ],
  };
  saveRandomRollCallState(storage, account, classroom, state);
  assert.deepEqual(readRandomRollCallState(storage, account, classroom), state);
  assert.match(randomRollCallStorageKey(account, classroom), /:v2:/);
  assert.equal(values.get(legacyKey), 'legacy-progress');
});

test('Worker error transport contains only structured machine fields and survives structured clone', async () => {
  const { ApplicationError, normalizeError } = await import('../src/common/errors.ts');
  const cause = new ApplicationError({
    code: 'WORKBOOK_FORMULA',
    params: { row: 2, field: 'name' },
  });
  const error = structuredClone(normalizeError(cause));
  assert.deepEqual(error, { code: 'WORKBOOK_FORMULA', params: { row: 2, field: 'name' } });
  assert.equal(Object.hasOwn(error, 'stack'), false);
  assert.equal(Object.hasOwn(error, 'message'), false);
});

test('registered resources and audit events have names in every supported language', () => {
  for (const language of languages) {
    const translated = flatten(resources[language]);
    for (const action of auditActions)
      assert.ok(translated[`audit.actions.${action}`], `${language}: audit ${action}`);
    assert.ok(translated['audit.targets.resource']);
    for (const name of Object.values(API_NAMES))
      assert.ok(translated[name.replace(':', '.')], `${language}: ${name}`);
    for (const icon of iconKeys)
      assert.ok(translated[`resources.icons.${icon}`], `${language}: icon ${icon}`);
    for (const binding of [...PAGE_BINDINGS, ...ACTION_BINDINGS])
      assert.ok(translated[binding.name.replace(':', '.')], `${language}: ${binding.name}`);
  }
});

test('registered resource icons render the configured symbol and API resources have no icon', () => {
  assert.deepEqual(Object.keys(resourceIcons).sort(), [...iconKeys].sort());
  const resource = {
    type: 'menu' as const,
    iconKey: 'settings' as const,
    pageKey: 'classes' as const,
    actionKey: null,
  };
  assert.match(
    renderToStaticMarkup(createElement(ResourceIcon, { resource })),
    /data-resource-icon="settings"/,
  );
  assert.equal(
    renderToStaticMarkup(createElement(ResourceIcon, { resource: { ...resource, type: 'api' } })),
    '',
  );
  assert.equal(
    renderToStaticMarkup(createElement(ResourceIcon, { resource: { ...resource, iconKey: null } })),
    '',
  );
});
