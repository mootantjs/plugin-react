import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { writeFile, access, rm } from 'node:fs/promises'
import { listMutants } from 'mootant/testing'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import ts from 'typescript'

import { installPackage } from './helpers/install-package'
import { react } from '../index'

describe('react', () => {
  it.each(['react', 'hooks'])(
    'turns on its mutators with the recommended preset under %s',
    async namespace => {
      let { mutants } = await listMutants({
        extends: [`${namespace}/recommended`],
        code: 'useEffect(subscribe, [])',
        plugins: { [namespace]: react },
      })

      expect(
        mutants.map(mutant => [mutant.mutator, mutant.replacement]),
      ).toStrictEqual([
        [`${namespace}/effect-dependencies`, 'useEffect(subscribe)'],
      ])
    },
  )

  it.each(Object.entries(react.mutators))(
    'links %s to its documentation page',
    async (name, mutator) => {
      let page = fileURLToPath(new URL(`../docs/${name}.md`, import.meta.url))

      expect(mutator.meta.url).toBe(
        `https://react.mootant.org/mutators/${name}`,
      )
      await expect(access(page)).resolves.toBeUndefined()
    },
  )

  it.each(Object.keys(react.mutators))(
    'rejects an unknown option of %s',
    async name => {
      let id = `react/${name}`

      await expect(
        listMutants({
          mutators: { [id]: ['on', { typo: true }] },
          plugins: { react },
          code: '',
        }),
      ).rejects.toThrow(
        `the options of "${id}" are invalid: "typo" is not an option`,
      )
    },
  )

  describe('package', () => {
    let project = ''

    beforeAll(async () => {
      project = await installPackage()
    }, 60_000)

    afterAll(async () => {
      await rm(project, { recursive: true, force: true })
    })

    it('types the plugin in a configuration', async () => {
      let file = path.join(project, 'mootant.config.ts')
      await writeFile(
        file,
        [
          "import { react } from '@mootant/plugin-react'",
          "import { defineConfig } from 'mootant'",
          '',
          'export default defineConfig({',
          "  extends: ['recommended', 'react/recommended'],",
          '  plugins: { react },',
          '})',
          '',
        ].join('\n'),
      )
      let program = ts.createProgram([file], {
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        module: ts.ModuleKind.NodeNext,
        target: ts.ScriptTarget.ESNext,
        skipLibCheck: false,
        strict: true,
        noEmit: true,
        types: [],
      })

      let messages = ts
        .getPreEmitDiagnostics(program)
        .map(diagnostic =>
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        )

      expect(messages).toStrictEqual([])
    })
  })
})
