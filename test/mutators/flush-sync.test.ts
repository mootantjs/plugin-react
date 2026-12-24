import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/flush-sync': 'on' } as const
const LISTING = {
  filename: 'tags.tsx',
  plugins: { react },
  mutators: MUTATORS,
  skipped: true,
}
const TAG = `\`tag \${tags.length}\``
const UPDATE = `setTags([...tags, ${TAG}])`
const CALLBACK = `() => {
      ${UPDATE}
    }`
const TAGS = `import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export function Tags() {
  const [tags, setTags] = useState<string[]>(['a'])
  const listRef = useRef<HTMLUListElement>(null)
  function add() {
    flushSync(${CALLBACK})
    const last = listRef.current?.lastElementChild as HTMLElement | null
    last?.focus()
  }
  return (
    <>
      <ul ref={listRef}>
        {tags.map(tag => (
          <li key={tag} tabIndex={-1}>
            {tag}
          </li>
        ))}
      </ul>
      <button onClick={add}>Add</button>
    </>
  )
}`

describe.concurrent('flushSync', () => {
  it.each([
    '() => { setTags([...tags, tag]) }',
    '() => setOpen(true)',
    'function () { setOpen(true) }',
    'async () => { setOpen(true) }',
    '((() => setOpen(true)))',
    '(() => setOpen(true)) as () => void',
    '(() => setOpen(true))!',
  ])('calls %s as written', async callback => {
    let mutants = await listMutations(`flushSync(${callback})`, {
      mutators: MUTATORS,
    })
    expect(mutants).toStrictEqual([`(${callback})()`])
  })

  it.each([
    ['', 'flushSync'],
    ['', 'ReactDOM.flushSync'],
    ['', "ReactDOM['flushSync']"],
    ['', 'ReactDOM?.flushSync'],
    ['', 'ReactDOM.flushSync?.'],
    ['', '(flushSync)'],
    ['', '(flushSync as Flush)'],
    ['', 'flushSync!'],
    ["import { flushSync } from 'react-dom'; ", 'flushSync'],
    ["import { flushSync as flush } from 'react-dom'; ", 'flush'],
    ["import ReactDOM from 'react-dom'; ", 'ReactDOM.flushSync'],
    ["import * as DOM from 'react-dom'; ", 'DOM.flushSync'],
    ["import * as DOM from 'react-dom'; ", "DOM['flushSync']"],
  ])('replaces the entire call in %s%s', async (prefix, callee) => {
    let mutants = await listMutations(
      `${prefix}let result = ${callee}(() => tags.length)`,
      { mutators: MUTATORS },
    )
    expect(mutants).toStrictEqual([
      `${prefix}let result = (() => tags.length)()`,
    ])
  })

  it.each([
    'flushSync()',
    'flushSync(update)',
    'flushSync(obj.update)',
    'flushSync(() => update(), extra)',
    'flushSync(...args)',
    'ReactDOM?.flushSync(() => update()).x',
    'ReactDOM.flushSync?.(() => update())()',
    "import { flushSync } from 'react'; flushSync(() => update())",
    "import { flushSync } from 'other'; flushSync(() => update())",
    "import type { flushSync } from 'react-dom'; flushSync(() => update())",
    "import type * as ReactDOM from 'react-dom'; ReactDOM.flushSync(() => update())",
    "import ReactDOM from 'other'; ReactDOM.flushSync(() => update())",
    'function add(flushSync) { flushSync(() => update()) }',
    'function add(ReactDOM) { ReactDOM.flushSync(() => update()) }',
    "const { flushSync } = require('react-dom'); flushSync(() => update())",
  ])('ignores %s', async code => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it('also changes a call inside an effect', async () => {
    let mutants = await listMutations(
      'useEffect(() => { flushSync(() => update()) }, [])',
      { mutators: MUTATORS },
    )
    expect(mutants).toStrictEqual([
      'useEffect(() => { (() => update())() }, [])',
    ])
  })

  it.each(['tags.jsx', 'tags.tsx'])(
    'reports the full call in named and inline handlers in %s',
    async filename => {
      let { mutants } = await listMutants({
        ...LISTING,
        code: `function add() { flushSync(() => update()) }
          const button = <button onClick={() => flushSync(() => setOpen(o => !o))} />`,
        filename,
      })
      expect(mutants).toMatchObject([
        {
          original: 'flushSync(() => update())',
          replacement: '(() => update())()',
        },
        {
          original: 'flushSync(() => setOpen(o => !o))',
          replacement: '(() => setOpen(o => !o))()',
        },
      ])
      for (let mutant of mutants) {
        expect(mutant.focus).toBeUndefined()
      }
    },
  )

  it('honors an ignore comment above a multiline call', async () => {
    let { mutants, ignored } = await listMutants({
      ...LISTING,
      code: `// mootant-ignore-next-line react/flush-sync: DOM after the update checked elsewhere
flushSync(${CALLBACK})`,
    })
    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ mutator: 'react/flush-sync', line: 2 }])
  })

  it.each(['recommended', 'strict'])(
    'keeps mutations of the update in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        extends: [preset],
        code: TAGS,
      })

      let changes = mutants.map(({ replacement, original, mutator, focus }) => [
        mutator,
        focus?.original ?? original,
        replacement,
      ])
      expect(changes).toContainEqual([
        'react/flush-sync',
        `flushSync(${CALLBACK})`,
        `(${CALLBACK})()`,
      ])
      expect(changes).toContainEqual(['array-element', '...tags', ''])
      expect(changes).toContainEqual(['array-element', TAG, ''])
      expect(changes).toContainEqual(['string-literal', TAG, "''"])
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/flush-sync',
          rule: 'duplicate',
        }),
      )
    },
  )

  it('accounts for removal of the whole flush in recommended', async () => {
    let { skipped } = await listMutants({
      ...LISTING,
      extends: ['recommended'],
      code: TAGS,
    })
    let removal = skipped?.find(
      change => change.original === `flushSync(${CALLBACK})`,
    )
    expect(removal).toMatchObject({
      by: { mutator: 'react/flush-sync' },
      mutator: 'statement-removal',
      rule: 'solitary',
      replacement: ';',
    })
  })

  it('keeps both statement removals in strict', async () => {
    let { mutants } = await listMutants({
      ...LISTING,
      extends: ['strict'],
      code: TAGS,
    })
    let removals = mutants.filter(
      change => change.mutator === 'statement-removal',
    )
    expect(removals.map(change => change.original)).toEqual(
      expect.arrayContaining([`flushSync(${CALLBACK})`, UPDATE]),
    )
  })
})
