import type { Mutator } from 'mootant'

import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { isUsedOnce } from '../../../mutators/shared/is-used-once'

describe('isUsedOnce', () => {
  it.each(['Panel', 'Panel.Header.Title'])(
    'counts a pair of %s tags as one reference',
    async tag => {
      let checked = false
      let probe: Mutator = {
        create(context) {
          return {
            JSXElement({ openingElement, closingElement }) {
              let { name } = openingElement
              let closing = closingElement!.name
              while (
                name.type === 'JSXMemberExpression' &&
                closing.type === 'JSXMemberExpression'
              ) {
                name = name.object
                closing = closing.object
              }
              if (name.type !== 'JSXIdentifier') {
                return []
              }
              let binding = context.sourceCode.getBinding(name)!
              let references = [name, closing]
              let component = { ...binding, references }
              expect(isUsedOnce(component, context)).toBe(true)
              expect(
                isUsedOnce(
                  {
                    ...component,
                    references: [...references, binding.identifier],
                  },
                  context,
                ),
              ).toBe(false)
              /**
               * A reference outside the current tree has no parent link. It
               * cannot be proven to be the matching closing tag.
               */
              expect(
                isUsedOnce(
                  { ...component, references: [name, { ...closing }] },
                  context,
                ),
              ).toBe(false)
              checked = true
              return []
            },
          }
        },
        meta: { description: 'Check JSX references.' },
      }
      await listMutants({
        code: `import { Panel } from 'ui'; const page = <${tag}></${tag}>`,
        plugins: { test: { mutators: { probe } } },
        mutators: { 'test/probe': 'on' },
        filename: 'example.tsx',
      })
      expect(checked).toBe(true)
    },
  )
})
