import type { Mutator } from 'mootant'

import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { editJsxElement } from '../../../mutators/shared/unwrap-jsx-element'

describe('editJsxElement', () => {
  it('edits the attribute only when Mootant can switch it', async () => {
    let targets: (undefined | string)[] = []
    let probe: Mutator = {
      create(context) {
        return {
          JSXAttribute(node) {
            let { start, end } = node.name
            let focus = { text: 'defaultValue', start, end }
            let field = context.sourceCode
              .getAncestors(node)
              .findLast(ancestor => ancestor.type === 'JSXElement')!
            for (let host of [field, null]) {
              let syntax = { ...context.syntax, getJsxHost: () => host }
              let replacement = editJsxElement(node, { ...context, syntax }, [
                focus,
              ])
              targets.push(
                replacement ?
                  context.sourceCode.getText(replacement.node)
                : undefined,
              )
            }
            return []
          },
        }
      },
      meta: { description: 'Checks the target before Mootant places it.' },
    }
    let code = '<form><input value={q} /></form>'
    await listMutants({
      plugins: { test: { mutators: { probe } } },
      mutators: { 'test/probe': 'on' },
      filename: 'form.tsx',
      code,
    })

    expect(targets).toStrictEqual(['value={q}', undefined])
  })
})
