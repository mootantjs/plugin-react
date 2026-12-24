import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

describe.concurrent('effectDependencies', () => {
  it.each(['useEffect', 'useLayoutEffect'])(
    'empties the dependency array and removes the argument of %s',
    async hook => {
      let mutants = await listMutations(`${hook}(effect, [a, b])`)

      expect(mutants).toStrictEqual(
        [`${hook}(effect, [])`, `${hook}(effect)`].toSorted(),
      )
    },
  )

  it('emits one empty array when there is a single dependency', async () => {
    let mutants = await listMutations('useEffect(effect, [a])')

    expect(mutants).toStrictEqual(
      ['useEffect(effect, [])', 'useEffect(effect)'].toSorted(),
    )
  })

  it.each([
    ['useEffect', 'useState', 'setValue'],
    ['useLayoutEffect', 'useReducer', 'dispatch'],
    ['React.useEffect', 'React.useTransition', 'start'],
    ["React['useEffect']", "React['useState']", 'setName'],
  ])('keeps a stable dependency of %s from %s', async (effect, hook, name) => {
    let code = `function View(){ const [, ${name}] = ${hook}(); var ref = useRef(); ${effect}(fn, [${name}, ref]) }`
    let { mutants, skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on' },
      plugins: { react },
      skipped: true,
      code,
    })
    expect(mutants.map(change => change.code)).toStrictEqual([
      code.replace(`, [${name}, ref]`, ''),
    ])
    expect(skipped).toMatchObject([{ rule: 'react/stable-dependencies' }])
  })

  it.each([
    'const ref = useRef(); useEffect(fn, [ref, id])',
    'const ref = useRef(); useEffect(fn, [ref.current])',
    'const ref = useRef(); function Nested(){ useEffect(fn, [ref]) }',
    'let ref = useRef(); ref = other; useEffect(fn, [ref])',
    'const event = useEffectEvent(fn); useEffect(fn, [event])',
    'useEffect(fn, [setValue])',
  ])('empties a list that can change in %s', async body => {
    await expect(
      listMutations(`function View(setValue){ ${body} }`),
    ).resolves.toHaveLength(2)
  })

  it.each(['declare const ref = 0', 'declare const ref = useRef(null)'])(
    'empties a list with the ambient name in %s',
    async declaration => {
      let code = `${declaration}; function View() { useEffect(fn, [ref]) }`
      let mutants = await listMutations(code)

      expect(mutants).toStrictEqual(
        [code.replace('[ref]', '[]'), code.replace(', [ref]', '')].toSorted(),
      )
    },
  )

  it.each([
    'useEffect(() => { ref.current = a }, [a])',
    'useLayoutEffect(() => { ref.current = props.value }, [props.value])',
    'useEffect(() => { ref.current = a; other.current = b; ref.current = b }, [a, b])',
    'useEffect(() => { ref.current = a }, [a, b])',
    'useEffect(() => {}, [a])',
    'useEffect(() => { (ref.current = a as Value) }, [a!])',
    "useEffect(() => { ref.current = props?.value }, [props?.['value']])",
    'React.useEffect(() => { other.current = b }, [b])',
    "useEffect(() => { ref['current'] = a }, [a])",
    'useEffect(() => { setMounted(true) }, [a])',
    'useEffect(() => setMounted(true), [a])',
    'useLayoutEffect(() => { (setMounted!)(null as State) }, [a, setMounted])',
    "useEffect(() => { ref.current = a; setMounted('yes'); setCount(1) }, [a])",
  ])(
    'skips removing the dependencies of an effect that stores the same values in %s',
    async effect => {
      let code = `function View({ a, b, props }) {
        const ref = useRef(a)
        const other = React.useRef(null)
        const [mounted, setMounted] = useState(false)
        let [count, setCount] = React.useState(0)
        ${effect}
        if (ref.current) other.current.count = 1
        return <p title={typeof ref['current']} onClick={() => ref.current?.(other.current)}>{mounted && count}</p>
      }`
      let list = effect.slice(effect.lastIndexOf(', ['), -1)
      let { mutants, skipped } = await listMutants({
        mutators: { 'react/effect-dependencies': 'on' },
        filename: 'example.tsx',
        plugins: { react },
        skipped: true,
        code,
      })

      expect(mutants.map(change => change.code)).toStrictEqual([
        code.replace(list, ', []'),
      ])
      expect(skipped).toMatchObject([
        {
          reason:
            'the effect only stores dependencies or constants in refs or state that nothing else changes, so running it after every render stores the same values',
          replacement: effect.replace(list, ''),
          rule: 'react/idempotent-effect',
          category: 'equivalent',
          original: effect,
          heuristic: true,
        },
      ])
    },
  )

  it.each([
    'useEffect(() => { ref.current = a }, [b])',
    'useEffect(() => { ref.current = a }, [])',
    'useEffect(() => { ref.current = a.b }, [a])',
    'useEffect(() => { ref.current = a }, [a.b])',
    'useEffect(() => { ref.current = a }, [...a])',
    'useEffect(() => { ref.current = {} }, [...a])',
    'useEffect(() => { ref.current = read(a) }, [a])',
    'useEffect(() => { ref.current = read(a) }, [read(a)])',
    'useEffect(() => { ref.current = { a } }, [a])',
    'useEffect(() => { ref.current = [a] }, [a])',
    'useEffect(() => { ref.current = () => a }, [a])',
    'useEffect(() => { ref.current = a; log(a) }, [a])',
    'useEffect(() => { ref.current = a; return () => {} }, [a])',
    'useEffect(() => { if (a) ref.current = a }, [a])',
    'useEffect(() => { ref.current += a }, [a])',
    'useEffect(() => { ref.value = a }, [a])',
    'useEffect(() => { value = a }, [a])',
    'useEffect(() => { ref.current.value = a }, [a])',
    'useEffect(() => { (ref as Box).current = a }, [a])',
    'useEffect(() => { other.current = a }, [a])',
    'useEffect(() => { missing.current = a }, [a])',
    'useEffect(() => (ref.current = a), [a])',
    'useEffect(async () => { ref.current = a }, [a])',
    'useEffect(function () { ref.current = a }, [a])',
    'useEffect(a => { ref.current = a }, [a])',
    'useEffect(sync, [a])',
    'useEffect(() => { ref.current = a }, [a]); useEffect(() => { ref.current = a }, [a])',
    'useEffect(() => { ref.current = a }, [a]); function reset() { ref.current = null }',
    'useEffect(() => { ref.current = a }, [a]); ref.current++',
    'useEffect(() => { ref.current = a }, [a]); delete ref.current',
    'useEffect(() => { ref.current = a }, [a]); [ref.current] = list',
    'useEffect(() => { ref.current = a }, [a]); ({ value: ref.current } = data)',
    'useEffect(() => { ref.current = a }, [a]); for (ref.current of list) {}',
    'useEffect(() => { ref.current = a }, [a]); track(ref)',
    'useEffect(() => { ref.current = a }, [a]); list[ref]',
    'useEffect(() => { ref.current = a }, [a]); log(ref.value)',
    'useEffect(() => { ref.current = a }, [a]); <input ref={ref} />',
    'useEffect(() => { ref.current = a }, [a]); import(ref.current)',
    'useEffect(() => { ref.current = a }, [a]); require(ref.current)',
    'useEffect(() => { ref.current = a }, [a]); require.resolve(ref.current)',
    'useEffect(() => { ref.current = a }, [a]); import.meta.resolve(ref.current)',
    'useEffect(() => { ref.current = a }, [a]); @track(ref) class Box {}',
    'useEffect(() => { ref.current = a }, [a]); class Box { @track(ref) value }',
    'useEffect(() => { ref.current = a }, [a]); enum Size { Small = ref.current }',
    'useEffect(() => { ref.current = a }, [a]); a = b',
    'useEffect(() => { ref.current = a.b }, [a.b]); a = b',
    'useEffect(() => { ref.current = this.value }, [this.value])',
    'useEffect(() => { ref.current = config.theme }, [config.theme])',
    'useEffect(() => { ref.current = other.current }, [other.current])',
    'useEffect(() => { ref.current = other?.current.b }, [other?.current.b])',
    'useEffect(() => { setMounted(a) }, [a])',
    'useEffect(() => { setMounted() }, [a])',
    'useEffect(() => { setMounted(true, a) }, [a])',
    'useEffect(() => { setMounted(true); log(a) }, [a])',
    'useEffect(() => { setMounted(true); setMounted(false) }, [a])',
    'useEffect(() => { setMounted(true) }, [a]); function hide() { setMounted(false) }',
    'useEffect(() => { setMounted(true) }, [a]); <Dialog onChange={setMounted} />',
    'useEffect(() => { setMounted(true) }, [a]); enum Size { Small = setMounted(false) }',
    'useLayoutEffect(() => { setMounted(/a/u) }, [a])',
    'const [open, dispatch] = useReducer(toggle, false); useLayoutEffect(() => { dispatch(true) }, [a])',
    'function useSync() { useEffect(() => { setMounted(true) }, [a]) }',
  ])(
    'removes the dependencies of an effect that can store a new value in %s',
    async body => {
      let code = `function View({ a, b, other, sync }) { const ref = useRef(a); const [mounted, setMounted] = useState(false); ${body} }`
      let { mutants, skipped } = await listMutants({
        mutators: { 'react/effect-dependencies': 'on' },
        filename: 'example.tsx',
        plugins: { react },
        skipped: true,
        code,
      })

      expect(mutants.map(change => change.code)).toContain(
        code.replace(/, \[[^\]]*\]\)/u, ')'),
      )
      expect(skipped).toStrictEqual([])
    },
  )

  it('removes the dependencies of an effect whose ref labels a child logger', async () => {
    let code = `function View({ a }) {
  const ref = useRef(a)
  useEffect(() => { ref.current = a }, [a])
  logger.child(ref.current).info('render')
}`
    let { mutants, skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on' },
      settings: { loggers: ['logger'] },
      filename: 'example.tsx',
      plugins: { react },
      skipped: true,
      code,
    })

    expect(mutants.map(change => change.code)).toContain(
      code.replace(', [a])', ')'),
    )
    expect(skipped).toStrictEqual([])
  })

  it.each([
    'let ref = useRef(a); ref = other',
    'const ref = createRef()',
    'const ref = useMemo(() => ({ current: a }), [])',
    'const ref = other.useRef(a)',
    'const [ref] = useState({ current: a })',
    'const { ref } = props',
    'const ref = useRef(a), copy = ref',
    'const ref = props.ref',
    'let ref',
  ])(
    'removes the dependencies of an effect whose ref can change in %s',
    async declaration => {
      let code = `function View({ a, other, props }) { ${declaration}; useEffect(() => { ref.current = a }, [a]) }`
      let mutants = await listMutations(code)

      expect(mutants).toContain(code.replace(', [a])', ')'))
    },
  )

  it.each([
    'function Outer({ a }) { const ref = useRef(a); function Inner() { useEffect(() => { ref.current = a }, [a]) } }',
    'const ref = useRef(null); function View({ a }) { useEffect(() => { ref.current = a }, [a]) }',
    'function View({ a, ref }) { useEffect(() => { ref.current = a }, [a]) }',
    'declare const ref = 0; function View({ a }) { useEffect(() => { ref.current = a }, [a]) }',
    'declare const ref = useRef(null); function View({ a }) { useEffect(() => { ref.current = a }, [a]) }',
    'function View({ a, setMounted }) { useEffect(() => { setMounted(true) }, [a]) }',
    'function View({ a }) { declare const [mounted, setMounted] = useState(false); useEffect(() => { setMounted(true) }, [a]) }',
  ])(
    'removes the dependencies of an effect that writes a ref or state from elsewhere in %s',
    async code => {
      let mutants = await listMutations(code)

      expect(mutants).toContain(code.replace(', [a])', ')'))
    },
  )

  it.each([
    'export { ref }',
    'export { ref as default }',
    'export type { ref as Ref }',
    "declare module './other' { export { ref } }",
  ])(
    'removes the dependencies of an effect whose ref is named in %s',
    async exported => {
      let code = `import { a } from './a'\nconst ref = useRef(a)\nuseEffect(() => { ref.current = a }, [a])\n${exported}`
      let { mutants, skipped } = await listMutants({
        mutators: { 'react/effect-dependencies': 'on' },
        filename: 'example.tsx',
        plugins: { react },
        skipped: true,
        code,
      })

      expect(mutants.map(change => change.code)).toContain(
        code.replace(', [a])', ')'),
      )
      expect(skipped).toStrictEqual([])
    },
  )

  it('shows the removal from an effect that copies a prop into a ref as equivalent', async () => {
    let effect = `useEffect(() => {
    onChangeEndRef.current = onChangeEnd
  }, [onChangeEnd])`
    let code = `import { useEffect, useRef } from 'react'
export function Slider({ onChangeEnd, value }) {
  const onChangeEndRef = useRef(onChangeEnd)
  ${effect}
  return <input value={value} onBlur={() => onChangeEndRef.current?.(value)} />
}`
    let { mutants, skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      filename: 'slider.tsx',
      plugins: { react },
      skipped: true,
      code,
    })

    expect(mutants.map(change => change.mutator)).toStrictEqual([
      'array-element',
    ])
    expect(
      skipped!.map(({ replacement, original, focus, rule, by }) => ({
        focus: focus?.original,
        by: by?.mutator,
        replacement,
        original,
        rule,
      })),
    ).toStrictEqual([
      {
        replacement: effect.replace(', [onChangeEnd]', ''),
        rule: 'react/idempotent-effect',
        focus: '[onChangeEnd]',
        original: effect,
        by: undefined,
      },
      {
        original: '[onChangeEnd]',
        by: 'array-element',
        replacement: '[]',
        rule: 'duplicate',
        focus: undefined,
      },
    ])
  })

  it.each([
    'useEffect(() => { setView({ query }) }, [query])',
    'useEffect(() => setView([query]), [query])',
    'useEffect(() => { setView(new Map(rows)) }, [rows])',
    'useEffect(() => { setView(Object.keys(rows)) }, [rows])',
    'useEffect(function () { setView(<p>{query}</p>) }, [query])',
    'React.useEffect((() => { setView!({ query } as View) }) as Effect, [query])',
    'useEffect(() => { if (query) { setCount(1); setView({ query }) } }, [query])',
    'useEffect(() => { setView(query ? { query } : null) }, [query])',
    'useEffect(() => { setView(query ? -1 : []) }, [query])',
    'useEffect(() => { setView(query ? load(query) : []) }, [query])',
    'useEffect(() => { setView(rows ?? []) }, [rows])',
    'useEffect(() => { setItems(rows.filter(isOpen)) }, [rows])',
    'useEffect(() => { setItems(load?.(query) || rows) }, [query, rows])',
    'useEffect(() => { setUser(load(query)) }, [query])',
    'useEffect(() => { setView(box.current!.getBoundingClientRect()) }, [query])',
    'useEffect(() => { setView(box.current?.getBoundingClientRect()) }, [query])',
    'useEffect(() => { if (box.current) setView(getComputedStyle(box.current)) }, [query])',
    'useEffect(() => { const next = { query }; setView(next) }, [query])',
    'useEffect(() => { let next = []; for (let row of rows) next.push(row.id); setView(next) }, [rows])',
    'useEffect(() => { const found = rows?.items || []; const next = found; setView(next) }, [rows])',
    'useEffect(() => { setView(view => ({ ...view, query })) }, [query])',
    'useEffect(() => { setView(function (view) { if (!query) return; return { ...view, query } }) }, [query])',
    'useEffect(() => { setItems(items => items.filter(isOpen)) }, [query])',
    'useEffect(() => { setCount(count => count + 1) }, [query])',
    'useEffect(() => { setCount(count + 1) }, [query])',
    'useEffect(() => { setOpen(open => !open) }, [query])',
    'useEffect(() => { setItems([...items, query]) }, [query])',
    'useEffect(() => { refresh({}) }, [query])',
    'useEffect(() => { box.current = query; setView({ query }); return () => { box.current = null } }, [query])',
    'useEffect(() => { clear(); setView({ query }) }, [clear, query])',
    'useEffect(() => { const save = function () { setView({ query }) }; save() }, [query])',
    'useEffect(() => { const save = () => setView({ query }); addEventListener("resize", save); save() }, [query])',
    'useEffect(() => { save(); function save() { if (!query) save(); setView({ query }) } }, [query])',
    'useEffect(() => { reload() }, [rows])',
  ])(
    'skips removing the dependencies of an effect that may render forever in %s',
    async effect => {
      let code = `function Table({ load, query, rows }) {
        const box = useRef(null)
        const [view, setView] = useState()
        const [user, setUser] = useState<{ name: string }>()
        const [items, setItems] = useState([])
        const [count, setCount] = useState(0)
        const [open, setOpen] = useState(false)
        const [, refresh] = useState()
        const clear = useCallback(() => setView(null), [])
        const reload = () => setItems([...rows])
        ${effect}
      }`
      let removal = effect.replace(/, \[[^[]*\]\)$/u, ')')
      let options = {
        mutators: { 'react/effect-dependencies': 'on' },
        filename: 'example.tsx',
        plugins: { react },
        skipped: true,
        code,
      } as const
      let { mutants, skipped } = await listMutants(options)
      let strict = await listMutants({
        ...options,
        settings: { timeouts: true },
      })

      expect(mutants.map(change => change.replacement)).not.toContain(removal)
      expect(skipped).toMatchObject([
        {
          reason:
            'the effect stores a new value in the state of its component on each run, so without the list the component may render forever',
          rule: 'react/endless-render',
          replacement: removal,
          category: 'timeout',
          original: effect,
          heuristic: true,
        },
      ])
      expect(strict.mutants.map(change => change.replacement)).toContain(
        removal,
      )
      expect(strict.skipped).toStrictEqual([])
    },
  )

  it.each([
    'useEffect(() => { setView(query) }, [query])',
    'useEffect(() => { setView(rows) }, [rows])',
    'useEffect(() => { setView(rows.items) }, [rows])',
    'useEffect(() => { setView(String(query)) }, [query])',
    'useEffect(() => { setView(load(query)) }, [query])',
    'useEffect(() => { setUser(load(query)) }, [query])',
    'useEffect(() => { setChosen(rows.find(isOpen)) }, [rows])',
    'useEffect(() => { setChosen(rows.findLast(isOpen)) }, [rows])',
    'useEffect(() => { setChosen(rows.at(-1)) }, [rows])',
    'useEffect(() => { setView(query || view.query) }, [query])',
    'useEffect(() => { setView(query, []) }, [query])',
    'useEffect(() => { setCount(rows.length + 1) }, [rows])',
    'useEffect(() => { setItems(sorted) }, [sorted])',
    'useEffect(() => { setView(...rows) }, [rows])',
    'useEffect(() => { const { width } = box.current.getBoundingClientRect(); setCount(width) }, [query])',
    'useEffect(() => { setView(next); var next = { query } }, [query])',
    'useEffect(() => { setView(view => (query ? { ...view, query } : view)) }, [query])',
    'useEffect(() => { setItems(items => { if (!query) return items; return [...items, query] }) }, [query])',
    'useEffect(() => { setItems(query ? [query] : items) }, [query])',
    'useEffect(() => { if (items.length === 0) setItems([query]) }, [query])',
    'useEffect(() => { if (page > 1) setPage({ page: 1 }) }, [query])',
    'useEffect(() => { if (isEmpty) setItems([query]) }, [query])',
    'useEffect(() => { if (!hasItem(items, query)) setItems([...items, query]) }, [query])',
    'useEffect(() => { let known; known = items.includes(query); if (!known) setItems([...items, query]) }, [query])',
    'useEffect(() => { if (rows.every(row => items.includes(row))) return; setItems([...items, ...rows]) }, [rows, items])',
    'useEffect(() => { if (box.current) return; box.current = query; setView({ query }) }, [query])',
    'useEffect(() => { load(query).then(data => { setView({ data }) }) }, [query])',
    'useEffect(() => { const save = () => setView({ query }); start(save) }, [query])',
    'useEffect(() => { const save = async () => { setView({ query }) }; save() }, [query])',
    'useEffect(() => { const save = () => { if (!view) setView({ query }) }; save() }, [query])',
    'useEffect(() => { start(() => [load(query)]) }, [query])',
    "useEffect(() => { dispatch({ type: 'reset' }) }, [query])",
    'useEffect(() => { props.setView({ query }) }, [query])',
    'useLayoutEffect(() => { setView({ query }) }, [query])',
    'useEffect(async () => { setView({ query }) }, [query])',
    'useEffect(sync, [query])',
    'function useSearch() { useEffect(() => { setView({ query }) }, [query]) }',
  ])(
    'removes the dependencies of an effect that shows no endless loop in %s',
    async effect => {
      let code = `function Table({ load, query, rows, ...props }) {
        const box = useRef(null)
        const [view, setView] = useState()
        const [user, setUser] = useState<{ name: string } | null>(null)
        const [chosen, setChosen] = useState({})
        const [items, setItems] = useState([])
        const [count, setCount] = useState(0)
        const [{ page }, setPage] = useState({ page: 1 })
        const [, start] = useTransition()
        const [state, dispatch] = useReducer(reducer, { query })
        const isEmpty = items.length === 0
        const sorted = useMemo(() => rows.toSorted(), [rows])
        ${effect}
      }`
      let { mutants, skipped } = await listMutants({
        mutators: { 'react/effect-dependencies': 'on' },
        filename: 'example.tsx',
        plugins: { react },
        skipped: true,
        code,
      })

      expect(mutants.map(change => change.focus?.replacement)).toContain('')
      expect(skipped).toStrictEqual([])
    },
  )

  it.each([
    {
      rules: ['react/endless-render', 'react/dependency-removals'],
      preset: 'recommended',
    },
    { rules: ['react/dependency-removals'], preset: 'strict' },
  ])(
    'follows the timeouts setting of the $preset preset for an effect that may render forever',
    async ({ preset, rules }) => {
      let { skipped } = await listMutants({
        code: `import { useEffect, useState } from 'react'
export function Contacts({ people, query }: Props) {
  const [found, setFound] = useState<Person[]>([])
  useEffect(() => {
    setFound(people.filter(person => person.name.includes(query)))
  }, [people, query])
  return <p>{found.length} people</p>
}`,
        extends: [preset, `react/${preset}`],
        filename: 'contacts.tsx',
        plugins: { react },
        skipped: true,
      })

      expect(
        skipped!
          .filter(skip => skip.mutator === 'react/effect-dependencies')
          .map(skip => skip.rule),
      ).toStrictEqual(rules)
    },
  )

  it('removes an empty dependency array', async () => {
    let mutants = await listMutations('useEffect(effect, [])')

    expect(mutants).toStrictEqual(['useEffect(effect)'])
  })

  it.each([
    { callee: 'React.useEffect', prefix: '' },
    { callee: 'React.useLayoutEffect', prefix: '' },
    { callee: "React['useEffect']", prefix: '' },
    { callee: 'useEffect!', prefix: '' },
    { callee: '(useEffect)', prefix: '' },
    { callee: '(useEffect as EffectHook)', prefix: '' },
    { callee: '(useEffect satisfies EffectHook)', prefix: '' },
    { callee: 'React?.useEffect', prefix: '' },
    { callee: 'React.useEffect?.', prefix: '' },
    { prefix: "import { useEffect } from 'react'; ", callee: 'useEffect' },
    {
      prefix: "import { useEffect as effectHook } from 'react'; ",
      callee: 'effectHook',
    },
    {
      prefix: "import { 'useEffect' as effectHook } from 'react'; ",
      callee: 'effectHook',
    },
    {
      prefix: "import { useLayoutEffect as layoutHook } from 'react'; ",
      callee: 'layoutHook',
    },
    { prefix: "import React from 'react'; ", callee: 'React.useEffect' },
    {
      prefix: "import ReactAlias from 'react'; ",
      callee: 'ReactAlias.useEffect',
    },
    {
      prefix: "import * as ReactAlias from 'react'; ",
      callee: 'ReactAlias.useLayoutEffect',
    },
  ])('recognizes $callee from $prefix', async ({ prefix, callee }) => {
    let mutants = await listMutations(`${prefix}${callee}(effect, [])`)

    expect(mutants).toStrictEqual([`${prefix}${callee}(effect)`])
  })

  it.each([
    'useMemo(effect, [a])',
    'useCallback(effect, [a])',
    'useInsertionEffect(effect, [a])',
    'useCustomEffect(effect, [a])',
    'other.useEffect(effect, [a])',
    'React[name](effect, [a])',
    'React.useMemo(effect, [a])',
    'getReact().useEffect(effect, [a])',
    'getEffect()(effect, [a])',
    'useEffect()',
    'useEffect(effect)',
    'useEffect(effect, dependencies)',
    'useEffect(effect, undefined)',
    'useEffect(effect, [a], extra)',
    'useEffect(...effects, [a])',
    'useEffect(effect, ...dependencies)',
    'useEffect(effect, [a, , b])',
    'useEffect(effect, [, a])',
    'function render(useEffect) { useEffect(effect, [a]) }',
    'function render(React) { React.useEffect(effect, [a]) }',
    'const useEffect = custom; useEffect(effect, [a])',
    'const React = custom; React.useEffect(effect, [a])',
    "import { useEffect } from 'other'; useEffect(effect, [a])",
    "import React from 'other'; React.useEffect(effect, [a])",
    "const { useEffect } = require('react'); useEffect(effect, [a])",
    "import { useEffect as effectHook } from 'react'; function render(effectHook) { effectHook(effect, [a]) }",
    "import * as React from 'react'; function render(React) { React.useEffect(effect, [a]) }",
    'class Hooks { #useEffect() {} run(React) { React.#useEffect(effect, [a]) } }',
    'React[0](effect, [a])',
  ])('ignores %s', async source => {
    let mutants = await listMutations(source)

    expect(mutants).toStrictEqual([])
  })

  it('removes spread dependencies', async () => {
    let mutants = await listMutations('useEffect(effect, [a, ...rest])')

    expect(mutants).toStrictEqual(
      ['useEffect(effect, [])', 'useEffect(effect)'].toSorted(),
    )
  })

  it.each([
    { argument: '([a, b])', empty: '([])' },
    {
      argument: '[a, b] as const',
      empty: '[] as const',
    },
    {
      argument: '[a, b] satisfies unknown[]',
      empty: '[] satisfies unknown[]',
    },
    { argument: '[a, b]!', empty: '[]!' },
  ])(
    'mutates wrapped dependencies in $argument',
    async ({ argument, empty }) => {
      let mutants = await listMutations(`useEffect(effect, ${argument})`)

      expect(mutants).toStrictEqual(
        [`useEffect(effect, ${empty})`, 'useEffect(effect)'].toSorted(),
      )
    },
  )

  it('preserves trailing commas in the array and call', async () => {
    let mutants = await listMutations('useEffect(effect, [a, b,],)')

    expect(mutants).toStrictEqual(
      ['useEffect(effect, [],)', 'useEffect(effect,)'].toSorted(),
    )
  })

  it('preserves the callback and comments when removing dependencies', async () => {
    let mutants = await listMutations(
      'useEffect(() => update(/* keep */ a, b), [a /* first */, b])',
    )

    expect(mutants).toStrictEqual(
      [
        'useEffect(() => update(/* keep */ a, b), [])',
        'useEffect(() => update(/* keep */ a, b))',
      ].toSorted(),
    )
  })

  it('preserves the rest of an optional chain', async () => {
    let mutants = await listMutations(
      'React?.useEffect(effect, [a, b]).cleanup',
    )

    expect(mutants).toStrictEqual(
      [
        'React?.useEffect(effect, []).cleanup',
        'React?.useEffect(effect).cleanup',
      ].toSorted(),
    )
  })

  it('removes nested dependencies without changing the callback', async () => {
    let mutants = await listMutations('useEffect(effect, [read(a, b), [a, b]])')

    expect(mutants).toStrictEqual(
      ['useEffect(effect, [])', 'useEffect(effect)'].toSorted(),
    )
  })

  it('leaves emptying a longer list to the removals of array-element', async () => {
    let mutants = await listMutations('useEffect(effect, [a, b])', {
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
    })

    expect(mutants).toStrictEqual(
      [
        'useEffect(effect, [b])',
        'useEffect(effect, [a])',
        'useEffect(effect)',
      ].toSorted(),
    )
  })

  it.each([
    { code: 'useEffect(connect, [roomId, serverUrl])', element: 'roomId' },
    {
      code: 'function Room() { const [, setRoom] = useState(); const ref = useRef(); useEffect(connect, [setRoom, ref, serverUrl]) }',
      element: 'serverUrl',
    },
    {
      code: 'function Room() { const [, setRoom] = useState(); function useSync() { useEffect(connect, [setRoom, roomId]) } }',
      element: 'setRoom',
    },
    { code: 'useEffect(connect, [count > 0, room?.id])', element: 'room?.id' },
    { code: 'useEffect(connect, [...rooms, room.id])', element: 'room.id' },
    {
      code: 'useLayoutEffect(measure, [sizes[0], sizes[index]])',
      element: 'sizes[index]',
    },
  ])(
    'skips emptying the list when array-element removes $element in $code',
    async ({ element, code }) => {
      let { mutants, skipped } = await listMutants({
        mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
        plugins: { react },
        skipped: true,
        code,
      })
      let column = code.lastIndexOf(element) + 1

      expect(
        mutants.map(({ mutator, focus }) => [
          mutator,
          focus?.original,
          focus?.line,
          focus?.column,
        ]),
      ).toContainEqual(['array-element', element, 1, column])
      expect(
        skipped!.filter(skip => skip.mutator === 'react/effect-dependencies'),
      ).toMatchObject([
        {
          reason: `array-element removes ${element}, and a test that notices the missing dependency also fails when the list is empty`,
          original: code.slice(
            code.indexOf(', [') + 2,
            code.lastIndexOf(']') + 1,
          ),
          by: { mutator: 'array-element', line: 1, column },
          rule: 'react/dependency-removals',
          category: 'subsumed',
          replacement: '[]',
          heuristic: true,
        },
      ])
    },
  )

  it('names the removed dependency without its wrappers', async () => {
    let code = 'useEffect(connect, [read(roomId), (serverUrl as string)])'
    let { skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      filename: 'example.tsx',
      plugins: { react },
      skipped: true,
      code,
    })

    expect(
      skipped!.filter(skip => skip.mutator === 'react/effect-dependencies'),
    ).toMatchObject([
      {
        reason:
          'array-element removes serverUrl, and a test that notices the missing dependency also fails when the list is empty',
        by: {
          column: code.indexOf('(serverUrl') + 1,
          mutator: 'array-element',
        },
        rule: 'react/dependency-removals',
      },
    ])
  })

  it('names a dependency split over lines on one line', async () => {
    let code = [
      'useEffect(connect, [',
      '  count > 0,',
      '  (rooms as Room[])',
      '    // the selected room',
      '    ?.[index]',
      '    .theme,',
      '])',
    ].join('\n')
    let { skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      filename: 'example.ts',
      plugins: { react },
      skipped: true,
      code,
    })

    expect(
      skipped!.filter(skip => skip.mutator === 'react/effect-dependencies'),
    ).toMatchObject([
      {
        reason:
          'array-element removes rooms?.[index].theme, and a test that notices the missing dependency also fails when the list is empty',
        by: { mutator: 'array-element', column: 3, line: 3 },
        rule: 'react/dependency-removals',
      },
    ])
  })

  it.each(['recommended', 'strict'])(
    'skips emptying a list with a stable setter in %s',
    async preset => {
      let code = `import { useEffect, useState } from 'react'
export function Room({ roomId }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    connect(roomId, setCount)
  }, [roomId, setCount])
  return <p>{count}</p>
}`
      let { mutants, skipped } = await listMutants({
        extends: [preset, `react/${preset}`],
        filename: 'room.tsx',
        plugins: { react },
        skipped: true,
        code,
      })

      expect(
        mutants
          .filter(mutant => mutant.mutator === 'react/effect-dependencies')
          .map(mutant => mutant.focus?.original),
      ).toStrictEqual(['[roomId, setCount]'])
      expect(
        mutants.map(({ mutator, focus }) => [
          mutator,
          focus?.original,
          focus?.line,
          focus?.column,
        ]),
      ).toContainEqual(['array-element', 'roomId', 6, 7])
      expect(
        skipped!.filter(skip => skip.mutator === 'react/effect-dependencies'),
      ).toMatchObject([
        {
          by: { mutator: 'array-element', column: 7, line: 6 },
          rule: 'react/dependency-removals',
          original: '[roomId, setCount]',
          replacement: '[]',
        },
      ])
    },
  )

  it('names the first removal that no ignore comment covers', async () => {
    let code = [
      'useEffect(connect, [',
      '  // mootant-ignore-next-line array-element: the room never changes',
      '  roomId,',
      '  serverUrl,',
      '])',
    ].join('\n')
    let { skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      plugins: { react },
      skipped: true,
      code,
    })

    expect(
      skipped!.filter(skip => skip.mutator === 'react/effect-dependencies'),
    ).toMatchObject([
      {
        by: { mutator: 'array-element', column: 3, line: 4 },
        rule: 'react/dependency-removals',
      },
    ])
  })

  it.each([
    'useEffect(connect, [count > 0, !open])',
    'useEffect(connect, [rooms[0], room["id"]])',
    'useEffect(connect, [read(roomId), serverUrl.trim()])',
    'function Room() { const [, setRoom] = useState(); const ref = useRef(); useEffect(connect, [setRoom, ref, count > 0]) }',
    '// mootant-ignore-next-line array-element: the room never changes\nuseEffect(connect, [roomId, serverUrl])',
  ])(
    'empties the list when array-element removes no name or path that can change in %s',
    async code => {
      let mutants = await listMutations(code, {
        mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      })

      expect(mutants).toContain(code.replace(/, \[.*\]\)/u, ', [])'))
    },
  )

  it('keeps the stable-dependencies skip with array-element on', async () => {
    let { skipped } = await listMutants({
      code: 'function View() { const [, setValue] = useState(); const ref = useRef(); useEffect(fn, [setValue, ref]) }',
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      plugins: { react },
      skipped: true,
    })

    expect(
      skipped!.filter(skip => skip.mutator === 'react/effect-dependencies'),
    ).toMatchObject([{ rule: 'react/stable-dependencies', by: null }])
  })

  it('deduplicates empty arrays produced by array-element', async () => {
    let mutants = await listMutations('useEffect(effect, [a])', {
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
    })

    expect(mutants).toStrictEqual(
      ['useEffect(effect, [])', 'useEffect(effect)'].toSorted(),
    )
  })

  it.each([
    {
      expected: [';', 'useEffect(subscribe)'],
      code: 'useEffect(subscribe, [])',
    },
    {
      expected: [';', 'useEffect(sync)', 'useEffect(sync, [])'],
      code: 'useEffect(sync, [a, b])',
    },
  ])(
    'keeps the removal of the whole effect in $code by statement-removal',
    async ({ expected, code }) => {
      let mutants = await listMutations(code, {
        mutators: {
          'react/effect-dependencies': 'on',
          'statement-removal': 'on',
        },
      })

      expect(mutants).toStrictEqual(expected.toSorted())
    },
  )

  it('lists the removal of the argument with the argument as its focus', async () => {
    let { mutants } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on' },
      code: 'useEffect(effect, [a, b])',
      plugins: { react },
    })

    expect(
      mutants.map(({ replacement, original, focus }) => ({
        replacement,
        original,
        focus,
      })),
    ).toStrictEqual([
      {
        focus: { original: '[a, b]', replacement: '', column: 19, line: 1 },
        original: 'useEffect(effect, [a, b])',
        replacement: 'useEffect(effect)',
      },
      { original: '[a, b]', replacement: '[]', focus: undefined },
    ])
  })

  it('shows a single emptied dependency as a duplicate of array-element', async () => {
    let { skipped } = await listMutants({
      mutators: { 'react/effect-dependencies': 'on', 'array-element': 'on' },
      code: 'useEffect(connect, [roomId])',
      plugins: { react },
      skipped: true,
    })

    expect(
      skipped!.map(({ replacement, original, mutator, rule, by }) => ({
        by: by?.mutator,
        replacement,
        original,
        mutator,
        rule,
      })),
    ).toStrictEqual([
      {
        mutator: 'react/effect-dependencies',
        original: '[roomId]',
        by: 'array-element',
        replacement: '[]',
        rule: 'duplicate',
      },
    ])
  })

  it.each([
    {
      code: [
        '// mootant-ignore-next-line react/effect-dependencies: updates checked elsewhere',
        'useEffect(connect, [])',
      ],
      ignored: ['react/effect-dependencies'],
      mutants: [['statement-removal', 2]],
      comment: 'a next-line comment',
    },
    {
      code: [
        '// mootant-ignore-next-line react/effect-dependencies: updates checked elsewhere',
        'useEffect(() => {',
        '  connect(roomId, serverUrl)',
        '}, [roomId, serverUrl])',
      ],
      mutants: [
        ['react/effect-dependencies', 4],
        ['statement-removal', 3],
        ['react/effect-dependencies', 4],
      ],
      comment: 'a next-line comment above a multi-line effect',
      ignored: [],
    },
    {
      code: [
        '// mootant-ignore-start react/effect-dependencies: updates checked elsewhere',
        'useEffect(() => {',
        '  connect(roomId, serverUrl)',
        '}, [roomId, serverUrl])',
        '// mootant-ignore-end',
      ],
      ignored: ['react/effect-dependencies', 'react/effect-dependencies'],
      comment: 'ignore-start and ignore-end around a multi-line effect',
      mutants: [['statement-removal', 3]],
    },
  ])('places the mutants for $comment', async ({ mutants, ignored, code }) => {
    let result = await listMutants({
      mutators: {
        'react/effect-dependencies': 'on',
        'statement-removal': 'on',
      },
      code: code.join('\n'),
      plugins: { react },
    })

    expect(
      result.mutants.map(mutant => [
        mutant.mutator,
        mutant.focus?.line ?? mutant.line,
      ]),
    ).toStrictEqual(mutants)
    expect(result.ignored.map(mutant => mutant.mutator)).toStrictEqual(ignored)
  })
})
