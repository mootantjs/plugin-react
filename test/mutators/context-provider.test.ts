import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/context-provider': 'on' } as const
const THEME = `export const ThemeContext = createContext('light')

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return <ThemeContext value="dark">{children}</ThemeContext>
}

export function ThemeLabel() {
  return <p>Theme: {useContext(ThemeContext)}</p>
}`
const CONTEXT = 'const Ctx = createContext(null); '

describe.concurrent('contextProvider', () => {
  it.each([
    'const Ctx = createContext(null)',
    'export const Ctx = createContext<string | null>(null)',
    'let Ctx = React.createContext(null)',
    "var Ctx = React['createContext'](null)",
    "import { createContext } from 'react'; const Ctx = createContext(null)",
    "import { createContext as create } from 'react'; const Ctx = create(null)",
    "import React from 'react'; export let Ctx = React.createContext(null)",
    "import * as R from 'react'; const Ctx = R.createContext(null)",
    "import React from 'react'; const Ctx = React['createContext'](null)",
    'const Ctx = ((createContext as Factory)(null) as Context)',
  ])('unwraps a React 19 provider in %s', async declaration => {
    let mutants = await listMutations(
      `${declaration}; <Ctx value={v}>{children}</Ctx>`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([`${declaration}; <>{children}</>`])
  })

  it.each([
    CONTEXT,
    "import Ctx from './theme'; ",
    "import { Theme as Ctx } from './theme'; ",
  ])('recognizes an explicit Provider with %s', async prefix => {
    let mutants = await listMutations(
      `${prefix}<Ctx.Provider {...props} value="dark" id="theme"><Label /></Ctx.Provider>`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([`${prefix}<><Label /></>`])
  })

  it('recognizes the nearest declaration of a context', async () => {
    let code =
      'const Ctx = other; function App() { const Ctx = createContext(0); return <Ctx value={v}>x</Ctx> }'
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace('<Ctx value={v}>x</Ctx>', '<>x</>')])
  })

  it('removes each provider separately', async () => {
    let prefix = "const A = createContext('a'), B = createContext('b'); "
    let mutants = await listMutations(
      `${prefix}<A value="x"><B value="y">{children}</B></A>`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual(
      [
        `${prefix}<><B value="y">{children}</B></>`,
        `${prefix}<A value="x"><>{children}</></A>`,
      ].toSorted(),
    )
  })

  it.each([
    'const Ctx = makeStore(); <Ctx value={v}>x</Ctx>',
    'const Ctx = makeStore(); <Ctx.Provider value={v}>x</Ctx.Provider>',
    'const Ctx = store; <Ctx.Provider value={v}>x</Ctx.Provider>',
    'let Ctx; <Ctx value={v}>x</Ctx>',
    'using Ctx = createContext(null); <Ctx value={v}>x</Ctx>',
    "import Ctx from './ctx'; <Ctx value={v}>x</Ctx>",
    "import type Ctx from './ctx'; <Ctx.Provider value={v}>x</Ctx.Provider>",
    "import { type Ctx } from './ctx'; <Ctx.Provider value={v}>x</Ctx.Provider>",
    "import { createContext } from 'other'; const Ctx = createContext(null); <Ctx value={v}>x</Ctx>",
    'const Ctx = createContext(0); function App(Ctx) { return <Ctx value={v}>x</Ctx> }',
    "import Ctx from './ctx'; function App({ Ctx }) { return <Ctx.Provider value={v}>x</Ctx.Provider> }",
    'const { Ctx } = createContext(0); <Ctx value={v}>x</Ctx>',
    'const ctx = createContext(0); <ctx value={v}>x</ctx>',
    'const { Ctx } = other; <Ctx value={v}>x</Ctx>',
    'export default function () { return <Ctx value={v}>x</Ctx> }',
    'function Ctx() {} <Ctx value={v}>x</Ctx>',
    'export default class Ctx {} <Ctx value={v}>x</Ctx>',
    'declare class Ctx {} <Ctx value={v}>x</Ctx>',
    'declare const Ctx: Context; <Ctx value={v}>x</Ctx>',
    'export { Ctx } from "./ctx"; <Ctx value={v}>x</Ctx>',
    'const Ctx = createContext(0); <Ctx.Consumer value={v}>x</Ctx.Consumer>',
    '<Ctx.Provider value={v}>x</Ctx.Provider>',
    '<UI.Ctx.Provider value={v}>x</UI.Ctx.Provider>',
  ])('ignores an unrecognized context in %s', async code => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    '<Ctx value={v} />',
    '<Ctx value={v}></Ctx>',
    '<Ctx value={v}>{/* comment */}</Ctx>',
    '<Ctx value={v} children={<Menu/>}>{/* comment */}</Ctx>',
    '<Ctx.Provider value={v} children={<Menu/>}>\n    \n</Ctx.Provider>',
    '<Ctx>{children}</Ctx>',
    '<Ctx ns:value={v}>{children}</Ctx>',
    '<Ctx value={v} key={id}>{children}</Ctx>',
    'items.map(item => <Ctx.Provider key={item} value={item}>x</Ctx.Provider>)',
    'delete <Ctx value={v}>x</Ctx>',
  ])('leaves the provider alone in %s', async code => {
    let mutants = await listMutations(CONTEXT + code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([' ', '{/* comment */}<Menu/>'])(
    'keeps the actual child %s when the tag also has a children prop',
    async child => {
      let code = `${CONTEXT}<Ctx value={v} children={<Other/>}>${child}</Ctx>`
      await expect(
        listMutations(code, { mutators: MUTATORS }),
      ).resolves.toStrictEqual([`${CONTEXT}<>${child}</>`])
    },
  )

  it.each([
    'const view = <><Ctx value={v}>text</Ctx></>',
    'const view = <main>{open && <Ctx value={v}>text</Ctx>}</main>',
    'items.map(item => <li key={item}><Ctx value={v}>text</Ctx></li>)',
    'const view = <Layout aside={<Ctx value={v}>text</Ctx>} />',
  ])('keeps the surrounding JSX in %s', async code => {
    let mutants = await listMutations(CONTEXT + code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      CONTEXT + code.replace('<Ctx value={v}>text</Ctx>', '<>text</>'),
    ])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'focuses the nested opening tag in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: [
          'const ThemeContext = createContext(null)',
          'const view = <main>',
          '  <ThemeContext value="dark">{children}</ThemeContext>',
          '</main>',
        ].join('\n'),
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          focus: {
            original: '<ThemeContext value="dark">',
            replacement: '<>',
            column: 3,
            line: 3,
          },
          replacement: '<>{children}</>',
        },
      ])
    },
  )

  it.each(
    [
      [
        '// mootant-ignore-next-line react/context-provider: theme checked elsewhere',
        'return <ThemeContext value="dark">{children}</ThemeContext>',
      ],
      [
        'return <main>',
        '{/* mootant-ignore-next-line react/context-provider: theme checked elsewhere */}',
        '<ThemeContext value="dark">{children}</ThemeContext>',
        '</main>',
      ],
    ].map(lines => ({ lines })),
  )('ignores the opening tag after a comment in $lines', async ({ lines }) => {
    let { mutants, ignored } = await listMutants({
      code: [
        'const ThemeContext = createContext(null)',
        'function App() {',
        ...lines,
        '}',
      ].join('\n'),
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([
      {
        focus: { original: '<ThemeContext value="dark">', replacement: '<>' },
        mutator: 'react/context-provider',
      },
    ])
  })

  it('unwraps the provider with the other JSX mutators enabled', async () => {
    let { mutants } = await listMutants({
      extends: ['react/recommended'],
      filename: 'theme.tsx',
      plugins: { react },
      code: THEME,
    })

    expect(mutants).toMatchObject([
      { mutator: 'react/context-provider', replacement: '<>{children}</>' },
      { mutator: 'react/children-slot', replacement: 'null' },
    ])
  })

  it.each(['recommended', 'strict'])(
    'keeps independent core changes in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        filename: 'theme.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code: THEME,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'react/context-provider',
          replacement: '<>{children}</>',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'string-literal',
          original: "'light'",
          replacement: "''",
        }),
      )
      expect(skipped).toContainEqual(
        expect.objectContaining({
          mutator: 'string-literal',
          rule: 'jsx-attribute',
          original: '"dark"',
          replacement: '""',
        }),
      )
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/context-provider',
          rule: 'duplicate',
        }),
      )
    },
  )

  it('subsumes the enclosing return-value in recommended', async () => {
    let { skipped } = await listMutants({
      extends: ['recommended'],
      filename: 'theme.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
      code: THEME,
    })

    expect(
      skipped!.find(
        skip =>
          skip.original ===
          '<ThemeContext value="dark">{children}</ThemeContext>',
      ),
    ).toMatchObject({
      by: { mutator: 'react/context-provider' },
      replacement: 'undefined',
      mutator: 'return-value',
      rule: 'solitary',
    })
  })

  it('keeps the enclosing return-value in strict', async () => {
    let { mutants } = await listMutants({
      filename: 'theme.tsx',
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      code: THEME,
    })

    expect(mutants).toContainEqual(
      expect.objectContaining({
        original: '<ThemeContext value="dark">{children}</ThemeContext>',
        replacement: 'undefined',
        mutator: 'return-value',
      }),
    )
  })
})
