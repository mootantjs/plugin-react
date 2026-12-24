import type { Linter } from 'eslint'

import eslintConfig from '@azat-io/eslint-config'

export default (await eslintConfig({
  perfectionist: true,
  typescript: true,
  vitest: true,
  node: true,
})) satisfies Linter.Config[]
