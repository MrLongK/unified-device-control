import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'node_modules/**', '**/*.d.ts', 'coverage/**'] },
  {
    files: [
      'electron/**/*.ts',
      'src/**/*.ts',
      'src/**/*.tsx',
      'tests/**/*.ts',
      'electron.vite.config.ts',
      'vitest.config.ts',
    ],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/renderer/**/*.ts', 'src/renderer/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'electron', message: 'Renderer 不得直接 import electron。' },
            { name: 'node-hid', message: 'Renderer 不得直接 import node-hid。' },
          ],
          patterns: [{ group: ['node:*'], message: 'Renderer 不得直接使用 Node API。' }],
        },
      ],
    },
  },
)
