import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/derived-state': 'on' } as const
const MEMO = "import { useMemo } from 'react'; "
const LISTING = {
  filename: 'example.tsx',
  plugins: { react },
  mutators: MUTATORS,
  skipped: true,
}
const FULL_NAME = `\`\${first} \${last}\``
const PROFILE = `import { useState } from 'react'

export function Profile({ first, last }: { first: string; last: string }) {
  const [editing, setEditing] = useState(false)
  const fullName = ${FULL_NAME}
  return (
    <section>
      <h1>{fullName}</h1>
      <input aria-label="Name" readOnly={!editing} />
      <button onClick={() => setEditing(true)}>Edit</button>
    </section>
  )
}`

describe.concurrent('derivedState', () => {
  it.each([
    [`const fullName = ${FULL_NAME}`, FULL_NAME],
    ['const upper = first.toUpperCase()', 'first.toUpperCase()'],
    ['const label = (first + last) as string', '(first + last) as string'],
    ['const label = (first + last)', '(first + last)'],
    ["const status: Status = busy ? 'busy' : 'idle'", "busy ? 'busy' : 'idle'"],
    [
      'const size = items.reduce((sum, item) => sum + item, 0) * (1 - discount)',
      'items.reduce((sum, item) => sum + item, 0) * (1 - discount)',
    ],
    ['const name = data[key](first)', 'data[key](first)'],
    ['const body = data[0](first)', 'data[0](first)'],
    ["const id = data['key'](first)", "data['key'](first)"],
    ['const name = (getName())(first)', '(getName())(first)'],
    [
      'const title = list.map(() => useLabel()).join(first)',
      'list.map(() => useLabel()).join(first)',
    ],
  ])('preserves the initializer of %s', async (statement, value) => {
    let code = `${MEMO}function Profile({first, last, busy, discount}) { ${statement} }`
    let { mutants } = await listMutants({ ...LISTING, code })

    expect(mutants).toMatchObject([
      { replacement: `useMemo(() => ${value}, [])` },
    ])
  })

  it.each([
    'function Profile(props) { BODY }',
    'const Profile = props => { BODY }',
    'const Profile = function (props) { BODY }',
    'memo(function Row(props) { BODY })',
    'const Row = memo(props => { BODY })',
    'const Row = (memo(((props => { BODY }) as View)) as View)',
    'const Row = React.memo(React.forwardRef((props, ref) => { BODY }))',
    "import { memo as wrap, forwardRef as pass } from 'react'; const Row = wrap(pass((props, ref) => { BODY }))",
    'forwardRef(function Input(props, ref) { BODY })',
    'function useGreeting(props) { BODY }',
    'const use2Names = props => { BODY }',
  ])('recognizes %s', async template => {
    let code =
      MEMO + template.replace('BODY', 'const title = props.name.trim()')

    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([
      code.replace('props.name.trim()', 'useMemo(() => props.name.trim(), [])'),
    ])
  })

  it.each([
    ["import { useMemo } from 'react'", 'useMemo(() => price * count, [])'],
    [
      "import { useMemo as useCached } from 'react'",
      'useCached(() => price * count, [])',
    ],
    ["import React from 'react'", 'React.useMemo(() => price * count, [])'],
    ["import * as R from 'react'", 'R.useMemo(() => price * count, [])'],
    ["import { useState } from 'react'", 'useState(() => price * count)[0]'],
    [
      "import { useState as useValue } from 'react'",
      'useValue(() => price * count)[0]',
    ],
    [
      "import React, { useState } from 'react'",
      'React.useMemo(() => price * count, [])',
    ],
    [
      "import React, { useState, useMemo } from 'react'",
      'useMemo(() => price * count, [])',
    ],
    [
      "import R, { type useMemo } from 'react'",
      'R.useMemo(() => price * count, [])',
    ],
  ])('uses the best available hook in %s', async (imports, expected) => {
    let code = `${
      imports
    }; function Total({ price, count }) { const total = price * count }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace('price * count', expected)])
  })

  it.each([
    ['const [count, setCount] = useState(0)', 'count * 2'],
    ['const [count, dispatch] = useReducer(reducer, 0)', 'count + 1'],
    ['const [open] = useState(false)', "open ? 'Close' : 'Open'"],
    ['const [count] = (getPair() as Pair)', 'count * 2'],
  ])('recognizes state in %s', async (state, value) => {
    let code = `${MEMO}function Counter() { ${state}; const label = ${value} }`

    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([
      code.replace(value, `useMemo(() => ${value}, [])`),
    ])
  })

  it('returns object literals from the memo callback', async () => {
    let code = `${MEMO}function Profile({first}) { const style = { color: first } }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([
      code.replace('{ color: first }', 'useMemo(() => ({ color: first }), [])'),
    ])
  })

  it.each([
    ['props.onClick', 'useState(() => props.onClick)[0]'],
    ['{ color: props.color }', 'useState(() => ({ color: props.color }))[0]'],
  ])('uses a lazy initializer for %s', async (value, replacement) => {
    let code = `import { useState } from 'react'
      function Button(props) { const initial = ${value} }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace(value, replacement)])
  })

  it('changes each value once and ignores returns in nested functions', async () => {
    let code = `${MEMO}function Profile({first, last}) {
      function label() { return first }
      items.forEach(() => { return last })
      const upper = first.toUpperCase()
      const name = first + last, size = last.length
    }`
    let { mutants } = await listMutants({ ...LISTING, code })

    expect(mutants.map(change => change.original)).toStrictEqual([
      'first.toUpperCase()',
      'first + last',
      'last.length',
    ])
  })

  it.each([
    'let x = first + last',
    'var x = first + last',
    'const { length } = first',
    'const [x] = first.split("")',
    'if (first) { const x = first + last }',
    'if (!first) return null; const x = first + last',
    'if (!first) { if (last) return last }; const x = first + last',
    'const x = "Total"',
    'const x = (first as string)',
    'const x = () => first + last',
    'const x = function () { return first + last }',
    'const x = <p>{first}</p>',
    'const x = <>{first}</>',
    'const x = useMemo(() => first + last, [first, last])',
    'const x = useState(first)[0]',
    'const x = useContext(Ctx) + first',
    'const x = first + React.useContext(Ctx)',
    'const x = first + (React.use as Reader)(Ctx)',
    "const x = first + React['useMemo'](get, [])",
    'const x = first + use(Ctx)',
    'const x = first + use2()',
    'const { name, id } = first; const x = name + id',
    'const theme = useContext(Ctx); const x = theme + "!"',
    'const x = list.find(item => item.id === first)',
    'const x = list.map(function(item) { return item + first })',
    'const x = { first: "first" }',
    'const x = list.first',
    'const x = getName(name as typeof first)',
    'const x = firstName + lastName',
    'const [x, setX] = useState(1); const value = setX.name',
    'const [x] = list; const value = x + 1',
    'const useMemo = custom; const x = first + last',
    'function Child() { const x = first + last }',
  ])('leaves the declaration alone in %s', async body => {
    let code = `${MEMO}function Profile({first, last}) { ${body} }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    'function helper(id) { const value = id + 1 }',
    'function use(id) { const value = id + 1 }',
    'const user = id => { const value = id + 1 }',
    'async function Page({ id }) { const data = await load(id) }',
    'function* Gen({ id }) { const value = yield id }',
    'const [Page] = memo(id => { const data = load(id) })',
    'export default id => { const value = id + 1 }',
    'function Page({ id, useMemo }) { const value = id + 1 }',
    'function Page() { const value = id + 1 }',
    'function Page() { for (const [id] of rows) { const value = id + 1 } }',
  ])('does not insert a hook in %s', async source => {
    await expect(
      listMutations(MEMO + source, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it('does not wrap a hook imported under a different name', async () => {
    let code = `import { useMemo as cache } from 'react'
      function View({x}) { const y = cache(() => x, [x]) }`

    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    'const Rows = items.map(item => { BODY })',
    'const Rows = items.map(function Row(item) { BODY })',
    'const Row = memo(View, (item, next) => { BODY })',
    'const Row = memo(View, function Equal(item, next) { BODY })',
    'const Row = wrap(item => { BODY })',
    'const Row = new Widget(function Row(item) { BODY })',
    'function build(memo) { const Row = memo(item => { BODY }) }',
    "import { memo as wrap } from 'other'; const Row = wrap(item => { BODY })",
  ])('does not treat the callback as a component in %s', async template => {
    let code = `import { memo, useMemo } from 'react'
      ${template.replace('BODY', 'const title = item.name; return title')}`
    let { mutants } = await listMutants({
      extends: ['strict', 'react/strict'],
      filename: 'rows.tsx',
      plugins: { react },
      code,
    })
    expect(mutants.map(change => change.mutator)).not.toContain(
      'react/derived-state',
    )
  })

  it.each([
    '',
    "import type React from 'react'; ",
    "import type { useMemo } from 'react'; ",
    "import { type useState } from 'react'; ",
    "import { useEffect } from 'react'; ",
    "import { useMemo } from 'other'; ",
    "const React = require('react'); ",
  ])('requires a usable import in "%s"', async imports => {
    let code = `${imports}function Row({id}) { const title = String(id) }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'places the change in %s',
    async filename => {
      let { mutants } = await listMutants({
        ...LISTING,
        code: `${MEMO}function useGreeting(name) {
          const hello = \`Hi \${name}\`
          return hello
        }`,
        filename,
      })
      expect(mutants).toMatchObject([
        { replacement: `useMemo(() => \`Hi \${name}\`, [])` },
      ])
    },
  )

  it('honors an ignore comment above the declaration', async () => {
    let code = `${MEMO}function Profile({first, last}) {
      // mootant-ignore-next-line react/derived-state: props never change
      const name = first + last
    }`
    let { mutants, ignored } = await listMutants({ ...LISTING, code })
    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ mutator: 'react/derived-state' }])
  })

  it('enables the change only in the strict plugin preset', async () => {
    let options = { filename: 'profile.tsx', plugins: { react }, code: PROFILE }
    let strict = await listMutants({ ...options, extends: ['react/strict'] })
    let recommended = await listMutants({
      ...options,
      extends: ['react/recommended'],
    })

    expect(strict.mutants).toMatchObject([
      {
        replacement: `useState(() => ${FULL_NAME})[0]`,
        mutator: 'react/derived-state',
      },
    ])
    expect(recommended.mutants).toStrictEqual([])
  })

  it.each(['recommended', 'strict'])(
    'keeps the core changes in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        extends: [preset],
        code: PROFILE,
      })
      expect(
        mutants.filter(change => change.original === FULL_NAME),
      ).toMatchObject([
        { mutator: 'string-literal', replacement: "''" },
        {
          replacement: `useState(() => ${FULL_NAME})[0]`,
          mutator: 'react/derived-state',
        },
      ])
      expect(
        skipped!.some(
          change =>
            change.rule === 'duplicate' ||
            change.by?.mutator === 'react/derived-state',
        ),
      ).toBe(false)
    },
  )

  it('counts a derived value for the solitary rule in a custom hook', async () => {
    let code = `${MEMO}function useItem(items: string[], index: number) {
      const item = items[index]
      return item
    }`
    let options = { ...LISTING, code }
    let { skipped } = await listMutants({
      ...options,
      extends: ['recommended'],
    })
    let { mutants } = await listMutants({ ...options, extends: ['strict'] })

    expect(skipped).toMatchObject([
      {
        by: { mutator: 'react/derived-state' },
        replacement: 'undefined',
        mutator: 'return-value',
        original: 'item',
        rule: 'solitary',
      },
    ])
    expect(mutants).toMatchObject([
      { mutator: 'react/derived-state' },
      { replacement: 'undefined', mutator: 'return-value', original: 'item' },
    ])
  })
})
