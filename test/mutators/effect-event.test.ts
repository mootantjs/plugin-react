import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/effect-event': 'on' } as const

const MESSAGE = `\`Connected to \${roomId} in \${theme} theme\``

const CHAT_ROOM = `import { useEffect, useEffectEvent } from 'react'

function ChatRoom({ roomId, theme, connect, notify }) {
  let onConnected = useEffectEvent(() => {
    notify(${MESSAGE})
  })
  useEffect(() => {
    let connection = connect(roomId)
    connection.on('connected', () => onConnected())
    connection.connect()
    return () => connection.disconnect()
  }, [roomId, connect])
  return <h1>{roomId}</h1>
}`

describe.concurrent('effectEvent', () => {
  it.each([
    '() => { notify(theme) }',
    '() => notify(theme)',
    'function () { notify(theme) }',
    'callback',
    '(callback as Handler)',
    '((() => notify(theme)) as Handler)',
    'props.onTick!',
  ])('preserves the callback %s as written', async callback => {
    let mutants = await listMutations(
      `const onTick = useEffectEvent(${callback})`,
      {
        mutators: MUTATORS,
      },
    )

    expect(mutants).toStrictEqual([`const onTick = ${callback}`])
  })

  it.each([
    { callee: 'React.useEffectEvent', prefix: '' },
    { callee: "React['useEffectEvent']", prefix: '' },
    { callee: '(useEffectEvent)', prefix: '' },
    { callee: '(useEffectEvent as EventHook)', prefix: '' },
    { callee: 'useEffectEvent!', prefix: '' },
    { callee: 'React?.useEffectEvent', prefix: '' },
    { callee: 'React.useEffectEvent?.', prefix: '' },
    {
      prefix: "import { useEffectEvent } from 'react'; ",
      callee: 'useEffectEvent',
    },
    {
      prefix: "import { useEffectEvent as useEvent } from 'react'; ",
      callee: 'useEvent',
    },
    { prefix: "import React from 'react'; ", callee: 'React.useEffectEvent' },
    { prefix: "import * as R from 'react'; ", callee: 'R.useEffectEvent' },
    { prefix: "import * as R from 'react'; ", callee: "R['useEffectEvent']" },
  ])('recognizes $prefix$callee', async ({ prefix, callee }) => {
    let mutants = await listMutations(`${prefix}${callee}(callback)`, {
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([`${prefix}callback`])
  })

  it.each([
    'useEffectEvent()',
    'useEffectEvent(cb, deps)',
    'useEffectEvent(...args)',
    'other.useEffectEvent(cb)',
    'useCallback(cb, [])',
    'React?.useEffectEvent(cb).name',
    "import { useEffectEvent } from 'other'; useEffectEvent(cb)",
    "import type { useEffectEvent } from 'react'; useEffectEvent(cb)",
    "const { useEffectEvent } = require('react'); useEffectEvent(cb)",
    'const useEffectEvent = custom; useEffectEvent(cb)',
    "import { useEffectEvent } from 'react'; function App(useEffectEvent) { useEffectEvent(cb) }",
    "import * as R from 'react'; function App(R) { R.useEffectEvent(cb) }",
  ])('ignores %s', async code => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    {
      declaration: 'const [count, setCount] = useState(0)',
      callback: '() => setCount(c => c + 1)',
    },
    {
      declaration: 'let [, dispatch] = useReducer(reduce, 0)',
      callback: "() => dispatch({ type: 'tick' })",
    },
    {
      callback: '() => { ref.current += 1 }',
      declaration: 'let ref = useRef(0)',
    },
    {
      prefix: "import { useRef as useBox } from 'react'",
      declaration: 'let ref = useBox(0)!',
      callback: '() => ref.current',
    },
    {
      declaration: 'let [, setCount] = React.useState(0)',
      prefix: "import React from 'react'",
      callback: '() => setCount(0)',
    },
    {
      declaration: "let [, setCount] = React['useState'](0)",
      prefix: "import * as React from 'react'",
      callback: '() => setCount(0)',
    },
    {
      prefix: "import { log } from './log'",
      callback: '(id: string) => log(id)',
      declaration: '',
    },
    {
      callback: '() => { let value = count; log(value) }',
      prefix: 'const count = 2',
      declaration: '',
    },
    {
      prefix: 'function tick() {}',
      callback: 'tick',
      declaration: '',
    },
    {
      callback: '() => notify(<div><Message /><svg:path /></div>)',
      prefix: "import Message from './message'",
      declaration: 'const div = getValue()',
    },
    {
      callback: 'Message => notify(<Message />)',
      declaration: '',
    },
    {
      callback: '() => report()',
      declaration: '',
    },
    {
      callback: '() => { @track(<Badge />) class Box {} }',
      declaration: '',
    },
  ])(
    'skips stable reads in $declaration with $callback',
    async ({ prefix = '', declaration, callback }) => {
      let { mutants, skipped } = await listMutants({
        code: `${prefix}
        function useTimer() {
          ${declaration}
          const onTick = useEffectEvent(${callback})
          useEffect(() => { onTick(); onTick!() }, [])
        }
        function report() {}`,
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([
        {
          reason: 'onTick reads only values that stay the same between renders',
          mutator: 'react/effect-event',
          rule: 'react/stable-reads',
          category: 'equivalent',
          heuristic: true,
          by: null,
        },
      ])
    },
  )

  it.each([
    'const [count, setCount] = useState(0); let onTick = useEffectEvent(() => setCount(count + 1))',
    'const [, setCount] = useCustom(); let onTick = useEffectEvent(() => setCount(1))',
    'let [, setCount] = useState(0); setCount = other; const onTick = useEffectEvent(() => setCount(1))',
    'const memo = useMemo(make, []); let onTick = useEffectEvent(() => memo())',
    'const local = props.value; const onTick = useEffectEvent(() => log(local))',
    'const [, setCount] = useState(0); const onTick = useEffectEvent(() => { log(props.value); setCount(1) })',
    'let value; const onTick = useEffectEvent(() => log(value))',
    'const { current } = useRef(0); const onTick = useEffectEvent(() => log(current))',
    'const [, setCount] = useState(0); return useEffectEvent(() => setCount(0))',
    'const [onTick] = useEffectEvent(callback)',
    'var onTick = useEffectEvent(tick)',
    'let onTick = useEffectEvent(tick); useEffect(() => onTick(), [onTick])',
    'let onTick = useEffectEvent(tick); subscribe(onTick)',
    'let onTick = useEffectEvent(tick); return <Button onClick={onTick} />',
    'let onTick = useEffectEvent(tick); return onTick',
    'let onTick = useEffectEvent(tick); new onTick()',
    'let onTick = useEffectEvent(tick); enum Value { Initial = onTick() }',
    'const onTick = useEffectEvent(() => { @track(<props.Badge />) class Box {} })',
    'const onTick = useEffectEvent(() => { enum Size { Small = (<props.Badge /> as unknown as number) } })',
  ])('keeps a mutant in %s', async body => {
    let code = `function useTimer(props) { ${body} }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toHaveLength(1)
    expect(mutants[0]).not.toContain('useEffectEvent')
  })

  it.each([
    'useEffect(() => { onVisit(url) }, [url])',
    'useEffect(() => onVisit(url), [url])',
    'useEffect(() => { onVisit(url) })',
    'useEffect(function () { onVisit(url) }, [url])',
    'useEffect((() => { onVisit!(url) }) as EffectCallback, [url])',
    'React.useEffect(() => { onVisit(url) }, [url])',
    'useLayoutEffect(() => { onVisit(url) }, [url])',
    'useInsertionEffect(() => { onVisit(url) }, [url])',
    'useEffect(() => { for (let link of links) { if (link.new) onVisit(link.url) } }, [links])',
    'useEffect(() => { onVisit(url) }, [url]); useEffect(() => { onVisit(tab) }, [tab])',
  ])('skips an event that runs with its effect in %s', async effects => {
    let { mutants, skipped } = await listMutants({
      code: `function Page({ url, tab, links, cart }) {
        let onVisit = useEffectEvent(address => logVisit(address, cart.length))
        ${effects}
      }`,
      filename: 'example.ts',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'effects call onVisit only while they run, so it reads the same values without the hook',
        rule: 'react/same-render-calls',
        mutator: 'react/effect-event',
        category: 'equivalent',
        heuristic: true,
        by: null,
      },
    ])
  })

  it.each([
    '',
    'onVisit(url)',
    'useEffect(() => { setTimeout(() => onVisit(url), 1000) }, [url])',
    'useEffect(() => () => onVisit(url), [url])',
    'useEffect(() => { onVisit(url); return () => { onVisit(url) } }, [url])',
    'useEffect(() => { onVisit(url) }, [url]); subscribe(() => onVisit(url))',
    'useEffect(async () => { await load(url); onVisit(url) }, [url])',
    'useEffect(function* () { onVisit(url) }, [url])',
    'useEffect(function poll() { onVisit(url); setTimeout(poll, 1000) }, [url])',
    'useEffect(() => { class Visit { id = onVisit(url) } subscribe(Visit) }, [url])',
    'const visit = () => { onVisit(url) }; useEffect(visit, [url])',
    'useEffect(url ? () => { onVisit(url) } : skip, [url])',
    'useInterval(() => { onVisit(url) }, 1000)',
    'const Link = () => { useEffect(() => { onVisit(url) }, [url]) }',
  ])('keeps an event that may run after a later render in "%s"', async uses => {
    let code = `function Page({ url, cart }) {
      const onVisit = useEffectEvent(address => logVisit(address, cart.length))
      ${uses}
    }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace(/useEffectEvent\((?<callback>.*)\)/u, '$<callback>'),
    ])
  })

  it.each(['Message', 'icons.Bell', 'icons.status.Bell'])(
    'keeps a JSX read of the component prop in <%s />',
    async tag => {
      let code = `function App({ Message, icons }) {
        const onTick = useEffectEvent(() => notify(<${tag} />))
        useEffect(() => subscribe(() => onTick()), [])
      }`
      let mutants = await listMutations(code, { mutators: MUTATORS })
      expect(mutants).toStrictEqual([
        code.replace(
          `useEffectEvent(() => notify(<${tag} />))`,
          `() => notify(<${tag} />)`,
        ),
      ])
    },
  )

  it.each(['example.jsx', 'example.tsx'])(
    'unwraps the callback parameter in a custom hook in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: 'function useInterval(callback) { const onTick = useEffectEvent(callback) }',
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          code: 'function useInterval(callback) { const onTick = callback }',
        },
      ])
    },
  )

  it.each(['example.jsx', 'example.tsx'])(
    'focuses on the hook name in %s',
    async filename => {
      let { mutants } = await listMutants({
        plugins: { react },
        mutators: MUTATORS,
        code: CHAT_ROOM,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          focus: {
            original: 'useEffectEvent',
            replacement: '',
            column: 21,
            line: 4,
          },
        },
      ])
    },
  )

  it('honors an ignore comment above the hook call', async () => {
    let { mutants, ignored } = await listMutants({
      code: [
        '// mootant-ignore-next-line react/effect-event: latest values checked elsewhere',
        'const onTick = useEffectEvent(',
        '  callback,',
        ')',
      ].join('\n'),
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ mutator: 'react/effect-event' }])
  })

  it.each(['recommended', 'strict'])(
    'keeps the event and the core changes in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        filename: 'chat-room.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        code: CHAT_ROOM,
        skipped: true,
      })

      expect(
        skipped!.filter(
          ({ mutator, by }) =>
            mutator === 'react/effect-event' ||
            by?.mutator === 'react/effect-event',
        ),
      ).toStrictEqual([])
      expect(
        mutants.find(mutant => mutant.mutator === 'react/effect-event'),
      ).toMatchObject({
        focus: { original: 'useEffectEvent', replacement: '' },
      })
      let changes = mutants.map(({ replacement, original, mutator }) => [
        mutator,
        original,
        replacement,
      ])
      expect(changes).toContainEqual(['string-literal', MESSAGE, "''"])
      expect(changes).toContainEqual([
        'return-value',
        'onConnected()',
        'undefined',
      ])
    },
  )

  it('keeps the removal of both notification and listener in strict', async () => {
    let { mutants } = await listMutants({
      filename: 'chat-room.tsx',
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      code: CHAT_ROOM,
    })

    let removals = mutants
      .filter(mutant => mutant.mutator === 'statement-removal')
      .map(({ replacement, original }) => [original, replacement])
    expect(removals).toContainEqual([`notify(${MESSAGE})`, ';'])
    expect(removals).toContainEqual([
      "connection.on('connected', () => onConnected())",
      ';',
    ])
  })
})
