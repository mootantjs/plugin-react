import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const ID = 'react/suspense-fallback'
const MUTATORS = { [ID]: 'on' } as const
const OPTIONS = {
  extends: ['recommended'],
  filename: 'example.tsx',
  plugins: { react },
  mutators: MUTATORS,
  skipped: true,
}

const IMPORT = "import { Suspense } from 'react'\n"
const ELEMENT = '<Suspense fallback={<Spinner />}><Chart /></Suspense>'
const REPORT = `<Suspense fallback={<p>Loading chart</p>}>
      <Chart />
    </Suspense>`
const ARTIST = `<Suspense fallback={<p>Loading page</p>}>
      <h1>Artist</h1>
      <Suspense fallback={<p>Loading albums</p>}>
        <Albums />
      </Suspense>
    </Suspense>`

describe.concurrent('suspenseFallback', () => {
  it.each([
    '<Spinner />',
    'spinner',
    'slow ? <Spinner /> : <p>Wait</p>',
    'custom ?? <Spinner />',
  ])('empties the fallback expression %s', async expression => {
    let code = IMPORT + ELEMENT.replace('<Spinner />', expression)
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace(expression, 'null')])
  })

  it('preserves parentheses around the expression', async () => {
    let code = IMPORT + ELEMENT.replace('<Spinner />', '(<p>Loading</p>)')
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('(<p>Loading</p>)', '(null)')])
  })

  it.each([
    ['{ Suspense as Boundary }', 'Boundary'],
    ["{ 'Suspense' as Boundary }", 'Boundary'],
    ['React', 'React.Suspense'],
    ['* as React', 'React.Suspense'],
    ['{ default as R }', 'R.Suspense'],
  ])('recognizes %s from react', async (specifier, tag) => {
    let code = `import ${specifier} from 'react'\n${ELEMENT.replaceAll('Suspense', tag)}`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('<Spinner />', 'null')])
  })

  it.each([
    ['', 'Suspense'],
    ['', 'React.Suspense'],
    ["import { Suspense } from 'preact/compat'", 'Suspense'],
    ["import React from './ui'", 'React.Suspense'],
    ["import type { Suspense } from 'react'", 'Suspense'],
    ["import { type Suspense } from 'react'", 'Suspense'],
    ["import type React from 'react'", 'React.Suspense'],
    ["import Suspense from 'react'", 'Suspense'],
    ["import { Suspense as report } from 'react'", 'report'],
    ["import { Suspense as React } from 'react'", 'React.Suspense'],
    ["import React from 'react'", 'React.Fragment'],
    ["import React from 'react'", 'React.UI.Suspense'],
    ['function Suspense() {}', 'Suspense'],
  ])('leaves %s with the tag %s alone', async (prefix, tag) => {
    let code = `${prefix}\n${ELEMENT.replaceAll('Suspense', tag)}`
    let mutants = await listMutations(code, { mutators: MUTATORS })
    expect(mutants).toStrictEqual([])
  })

  it('ignores a parameter shadowing the import', async () => {
    let code = `${IMPORT}function Page(Suspense) { return ${ELEMENT} }`
    let mutants = await listMutations(code, { mutators: MUTATORS })
    expect(mutants).toStrictEqual([])
  })

  it.each([
    'fallback={null}',
    'fallback={undefined}',
    'fallback={(null as any)}',
    'fallback={void 0}',
    'fallback={false}',
    'fallback={true}',
    "fallback={''}",
    'fallback=""',
    'fallback={``}',
    'fallback={!ready && <></>}',
    'fallback={!ready && (<></>)}',
    'fallback={!ready && (null as any)}',
    'fallback={(ready as boolean) && null}',
    "fallback={!ready || ''}",
    'fallback={<></>}',
    'fallback={<>\n  </>}',
    'fallback={<>{null}</>}',
    'fallback={<>{/* nothing */}{undefined}{false}{""}<></></>}',
    'fallback={<>{``}{!props.ready && false}</>}',
    'fallback={<Fragment />}',
    'fallback={<Fragment></Fragment>}',
    'fallback={<React.Fragment />}',
    'fallback',
    'fallback=<Spinner />',
    '',
  ])('does not propose a change with "%s"', async attribute => {
    let code = `${IMPORT}import * as React from 'react'
import { Fragment } from 'react'
${ELEMENT.replace('fallback={<Spinner />}', attribute)}`
    let { mutants, skipped } = await listMutants({ ...OPTIONS, code })
    expect(
      [...mutants, ...skipped!].some(change => change.mutator === ID),
    ).toBe(false)
  })

  it.each([
    '<> </>',
    '<>{0}</>',
    '<>{...items}</>',
    '<>Loading</>',
    '<Fragment>{spinner}</Fragment>',
    '<Fragment key="spinner" />',
    '<Fragment children={<Spinner />} />',
    '<Fragment {...props} />',
    '<UI.Fragment />',
    "' '",
    '0',
    'void load()',
    '` `',
    `\`\${count}\``,
    'ready && <></>',
    '!isReady() && <></>',
    '!ready && <> </>',
  ])('empties the fallback %s that can render content', async expression => {
    let code = `${IMPORT}import { Fragment } from 'react'\n${ELEMENT.replace('<Spinner />', expression)}`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace(expression, 'null')])
  })

  it.each([
    ['"Loading chart…"', '""'],
    ["'Loading'", "''"],
    ['" "', '""'],
  ])('empties the quoted fallback %s', async (value, empty) => {
    let code = IMPORT + ELEMENT.replace('{<Spinner />}', value)
    let { diagnostics, mutants } = await listMutants({ ...OPTIONS, code })

    expect(diagnostics).toStrictEqual([])
    expect(mutants.filter(change => change.mutator === ID)).toMatchObject([
      { code: code.replace(value, empty), replacement: empty, original: value },
    ])
  })

  it.each(['"Fish &amp; chips"', '"Loading&#8230;"', String.raw`"C:\temp"`])(
    'leaves the quoted fallback %s that Mootant cannot switch',
    async value => {
      let code = IMPORT + ELEMENT.replace('{<Spinner />}', value)
      let { diagnostics, mutants, skipped } = await listMutants({
        ...OPTIONS,
        code,
      })

      expect(diagnostics).toStrictEqual([])
      expect(
        [...mutants, ...skipped!].some(change => change.mutator === ID),
      ).toBe(false)
    },
  )

  it.each(['example.tsx', 'example.jsx'])(
    'places changes inside a host element, a condition and a map in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: `${IMPORT}<main>
          ${ELEMENT}
          {show && ${ELEMENT}}
          {items.map(item => <Suspense key={item} fallback={spinner}><Chart /></Suspense>)}
        </main>`,
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })
      expect(mutants).toMatchObject([
        { original: '<Spinner />', replacement: 'null', line: 3 },
        { original: '<Spinner />', replacement: 'null', line: 4 },
        { original: 'spinner', replacement: 'null', line: 5 },
      ])
    },
  )

  it('ignores a fallback on the line after a JSX comment', async () => {
    let { ignored, mutants } = await listMutants({
      ...OPTIONS,
      code: `${IMPORT}<main>
        {/* mootant-ignore-next-line react/suspense-fallback: checked elsewhere */}
        ${ELEMENT}
      </main>`,
    })
    expect(ignored).toMatchObject([{ original: '<Spinner />', mutator: ID }])
    expect(mutants.some(change => change.mutator === ID)).toBe(false)
  })

  it.each([
    '<Suspense fallback={<Spinner />} />',
    '<Suspense fallback={<Spinner />} children />',
    '<Suspense fallback={<Spinner />} children="static" />',
    '<Suspense fallback={<Spinner />} children={<p>Static</p>} />',
    '<Suspense fallback={<Spinner />} children={<Chart />}>Static</Suspense>',
    '<Suspense fallback={<Spinner />} children={<Chart />}> </Suspense>',
    ELEMENT.replace('<Chart />', '<div children={<Chart />}>{null}</div>'),
    ELEMENT.replace(
      '<Chart />',
      '<div children={<Suspense><Chart /></Suspense>} />',
    ),
    ELEMENT.replace('<Chart />', '{<><p>Static</p></>}'),
    ELEMENT.replace('<Chart />', ' '.repeat(3)),
    ELEMENT.replace('<Chart />', '<p>Static {1}</p>'),
    ELEMENT.replace(
      '<Chart />',
      '<><my-label title={title}>{/* empty */}</my-label></>',
    ),
    ELEMENT.replace('<Chart />', '<React.Suspense><Chart /></React.Suspense>'),
    ELEMENT.replace(
      '<Chart />',
      '<React.Fragment><Suspense><Chart /></Suspense></React.Fragment>',
    ),
    ELEMENT.replace('<Chart />', '<div {...props}>Static</div>'),
    '<Suspense fallback={<Spinner />} {...props}>Static</Suspense>',
    '<Suspense fallback={<Spinner />} {...props} children={<p>Static</p>} />',
    '<Suspense fallback="Loading">Static</Suspense>',
  ])('skips a boundary with no suspending child in %s', async element => {
    let { mutants, skipped } = await listMutants({
      ...OPTIONS,
      code: `${IMPORT}import * as React from 'react'\n${element}`,
    })

    expect(mutants.some(change => change.mutator === ID)).toBe(false)
    expect(skipped!.filter(change => change.mutator === ID)).toMatchObject([
      {
        reason:
          'nothing in the boundary can suspend outside a nested Suspense boundary, so this fallback never shows',
        rule: 'react/no-suspending-child',
        category: 'equivalent',
        heuristic: true,
        by: null,
      },
    ])
  })

  it.each([
    '<Header /><Suspense><Chart /></Suspense>',
    '{children}',
    '{...children}',
    '<div><Chart /></div>',
    '<div children={<Chart />} />',
    '<div children={children} />',
    '<div children=<Chart /> />',
    '<div children={<> <Chart /> </>} />',
    '<div children={(<Chart /> as ReactNode)}>{/* empty */}</div>',
    '<><Chart /></>',
    '<UI.Panel />',
    '<div className="content" {...props} />',
    '<div children="static" {...props} />',
  ])('keeps the fallback change when %s might suspend', async children => {
    let code = IMPORT + ELEMENT.replace('<Chart />', children)
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('<Spinner />', 'null')])
  })

  it.each([
    '<Suspense fallback={<Spinner />} children={<Lazy />} />',
    '<Suspense fallback={<Spinner />} children={<Lazy />}>\n </Suspense>',
    '<Suspense fallback={<Spinner />} children={children}></Suspense>',
  ])('reads the children prop in %s', async element => {
    let code = IMPORT + element
    let { mutants } = await listMutants({ ...OPTIONS, code })

    expect(mutants.find(change => change.mutator === ID)).toMatchObject({
      code: code.replace('<Spinner />', 'null'),
    })
  })

  it.each([
    '<Suspense fallback={<Spinner />} {...props} />',
    '<Suspense fallback={<Spinner />} children={<p>Static</p>} {...props} />',
    '<Suspense fallback={<Spinner />} {...props}>{/* children */}</Suspense>',
    '<Suspense fallback={<Spinner />}><React.Fragment {...props} /></Suspense>',
  ])(
    'keeps the fallback change when a spread may pass children in %s',
    async element => {
      let code = `${IMPORT}import * as React from 'react'
export const Lazy = (props: object) => ${element}`
      let { mutants, skipped } = await listMutants({ ...OPTIONS, code })

      expect(mutants.filter(change => change.mutator === ID)).toMatchObject([
        { code: code.replace('<Spinner />', 'null') },
      ])
      expect(skipped!.filter(change => change.mutator === ID)).toStrictEqual([])
    },
  )

  it('keeps a conditional fallback with two nonempty branches alongside core changes', async () => {
    let expression = 'slow ? <Spinner size={2} /> : <p>Wait</p>'
    let { mutants } = await listMutants({
      ...OPTIONS,
      code: IMPORT + ELEMENT.replace('<Spinner />', expression),
    })
    expect(mutants.find(change => change.mutator === ID)).toMatchObject({
      original: expression,
      replacement: 'null',
    })
    expect(mutants.some(change => change.original === '2')).toBe(true)
    expect(mutants.some(change => change.mutator === 'condition')).toBe(true)
  })

  it.each([
    {
      expression: 'slow ? null : <Spinner />',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'slow ? <Spinner /> : (undefined as any)',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: '!slow && <Spinner />',
      edits: ['<Spinner />', '!slow'],
      mutator: 'logical-operator',
    },
    {
      expression: 'isSlow() ? null : <Spinner />',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: '!list.includes(item) ? <Spinner /> : null',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'Boolean(slow) && <Spinner />',
      edits: ['<Spinner />', 'Boolean(slow)'],
      mutator: 'logical-operator',
    },
    {
      expression: 'slow ? <></> : <Spinner />',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'slow ? <Spinner /> : false',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'isSlow?.() ? null : <Spinner />',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: '!list?.includes(item) ? <Spinner /> : null',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'Object.keys?.(items) ? null : <Spinner />',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'state?.ready ? <Spinner /> : null',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
    {
      expression: 'slow ? <Spinner /> : ``',
      edits: ['true', 'false'],
      mutator: 'condition',
    },
  ])(
    'leaves $expression to $mutator while it is active',
    async ({ expression, mutator, edits }) => {
      let element = ELEMENT.replace('<Spinner />', expression)
      let code = IMPORT + element
      let test = expression.split(' ', 1)[0]!
      let { mutants, skipped } = await listMutants({ ...OPTIONS, code })
      expect(skipped!.find(change => change.mutator === ID)).toMatchObject({
        reason: `the built-in ${mutator} mutant at ${test} already empties this fallback`,
        by: { column: element.indexOf(test) + 1, mutator, line: 2 },
        rule: 'react/conditional-fallback',
        category: 'subsumed',
        original: expression,
        heuristic: false,
      })
      expect(mutants.some(change => change.mutator === ID)).toBe(false)
      expect(
        mutants
          .filter(change => change.mutator === mutator)
          .map(change => change.replacement)
          .toSorted(),
      ).toStrictEqual(edits.toSorted())

      let disabled = await listMutants({
        ...OPTIONS,
        mutators: { ...MUTATORS, [mutator]: 'off' },
        code,
      })
      let ignored = await listMutants({
        ...OPTIONS,
        code: `${IMPORT}// mootant-ignore-next-line ${mutator}: tested elsewhere\n${element}`,
      })
      for (let result of [disabled, ignored]) {
        expect(
          result.mutants.find(change => change.mutator === ID),
        ).toMatchObject({
          original: expression,
          replacement: 'null',
        })
      }
    },
  )

  it.each([
    'slow && <Spinner />',
    'items.length && <Spinner />',
    'items.length > 0 && <Spinner />',
    'slow && fast ? <Spinner /> : null',
    'items.length > 0 ? <Spinner /> : null',
    'true ? <Spinner /> : null',
    '!slow && (fast && <Spinner />)',
    'Object.keys(items) ? null : <Spinner />',
    'slow ? <> </> : <Spinner />',
  ])('keeps %s without a guaranteed empty core mutant', async expression => {
    let code = IMPORT + ELEMENT.replace('<Spinner />', expression)
    let { mutants } = await listMutants({ ...OPTIONS, code })

    expect(mutants.find(change => change.mutator === ID)).toMatchObject({
      original: expression,
      replacement: 'null',
    })
  })

  it.each(['undefined', 'slow ? undefined : <Spinner />'])(
    'treats a local undefined in %s as a value',
    async expression => {
      let code = `${IMPORT}const undefined = <Placeholder />; ${ELEMENT.replace('<Spinner />', expression)}`
      let { mutants } = await listMutants({ ...OPTIONS, code })

      expect(mutants.find(change => change.mutator === ID)).toMatchObject({
        original: expression,
        replacement: 'null',
      })
    },
  )

  it('leaves a typed boolean guard to a logical drop', async () => {
    let expression = 'slow && <Spinner />'
    let code = `${IMPORT}declare const slow: boolean; ${ELEMENT.replace('<Spinner />', expression)}`
    let { mutants, skipped } = await listMutants({ ...OPTIONS, code })
    expect(mutants).toContainEqual(
      expect.objectContaining({
        mutator: 'logical-operator',
        replacement: 'slow',
      }),
    )
    expect(skipped!.find(change => change.mutator === ID)).toMatchObject({
      by: { mutator: 'logical-operator' },
      rule: 'react/conditional-fallback',
    })
  })

  it.each(['recommended', 'strict'])(
    'empties a quoted placeholder of a lazy chart in %s',
    async preset => {
      let element = '<Suspense fallback="Loading chart…"><Chart /></Suspense>'
      let code = `import { Suspense, lazy } from 'react'
const Chart = lazy(() => import('./chart'))
export const Report = () => ${element}`
      let { mutants, skipped } = await listMutants({
        ...OPTIONS,
        extends: [preset],
        code,
      })

      expect(mutants.filter(change => change.mutator === ID)).toMatchObject([
        { original: '"Loading chart…"', replacement: '""' },
      ])
      expect(preset === 'strict' ? mutants : skipped).toContainEqual(
        expect.objectContaining({ mutator: 'return-value', original: element }),
      )
    },
  )

  it('keeps a fallback that returns a literal without any return-value mutant', async () => {
    let code = `${IMPORT}const Spinner = () => 'Loading'; ${ELEMENT}`
    let { mutants } = await listMutants({
      ...OPTIONS,
      mutators: { ...MUTATORS, 'return-value': 'on' },
      extends: [],
      code,
    })

    expect(mutants).toMatchObject([{ replacement: 'null', mutator: ID }])
  })

  it.each(['recommended', 'strict'])(
    'checks whether a nested change can displace return-value in %s',
    async preset => {
      let result = '<div style={{margin:8}}>Loading</div>'
      let { mutants } = await listMutants({
        ...OPTIONS,
        code: `${IMPORT}const Spinner = () => ${result}; ${ELEMENT}`,
        extends: [preset],
      })
      expect(mutants.some(change => change.mutator === ID)).toBe(
        preset === 'recommended',
      )
      expect(mutants.some(change => change.mutator === 'return-value')).toBe(
        preset === 'strict',
      )
    },
  )

  it.each([
    ['function Spinner() { return <progress /> }', '<progress />'],
    ['const Spinner = () => <progress />', '<progress />'],
    ['const Spinner = function () { return (<progress />) }', '<progress />'],
    ['const Spinner = () => <Box>Loading</Box>', '<Box>Loading</Box>'],
    ['const Spinner = () => <p>…</p>', '<p>…</p>'],
    ['const Spinner = () => <p>&hellip;</p>', '<p>&hellip;</p>'],
  ])(
    'leaves a private fallback to return-value in %s',
    async (declaration, original) => {
      let code = `${IMPORT}${declaration}; ${ELEMENT}`
      let { mutants, skipped } = await listMutants({ ...OPTIONS, code })
      expect(mutants).toContainEqual(
        expect.objectContaining({
          replacement: 'undefined',
          mutator: 'return-value',
          original,
        }),
      )
      expect(skipped!.find(change => change.mutator === ID)).toMatchObject({
        reason:
          'return-value in Spinner already renders nothing in the only place where Spinner is used',
        rule: 'react/single-use-fallback',
        by: { mutator: 'return-value' },
        original: '<Spinner />',
        category: 'subsumed',
        heuristic: true,
      })
      expect(mutants.some(change => change.mutator === ID)).toBe(false)

      let disabled = await listMutants({
        ...OPTIONS,
        mutators: { ...MUTATORS, 'return-value': 'off' },
        code,
      })
      expect(
        disabled.mutants.find(change => change.mutator === ID),
      ).toMatchObject({
        original: '<Spinner />',
        replacement: 'null',
      })
    },
  )

  it.each([
    { preset: 'recommended', text: 'Loading', setting: 'on', runs: true },
    {
      text: '\n  Loading…\n',
      preset: 'recommended',
      setting: 'on',
      runs: true,
    },
    { preset: 'recommended', text: 'Loading', setting: 'off', runs: false },
    { preset: 'strict', text: 'Loading', setting: 'on', runs: false },
  ] as const)(
    'runs one of the fallback and the return around $text in $preset with jsx-element $setting',
    async ({ setting, preset, text, runs }) => {
      let element = `<p>${text}</p>`
      let { mutants } = await listMutants({
        ...OPTIONS,
        code: `${IMPORT}const Spinner = () => ${element}; ${ELEMENT}`,
        mutators: { ...MUTATORS, 'jsx-element': setting },
        extends: [preset],
      })
      expect(mutants.some(change => change.mutator === ID)).toBe(runs)
      expect(
        mutants.some(
          change =>
            change.mutator === 'return-value' && change.original === element,
        ),
      ).toBe(!runs)
    },
  )

  it('leaves the fallback to the return around an ignored text', async () => {
    let { mutants, ignored } = await listMutants({
      ...OPTIONS,
      code: `${IMPORT}const Spinner = () => <p // mootant-ignore-next-line jsx-element
>Loading</p>; ${ELEMENT}`,
    })
    expect(ignored).toMatchObject([{ mutator: 'jsx-element' }])
    expect(mutants.some(change => change.mutator === ID)).toBe(false)
    expect(mutants).toContainEqual(
      expect.objectContaining({
        replacement: 'undefined',
        mutator: 'return-value',
      }),
    )
  })

  it.each([
    'export function Spinner() { return <progress /> }',
    'function Spinner() { return <progress /> } export { Spinner }',
    'function Spinner() { return <progress /> } <Spinner />',
    'function Spinner() { return <progress /> } <Spinner.Text />',
    'function Spinner() { if (slow) return <p>Wait</p>; return <progress /> }',
    "import Spinner from './spinner'",
    'function Spinner() { return }',
    'const Spinner = memo(Indicator)',
    'let Spinner = () => <progress />',
    'const Spinner = () => <p>{count + 1}</p>',
    'function* Spinner() { return <progress /> }',
    'const undefined = <div />; const Spinner = () => <progress />',
  ])('keeps the fallback change with %s', async declaration => {
    let code = `${IMPORT}${declaration}; ${ELEMENT}`
    let { mutants } = await listMutants({ ...OPTIONS, code })
    expect(mutants.find(change => change.mutator === ID)).toMatchObject({
      original: '<Spinner />',
      replacement: 'null',
    })
  })

  it('keeps a fallback that shadows a private component', async () => {
    let code = `${IMPORT}function Spinner() { return <progress /> }
function Page({ Spinner }) { return ${ELEMENT} }`
    let { mutants } = await listMutants({ ...OPTIONS, code })
    expect(mutants.find(change => change.mutator === ID)).toMatchObject({
      original: '<Spinner />',
      replacement: 'null',
    })
  })

  it('counts the shared fallback of error and Suspense boundaries twice', async () => {
    let code = `${IMPORT}import { ErrorBoundary } from 'react-error-boundary'
function Spinner() { return <progress /> }
<ErrorBoundary fallback={<Spinner />}>${ELEMENT}</ErrorBoundary>`
    let { mutants } = await listMutants({
      ...OPTIONS,
      mutators: { ...MUTATORS, 'react/error-boundary': 'on' },
      code,
    })
    expect(
      mutants
        .filter(change => change.original === '<Spinner />')
        .map(change => change.mutator),
    ).toStrictEqual(['react/error-boundary', ID])
  })

  it.each([
    { preset: 'recommended', element: REPORT, page: 'Report', child: 'Chart' },
    { preset: 'strict', element: REPORT, page: 'Report', child: 'Chart' },
    { preset: 'recommended', element: ARTIST, child: 'Albums', page: 'Artist' },
    { preset: 'strict', element: ARTIST, child: 'Albums', page: 'Artist' },
  ])(
    'keeps the lazy import and checks solitary in $page under $preset',
    async ({ element, preset, child, page }) => {
      let load = `import('./${child.toLowerCase()}')`
      let fallback = `<p>Loading ${child.toLowerCase()}</p>`
      let code = `import { Suspense, lazy } from 'react'
const ${child} = lazy(() => ${load})
export function ${page}() {
  return (
    ${element}
  )
}`
      let { mutants, skipped } = await listMutants({
        ...OPTIONS,
        extends: [preset],
        code,
      })
      expect(skipped!.filter(change => change.mutator === ID)).toMatchObject(
        page === 'Artist' ?
          [
            {
              rule: 'react/no-suspending-child',
              original: '<p>Loading page</p>',
              replacement: 'null',
            },
          ]
        : [],
      )
      expect(
        mutants.filter(change => change.original === fallback),
      ).toMatchObject([
        { mutator: 'jsx-element', replacement: '<p></p>' },
        { replacement: 'null', mutator: ID },
      ])
      expect(mutants.filter(change => change.mutator === ID)).toHaveLength(1)
      expect(mutants.find(change => change.original === load)).toMatchObject({
        replacement: 'undefined',
        mutator: 'return-value',
      })
      let removal = { replacement: 'undefined', mutator: 'return-value' }
      expect(
        skipped!.filter(change => change.original === element),
      ).toMatchObject(
        preset === 'recommended' ?
          [{ ...removal, by: { mutator: 'jsx-element' }, rule: 'solitary' }]
        : [],
      )
      expect(
        mutants.filter(change => change.original === element),
      ).toMatchObject(preset === 'strict' ? [removal] : [])
    },
  )
})
