import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'coverage/**', 'datasets/synthetic/generated/**'] },
  { ...js.configs.recommended, files: ['**/*.{js,cjs,mjs}', 'bin/www'] },
  {
    files: ['**/*.{js,cjs}', 'bin/www'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node }
  },
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } }
];
