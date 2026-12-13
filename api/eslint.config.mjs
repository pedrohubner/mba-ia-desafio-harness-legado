// Lint da API (gate G2) e redes de segurança por texto de import para G4, G5, G6 e G7.
// As mensagens com [Gx] são lidas por scripts/gates.mjs para atribuir a violação à regra certa.
// Nada de `ignores` além do padrão: todo arquivo de api/ é verificado.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

const G5 = '[G5] process.env só pode ser lido em src/config/. Receba o valor pela configuração.'
const G4 = '[G4] src/http/ não fala com o banco: nada de @prisma/client nem de src/repositories/. Use um serviço.'
const G6 = '[G6] src/services/ não conhece HTTP: nada de express, multer nem src/http/ (nem import type).'
const G7 = '[G7] O pacote openai só pode ser importado em src/integrations/.'

const processEnvSyntax = [
  "MemberExpression[object.name='process'][property.name='env']",
  "MemberExpression[object.name='process'][property.value='env']",
  "MemberExpression[object.property.name='process'][property.name='env']",
  "MemberExpression[object.property.name='process'][property.value='env']",
  "VariableDeclarator[init.name='process'] > ObjectPattern > Property[key.name='env']",
  "VariableDeclarator[init.property.name='process'] > ObjectPattern > Property[key.name='env']",
  "AssignmentExpression[right.name='process'] > ObjectPattern > Property[key.name='env']",
  "CallExpression[callee.name='require'][arguments.0.value=/^(node:)?process$/]",
  "ImportExpression[source.value=/^(node:)?process$/]",
  "TSImportType[argument.literal.value=/^(node:)?process$/]",
].map((selector) => ({ selector, message: G5 }))

const restricted = {
  G5: { paths: [{ name: 'process', message: G5 }, { name: 'node:process', message: G5 }], patterns: [] },
  G4: {
    paths: [{ name: '@prisma/client', message: G4 }],
    patterns: [
      { group: ['@prisma/*', '.prisma/*'], message: G4 },
      { regex: '(^|/)repositories(/|$)', message: G4 },
    ],
  },
  G6: {
    paths: [
      { name: 'express', message: G6 },
      { name: 'multer', message: G6 },
    ],
    patterns: [
      { group: ['express/*', 'multer/*', 'express-serve-static-core'], message: G6 },
      { regex: '^\\.{1,2}/(.*/)?http(/|$)', message: G6 },
    ],
  },
  G7: { paths: [{ name: 'openai', message: G7 }], patterns: [{ group: ['openai/*'], message: G7 }] },
}

function restrictImports(...rules) {
  return [
    'error',
    {
      paths: rules.flatMap((r) => restricted[r].paths),
      patterns: rules.flatMap((r) => restricted[r].patterns),
    },
  ]
}

export default tseslint.config(
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{ts,mts,cts,js,mjs,cjs}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // Regras de camada em src/. A última que casa com o arquivo vale para a regra inteira,
  // por isso cada bloco repete as restrições que também valem para ele.
  {
    files: ['src/**'],
    ignores: ['src/config/**'],
    rules: {
      'no-restricted-syntax': ['error', ...processEnvSyntax],
      'no-restricted-imports': restrictImports('G5', 'G7'),
    },
  },
  { files: ['src/http/**'], rules: { 'no-restricted-imports': restrictImports('G5', 'G7', 'G4') } },
  { files: ['src/services/**'], rules: { 'no-restricted-imports': restrictImports('G5', 'G7', 'G6') } },
  { files: ['src/integrations/**'], rules: { 'no-restricted-imports': restrictImports('G5') } },
  { files: ['src/config/**'], rules: { 'no-restricted-imports': restrictImports('G7') } },
)
