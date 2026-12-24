import { defineConfig } from 'cspell'

export default defineConfig({
  words: [
    'azat',
    'changelogen',
    'changelogithub',
    'moopress',
    'mootant',
    'mootantjs',
    'quasis',
    'vlxfrdbu',
  ],
  ignorePaths: ['.github', 'changelog.md', 'pnpm-lock.yaml', 'tsconfig.json'],
  dictionaries: ['css', 'html', 'node', 'npm', 'typescript'],
  useGitignore: true,
  language: 'en',
})
