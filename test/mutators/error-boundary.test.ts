import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/error-boundary': 'on' } as const
const OPTIONS = {
  extends: ['recommended'],
  filename: 'example.tsx',
  plugins: { react },
  mutators: MUTATORS,
  skipped: true,
}

const IMPORT = "import { ErrorBoundary } from 'react-error-boundary'\n"
const CLASS = 'class ErrorBoundary { componentDidCatch() {} }\n'
const BOUNDARY = `class ErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}`

const FALLBACK = '<p>Widget failed</p>'
const OPEN = `<ErrorBoundary fallback={${FALLBACK}}>`
const ELEMENT = `${OPEN}{widget}</ErrorBoundary>`
const MAIN = `<main>
      <h1>Dashboard</h1>
      ${ELEMENT}
    </main>`
const DASHBOARD = `export function Dashboard({ widget }: { widget: React.ReactNode }) {
  return (
    ${MAIN}
  )
}`

describe.concurrent('errorBoundary', () => {
  it.each([
    IMPORT,
    BOUNDARY,
    `export ${BOUNDARY}`,
    `export default ${BOUNDARY}`,
    'class ErrorBoundary { componentDidCatch() {} }',
    'class ErrorBoundary { componentDidCatch = log }',
    "class ErrorBoundary { 'componentDidCatch'() {} }",
    'class ErrorBoundary { static getDerivedStateFromError = () => ({ failed: true }) }',
  ])('removes the boundary and empties the fallback in %s', async prefix => {
    let code = `${prefix}\nfunction Page() { return ${ELEMENT} }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        code.replace(ELEMENT, '<>{widget}</>'),
        code.replace(FALLBACK, 'null'),
      ].toSorted(),
    )
  })

  it.each(['ErrorBoundary', "'ErrorBoundary'"])(
    'reads an import alias of %s',
    async name => {
      let code = `import { useErrorBoundary, ${name} as Guard } from 'react-error-boundary'
<Guard fallback={<ErrorMessage />}><Widget /></Guard>`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual(
        [
          code.replace(
            '<Guard fallback={<ErrorMessage />}><Widget /></Guard>',
            '<><Widget /></>',
          ),
          code.replace('<ErrorMessage />', 'null'),
        ].toSorted(),
      )
    },
  )

  it.each([
    'function Page() { return _ }',
    '<main>Title _</main>',
    '<>Title _</>',
    '<div>{show && _}</div>',
    'items.map(item => <li key={item}>_</li>)',
    '<Page aside={_} />',
    '<Page aside=_ />',
  ])('keeps the surrounding JSX in %s', async template => {
    let code =
      IMPORT +
      template.replace('_', '<ErrorBoundary><Widget /></ErrorBoundary>')
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      IMPORT + template.replace('_', '<><Widget /></>'),
    ])
  })

  it('recognizes a locally declared class instead of a shadowed import', async () => {
    let code = `import ErrorBoundary from './other'; function App() { class ErrorBoundary { componentDidCatch() {} } return ${ELEMENT} }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual(
      [
        code.replace(ELEMENT, '<>{widget}</>'),
        code.replace(FALLBACK, 'null'),
      ].toSorted(),
    )
  })

  it('keeps a keyed boundary and empties its fallback', async () => {
    let code = `${
      IMPORT
    }items.map(item => <ErrorBoundary key={item} fallback={<li>Oops</li>}><li>{item}</li></ErrorBoundary>)`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('<li>Oops</li>', 'null')])
  })

  it('keeps parenthesized fallback values in parentheses', async () => {
    let code = `${
      IMPORT
    }<ErrorBoundary fallback={(<p>Oops</p>)}><Widget /></ErrorBoundary>`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toContain(code.replace('(<p>Oops</p>)', '(null)'))
  })

  it('changes nested boundaries independently', async () => {
    let inner = '<ErrorBoundary fallback={<Inner />}><Widget /></ErrorBoundary>'
    let outer = `<ErrorBoundary fallback={<Outer />}><Header />${inner}</ErrorBoundary>`
    let code = IMPORT + outer
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        `${IMPORT}<><Header />${inner}</>`,
        code.replace(inner, '<><Widget /></>'),
        code.replace('<Inner />', 'null'),
        code.replace('<Outer />', 'null'),
      ].toSorted(),
    )
  })

  it.each(['example.tsx', 'example.jsx'])(
    'focuses the opening tag inside main in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: IMPORT + MAIN,
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          focus: { replacement: '<>', original: OPEN, column: 7, line: 4 },
          replacement: '<>{widget}</>',
          original: ELEMENT,
        },
        { replacement: 'null', original: FALLBACK },
      ])
      expect(mutants[1]!.focus).toBeUndefined()
    },
  )

  it.each([
    "import * as Boundaries from 'react-error-boundary'; <Boundaries.ErrorBoundary fallback={message}>{widget}</Boundaries.ErrorBoundary>",
    `import type { ErrorBoundary } from 'react-error-boundary'; ${ELEMENT}`,
    `import { type ErrorBoundary } from 'react-error-boundary'; ${ELEMENT}`,
    `import { ErrorBoundary } from './boundary'; ${ELEMENT}`,
    `import { ErrorBoundary } from 'other'; ${ELEMENT}`,
    `import ErrorBoundary from 'react-error-boundary'; ${ELEMENT}`,
    `const ErrorBoundary = class { componentDidCatch() {} }; ${ELEMENT}`,
    `class ErrorBoundary { getDerivedStateFromError() {} } ${ELEMENT}`,
    `class ErrorBoundary { #componentDidCatch() {} } ${ELEMENT}`,
    `class ErrorBoundary { ['componentDidCatch']() {} } ${ELEMENT}`,
    `class ErrorBoundary { static {} } ${ELEMENT}`,
    `${IMPORT}function App(ErrorBoundary) { return ${ELEMENT} }`,
    `${BOUNDARY}function App({ ErrorBoundary }) { return ${ELEMENT} }`,
    `declare class ErrorBoundary { componentDidCatch(): void } ${ELEMENT}`,
    ELEMENT,
  ])('does not recognize the boundary in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })
    expect(mutants).toStrictEqual([])
  })

  it.each([
    'fallback={null}',
    'fallback={null as any}',
    'fallback="Oops"',
    'fallbackRender={() => <Message />}',
    'FallbackComponent={Message}',
    '{...props}',
    'ui:fallback={message}',
    'fallback={<></>}',
    'fallback={<>{null}{false}</>}',
    'fallback={<Fragment />}',
    'fallback={<Fragment>\n  </Fragment>}',
  ])('removes only the wrapper with %s', async attribute => {
    let prefix = `${IMPORT}import { Fragment } from 'react'\n`
    let code = `${prefix}<ErrorBoundary ${attribute}><Widget /></ErrorBoundary>`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([`${prefix}<><Widget /></>`])
  })

  it.each(['undefined', 'false', "''", 'void 0', '<> </>'])(
    'empties the fallback %s that react-error-boundary does not take as null',
    async expression => {
      let element = ELEMENT.replace(FALLBACK, expression)
      let code = IMPORT + element
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual(
        [
          code.replace(element, '<>{widget}</>'),
          code.replace(`{${expression}}`, '{null}'),
        ].toSorted(),
      )
    },
  )

  it.each(['fallback={null}', 'fallback={(null as any)}'])(
    'removes only the wrapper of a class with %s',
    async attribute => {
      let code = `${CLASS}<ErrorBoundary ${attribute}><Widget /></ErrorBoundary>`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual([`${CLASS}<><Widget /></>`])
    },
  )

  it.each(['undefined', 'void 0', '<></>'])(
    'empties the fallback %s that a class boundary may read in its own way',
    async expression => {
      let element = ELEMENT.replace(FALLBACK, expression)
      let code = CLASS + element
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual(
        [
          code.replace(element, '<>{widget}</>'),
          code.replace(`{${expression}}`, '{null}'),
        ].toSorted(),
      )
    },
  )

  it('leaves a boundary alone without a JSX value host', async () => {
    let code = `${IMPORT}delete <ErrorBoundary>{widget}</ErrorBoundary>`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([
    '<Widget />',
    '<div>{widget}</div>',
    '<div children={<Widget />} />',
    '<><Widget /></>',
    '<UI.Panel />',
    '{...widgets}',
    '<form action={search}><button>Search</button></form>',
    '<form><button formAction={save}>Save</button></form>',
    '<form><p><input type="submit" formAction={save} /></p></form>',
    '<canvas ref={draw} />',
    '<input ref={node => node?.focus()} />',
    '<input ref={props.inputRef} />',
    '<div {...props}>Static</div>',
    '<section {...slots} />',
  ])('keeps both changes when %s can throw', async children => {
    let mutants = await listMutations(
      IMPORT + ELEMENT.replace('{widget}', children),
      {
        mutators: MUTATORS,
      },
    )

    expect(mutants).toHaveLength(2)
  })

  it.each([
    '<ErrorBoundary fallback={<Oops />} children={<Widget />} />',
    '<ErrorBoundary fallback={<Oops />} children={widget}></ErrorBoundary>',
    '<ErrorBoundary fallback={<Oops />} children={<Widget />}>{/* empty */}</ErrorBoundary>',
  ])(
    'empties the fallback without losing the children prop in %s',
    async element => {
      let code = IMPORT + element
      let { mutants } = await listMutants({ ...OPTIONS, code })
      expect(
        mutants.filter(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject([{ code: code.replace('<Oops />', 'null') }])
    },
  )

  it('preserves the actual child when it overrides the children prop', async () => {
    let code = `${IMPORT}<ErrorBoundary children={<div />}><Widget /></ErrorBoundary>`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([`${IMPORT}<><Widget /></>`])
  })

  it.each([
    '<p>Static {1}</p>',
    '<Custom-tag title={title}>{/* nothing */}</Custom-tag>',
    '<h1>Page</h1><ErrorBoundary key={item}><Widget /></ErrorBoundary>',
    '',
    ' '.repeat(3),
    '<form action="/search"><button>Search</button></form>',
    '<form action={\'/search\'}><input name="query" /></form>',
    '<form action={`/search`}><button formAction="/save">Save</button></form>',
    '<button formAction={save}>Save</button>',
    '<div action={save}>Static</div>',
    '<input ref={null} />',
    '<h1>Page</h1><ErrorBoundary><canvas ref={draw} /></ErrorBoundary>',
  ])('skips both changes without a throwing child in "%s"', async children => {
    let { skipped } = await listMutants({
      ...OPTIONS,
      code: IMPORT + ELEMENT.replace('{widget}', children),
    })

    let changes = skipped!.filter(
      change => change.mutator === 'react/error-boundary',
    )
    expect(changes).toHaveLength(2)
    for (let change of changes) {
      expect(change).toMatchObject({
        reason:
          'nothing in the boundary can throw outside a nested error boundary, so it never catches an error',
        rule: 'react/no-throwing-child',
        category: 'equivalent',
        heuristic: true,
        by: null,
      })
    }
  })

  it('keeps both changes around a form whose action can throw', async () => {
    let fallback = '<p>There was an error while submitting the form</p>'
    let open = `<ErrorBoundary fallback={${fallback}}>`
    let code = `${IMPORT}export default function Search() {
  function search() {
    throw new Error('search error')
  }
  return (
    ${open}
      <form action={search}>
        <input name="query" />
        <button type="submit">Search</button>
      </form>
    </ErrorBoundary>
  )
}`
    let { mutants } = await listMutants({
      ...OPTIONS,
      filename: 'search.jsx',
      code,
    })

    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject([
      { focus: { replacement: '<>', original: open } },
      { replacement: 'null', original: fallback },
    ])
  })

  it('catches a button action in the boundary around its form', async () => {
    let inner =
      '<ErrorBoundary fallback={<Inner />}><button formAction={save}>Save</button></ErrorBoundary>'
    let code = `${IMPORT}<ErrorBoundary fallback={<Outer />}><form>${inner}</form></ErrorBoundary>`
    let { mutants, skipped } = await listMutants({ ...OPTIONS, code })

    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject([
      { focus: { original: '<ErrorBoundary fallback={<Outer />}>' } },
      { original: '<Outer />', replacement: 'null' },
    ])
    expect(
      skipped!
        .filter(change => change.mutator === 'react/error-boundary')
        .map(change => [
          change.focus?.original ?? change.original,
          change.rule,
        ]),
    ).toStrictEqual([
      ['<ErrorBoundary fallback={<Inner />}>', 'react/no-throwing-child'],
      ['<Inner />', 'react/no-throwing-child'],
    ])
  })

  it('skips both changes around a form that dispatches useActionState', async () => {
    let element = `<ErrorBoundary fallback={<p>Cart failed</p>}>
      <form action={formAction}>
        <button type="submit">Add</button>
      </form>
    </ErrorBoundary>`
    let code = `${IMPORT}import { useActionState } from 'react'
export function AddToCart() {
  const [message, formAction] = useActionState(addToCart, null)
  return (
    ${element}
  )
}`
    let { skipped } = await listMutants({ ...OPTIONS, code })

    expect(
      skipped!
        .filter(change => change.mutator === 'react/error-boundary')
        .map(change => change.rule),
    ).toStrictEqual(['react/no-throwing-child', 'react/no-throwing-child'])
    expect(
      skipped!.filter(change => change.by?.mutator === 'react/error-boundary'),
    ).toStrictEqual([])
  })

  it.each([
    {
      prefix: "import { useActionState } from 'react'",
      hook: 'useActionState',
      prop: 'action',
    },
    {
      prefix: "import { useActionState } from 'react'",
      hook: 'useActionState',
      prop: 'formAction',
    },
    {
      prefix: "import React from 'react'",
      hook: 'React.useActionState',
      prop: 'action',
    },
    {
      prefix: "import { useFormState } from 'react-dom'",
      hook: 'useFormState',
      prop: 'formAction',
    },
    {
      prefix: "import { useState } from 'react'",
      hook: 'useState',
      prop: 'action',
    },
  ])(
    'skips both changes when $hook gives the $prop',
    async ({ prefix, hook, prop }) => {
      let form =
        prop === 'action' ?
          '<form action={save}><button>Add</button></form>'
        : '<form><button formAction={save}>Add</button></form>'
      let code = `${IMPORT}${prefix}
function Cart() {
  const [state, save] = ${hook}(add, null)
  return ${ELEMENT.replace('{widget}', form)}
}`
      let { skipped } = await listMutants({ ...OPTIONS, code })

      expect(
        skipped!
          .filter(change => change.mutator === 'react/error-boundary')
          .map(change => change.rule),
      ).toStrictEqual(['react/no-throwing-child', 'react/no-throwing-child'])
    },
  )

  it.each([
    "import { useActionState } from 'react'\nfunction Cart() { const [save] = useActionState(add, () => {}); return _ }",
    "import { useActionState } from 'react-dom'\nfunction Cart() { const [message, save] = useActionState(add, null); return _ }",
    "import { useFormState } from 'react'\nfunction Cart() { const [message, save] = useFormState(add, null); return _ }",
    "import { useCallback } from 'react'\nfunction Cart() { const save = useCallback(data => add(data), []); return _ }",
  ])(
    'keeps both changes around an action that may throw in %s',
    async template => {
      let code =
        IMPORT +
        template.replace(
          '_',
          ELEMENT.replace(
            '{widget}',
            '<form action={save}><button>Add</button></form>',
          ),
        )
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toHaveLength(2)
    },
  )

  it.each([
    "import { useRef } from 'react'\nfunction Field() { const input = useRef(null); return _ }",
    "import { createRef } from 'react'\nconst input = createRef()\nfunction Field() { return _ }",
    "import React from 'react'\nfunction Field() { let input = React.useRef(null); return _ }",
    "import { useState } from 'react'\nfunction Field() { const [node, input] = useState(null); return _ }",
    "import * as React from 'react'\nfunction Field() { let [, input] = React.useState<Element | null>(null); return _ }",
    "import { useReducer } from 'react'\nfunction Field() { const [state, input] = useReducer(reduce, null); return _ }",
  ])(
    'skips both changes around a ref object or a setter in %s',
    async template => {
      let code =
        IMPORT +
        template.replace(
          '_',
          ELEMENT.replace('{widget}', '<input ref={input} />'),
        )
      let { skipped } = await listMutants({ ...OPTIONS, code })

      expect(
        skipped!
          .filter(change => change.mutator === 'react/error-boundary')
          .map(change => change.rule),
      ).toStrictEqual(['react/no-throwing-child', 'react/no-throwing-child'])
    },
  )

  it.each([
    "import { useRef } from 'react'\nfunction Field({ other }) { let input = useRef(null); input = other; return _ }",
    "import { useRef } from 'react'\nfunction Field() { const { current: input } = useRef(node => node.focus()); return _ }",
    "import { useState } from 'react'\nfunction Field() { const [input] = useState(() => focus); return _ }",
    "import { useState } from 'react'\nfunction Field({ other }) { let [node, input] = useState(null); input = other; return _ }",
    "import { useState } from './state'\nfunction Field() { const [node, input] = useState(null); return _ }",
    "import { useCallback } from 'react'\nfunction Field() { const input = useCallback(node => node.focus(), []); return _ }",
    'function Field({ input }) { return _ }',
    'function Field() { const { input } = useRefs(); return _ }',
    'function Field() { const input = other; return _ }',
  ])(
    'keeps both changes around a ref that may be a callback in %s',
    async template => {
      let code =
        IMPORT +
        template.replace(
          '_',
          ELEMENT.replace('{widget}', '<input ref={input} />'),
        )
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toHaveLength(2)
    },
  )

  it.each([
    '<ErrorBoundary fallback={<p>Failed</p>} {...props} />',
    '<ErrorBoundary fallback={<p>Failed</p>} {...props}></ErrorBoundary>',
    '<ErrorBoundary fallback={<p>Failed</p>} {...props}>{/* children */}</ErrorBoundary>',
    '<ErrorBoundary {...props} children={children} fallback={<p>Failed</p>}>\n</ErrorBoundary>',
  ])(
    'empties only the fallback when the children may come from a spread in %s',
    async element => {
      let code = `${IMPORT}export const Safe = (props: object) => ${element}`
      let { mutants, skipped } = await listMutants({ ...OPTIONS, code })

      expect(
        mutants.filter(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject([{ original: '<p>Failed</p>', replacement: 'null' }])
      expect(
        skipped!.filter(change => change.mutator === 'react/error-boundary'),
      ).toStrictEqual([])
    },
  )

  it('skips only the fallback for a self-closing boundary', async () => {
    let { skipped } = await listMutants({
      ...OPTIONS,
      code: `${IMPORT}<ErrorBoundary fallback={<Failed />} />`,
    })

    expect(
      skipped!.filter(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject([
      { rule: 'react/no-throwing-child', original: '<Failed />' },
    ])
  })

  it('checks children before skipping a private class or a conditional fallback', async () => {
    let { skipped } = await listMutants({
      ...OPTIONS,
      code: `${BOUNDARY}
        <ErrorBoundary fallback={show && <Message />}>
          <p>Static</p>
        </ErrorBoundary>`,
    })

    expect(
      skipped!
        .filter(change => change.mutator === 'react/error-boundary')
        .map(change => change.rule),
    ).toStrictEqual(['react/no-throwing-child', 'react/no-throwing-child'])
  })

  it.each([
    { expression: 'compact ? null : <ErrorMessage />', test: 'compact' },
    { expression: 'show ? <ErrorMessage /> : (null as any)', test: 'show' },
    {
      expression: 'isCompact() ? null : <ErrorMessage />',
      test: 'isCompact()',
    },
    {
      expression: 'isCompact?.() ? null : <ErrorMessage />',
      test: 'isCompact?.()',
    },
    { expression: 'compact ? <></> : <ErrorMessage />', test: 'compact' },
    {
      expression: 'show ? <ErrorMessage /> : null',
      prefix: CLASS,
      test: 'show',
    },
  ])(
    'leaves $expression to condition only while it is active',
    async ({ prefix = IMPORT, expression, test }) => {
      let mutator = 'condition'
      let code = prefix + ELEMENT.replace(FALLBACK, expression)
      let { mutants, skipped } = await listMutants({ ...OPTIONS, code })
      expect(
        skipped!.find(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject({
        reason: `the built-in ${mutator} mutant at ${test} already empties this fallback`,
        by: { column: OPEN.indexOf(FALLBACK) + 1, mutator, line: 2 },
        rule: 'react/conditional-fallback',
        category: 'subsumed',
        original: expression,
        heuristic: false,
      })
      expect(
        mutants.filter(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject([{ replacement: '<>{widget}</>' }])

      let result = await listMutants({
        ...OPTIONS,
        mutators: { ...MUTATORS, [mutator]: 'off' },
        code,
      })
      expect(result.mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'react/error-boundary',
          original: expression,
          replacement: 'null',
        }),
      )
    },
  )

  it.each([
    'compact ? <Short /> : <Long />',
    'status || <Message />',
    'items.length && <Message />',
    'verbose && <Message />',
    '!!verbose && <Message />',
    '<UI.Message />',
    'compact ? false : <Message />',
    "compact ? <Message /> : ''",
    'compact ? undefined : <Message />',
  ])('keeps the fallback change for %s', async expression => {
    let { mutants } = await listMutants({
      ...OPTIONS,
      code: IMPORT + ELEMENT.replace(FALLBACK, expression),
    })
    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toHaveLength(2)
  })

  it.each([
    '!!verbose && <Message />',
    'compact ? <></> : <Message />',
    'compact ? undefined : <Message />',
  ])('keeps the fallback change of a class for %s', async expression => {
    let { mutants } = await listMutants({
      ...OPTIONS,
      code: CLASS + ELEMENT.replace(FALLBACK, expression),
    })
    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toHaveLength(2)
  })

  it('keeps the fallback when the core condition mutant is ignored', async () => {
    let { mutants } = await listMutants({
      ...OPTIONS,
      code: `${IMPORT}// mootant-ignore-next-line condition: covered elsewhere
<ErrorBoundary fallback={compact ? null : <Message />}>{widget}</ErrorBoundary>`,
    })

    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject([
      { replacement: '<>{widget}</>' },
      { original: 'compact ? null : <Message />', replacement: 'null' },
    ])
  })

  it.each([
    'function Failed() { return <Alert>Oops</Alert> }',
    'const Failed = () => <Alert>Oops</Alert>',
    'const Failed = function () { return (<Alert>Oops</Alert>) }',
    'function Failed() { function inner() { return 1 } return <Alert>Oops</Alert> }',
  ])(
    'leaves the only use of the fallback to return-value in %s',
    async declaration => {
      let code = `${IMPORT}${declaration}; ${ELEMENT.replace(FALLBACK, '<Failed />')}`
      let { mutants, skipped } = await listMutants({ ...OPTIONS, code })
      expect(
        skipped!.find(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject({
        reason:
          'return-value in Failed already renders nothing in the only place where Failed is used',
        rule: 'react/single-use-fallback',
        by: { mutator: 'return-value' },
        original: '<Failed />',
        category: 'subsumed',
        heuristic: true,
      })
      expect(mutants).toContainEqual(
        expect.objectContaining({
          original: '<Alert>Oops</Alert>',
          replacement: 'undefined',
          mutator: 'return-value',
        }),
      )
      expect(
        mutants.filter(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject([{ replacement: '<>{widget}</>' }])

      let result = await listMutants({
        ...OPTIONS,
        mutators: { ...MUTATORS, 'return-value': 'off' },
        code,
      })
      expect(result.mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'react/error-boundary',
          original: '<Failed />',
          replacement: 'null',
        }),
      )
    },
  )

  it.each([
    'function Failed() { return <p>Oops</p> }',
    'export function Failed() { return <Alert>Oops</Alert> }',
    'export const Failed = () => <Alert>Oops</Alert>',
    'function Failed() { return <Alert>Oops</Alert> } export { Failed }',
    'function Failed() { return <Alert>Oops</Alert> } <Failed />',
    'function Failed() { if (compact) return null; return <Alert>Oops</Alert> }',
    'function Failed() { return }',
    'function Failed() {\n // mootant-ignore-next-line return-value\n return <Alert>Oops</Alert> }',
    'let Failed = () => <Alert>Oops</Alert>',
    'const Failed = memo(Message)',
    "import { Failed } from './message'",
  ])(
    'keeps the fallback without a unique active return in %s',
    async declaration => {
      let code = `${IMPORT}${declaration}; ${ELEMENT.replace(FALLBACK, '<Failed />')}`
      let { mutants } = await listMutants({ ...OPTIONS, code })
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'react/error-boundary',
          original: '<Failed />',
          replacement: 'null',
        }),
      )
    },
  )

  it('leaves disabling a private boundary to its true flag', async () => {
    let { mutants, skipped } = await listMutants({
      ...OPTIONS,
      code: `${BOUNDARY}\n${DASHBOARD}`,
    })

    expect(
      skipped!.find(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject({
      reason:
        'true → false in getDerivedStateFromError already turns off ErrorBoundary, which is used only here',
      by: { mutator: 'boolean-literal', column: 22, line: 7 },
      rule: 'react/single-use-class',
      focus: { original: OPEN },
      category: 'subsumed',
      heuristic: true,
    })
    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject([{ replacement: 'null', original: FALLBACK }])
  })

  it('finds the active flag in a static class field', async () => {
    let { skipped } = await listMutants({
      ...OPTIONS,
      code: `class ErrorBoundary {
        static getDerivedStateFromError = () => ({ ...state, count, ok: false, failed: true })
      }
      ${ELEMENT}`,
    })

    expect(
      skipped!.find(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject({
      by: { mutator: 'boolean-literal', line: 2 },
      rule: 'react/single-use-class',
    })
  })

  it.each([
    `export ${BOUNDARY}`,
    `export default ${BOUNDARY}`,
    `${BOUNDARY} export { ErrorBoundary }`,
    `${BOUNDARY} export const Guard = ErrorBoundary`,
    `${BOUNDARY} <ErrorBoundary />`,
    BOUNDARY.replace(
      'return { failed: true }',
      '// mootant-ignore-next-line boolean-literal: test\n    return { failed: true }',
    ),
    BOUNDARY.replace('return { failed: true }', 'return errorState'),
    BOUNDARY.replace('return { failed: true }', 'return'),
    'class ErrorBoundary { componentDidCatch() {} }',
  ])(
    'removes the boundary without a unique active class mutant in %s',
    async declaration => {
      let { mutants } = await listMutants({
        ...OPTIONS,
        code: `${declaration}\n${DASHBOARD}`,
      })
      expect(
        mutants.find(change => change.mutator === 'react/error-boundary')
          ?.focus,
      ).toMatchObject({
        replacement: '<>',
        original: OPEN,
      })
    },
  )

  it.each([
    OPEN,
    `<ErrorBoundary\n        // mootant-ignore-next-line react/error-boundary: tested elsewhere\n        fallback={${FALLBACK}}>`,
  ])('ignores both changes covered by comments on %s', async opening => {
    let code =
      IMPORT +
      DASHBOARD.replace(
        OPEN,
        `{/* mootant-ignore-next-line react/error-boundary: tested elsewhere */}\n      ${opening}`,
      )
    let { mutants, ignored } = await listMutants({
      ...OPTIONS,
      mutators: { ...MUTATORS, 'jsx-element': 'off' },
      code,
    })
    expect(ignored.map(change => change.mutator)).toStrictEqual([
      'react/error-boundary',
      'react/error-boundary',
    ])
    expect(
      mutants.some(change => change.mutator === 'react/error-boundary'),
    ).toBe(false)
    expect(
      mutants.find(change => change.original.startsWith('<main>'))?.mutator,
    ).toBe('return-value')
  })

  it('keeps the fallback below an ignored opening tag', async () => {
    let code =
      IMPORT +
      DASHBOARD.replace(
        OPEN,
        `{/* mootant-ignore-next-line react/error-boundary: tested elsewhere */}\n      <ErrorBoundary\n        fallback={${FALLBACK}}>`,
      )
    let { ignored, mutants, skipped } = await listMutants({
      ...OPTIONS,
      mutators: { ...MUTATORS, 'jsx-element': 'off' },
      code,
    })
    expect(ignored.map(change => change.mutator)).toStrictEqual([
      'react/error-boundary',
    ])
    expect(
      mutants.filter(change => change.mutator === 'react/error-boundary'),
    ).toMatchObject([{ replacement: 'null', original: FALLBACK }])
    expect(
      skipped!.find(change => change.original.startsWith('<main>')),
    ).toMatchObject({
      by: { mutator: 'react/error-boundary' },
      rule: 'solitary',
    })
  })

  it.each(['recommended', 'strict'])(
    'preserves the core mutants of Dashboard in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...OPTIONS,
        code: `export ${BOUNDARY}\n${DASHBOARD}`,
        extends: [preset],
      })
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/error-boundary',
          rule: 'duplicate',
        }),
      )
      expect(
        mutants.filter(change => change.mutator === 'react/error-boundary'),
      ).toMatchObject([
        { focus: { replacement: '<>', original: OPEN } },
        { replacement: 'null', original: FALLBACK },
      ])
      let core = mutants.filter(
        change => change.mutator !== 'react/error-boundary',
      )
      let edits = core.map(change => [
        change.mutator,
        change.original,
        change.replacement,
      ])
      expect(
        core.filter(
          change => change.original === FALLBACK || change.original === ELEMENT,
        ),
      ).toMatchObject([
        {
          mutator: 'jsx-element',
          replacement: '<p></p>',
          original: FALLBACK,
        },
      ])
      expect(edits).toEqual(
        expect.arrayContaining([
          ['boolean-literal', 'false', 'true'],
          ['boolean-literal', 'true', 'false'],
          ['condition', 'this.state.failed', 'true'],
          ['condition', 'this.state.failed', 'false'],
        ]),
      )
    },
  )

  it('subsumes the return of main in recommended', async () => {
    let { skipped } = await listMutants({
      ...OPTIONS,
      mutators: { ...MUTATORS, 'jsx-element': 'off' },
      code: `export ${BOUNDARY}\n${DASHBOARD}`,
    })
    expect(skipped!.find(change => change.original === MAIN)).toMatchObject({
      by: { mutator: 'react/error-boundary' },
      mutator: 'return-value',
      rule: 'solitary',
    })
  })

  it('keeps the returns and state property removals in strict', async () => {
    let { mutants } = await listMutants({
      ...OPTIONS,
      code: `export ${BOUNDARY}\n${DASHBOARD}`,
      extends: ['strict'],
    })
    expect(
      mutants.map(({ replacement, original, mutator }) => [
        mutator,
        original,
        replacement,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['return-value', MAIN, 'undefined'],
        ['return-value', '{ failed: true }', 'undefined'],
        [
          'return-value',
          'this.state.failed ? this.props.fallback : this.props.children',
          'undefined',
        ],
        ['object-property', ' failed: true ', ''],
        ['object-property', ' failed: false ', ''],
      ]),
    )
  })
})
