// ESLint flat config. Development only: the app itself has no runtime dependencies.
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: [
      'mobile/android/**',
      'mobile/node_modules/**',
      'node_modules/**',
      'data/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none' }],
      // The code uses `x == null` on purpose to match both null and undefined.
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-var': 'error',
      'no-implicit-globals': 'error',
      'no-shadow': 'warn',
    },
  },
  // Web client: ES modules running in the browser.
  {
    files: ['public/**/*.js'],
    languageOptions: { sourceType: 'module', globals: globals.browser },
  },
  // Classic (non-module) browser scripts.
  {
    files: ['public/js/theme-init.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser },
  },
  {
    files: ['public/sw.js'],
    languageOptions: { sourceType: 'script', globals: globals.serviceworker },
  },
  // Server, tests and tooling: Node.js ES modules.
  {
    files: [
      'src/**/*.js',
      'server.js',
      'eslint.config.js',
      'playwright.config.mjs',
      'tests/**/*.{js,mjs}',
      'scripts/**/*.{js,mjs}',
    ],
    languageOptions: { sourceType: 'module', globals: globals.node },
  },
];
