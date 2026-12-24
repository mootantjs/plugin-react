import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/use-id': 'on' } as const
const LISTING = {
  filename: 'field.tsx',
  plugins: { react },
  mutators: MUTATORS,
  skipped: true,
}
const PARAGRAPH = `<p>
      <label htmlFor={id}>{label}</label>
      <input id={id} />
    </p>`
const FIELD = `import { useId } from 'react'

export function Field({ label }: { label: string }) {
  const id = useId()
  return (
    ${PARAGRAPH}
  )
}`
const HOOK =
  'function useFieldIds() { return { input: useId(), hint: useId() } }'

describe.concurrent('useId', () => {
  it.each([
    ['', 'useId'],
    ['', 'React.useId'],
    ['', "React['useId']"],
    ['', 'React?.useId'],
    ['', 'React.useId?.'],
    ['', '(useId)'],
    ['', 'useId!'],
    ['', '(useId as IdHook)'],
    ["import { useId } from 'react'; ", 'useId'],
    ["import { useId as useUniqueId } from 'react'; ", 'useUniqueId'],
    ["import React from 'react'; ", 'React.useId'],
    ["import * as R from 'react'; ", 'R.useId'],
    ["import * as R from 'react'; ", "R['useId']"],
  ])('replaces the entire call in %s%s()', async (prefix, callee) => {
    let mutants = await listMutations(`${prefix}const id = ${callee}()`, {
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([`${prefix}const id = 'id'`])
  })

  it.each([
    "useId('x' as never)",
    'useId(...args)',
    'getHook()()',
    'React[name]()',
    'class Hooks { #useId() {} run(React) { return React.#useId() } }',
    'React?.useId().length',
    'delete React?.useId()',
    "import { useId } from 'other'; useId()",
    "import { type useId } from 'react'; useId()",
    "import type React from 'react'; React.useId()",
    "import React from 'other'; React.useId()",
    "import { useId } from 'react'; function Field(useId) { return useId() }",
    "const { useId } = require('react'); useId()",
    'const useId = custom; useId()',
    'function Field(React) { return React.useId() }',
  ])('ignores %s', async code => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    'function Field() { const input = useId(); const hint = useId() }',
    HOOK,
  ])('changes each id separately in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })
    let [start, middle, end] = code.split('useId()', 3)

    expect(mutants).toStrictEqual([
      `${start}'id'${middle}useId()${end}`,
      `${start}useId()${middle}'id'${end}`,
    ])
  })

  it.each(['field.jsx', 'field.tsx'])(
    'places a change in %s',
    async filename => {
      let { mutants } = await listMutants({
        ...LISTING,
        code: 'function Field() { const id = useId(); return <input id={id} /> }',
        filename,
      })
      expect(mutants).toMatchObject([
        { original: 'useId()', replacement: "'id'" },
      ])
    },
  )

  it('honors a comment above the call', async () => {
    let { mutants, ignored } = await listMutants({
      ...LISTING,
      code: `// mootant-ignore-next-line react/use-id: the component renders once
const id = useId()`,
    })
    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ mutator: 'react/use-id' }])
  })

  it('enables the change only in the strict plugin preset', async () => {
    let options = { filename: 'field.tsx', plugins: { react }, code: FIELD }
    let strict = await listMutants({ ...options, extends: ['react/strict'] })
    let recommended = await listMutants({
      ...options,
      extends: ['react/recommended'],
    })

    expect(strict.mutants).toMatchObject([{ mutator: 'react/use-id' }])
    expect(recommended.mutants).toStrictEqual([])
  })

  it.each(['recommended', 'strict'])(
    'accounts for the return of Field in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        extends: [preset],
        code: FIELD,
      })
      expect(
        mutants.find(change => change.mutator === 'react/use-id'),
      ).toMatchObject({
        original: 'useId()',
        replacement: "'id'",
      })
      let subsumed = preset === 'recommended'
      let returns = subsumed ? skipped! : mutants
      expect(
        returns.find(change => change.mutator === 'return-value'),
      ).toMatchObject({
        ...(subsumed && { by: { mutator: 'jsx-element' }, rule: 'solitary' }),
        replacement: 'undefined',
        original: PARAGRAPH,
      })
      expect(skipped).not.toContainEqual(
        expect.objectContaining({ mutator: 'react/use-id', rule: 'duplicate' }),
      )
    },
  )

  it('accounts for both properties and their object in recommended', async () => {
    let options = { extends: ['recommended'], skipped: true, code: HOOK }
    let core = await listMutants(options)
    let { mutants, skipped } = await listMutants({ ...LISTING, ...options })

    expect(core.skipped).toMatchObject([
      {
        by: { mutator: 'object-property' },
        mutator: 'return-value',
        rule: 'solitary',
      },
    ])
    expect(mutants.map(change => change.mutator)).toStrictEqual([
      'react/use-id',
      'react/use-id',
    ])
    expect(skipped?.map(change => change.mutator).toSorted()).toStrictEqual([
      'object-property',
      'object-property',
      'return-value',
    ])
    for (let change of skipped!) {
      expect(change).toMatchObject({
        by: { mutator: 'react/use-id' },
        rule: 'solitary',
      })
    }
  })

  it('keeps both property removals and the returned object in strict', async () => {
    let { mutants } = await listMutants({
      ...LISTING,
      extends: ['strict'],
      code: HOOK,
    })
    expect(mutants.map(change => change.mutator).toSorted()).toStrictEqual([
      'object-property',
      'object-property',
      'react/use-id',
      'react/use-id',
      'return-value',
    ])
  })
})
