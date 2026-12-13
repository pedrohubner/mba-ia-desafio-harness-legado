// Lint do front (gate G2) e redes de segurança para G5 (import.meta.env) e G8 (front importando a API).
// As mensagens com [Gx] são lidas por scripts/gates.mjs para atribuir a violação à regra certa.
// Nada de `ignores` além do padrão: todo arquivo de web/ é verificado.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

const G5 = '[G5] import.meta.env só pode ser lido em src/config/. Use o valor exportado de lá.'
const G8 = '[G8] O front não importa arquivos da API (api/), nem só os tipos. Declare o tipo em web/src.'

const importMetaEnvSyntax = [
  "MemberExpression[object.type='MetaProperty'][property.name='env']",
  "MemberExpression[object.type='MetaProperty'][property.value='env']",
  "VariableDeclarator[init.type='MetaProperty']",
  "AssignmentExpression[right.type='MetaProperty']",
].map((selector) => ({ selector, message: G5 }))

export default tseslint.config(
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '(^|/)api/(src|prisma|test)(/|$)', message: G8 }] },
      ],
    },
  },
  {
    files: ['src/**'],
    ignores: ['src/config/**'],
    rules: { 'no-restricted-syntax': ['error', ...importMetaEnvSyntax] },
  },
)
