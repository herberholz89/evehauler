import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/', '**/.angular/', '**/.wrangler/', '**/data/', '**/test-results/', '**/playwright-report/'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { languageOptions: { globals: { ...globals.node } } },
  { files: ['**/test/**', '**/*.spec.ts'], rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
  {
    // The trading library stays pure: no network, files, clock or screen.
    files: ['packages/trading/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^[^.]', message: 'The trading library has no dependencies.' }] },
      ],
      'no-restricted-globals': ['error', 'fetch', 'process', 'window', 'document', 'performance', 'localStorage'],
      'no-restricted-properties': ['error', { object: 'Date', property: 'now', message: 'Pass times in.' }],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Pass times in.' },
      ],
    },
  },
);
