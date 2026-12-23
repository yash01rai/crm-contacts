import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  // Prisma owns the generated client. Lint only the code maintained in this repository.
  globalIgnores(['**/dist/', 'apps/api/src/generated/', '.vercel/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    // Input validation matches control characters on purpose so they never reach storage.
    rules: { 'no-control-regex': 'off' },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    // Playwright runs page.evaluate callbacks inside the browser.
    files: ['test/**/*.mjs'],
    languageOptions: { globals: globals.browser },
  },
])
