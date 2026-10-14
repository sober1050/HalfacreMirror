import tseslint from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';
import js from '@eslint/js';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'outputs/**',
    ],
  },
  {
    ...js.configs.recommended,
    files: ['scripts/**/*.mjs', 'tests/*.mjs', 'eslint.config.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'process',
          'console',
          'Buffer',
          'URL',
          'URLSearchParams',
          'setTimeout',
          'clearTimeout',
          'setInterval',
          'clearInterval',
          'setImmediate',
          'clearImmediate',
          'fetch',
          'AbortController',
          'AbortSignal',
          'structuredClone',
          'performance',
        ].map((name) => [name, 'readonly']),
      ),
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: [
      'apps/**/*.ts',
      'apps/**/*.tsx',
      'packages/**/*.ts',
      'tests/browser/**/*.ts',
      'playwright.config.ts',
    ],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: [
          './apps/api/tsconfig.json',
          './apps/web/tsconfig.json',
          './packages/contracts/tsconfig.json',
          './tsconfig.tests.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.ts', 'apps/web/src/**/*.tsx'],
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'JSXOpeningElement[name.name=/^(form|Form)$/]:not(:has(JSXAttribute[name.name="noValidate"][value=null]))',
          message:
            '表单必须显式设置 noValidate，使用 Ant Form 和共享契约校验，避免浏览器原生提示。',
        },
        {
          selector:
            ':matches(JSXOpeningElement[name.name=/^(input|textarea|select|Input|Select)$/], JSXOpeningElement[name.object.name="Input"]) > JSXAttribute[name.name=/^(required|minLength|pattern)$/]',
          message: '输入规则请通过 Form.Item rules 和 contractRule 声明，不能依赖原生约束校验。',
        },
      ],
    },
  },
  {
    files: ['apps/**/test/**/*.ts', 'packages/**/test/**/*.ts'],
    rules: {
      // node:test owns the lifetime and failure reporting of registered tests.
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node', name: ['test', 'describe', 'it'] },
          ],
        },
      ],
    },
  },
];
