import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/state-snapshot': 'on' } as const
const STATE = 'const [query, setQuery] = useState("")'
const SEARCH = `function Search({ onSearch }: { onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('')
  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setQuery(e.target.value)
    onSearch(e.target.value)
  }
  return <input aria-label="Search" value={query} onChange={handleChange} />
}`

describe.concurrent('stateSnapshot', () => {
  it.each([
    { before: 'onSearch(e.target.value)', after: 'onSearch(query)' },
    {
      before: 'send((e.target.value) as string)',
      after: 'send((query) as string)',
    },
    {
      before: 'if (ok) { send(e.target.value) }',
      after: 'if (ok) { send(query) }',
    },
    {
      before: 'return <Label text={e.target.value} />',
      after: 'return <Label text={query} />',
    },
    {
      before: 'startTransition(async () => { await save(e.target.value) })',
      after: 'startTransition(async () => { await save(query) })',
    },
  ])('changes the later read in $before', async ({ before, after }) => {
    let prefix = `${STATE}; function change(e) { setQuery(e.target.value); `
    let mutants = await listMutations(`${prefix}${before} }`, {
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([`${prefix}${after} }`])
  })

  it.each([
    'const [isOn, setIsOn] = useState(false); function change(next) { setIsOn(next); onChange(next) }',
    'let [isOn, setIsOn] = (useState(false) as Pair); const next = !isOn; ((setIsOn as Setter)(next as boolean) as void); onChange(next)',
    'const [isOn, setIsOn] = useState(false); function change(next) { setIsOn(next); onChange(next); return <next.Badge /> }',
    'const [isOn, setIsOn] = useState(false); function toggle(next) { switch (kind) { case 1: setIsOn(next); onChange(next) } }',
    'const [isOn, setIsOn] = useState(false); const [, next] = values; setIsOn(next); onChange(next)',
    'const [isOn, setIsOn] = useState(false); const next = true; setIsOn(next); export { next }; onChange(next)',
  ])('reads the state from the same statement list in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('onChange(next)', 'onChange(isOn)'),
    ])
  })

  it('does not assume that an import stays unchanged', async () => {
    let code = `import { defaults } from './data'; ${STATE}; setQuery(defaults.name); send(defaults.name)`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it('matches a full optional path including its optional link', async () => {
    let code = `${STATE}; function run(e) { setQuery(e?.value); send(e?.value) }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('send(e?.value)', 'send(query)'),
    ])
  })

  it('changes each read in a later statement separately', async () => {
    let code =
      'const [count, setCount] = useState(0); function run(next) { setCount(next); if (next > 3) { alert(next) } }'
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        code.replace('next >', 'count >'),
        code.replace('alert(next)', 'alert(count)'),
      ].toSorted(),
    )
  })

  it('produces both state names at a shared read', async () => {
    let code =
      'const [a, setA] = useState(0), [b, setB] = useState(0); function run(v) { setA(v); setB(v); send(v) }'
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        code.replace('setB(v)', 'setB(a)'),
        code.replace('send(v)', 'send(a)'),
        code.replace('send(v)', 'send(b)'),
      ].toSorted(),
    )
  })

  it('proposes only one mutant per state and read before deduplication', async () => {
    let code =
      'const [a, setA] = useState(0); function run(v) { setA(v); setA(v); send(v) }'
    let { mutants, skipped } = await listMutants({
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code,
    })

    expect(mutants.map(mutant => mutant.code).toSorted()).toStrictEqual(
      [
        code.replace('; setA(v); send', '; setA(a); send'),
        code.replace('send(v)', 'send(a)'),
      ].toSorted(),
    )
    expect(skipped).toStrictEqual([])
  })

  it('keeps repeated paths in separate blocks independent', async () => {
    let code = `${STATE}; function run(e) {
      if (first) { setQuery(e.value); one(e.value) }
      if (second) { setQuery((e as Input).value); two(e.value) }
      outside(e.value)
    }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        code.replace('one(e.value)', 'one(query)'),
        code.replace('two(e.value)', 'two(query)'),
      ].toSorted(),
    )
  })

  it('follows interleaved paths across nested and repeated setters once', async () => {
    let code = `${STATE}; function run(e) {
      setQuery(e.value)
      if (ok) { setQuery(e.value); send(e.value) }
      setQuery(e.name)
      setQuery(e.value)
      { let query; save(e.value) }
      show(e.name, e.value)
    }`
    let { mutants, skipped } = await listMutants({
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code,
    })

    expect(mutants.map(change => [change.line, change.original])).toStrictEqual(
      [
        [3, 'e.value'],
        [3, 'e.value'],
        [5, 'e.value'],
        [7, 'e.name'],
        [7, 'e.value'],
      ],
    )
    expect(skipped).toStrictEqual([])
  })

  it.each([
    { prefix: "import { useState as state } from 'react'; ", hook: 'state' },
    { prefix: "import { useState } from 'react'; ", hook: 'useState' },
    { prefix: "import React from 'react'; ", hook: 'React.useState' },
    { prefix: "import * as R from 'react'; ", hook: 'R.useState' },
    { hook: 'React.useState', prefix: '' },
    { hook: "React['useState']", prefix: '' },
    { hook: 'useState', prefix: '' },
  ])('recognizes $prefix$hook', async ({ prefix, hook }) => {
    let code = `${prefix}const [query, setQuery] = ${hook}(''); function run(v) { setQuery(v); send(v as string) }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('send(v as string)', 'send(query as string)'),
    ])
  })

  it.each([
    'send(v); setQuery(v)',
    'setQuery(query); send(query)',
    'setQuery(getValue()); send(getValue())',
    'setQuery(e[i]); send(e[i])',
    "setQuery(e['value']); send(e.value)",
    "setQuery(e.value); send(e['value'])",
    'setQuery(1); send(1)',
    'setQuery(`x`); send(`x`)',
    'setQuery(window.name); send(window.name)',
    'function next() {} setQuery(next.name); send(next.name)',
    'setQuery(e.target.value); send(e.currentTarget.value)',
    'setQuery(e.target.value); send(e.target.value.trim())',
    'setQuery(e.value); items.forEach(e => send(e.value))',
    'setQuery(v); send(v.length)',
    'setQuery(v); send((v as string).length)',
    'setQuery(v); send({ v })',
    'setQuery(v); send(v); v = other',
    'setQuery(v); type Value = typeof v',
    'setQuery(v); items.forEach(v => send(v))',
    'setQuery(v); items.forEach(query => send(v + query))',
    'setQuery(v); { let query; send(v) }',
    'setQuery(v); { function query() {} send(v) }',
    'setQuery(v); { class query {} send(v) }',
    'setQuery(v); try {} catch (query) { send(v) }',
    'setQuery(v); for (let query of list) { send(v) }',
    'setQuery(v); for (let { query } of list) { send(v) }',
    'setQuery(v); items.forEach(() => { send(v); var query })',
    'v && setQuery(v); send(v)',
    'if (ok) setQuery(v); send(v)',
    'if (ok) { setQuery(v) } send(v)',
    'switch (ok) { case 1: setQuery(v); break; case 2: send(v) }',
    'setQuery(v, extra); send(v)',
    'this.setState(v); send(v)',
    'return setQuery(v); send(v)',
  ])('leaves the handler unchanged for %s', async body => {
    let mutants = await listMutations(
      `${STATE}; function run(v, e) { ${body} }`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([])
  })

  it.each([
    'const [x, setX] = useReducer(reduce, 0)',
    'const [x, setX] = useCustom()',
    'const [x, setX] = getHook()(0)',
    'const [x, setX] = getReact().useState(0)',
    'const [x, setX] = React[hook](0)',
    'const [x, setX] = other.useState(0)',
    'const [x, setX] = React.useReducer(0)',
    'const [x, setX] = other',
    'const [x, setX] = useState(0); x = 1',
    'let [x, setX] = useState(0); x = 1',
    'let [x, setX] = useState(0); setX = another',
    'var [x, setX] = useState(0)',
    'const [setX, x] = useState(0)',
    'const [, setX] = useState(0)',
    'const [{ x }, setX] = useState(0)',
    'const setX = useState(0)',
    'const { setX } = props',
    "import { useState } from 'other'; const [x, setX] = useState(0)",
    "import React from 'other'; const [x, setX] = React.useState(0)",
    'const useState = other; const [x, setX] = useState(0)',
  ])('ignores an unrelated or reassigned setter in %s', async declaration => {
    let mutants = await listMutations(
      `${declaration}; function run(v) { setX(v); send(v) }`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([])
  })

  it('does not recognize a private useState method', async () => {
    let code =
      'class Hooks { #useState() {} run(React, v) { const [x, setX] = React.#useState(0); setX(v); send(v) } }'
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([
    {
      body: 'if (next !== value) onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next !== value',
      constant: 'false',
    },
    {
      body: 'if (value === next) return',
      mutator: 'comparison-operator',
      comparison: 'value === next',
      constant: 'true',
    },
    {
      body: 'if (next != value) onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next != value',
      constant: 'false',
    },
    {
      mutator: 'comparison-operator',
      body: 'send(next == value)',
      comparison: 'next == value',
      constant: 'true',
    },
    {
      body: 'const changed = next !== value; send(changed)',
      mutator: 'comparison-operator',
      comparison: 'next !== value',
      constant: 'false',
    },
    {
      body: 'return next !== value ? "changed" : "same"',
      mutator: 'comparison-operator',
      comparison: 'next !== value',
      constant: 'false',
    },
    {
      body: 'if (!(next === value)) onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next === value',
      constant: 'true',
    },
    {
      body: 'next !== value && onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next !== value',
      constant: 'false',
    },
    {
      body: 'next === value || onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next === value',
      constant: 'true',
    },
    {
      body: '!(next === value) && onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next === value',
      constant: 'true',
    },
    {
      body: '(next as string) !== value && onHover?.(next)',
      comparison: '(next as string) !== value',
      mutator: 'comparison-operator',
      constant: 'false',
    },
    {
      body: 'if (next > value) onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next > value',
      constant: 'false',
    },
    {
      body: 'return value < next ? "up" : "down"',
      mutator: 'comparison-operator',
      comparison: 'value < next',
      constant: 'false',
    },
    {
      body: 'const ahead = next <= value; send(ahead)',
      mutator: 'comparison-operator',
      comparison: 'next <= value',
      constant: 'true',
    },
    {
      body: 'next > value && onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next > value',
      constant: 'false',
    },
    {
      body: 'next >= value || onChange(next)',
      mutator: 'comparison-operator',
      comparison: 'next >= value',
      constant: 'true',
    },
    {
      body: 'list.toSorted(() => next > value)',
      mutator: 'comparison-operator',
      comparison: 'next > value',
      constant: 'false',
    },
    {
      body: 'while (next !== value) step()',
      mutator: 'comparison-operator',
      comparison: 'next !== value',
      constant: 'false',
    },
    {
      body: 'for (; next < value; ) step()',
      mutator: 'comparison-operator',
      comparison: 'next < value',
      constant: 'false',
    },
    {
      body: 'do step(); while (!(next === value))',
      mutator: 'comparison-operator',
      comparison: 'next === value',
      constant: 'true',
    },
    {
      body: 'while (ok) { if (next === value) break; step() }',
      mutator: 'comparison-operator',
      comparison: 'next === value',
      constant: 'true',
    },
    {
      body: 'for (const item of items) { if (next === value) break; step(item) }',
      mutator: 'comparison-operator',
      comparison: 'next === value',
      constant: 'true',
    },
    {
      body: 'if (Object.is(next, value)) return',
      comparison: 'Object.is(next, value)',
      mutator: 'condition',
      constant: 'true',
    },
    {
      body: 'if (!Object.is(value, next)) onChange(next)',
      comparison: '!Object.is(value, next)',
      mutator: 'condition',
      constant: 'false',
    },
    {
      body: 'send(Object["is"](next, value) ? 1 : 2)',
      comparison: 'Object["is"](next, value)',
      mutator: 'condition',
      constant: 'true',
    },
    {
      body: 'while (!Object.is(next, value)) step()',
      comparison: '!Object.is(next, value)',
      mutator: 'condition',
      constant: 'false',
    },
    {
      body: 'return !Object.is(value, next)',
      comparison: '!Object.is(value, next)',
      mutator: 'condition',
      place: 'negation',
      constant: 'false',
    },
    {
      body: 'send(!!Object.is(next, value))',
      comparison: '!!Object.is(next, value)',
      mutator: 'condition',
      place: 'negation',
      constant: 'true',
    },
  ])(
    'leaves $comparison to $mutator when it compares the state with itself',
    async ({ comparison, constant, mutator, place, body }) => {
      let code = `const [value, setValue] = useState('a'); function handle(next) { setValue(next); ${body} }`
      let { mutants, skipped } = await listMutants({
        mutators: { ...MUTATORS, [mutator]: 'on' },
        plugins: { react },
        skipped: true,
        code,
      })
      let column = code.indexOf(comparison) + 1

      expect(mutants).toContainEqual(
        expect.objectContaining({
          replacement: constant,
          original: comparison,
          mutator,
          column,
        }),
      )
      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toMatchObject([
        {
          reason: `it compares value with itself, which makes the ${place ?? (mutator === 'condition' ? 'test' : 'comparison')} ${constant}, as ${mutator} does`,
          by: { line: 1, mutator, column },
          rule: 'react/self-comparison',
          category: 'subsumed',
          replacement: 'value',
          heuristic: true,
        },
      ])
      expect(
        mutants.filter(change => change.mutator === 'react/state-snapshot'),
      ).toHaveLength(body.split('next').length - 2)
    },
  )

  it.each([
    'next === value && onChange(next)',
    'next !== value || onChange(next)',
    'next !== value && (changed = true)',
    'next !== value && Boolean(onChange(next))',
    'function ready(v: string): boolean { return !!v } next !== value && ready(next)',
    'next !== value && onChange(next) && log(next)',
    'if (next !== value && ok) onChange(next)',
    'if (ok || next === value) return',
    'return next !== value && ok',
    'const update = () => next !== value && onChange(next)',
    'next >= value && onChange(next)',
    'next < value || onChange(next)',
    'while (next === value) step()',
    'while (next >= value) step()',
    'do step(); while (Object.is(next, value))',
    'for (;;) { if (next === value) break; step() }',
    'for (;;) { if (Object.is(next, value)) break; step() }',
    'while (true) { if (next === value) return; step() }',
    'list.sort(() => next > value)',
    'list.sort(() => next !== value)',
    'list.sort(() => { if (Object.is(next, value)) return 0; return 1 })',
    'if (next !== other) onChange(next)',
    'const same = Object.is(next, value)',
    'Object.is(next, value) || onChange(next)',
    '!Object.is(next, value) && onChange(next)',
    'if (Object.is(next, value, extra)) return',
    'if (Object?.is(next, value)) return',
    'if (Reflect.is(next, value)) return',
    'if (Object.equals(next, value)) return',
    'if (Object[method](next, value)) return',
    'const Object = shim; if (Object.is(next, value)) return',
  ])(
    'keeps a read that no core mutant surely makes constant in %s',
    async body => {
      let code = `const [value, setValue] = useState('a'); function handle(next) { setValue(next); ${body} }`
      let mutants = await listMutations(code, {
        extends: ['recommended'],
        mutators: MUTATORS,
      })
      let read = body.indexOf('next')

      expect(mutants).toContain(
        code.replace(
          body,
          `${body.slice(0, read)}value${body.slice(read + 'next'.length)}`,
        ),
      )
    },
  )

  it('keeps a comparison of numbers, which comparison-operator does not make constant', async () => {
    let code =
      'const [count, setCount] = useState(0); function handle(next: number) { setCount(next); if (next !== count) onChange(next) }'
    let mutants = await listMutations(code, {
      extends: ['recommended'],
      mutators: MUTATORS,
    })

    expect(mutants).toContain(code.replace('next !==', 'count !=='))
    expect(mutants).not.toContain(code.replace('next !== count', 'false'))
  })

  it.each(['recommended', 'strict'])(
    'skips an ordered comparison of numbers, which comparison-operator makes constant, in %s',
    async preset => {
      let code =
        'const [index, setIndex] = useState<number>(0); function go(next: number) { setIndex(next); if (next >= index) onMove(1) }'
      let { mutants, skipped } = await listMutants({
        filename: 'pager.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code,
      })
      let column = code.indexOf('next >=') + 1

      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'comparison-operator',
          original: 'next >= index',
          replacement: 'true',
          column,
        }),
      )
      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toMatchObject([
        {
          reason:
            'it compares index with itself, which makes the comparison true, as comparison-operator does',
          by: { mutator: 'comparison-operator', column },
          rule: 'react/self-comparison',
        },
      ])
    },
  )

  it.each([
    {
      handler:
        'function handle(next: number | undefined) { setValue(next); if (next <= value) step() }',
      comparison: 'next <= value',
    },
    {
      handler:
        'function handle(next?: number) { setValue(next); return value >= next }',
      comparison: 'value >= next',
    },
    {
      handler:
        'function handle(next: Rank | undefined) { setValue(next); send(!(next >= value)) }',
      comparison: 'next >= value',
    },
  ])(
    'keeps $comparison when the new value can be undefined',
    async ({ comparison, handler }) => {
      let code = `import type { Rank } from './rank'; const [value, setValue] = useState(initial); ${handler}`
      let { mutants, skipped } = await listMutants({
        mutators: { ...MUTATORS, 'comparison-operator': 'on' },
        plugins: { react },
        skipped: true,
        code,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({
          column: code.indexOf(comparison) + 1,
          mutator: 'comparison-operator',
          original: comparison,
          replacement: 'true',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          code: code.replace(comparison, comparison.replace('next', 'value')),
          mutator: 'react/state-snapshot',
        }),
      )
      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toStrictEqual([])
    },
  )

  it.each([
    {
      handler:
        'function handle(next: number) { setValue(next); if (next <= value) step() }',
      state: 'useState<number | undefined>()',
      comparison: 'next <= value',
      filename: 'example.ts',
    },
    {
      handler:
        'function handle(next: number) { setValue(next); return value >= next }',
      state: 'useState<number | undefined>(0)',
      comparison: 'value >= next',
      filename: 'example.ts',
    },
    {
      handler:
        'function handle(next) { setValue(next); if (next >= value) step() }',
      comparison: 'next >= value',
      filename: 'example.jsx',
      state: 'useState()',
    },
    {
      handler:
        'function handle(next: number) { setValue(next); send(!(next <= value)) }',
      state: 'useState(undefined)',
      comparison: 'next <= value',
      filename: 'example.ts',
    },
  ])(
    'keeps $comparison when $state lets the state be undefined in $filename',
    async ({ comparison, filename, handler, state }) => {
      let code = `const [value, setValue] = ${state}; ${handler}`
      let { mutants, skipped } = await listMutants({
        mutators: { ...MUTATORS, 'comparison-operator': 'on' },
        plugins: { react },
        skipped: true,
        filename,
        code,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({
          column: code.indexOf(comparison) + 1,
          mutator: 'comparison-operator',
          original: comparison,
          replacement: 'true',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          code: code.replace(comparison, comparison.replace('next', 'value')),
          mutator: 'react/state-snapshot',
        }),
      )
      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toStrictEqual([])
    },
  )

  it.each([
    'useState(() => initial)',
    'useState((() => initial))',
    'useState((): number | undefined => 0)',
    'useState((): Count | undefined => 0)',
    'useState((): Count => initial)',
    'useState(function () { if (ready) return 0 })',
    'useState(() => { if (ready) return; return 0 })',
  ])(
    'keeps the comparison when the lazy initializer in %s can return undefined',
    async state => {
      let code = `function Field(initial?: number) { const [value, setValue] = ${state}; function handle(next: number) { setValue(next); if (next <= value) step() } }`
      let { mutants, skipped } = await listMutants({
        mutators: { ...MUTATORS, 'comparison-operator': 'on' },
        plugins: { react },
        skipped: true,
        code,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({
          column: code.indexOf('next <=') + 1,
          mutator: 'comparison-operator',
          original: 'next <= value',
          replacement: 'true',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          code: code.replace('next <=', 'value <='),
          mutator: 'react/state-snapshot',
        }),
      )
      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toStrictEqual([])
    },
  )

  it.each([
    'useState((): number => { if (initial === undefined) return 0; return initial })',
    'useState((): Count => 0)',
    'useState(() => { const reset = () => { return }; return 0 })',
    'useState(() => { if (ready) return 1; return 2 })',
    'useState(() => initial ?? 0)',
  ])(
    'skips the comparison when the lazy initializer in %s returns a value',
    async state => {
      let code = `function Field(initial?: number) { const [value, setValue] = ${state}; function handle(next: number) { setValue(next); if (next <= value) step() } }`
      let { skipped } = await listMutants({
        mutators: { ...MUTATORS, 'comparison-operator': 'on' },
        plugins: { react },
        skipped: true,
        code,
      })

      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toMatchObject([
        {
          by: {
            column: code.indexOf('next <=') + 1,
            mutator: 'comparison-operator',
          },
          rule: 'react/self-comparison',
        },
      ])
    },
  )

  it('skips an order of a state that can be null but not undefined', async () => {
    let code =
      'const [value, setValue] = useState<string | null>(null); function handle(next: string | null) { setValue(next); if (next >= value) step() }'
    let { skipped } = await listMutants({
      mutators: { ...MUTATORS, 'comparison-operator': 'on' },
      plugins: { react },
      skipped: true,
      code,
    })

    expect(skipped).toMatchObject([
      {
        by: {
          column: code.indexOf('next >=') + 1,
          mutator: 'comparison-operator',
        },
        rule: 'react/self-comparison',
      },
    ])
  })

  it('skips a strict order of a new value that can be undefined', async () => {
    let code =
      'const [value, setValue] = useState<number | undefined>(); function handle(next?: number) { setValue(next); if (next < value) step() }'
    let { skipped } = await listMutants({
      mutators: { ...MUTATORS, 'comparison-operator': 'on' },
      plugins: { react },
      skipped: true,
      code,
    })

    expect(skipped).toMatchObject([
      {
        by: {
          column: code.indexOf('next <') + 1,
          mutator: 'comparison-operator',
        },
        rule: 'react/self-comparison',
      },
    ])
  })

  it('skips a self-comparison outside any function', async () => {
    let code =
      "const [value, setValue] = useState('a'); const next = 'b'; setValue(next); if (next !== value) send(next)"
    let { mutants, skipped } = await listMutants({
      mutators: { ...MUTATORS, 'comparison-operator': 'on' },
      plugins: { react },
      skipped: true,
      code,
    })

    expect(
      mutants
        .filter(change => change.mutator === 'react/state-snapshot')
        .map(change => change.code),
    ).toStrictEqual([code.replace('send(next)', 'send(value)')])
    expect(skipped).toMatchObject([
      {
        by: {
          column: code.indexOf('next !==') + 1,
          mutator: 'comparison-operator',
        },
        rule: 'react/self-comparison',
      },
    ])
  })

  it('skips a compared read of a property path', async () => {
    let code = `${STATE}; function handle(event) { setQuery(event.target?.value); if (event.target?.value !== query) send(event.target?.value) }`
    let { mutants, skipped } = await listMutants({
      mutators: { ...MUTATORS, 'comparison-operator': 'on' },
      plugins: { react },
      skipped: true,
      code,
    })

    expect(
      mutants
        .filter(change => change.mutator === 'react/state-snapshot')
        .map(change => change.code),
    ).toStrictEqual([code.replace('send(event.target?.value)', 'send(query)')])
    expect(skipped).toMatchObject([
      {
        by: {
          column: code.indexOf('event.target?.value !==') + 1,
          mutator: 'comparison-operator',
        },
        rule: 'react/self-comparison',
        replacement: 'query',
      },
    ])
  })

  it.each([
    { mutators: MUTATORS, comment: '' },
    {
      comment: '// mootant-ignore-next-line comparison-operator: checked\n',
      mutators: { ...MUTATORS, 'comparison-operator': 'on' } as const,
    },
    {
      comment: '// mootant-ignore-next-line condition: checked\n',
      mutators: { ...MUTATORS, condition: 'on' } as const,
    },
  ])(
    'keeps the read while the core mutant is off or ignored $comment',
    async ({ mutators, comment }) => {
      let code = `const [value, setValue] = useState('a')\nfunction handle(next) {\n  setValue(next)\n  ${comment}if (next !== value) send(Object.is(next, value) ? 1 : 2)\n}`
      let mutants = await listMutations(code, { mutators })

      expect(mutants).toContain(code.replace('next !==', 'value !=='))
      expect(mutants).toContain(code.replace('is(next', 'is(value'))
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps only the later read of a changed value in %s',
    async preset => {
      let code = `import { useState } from 'react'
export function Rating({ onChange }) {
  const [value, setValue] = useState('a')
  function handle(next) {
    setValue(next)
    if (next !== value) onChange(next)
  }
  return <i onClick={() => handle('b')} />
}`
      let { mutants, skipped } = await listMutants({
        filename: 'rating.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code,
      })

      expect(
        mutants
          .filter(change => change.line === 6)
          .map(({ replacement, original, mutator }) => [
            mutator,
            original,
            replacement,
          ]),
      ).toStrictEqual([
        ['comparison-operator', 'next !== value', 'true'],
        ['comparison-operator', 'next !== value', 'false'],
        ['react/state-snapshot', 'next', 'value'],
      ])
      expect(
        skipped!.filter(skip => skip.mutator === 'react/state-snapshot'),
      ).toMatchObject([
        {
          by: { mutator: 'comparison-operator', column: 9, line: 6 },
          rule: 'react/self-comparison',
          column: 9,
          line: 6,
        },
      ])
    },
  )

  it.each(['example.jsx', 'example.tsx'])(
    'places a read in an inline JSX handler in %s',
    async filename => {
      let code = `${STATE}; <input onChange={e => { setQuery(e.target.value); onSearch(e.target.value) }} />`
      let { mutants } = await listMutants({
        plugins: { react },
        mutators: MUTATORS,
        filename,
        code,
      })

      expect(mutants).toMatchObject([
        {
          code: code.replace('onSearch(e.target.value)', 'onSearch(query)'),
          original: 'e.target.value',
          replacement: 'query',
        },
      ])
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps independent core changes in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        filename: 'search.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code: SEARCH,
      })
      let changes = mutants.map(({ replacement, original, mutator }) => [
        mutator,
        original,
        replacement,
      ])
      expect(changes).toContainEqual([
        'react/state-snapshot',
        'e.target.value',
        'query',
      ])
      expect(changes).toContainEqual(['string-literal', "''", "'mootant'"])
      expect(changes).toContainEqual([
        'statement-removal',
        'setQuery(e.target.value)',
        ';',
      ])
      let subsumed = preset === 'recommended'
      let returns = subsumed ? skipped! : mutants
      expect(
        returns.find(change => change.mutator === 'return-value'),
      ).toMatchObject({
        ...(subsumed && {
          by: { mutator: 'string-literal' },
          rule: 'solitary',
        }),
        original:
          '<input aria-label="Search" value={query} onChange={handleChange} />',
        replacement: 'undefined',
      })
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/state-snapshot',
          rule: 'duplicate',
        }),
      )
    },
  )

  it('subsumes the enclosing statement-removal in recommended', async () => {
    let { skipped } = await listMutants({
      extends: ['recommended'],
      filename: 'search.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code: SEARCH,
    })

    expect(
      skipped!.find(skip => skip.original === 'onSearch(e.target.value)'),
    ).toMatchObject({
      by: { mutator: 'react/state-snapshot' },
      mutator: 'statement-removal',
      replacement: ';',
      rule: 'solitary',
    })
  })

  it('keeps the enclosing statement-removal in strict', async () => {
    let { mutants } = await listMutants({
      filename: 'search.tsx',
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      code: SEARCH,
    })

    expect(mutants).toContainEqual(
      expect.objectContaining({
        original: 'onSearch(e.target.value)',
        mutator: 'statement-removal',
        replacement: ';',
      }),
    )
  })
})
