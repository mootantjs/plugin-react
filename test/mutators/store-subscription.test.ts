import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/store-subscription': 'on' } as const

const COUNTER = `import { useSyncExternalStore } from 'react'
import { counterStore } from './counter-store'

export function Counter() {
  const count = useSyncExternalStore(
    counterStore.subscribe,
    counterStore.getSnapshot,
  )
  return <p>Count {count}</p>
}`

const HOOK =
  'function useCount(store) { return useSyncExternalStore(store.subscribe, store.get) }'

const STORE = `let listeners = new Set()
const counterStore = {
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  getSnapshot: () => value,
}`

describe.concurrent('storeSubscription', () => {
  it('keeps a subscription also used as a JSX member root', async () => {
    let code =
      'function subscribe(cb) { store.add(cb) } const view = <subscribe.Panel />; useSyncExternalStore(subscribe, get)'
    let mutants = await listMutations(code, {
      mutators: { ...MUTATORS, 'statement-removal': 'on' },
    })
    expect(mutants).toContain(code.replace('(subscribe,', '(() => () => {},'))
  })

  it.each([
    'subscribe',
    'store.subscribe',
    "store['subscribe']",
    'store?.subscribe',
    'store?.subscribe!',
    'store?.subscribe as Subscribe',
    'store.subscribe.bind(store)',
    'store?.subscribe.bind(store)',
    'store.subscribe as Subscribe',
    'store.subscribe satisfies Subscribe',
    'store.subscribe!',
  ])('replaces only %s, keeping both snapshot readers', async subscribe => {
    let mutants = await listMutations(
      `useSyncExternalStore(${subscribe}, getSnapshot, getServerSnapshot)`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([
      'useSyncExternalStore(() => () => {}, getSnapshot, getServerSnapshot)',
    ])
  })

  it('preserves parentheses around the subscription', async () => {
    let mutants = await listMutations(
      'useSyncExternalStore((counterStore.subscribe), getSnapshot)',
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([
      'useSyncExternalStore((() => () => {}), getSnapshot)',
    ])
  })

  it.each([
    { callee: 'React.useSyncExternalStore', prefix: '' },
    { callee: "React['useSyncExternalStore']", prefix: '' },
    { callee: 'React?.useSyncExternalStore', prefix: '' },
    { callee: 'React.useSyncExternalStore?.', prefix: '' },
    { callee: '(useSyncExternalStore)', prefix: '' },
    { callee: '(useSyncExternalStore as Hook)', prefix: '' },
    { callee: 'useSyncExternalStore!', prefix: '' },
    {
      prefix: "import { useSyncExternalStore } from 'react'; ",
      callee: 'useSyncExternalStore',
    },
    {
      prefix: "import { useSyncExternalStore as useStore } from 'react'; ",
      callee: 'useStore',
    },
    {
      prefix: "import React from 'react'; ",
      callee: 'React.useSyncExternalStore',
    },
    {
      prefix: "import * as R from 'react'; ",
      callee: 'R.useSyncExternalStore',
    },
    {
      prefix: "import * as R from 'react'; ",
      callee: "R['useSyncExternalStore']",
    },
  ])('recognizes $prefix$callee', async ({ prefix, callee }) => {
    let mutants = await listMutations(
      `${prefix}${callee}(subscribe, getSnapshot)`,
      {
        mutators: MUTATORS,
      },
    )

    expect(mutants).toStrictEqual([
      `${prefix}${callee}(() => () => {}, getSnapshot)`,
    ])
  })

  it.each(['React?.useSyncExternalStore', 'React.useSyncExternalStore?.'])(
    'keeps the optional chain mutant on %s',
    async callee => {
      let { mutants } = await listMutants({
        code: `const count = ${callee}(store.subscribe, get)`,
        extends: ['recommended'],
        plugins: { react },
        mutators: MUTATORS,
      })

      expect(mutants.map(mutant => mutant.mutator)).toStrictEqual([
        'optional-chaining',
        'react/store-subscription',
      ])
    },
  )

  it.each([
    'useSyncExternalStore(cb => store.subscribe(cb), get)',
    'useSyncExternalStore(function (cb) { return store.subscribe(cb) }, get)',
    'useSyncExternalStore(makeSubscribe(store), get)',
    'useSyncExternalStore(store.makeSubscribe(), get)',
    'useSyncExternalStore(subscribe.bind(store), get)',
    'useSyncExternalStore()',
    'useSyncExternalStore(subscribe)',
    'useSyncExternalStore(...args)',
    'useSyncExternalStore(...args, get)',
    'function useCount(useSyncExternalStore) { useSyncExternalStore(subscribe, get) }',
    "const { useSyncExternalStore } = require('react'); useSyncExternalStore(subscribe, get)",
    "import { useSyncExternalStore } from 'other'; useSyncExternalStore(subscribe, get)",
    "import { type useSyncExternalStore } from 'react'; useSyncExternalStore(subscribe, get)",
    "import { useSyncExternalStore } from 'use-sync-external-store/shim'; useSyncExternalStore(subscribe, get)",
  ])('ignores %s', async code => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'places the mutant on the first argument in %s',
    async filename => {
      let { mutants } = await listMutants({
        plugins: { react },
        mutators: MUTATORS,
        code: COUNTER,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          code: COUNTER.replace('counterStore.subscribe', '() => () => {}'),
          original: 'counterStore.subscribe',
          replacement: '() => () => {}',
          line: 6,
        },
      ])
    },
  )

  it.each(['example.jsx', 'example.tsx'])(
    'disconnects the store passed to a custom hook in %s',
    async filename => {
      let { mutants } = await listMutants({
        plugins: { react },
        mutators: MUTATORS,
        code: HOOK,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          code: HOOK.replace('store.subscribe', '() => () => {}'),
        },
      ])
    },
  )

  it.each([
    {
      declaration: `function subscribe(listener) {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}`,
      removal: 'removing a statement of it',
      mutator: 'statement-removal',
      name: 'subscribe',
      preset: 'strict',
      line: 2,
    },
    {
      declaration: `let subscribe = function (listener) {
  console.log('starting')
  // mootant-ignore-next-line statement-removal
  logStart()
  listeners.add(listener)
}`,
      removal: 'removing a statement of it',
      mutator: 'statement-removal',
      name: 'subscribe',
      line: 5,
    },
    {
      declaration:
        'function subscribe(listener) {\n  onSubscribe?.(listener)\n}',
      removal: 'removing a statement of it',
      mutator: 'statement-removal',
      name: 'subscribe',
      line: 2,
    },
    {
      declaration: 'const subscribeStore = cb => store.subscribe(cb)',
      removal: 'returning undefined from it',
      mutator: 'return-value',
      name: 'subscribeStore',
      line: 1,
    },
    {
      declaration:
        'let subscribe = ((cb) => (store.subscribe(cb))) as Subscribe',
      removal: 'returning undefined from it',
      mutator: 'return-value',
      name: 'subscribe',
      line: 1,
    },
    {
      declaration: `import { useCallback } from 'react'
const subscribe = useCallback(listener => {
  store.on(topic, listener)
  return () => store.off(topic, listener)
}, [topic])`,
      removal: 'removing a statement of it',
      mutator: 'statement-removal',
      name: 'subscribe',
      line: 3,
    },
    {
      declaration:
        "import React from 'react'\nconst subscribe = React.useCallback(cb => store.subscribe(cb), [])",
      removal: 'returning undefined from it',
      mutator: 'return-value',
      name: 'subscribe',
      line: 2,
    },
  ])(
    'names the first active removal in $declaration',
    async ({
      preset = 'recommended',
      declaration,
      removal,
      mutator,
      name,
      line,
    }) => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}\nuseSyncExternalStore(${name}, getSnapshot)`,
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
      })

      expect(mutants).toContainEqual(expect.objectContaining({ mutator, line }))
      expect(
        mutants.some(mutant => mutant.mutator === 'react/store-subscription'),
      ).toBe(false)
      expect(
        skipped!.find(skip => skip.mutator === 'react/store-subscription'),
      ).toMatchObject({
        reason: `${name} is used only here, and ${removal} already makes the component miss store changes`,
        rule: 'react/local-subscribe',
        by: { mutator, line },
        category: 'subsumed',
        heuristic: true,
      })
    },
  )

  it.each([
    {
      declaration: 'export const subscribeStore = cb => store.subscribe(cb)',
      name: 'subscribeStore',
      preset: 'recommended',
    },
    {
      declaration:
        "export function subscribe(listener) {\n  window.addEventListener('online', listener)\n}",
      name: 'subscribe',
      preset: 'strict',
    },
    {
      declaration:
        'export default function subscribe(listener) {\n  listeners.add(listener)\n}',
      preset: 'recommended',
      name: 'subscribe',
    },
    {
      declaration:
        'const subscribe = cb => store.subscribe(cb)\nexport { subscribe }',
      preset: 'recommended',
      name: 'subscribe',
    },
  ])(
    'keeps the mutant of an exported function in $declaration',
    async ({ declaration, preset, name }) => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}\nuseSyncExternalStore(${name}, getSnapshot)`,
        filename: 'store.ts',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
      })

      expect(
        mutants.find(mutant => mutant.mutator === 'react/store-subscription'),
      ).toMatchObject({ replacement: '() => () => {}', original: name })
      expect(skipped).not.toContainEqual(
        expect.objectContaining({ mutator: 'react/store-subscription' }),
      )
    },
  )

  it.each([
    { subscribe: 'counterStore.subscribe', preset: 'recommended' },
    { subscribe: 'counterStore.subscribe', preset: 'strict' },
    { subscribe: "counterStore['subscribe']", preset: 'recommended' },
    { subscribe: 'counterStore?.subscribe', preset: 'recommended' },
    { subscribe: '(counterStore as Store).subscribe', preset: 'recommended' },
  ])(
    'names the removal in the method of a private store for $subscribe in $preset',
    async ({ subscribe, preset }) => {
      let { mutants, skipped } = await listMutants({
        code: `${STORE}\nuseSyncExternalStore(${subscribe}, counterStore.getSnapshot)`,
        filename: 'counter.ts',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({ mutator: 'statement-removal', line: 4 }),
      )
      expect(
        mutants.some(mutant => mutant.mutator === 'react/store-subscription'),
      ).toBe(false)
      expect(
        skipped!.find(skip => skip.mutator === 'react/store-subscription'),
      ).toMatchObject({
        reason:
          'counterStore.subscribe is used only here, and removing a statement of it already makes the component miss store changes',
        by: { mutator: 'statement-removal', line: 4 },
        rule: 'react/local-subscribe',
        original: subscribe,
      })
    },
  )

  it.each([
    'const store = { subscribe: listener => { listeners.add(listener) } }',
    "const store = { 'subscribe': function (listener) { listeners.add(listener) } }",
    "const store = { ['subscribe'](listener) { listeners.add(listener) } }",
    'let store = { get: () => value, subscribe(listener) { listeners.add(listener) } } satisfies Store',
  ])('finds the method in %s', async declaration => {
    let { skipped } = await listMutants({
      code: `${declaration}\nuseSyncExternalStore(store.subscribe, store.get)`,
      extends: ['recommended'],
      filename: 'store.ts',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(
      skipped!.find(skip => skip.mutator === 'react/store-subscription'),
    ).toMatchObject({
      by: { mutator: 'statement-removal', line: 1 },
      rule: 'react/local-subscribe',
    })
  })

  it.each([
    STORE.replace('const counterStore', 'export const counterStore'),
    `${STORE}\nexport { counterStore }`,
    `${STORE}\nexport default counterStore`,
    `${STORE}\nregister(counterStore)`,
    `${STORE}\nlabels[counterStore]`,
    `${STORE}\ncounterStore.subscribe(log)`,
    `${STORE}\ncounterStore.subscribe = other`,
    `${STORE}\ncounterStore[key]()`,
    `${STORE.replace('const counterStore', 'let counterStore')}\ncounterStore = other`,
    STORE.replace('const counterStore', 'var counterStore'),
    STORE.replace('getSnapshot: () => value,', '...base,'),
    STORE.replace('getSnapshot: () => value,', '[key]: () => value,'),
    STORE.replace(
      'getSnapshot: () => value,',
      'init() { this.subscribe(log) },',
    ),
    STORE.replace('subscribe(listener) {', 'get subscribe() {'),
    STORE.replace('subscribe(listener) {', 'listen(listener) {'),
    'const counterStore = { subscribe: other }',
    'const counterStore = createStore()',
    'const { counterStore } = stores',
    'declare const counterStore = 1',
    'export declare const counterStore = 1',
    STORE.replace('const counterStore', 'declare const counterStore'),
  ])(
    'keeps the mutant when other code may reach the method in %s',
    async declaration => {
      let { mutants } = await listMutants({
        code: `${declaration}\nuseSyncExternalStore(counterStore.subscribe, counterStore.getSnapshot)`,
        extends: ['recommended'],
        filename: 'counter.ts',
        plugins: { react },
        mutators: MUTATORS,
      })

      expect(
        mutants.find(mutant => mutant.mutator === 'react/store-subscription'),
      ).toMatchObject({
        original: 'counterStore.subscribe',
        replacement: '() => () => {}',
      })
    },
  )

  it.each([
    'useSyncExternalStore(stores.counter.subscribe, getSnapshot)',
    'useSyncExternalStore(store.subscribe, getSnapshot)',
    'function useCount(store) { return useSyncExternalStore(store.subscribe, getSnapshot) }',
    'const subscribe = useCallback(cb => store.subscribe(cb), []); useSyncExternalStore(subscribe, getSnapshot)',
    "import { useCallback } from './hooks'; const subscribe = useCallback(cb => store.subscribe(cb), []); useSyncExternalStore(subscribe, getSnapshot)",
  ])('keeps the mutant of a subscription from elsewhere in %s', async code => {
    let { mutants } = await listMutants({
      extends: ['recommended'],
      plugins: { react },
      mutators: MUTATORS,
      code,
    })

    expect(
      mutants.filter(mutant => mutant.mutator === 'react/store-subscription'),
    ).toHaveLength(1)
  })

  it.each([
    { declaration: 'function subscribe() {\n  return () => {}\n}' },
    { declaration: 'const subscribe = () => () => {}' },
    { declaration: 'const subscribe = callback => function () {}' },
    { declaration: 'let subscribe = (() => (() => {})) as Subscribe' },
    { declaration: 'export const subscribe = () => () => {}' },
    {
      declaration:
        "import { useCallback } from 'react'\nconst subscribe = useCallback(() => () => {}, [])",
    },
    {
      declaration:
        'const store = { subscribe: () => () => {}, get: () => true }',
      subscribe: 'store.subscribe',
    },
  ])(
    'skips a subscription that only returns an empty cleanup in $declaration',
    async ({ subscribe = 'subscribe', declaration }) => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}\nuseSyncExternalStore(${subscribe}, () => true, () => false)`,
        extends: ['recommended'],
        filename: 'hydrated.ts',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(
        mutants.some(mutant => mutant.mutator === 'react/store-subscription'),
      ).toBe(false)
      expect(
        skipped!.find(skip => skip.mutator === 'react/store-subscription'),
      ).toMatchObject({
        reason: `${subscribe} only returns an empty cleanup, so it already subscribes to nothing`,
        rule: 'react/empty-subscribe',
        replacement: '() => () => {}',
        category: 'equivalent',
        original: subscribe,
        heuristic: true,
      })
    },
  )

  it('skips an empty subscription with a module-level getSnapshot as a heuristic', async () => {
    let code = `const emptySubscribe = () => () => {}
const getStoredTheme = () => localStorage.getItem('theme')
export function useStoredTheme() {
  return useSyncExternalStore(emptySubscribe, getStoredTheme)
}`
    let { mutants, skipped } = await listMutants({
      extends: ['recommended'],
      filename: 'theme.ts',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code,
    })

    expect(
      mutants.some(mutant => mutant.mutator === 'react/store-subscription'),
    ).toBe(false)
    expect(
      skipped!.find(skip => skip.mutator === 'react/store-subscription'),
    ).toMatchObject({
      rule: 'react/empty-subscribe',
      original: 'emptySubscribe',
      category: 'equivalent',
      heuristic: true,
      line: 4,
    })
  })

  it('skips each use of a shared empty subscription', async () => {
    let code = `const emptySubscribe = () => () => {}
export function useHydrated() {
  return useSyncExternalStore(emptySubscribe, () => true, () => false)
}
export function useIsClient() {
  return useSyncExternalStore(emptySubscribe, () => true, () => false)
}`
    let { mutants, skipped } = await listMutants({
      filename: 'hydrated.ts',
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code,
    })

    expect(
      mutants.some(mutant => mutant.mutator === 'react/store-subscription'),
    ).toBe(false)
    expect(
      skipped!
        .filter(skip => skip.mutator === 'react/store-subscription')
        .map(skip => [skip.line, skip.rule]),
    ).toStrictEqual([
      [3, 'react/empty-subscribe'],
      [6, 'react/empty-subscribe'],
    ])
  })

  it.each([
    'const subscribe = () => () => undefined',
    'const subscribe = () => () => {\n  logStop()\n}',
    'const subscribe = ({ a: { b } }) => () => {}',
    'const subscribe = () => ({ a: { b } }) => {}',
    'const subscribe = async () => () => {}',
    'function* subscribe() {\n  return () => {}\n}',
    'function subscribe() {\n  return\n}',
    'function subscribe(listener) {\n  if (ready) listener()\n  return () => {}\n}',
    'let subscribe = () => () => {}\nsubscribe = other',
  ])(
    'keeps the mutant of a subscription with work in %s',
    async declaration => {
      let { mutants } = await listMutants({
        code: `${declaration}\nuseSyncExternalStore(subscribe, () => true)`,
        extends: ['recommended'],
        filename: 'hydrated.ts',
        plugins: { react },
        mutators: MUTATORS,
      })

      expect(
        mutants.find(mutant => mutant.mutator === 'react/store-subscription'),
      ).toMatchObject({ replacement: '() => () => {}', original: 'subscribe' })
    },
  )

  it.each([
    'const subscribe = cb => store.subscribe(cb)',
    "import { useCallback } from 'react'; const subscribe = useCallback(cb => store.subscribe(cb), [])",
  ])(
    'disconnects both uses of a shared function separately in %s',
    async declaration => {
      let { mutants } = await listMutants({
        code: `${declaration}
useSyncExternalStore(subscribe, getFirst)
useSyncExternalStore(subscribe, getSecond)`,
        extends: ['recommended'],
        plugins: { react },
        mutators: MUTATORS,
      })

      expect(
        mutants
          .filter(mutant => mutant.mutator === 'react/store-subscription')
          .map(mutant => mutant.line),
      ).toStrictEqual([2, 3])
    },
  )

  it.each([
    'const subscribe = cb => store.subscribe(cb)',
    'function subscribe(cb) { listeners.add(cb) }',
  ])('keeps the only use of %s with core mutators off', async declaration => {
    let code = `${declaration}\nuseSyncExternalStore(subscribe, getSnapshot)`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      `${declaration}\nuseSyncExternalStore(() => () => {}, getSnapshot)`,
    ])
  })

  it.each([
    'let subscribe',
    'const { subscribe } = store',
    'var subscribe = cb => store.subscribe(cb)',
    'const subscribe = other',
    "import { subscribe } from './store'",
    'declare function subscribe(listener: () => void): () => void',
    'declare const subscribe = (cb: () => void) => { listeners.add(cb) }',
    'declare const subscribe = () => () => {}',
    "function subscribe() { console.log('starting') }",
    "const subscribe = () => console.log('starting')",
    'function subscribe(cb) { return store.subscribe(cb) }',
    'const subscribe = cb => store.subscribe(cb, 1)',
    "function subscribe(cb) { window.addEventListener('online', cb) }",
    'function subscribe(cb) { store.subscribe }',
    'const subscribe = cb => (\n// mootant-ignore-next-line return-value\n store.subscribe(cb)\n)',
    'function subscribe(cb) {\n// mootant-ignore-next-line statement-removal\n listeners.add(cb)\n}',
  ])('keeps the mutant without an active removal in %s', async declaration => {
    let { mutants } = await listMutants({
      code: `${declaration}\nuseSyncExternalStore(subscribe, getSnapshot)`,
      extends: ['recommended'],
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(
      mutants.find(mutant => mutant.mutator === 'react/store-subscription'),
    ).toMatchObject({
      replacement: '() => () => {}',
      original: 'subscribe',
    })
  })

  it.each([
    {
      code: [
        'useSyncExternalStore(',
        '// mootant-ignore-next-line react/store-subscription: store changes checked elsewhere',
        '  counterStore.subscribe,',
        '  counterStore.getSnapshot,',
        ')',
      ],
      ignored: 1,
    },
    {
      code: [
        '// mootant-ignore-start react/store-subscription: store changes checked elsewhere',
        'useSyncExternalStore(',
        '  counterStore.subscribe,',
        '  counterStore.getSnapshot,',
        ')',
        '// mootant-ignore-end',
      ],
      ignored: 1,
    },
    {
      code: [
        '// mootant-ignore-next-line react/store-subscription: store changes checked elsewhere',
        'useSyncExternalStore(',
        '  counterStore.subscribe,',
        '  counterStore.getSnapshot,',
        ')',
      ],
      ignored: 0,
    },
  ])(
    'honors comments covering the first argument in $code',
    async ({ ignored, code }) => {
      let result = await listMutants({
        code: code.join('\n'),
        plugins: { react },
        mutators: MUTATORS,
      })

      expect(result.ignored).toHaveLength(ignored)
      expect(result.mutants).toHaveLength(1 - ignored)
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps both the subscription and the rendered count in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        filename: 'counter.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        code: COUNTER,
        skipped: true,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'react/store-subscription',
          original: 'counterStore.subscribe',
          replacement: '() => () => {}',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'jsx-element',
          replacement: 'null',
          original: 'count',
        }),
      )
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/store-subscription',
          rule: 'duplicate',
        }),
      )
    },
  )

  it('subsumes the return of the whole hook in recommended', async () => {
    let { skipped } = await listMutants({
      extends: ['recommended'],
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code: HOOK,
    })

    expect(
      skipped!.find(skip => skip.mutator === 'return-value'),
    ).toMatchObject({
      original: 'useSyncExternalStore(store.subscribe, store.get)',
      by: { mutator: 'react/store-subscription' },
      replacement: 'undefined',
      mutator: 'return-value',
      rule: 'solitary',
    })
  })

  it('keeps the return of the whole hook in strict', async () => {
    let { mutants } = await listMutants({
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      code: HOOK,
    })

    expect(mutants).toContainEqual(
      expect.objectContaining({
        original: 'useSyncExternalStore(store.subscribe, store.get)',
        replacement: 'undefined',
        mutator: 'return-value',
      }),
    )
  })
})
