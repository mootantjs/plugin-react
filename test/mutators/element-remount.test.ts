import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const OPTIONS = { mutators: { 'react/element-remount': 'on' } } as const

const LISTING = {
  ...OPTIONS,
  filename: 'example.tsx',
  plugins: { react },
  skipped: true,
}

const DRAFT = 'function Draft() { return <textarea /> }\n'
const ACTIVITY = "import { Activity } from 'react'\n"
const RANDOM_KEY = ' key={Math.random()}'
const VIEW = 'const View = () => '

const EDITOR = `function Draft() {
  const [text, setText] = useState('')
  return (
    <textarea
      aria-label="Draft"
      value={text}
      onChange={event => setText(event.target.value)}
    />
  )
}

export function Editor() {
  const [dark, setDark] = useState(false)
  return (
    <main className={dark ? 'dark' : 'light'}>
      <button onClick={() => setDark(value => !value)}>Theme</button>
      <Draft />
    </main>
  )
}`

describe.concurrent('elementRemount', () => {
  it.each([
    'function Draft() { useState(false); return null }',
    "import { useState as state } from 'react'; function Draft() { state(false); return null }",
    "import { useDraft as read } from './draft'; const Draft = () => read()",
    'function Draft() { React.useReducer(update, 0); return null }',
    'function Draft() { useEffect(connect, []); return null }',
    'export const Draft = () => useDraft()',
    'const Draft = () => <input />',
    'const Draft = function () { return <canvas /> }',
    'const Draft = class extends Component {}',
    "import { memo as cached } from 'react'; const Draft = cached(() => <input />)",
    'const Draft = memo(() => <select />)',
    'const Draft = forwardRef((props, ref) => <div ref={ref} />)',
    'function Base() { return <input /> } const Draft = memo(Base)',
    'function Base() { return <input /> } const Draft = forwardRef(Base)',
    'const Base = () => <input />; const Draft = React.memo(forwardRef(Base))',
    'function Base() { return <input /> } const Draft = Base',
    'const Base = () => <input />; const Alias = Base; const Draft = Alias',
    'class Draft extends Component {}',
    'const Draft = props => <input {...props} />',
    "import Field from './field'; const Draft = props => <Field {...props} />",
    'const Draft = () => <div contentEditable />',
    'const Draft = () => <><video /><audio /></>',
  ])('remounts the component declared by %s', async declaration => {
    let code = `${declaration}; ${VIEW}<Draft />`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('<Draft', `<Draft${RANDOM_KEY}`),
    ])
  })

  it.each(['defaultChecked', 'autoFocus', 'open'])(
    'remounts an imported component with %s',
    async attribute => {
      let code = `import { Modal } from './modal'; ${VIEW}<main><Modal ${attribute} /></main>`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace('<Modal', `<Modal${RANDOM_KEY}`),
      ])
    },
  )

  it.each([
    'function Editor() { return <Draft /> }',
    'const render = () => <Draft />',
    'render(() => <Draft />)',
    `${VIEW}show && <Draft />`,
    `${VIEW}show ? null : (<Draft />)`,
    `${VIEW}<main><Draft title={title}>text</Draft></main>`,
    `${VIEW}<><Draft /></>`,
    `${VIEW}items.map(item => <Row key={item.id}><Draft /></Row>)`,
    `${VIEW}<label><Draft ns:key={name} /></label>`,
    'class Editor extends Component { render() { return <Draft /> } }',
  ])('inserts the key after the component name in %s', async source => {
    let mutants = await listMutations(DRAFT + source, OPTIONS)
    expect(mutants).toStrictEqual([
      DRAFT + source.replace('<Draft', `<Draft${RANDOM_KEY}`),
    ])
  })

  it.each([
    `function Panel() { return <Draft /> } ${VIEW}<Panel />`,
    `import Panel from './panel'; ${VIEW}<Panel><Draft /></Panel>`,
    `import Panel from './panel'; ${VIEW}<Panel body={<Draft />} />`,
  ])('remounts both the panel and its draft in %s', async source => {
    let mutants = await listMutations(DRAFT + source, OPTIONS)
    expect(mutants).toStrictEqual(
      ['Panel', 'Draft']
        .map(
          name => DRAFT + source.replace(`<${name}`, `<${name}${RANDOM_KEY}`),
        )
        .toSorted(),
    )
  })

  it('inserts the key after the type arguments', async () => {
    let code = `${DRAFT}${VIEW}<Draft<string> initial={text} />`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      `${DRAFT}${VIEW}<Draft<string>${RANDOM_KEY} initial={text} />`,
    ])
  })

  it('inserts the key after the full member name', async () => {
    let code = `${VIEW}<UI.Draft><input /></UI.Draft>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      `${VIEW}<UI.Draft${RANDOM_KEY}><input /></UI.Draft>`,
    ])
  })

  it('checks both sides of a cycle for state on repeated renders', async () => {
    let code = `function A() { return <><B /><Field /></> }
function B() { return <A /> }
function Field() { return <input /> }
${VIEW}<><A /><B /><A /></>`
    let { mutants } = await listMutants({ ...LISTING, code })
    expect(mutants.map(item => item.focus?.replacement)).toStrictEqual(
      Array.from({ length: 6 }, () => RANDOM_KEY),
    )
  })

  it('keeps the state of each root separate from its children', async () => {
    let code = `function Box() { return <span /> }
${VIEW}<><Box /><Box><input /></Box><Box /></>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('<Box>', `<Box${RANDOM_KEY}>`),
    ])
  })

  it('checks an imported child separately for each kind of key', async () => {
    let code = `${ACTIVITY}import Title from './title'
function Box() { return <Title /> }
${VIEW}<><Box /><Activity mode={mode}><Box /></Activity><Box key={id} /></>`
    let mutants = await listMutations(code, {
      mutators: { ...OPTIONS.mutators, 'react/element-key': 'on' },
    })
    expect(mutants).toStrictEqual(
      [
        code.replace('<Activity', '<Activity key={mode}'),
        code.replace('key={id}', 'key={undefined}'),
      ].toSorted(),
    )
  })

  it('checks each declaration even at the same position in another file', async () => {
    let code = `const Row = () => <input />; ${VIEW}<Row />`
    let first = await listMutants({ ...LISTING, filename: 'first.tsx', code })
    let second = await listMutants({
      ...LISTING,
      code: code.replace('input', 'label'),
      filename: 'second.tsx',
    })
    expect(first.mutants).toHaveLength(1)
    expect(second.mutants).toStrictEqual([])
  })

  it.each(['draft.jsx', 'draft.tsx'])(
    'focuses the insertion inside a JSX value in %s',
    async filename => {
      let value = `${VIEW}(\n  <main>\n    <Draft />\n  </main>\n)`
      let { mutants } = await listMutants({
        ...LISTING,
        code: DRAFT + value,
        filename,
      })
      expect(mutants).toMatchObject([
        {
          focus: { replacement: RANDOM_KEY, original: '', column: 11, line: 4 },
          code: DRAFT + value.replace('<Draft', `<Draft${RANDOM_KEY}`),
        },
      ])
    },
  )

  it('ignores the insertion just below a JSX comment', async () => {
    let { mutants, ignored } = await listMutants({
      ...LISTING,
      code: `${DRAFT}${VIEW}(
  <main>
    {/* mootant-ignore-next-line react/element-remount: draft checked elsewhere */}
    <Draft />
  </main>
)`,
    })
    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([
      { mutator: 'react/element-remount', focus: { line: 5 } },
    ])
  })

  it.each([
    `${VIEW}<input defaultValue="hello" />`,
    `${VIEW}<section><textarea /></section>`,
    `${VIEW}<My-widget><input /></My-widget>`,
    `${VIEW}<svg:path ref={path} />`,
    `const Plain = () => <span />; ${VIEW}<Plain />`,
    `const Price = () => <b>{format(total)}</b>; ${VIEW}<Price />`,
    `const Button = factory(<input />); ${VIEW}<Button />`,
    `const Base = () => <input />; const Button = wrap(Base); ${VIEW}<Button />`,
    `import { memo } from 'other'; const Button = memo(() => <input />); ${VIEW}<Button />`,
    `import Base from './base'; const Button = memo(Base); ${VIEW}<Button />`,
    `const Button = memo(Other); ${VIEW}<Button />`,
    'function View() { for (const Button of buttons) { render(<Button />) } }',
    'function View() { for (const Base of bases) { const Button = memo(Base); render(<Button />) } }',
    `const Button = memo(() => null, () => <input />); ${VIEW}<Button />`,
    `let Base = () => <input />; const Button = forwardRef(Base); ${VIEW}<Button />`,
    `let Base = () => <input />; const Button = Base; ${VIEW}<Button />`,
    `function Draft() { return <textarea /> }; Draft = Other; ${VIEW}<Draft />`,
    `const Button = memo(Button); ${VIEW}<Button />`,
    `const Button = Other; const Other = Button; ${VIEW}<Button />`,
    `const Button = memo(); ${VIEW}<Button />`,
    `const Button = other; ${VIEW}<Button />`,
    `const Button = show ? Draft : Other; ${VIEW}<Button />`,
    `let Button = () => <input />; ${VIEW}<Button />`,
    "import UI from './widgets'; function Editor(UI) { return <UI.List.Row><input /></UI.List.Row> }",
    `function Loop() { return <Loop /> } ${VIEW}<Loop />`,
    `function A() { return <B /> } function B() { return <A /> } ${VIEW}<><B /><A /></>`,
    `import { useState as state } from 'react'; function Row(state) { return state() } ${VIEW}<Row />`,
    "import { memo } from 'react'; function Page(memo) { const Row = memo(Draft); return <Row /> }",
    `import Button from './button'; ${VIEW}<Button>Save</Button>`,
    `import Button from './button'; ${VIEW}<Button>{title}</Button>`,
    `import Button from './button'; ${VIEW}<Panel><Button /></Panel>`,
    `const Panel = () => <Button />; ${VIEW}<Panel />`,
    `const Box = props => <div {...props} />; ${VIEW}<Box />`,
    `const Key = props => <kbd className="key" {...props} />; ${VIEW}<p>Press <Key>Ctrl</Key> + <Key>S</Key></p>`,
    `const Row = ({ label, ...rest }) => <li {...rest}>{label}</li>; ${VIEW}<ul><Row label="One" /></ul>`,
    `${VIEW}<Draft key={id} />`,
    `${VIEW}<Draft key="draft" />`,
    `${VIEW}<Draft {...props} />`,
    `${VIEW}items.map(item => <Draft key={item.id} />)`,
    `${VIEW}items.map(item => <Draft />)`,
    `${VIEW}items.flatMap(item => item.ok && <Draft />)`,
    `${VIEW}items.map(item => item.custom || <Draft />)`,
    `${VIEW}items.map(item => item.custom ?? <Draft />)`,
    `${VIEW}items.flatMap(item => [<Draft />])`,
    `${VIEW}Array.from(items, item => item.ok ? <Draft /> : null)`,
    `${VIEW}items.map(function (item) { return <Draft /> })`,
    `${VIEW}items.map(item => { if (item) return <Draft />; return null })`,
    `${VIEW}items.map(item => <Draft /> as JSX.Element)`,
    `${VIEW}<><input /></>`,
    `${VIEW}<Fragment><input /></Fragment>`,
    `${VIEW}<React.Fragment><input /></React.Fragment>`,
    `import { Fragment as Group } from 'react'; ${VIEW}<Group><input /></Group>`,
    `import React from 'react'; ${VIEW}<React.Fragment><input /></React.Fragment>`,
    'function Editor(Draft) { return <Draft /> }',
    'function Editor({ Draft }) { return <Draft><input /></Draft> }',
    `const Page = ({ Layout }) => <Layout header={<input />} />; ${VIEW}<main><Page /></main>`,
    'function Editor() { const Draft = Button; return <Panel><Draft /></Panel> }',
    'function Editor(Math) { return <Draft /> }',
    'function Editor() { const Math = random(); return <main><Draft /></main> }',
    'function Editor() { { var Math } return <main><Draft /></main> }',
    'function Editor() { eval(source); return <main><Draft /></main> }',
    'function Editor() { with (scope) {} return <main><Draft /></main> }',
    'namespace UI { export function Editor() { return <main><Draft /></main> } }',
    'function View() { delete (<Draft />) }',
    '<main><Draft /></main>',
    "import { StrictMode } from 'react'; import { createRoot } from 'react-dom/client'; createRoot(root).render(<StrictMode><Draft /></StrictMode>)",
    "export const routes = [{ path: '/', element: <main><Draft /></main> }]",
    'class Page extends Component { static header = <Draft />; body = <Draft /> }',
  ])('leaves %s alone without a skip', async source => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: DRAFT + source,
    })
    expect(mutants).toStrictEqual([])
    expect(skipped).toStrictEqual([])
  })

  it.each([
    'export namespace Editor { export type Props = {} }',
    'export namespace Editor { export type Props = {} }\neval?.(source)',
    'namespace Shapes { export const Math = { random: () => 0 } }',
    'function measure(Math) { return Math.max() }',
  ])('remounts each draft outside the scope of %s', async declaration => {
    let code = `${DRAFT}export function Editor() { return <main><Draft /><Draft /></main> }\n${declaration}`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('<Draft /><Draft', `<Draft /><Draft${RANDOM_KEY}`),
      code.replace('<Draft', `<Draft${RANDOM_KEY}`),
    ])
  })

  it('leaves a component file alone, whose other blocks may declare Math', async () => {
    let { mutants } = await listMutants({
      ...LISTING,
      code: `<script setup lang="tsx">\n${DRAFT}${VIEW}<main><Draft /></main>\n</script>\n`,
      settings: { templates: false },
      filename: 'editor.vue',
    })
    expect(mutants).toStrictEqual([])
  })

  it.each([
    ["import { Activity } from 'react'", 'Activity'],
    ["import { Activity as Pane } from 'react'", 'Pane'],
    ["import React from 'react'", 'React.Activity'],
    ["import * as R from 'react'", 'R.Activity'],
  ])('keys the boundary by mode for %s', async (declaration, name) => {
    let mode = "open ? 'visible' : 'hidden'"
    let code = `${declaration}; ${VIEW}<${name} mode={${mode}}><input /></${name}>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace(`<${name}`, `<${name} key={${mode}}`),
    ])
  })

  it.each([
    '<Activity mode={mode}>{children}</Activity>',
    '<Activity mode={mode}><section>{panel}</section></Activity>',
    '<Activity mode={mode}><Sidebar /></Activity>',
    '<Activity mode={mode}><Fragment><Sidebar /></Fragment></Activity>',
    '<Activity mode={mode}><div ref={ref} /></Activity>',
    '<Activity mode={mode}><div {...props} /></Activity>',
    '<Activity mode={mode} name="editor"><input /></Activity>',
  ])('follows the mode of a potentially stateful child in %s', async tag => {
    let code = `${ACTIVITY}import Sidebar from './sidebar'; ${VIEW}${tag}`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('<Activity', '<Activity key={mode}'),
    ])
  })

  it('keeps the mode expression intact and remounts the draft separately', async () => {
    let code = `${ACTIVITY}${DRAFT}${VIEW}<Activity mode={(mode as Mode)!}><Draft /></Activity>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual(
      [
        code.replace('<Activity', '<Activity key={(mode as Mode)!}'),
        code.replace('<Draft', `<Draft${RANDOM_KEY}`),
      ].toSorted(),
    )
  })

  it.each(['mode="hidden"', "mode={'hidden' as const}", 'mode={`hidden`}', ''])(
    'uses a random key for a stateful boundary with fixed mode %s',
    async attribute => {
      let code = `${ACTIVITY}${VIEW}<Activity ${attribute}><input /></Activity>`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace('<Activity', `<Activity${RANDOM_KEY}`),
      ])
    },
  )

  it.each([
    `${VIEW}<Activity mode="hidden">{children}</Activity>`,
    `${VIEW}<Activity mode={'hidden'}>{children}</Activity>`,
    `${VIEW}<Activity>{children}</Activity>`,
    `${VIEW}<Activity mode={mode} key={id}><input /></Activity>`,
    `${VIEW}<Activity {...props} mode={mode}><input /></Activity>`,
    `${VIEW}<Activity mode={mode}><div>Hello</div></Activity>`,
    `${VIEW}<Activity mode={mode}><My-widget /></Activity>`,
    `${VIEW}<Activity mode={mode}>{1}</Activity>`,
    `${VIEW}<Activity mode={mode}>{\`Hello\`}</Activity>`,
    `${VIEW}<Activity mode={mode}>{<span />}</Activity>`,
    `${VIEW}<Activity mode={mode}>{<></>}</Activity>`,
    `${VIEW}<Activity mode={mode}>{/* nothing */}</Activity>`,
    `${VIEW}<Activity ns:mode={mode}>{children}</Activity>`,
    `${VIEW}<Activity mode>{children}</Activity>`,
    'function Editor(Activity) { return <Activity mode={mode}><input /></Activity> }',
    `${VIEW}items.map(item => <Activity mode={mode}><input /></Activity>)`,
    '<Activity mode={mode}><input /></Activity>',
  ])('leaves the boundary alone in %s', async source => {
    await expect(
      listMutations(ACTIVITY + source, OPTIONS),
    ).resolves.toStrictEqual([])
  })

  it('follows the mode around a component that the file assigns again', async () => {
    let code = `${ACTIVITY}import Sidebar from './sidebar'; function Panel() { return <i /> }; Panel = Sidebar; ${VIEW}<Activity mode={mode}><Panel /></Activity>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('<Activity', '<Activity key={mode}'),
    ])
  })

  it('leaves Activity imported from another package alone', async () => {
    let code = `import { Activity } from 'other'; ${VIEW}<Activity mode={mode}>{children}</Activity>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([])
  })

  it('only enables remounts in the strict preset', async () => {
    let code = `${DRAFT}${VIEW}<Draft />`
    let options = { filename: 'draft.tsx', plugins: { react }, code }
    let recommended = await listMutants({
      ...options,
      extends: ['react/recommended'],
    })
    let strict = await listMutants({ ...options, extends: ['react/strict'] })
    expect(recommended.mutants).toStrictEqual([])
    expect(strict.mutants).toMatchObject([{ mutator: 'react/element-remount' }])
  })

  it('changes the row key and remounts its child separately in strict', async () => {
    let code = `${DRAFT}items.map((item, i) => { return <Row key={item.id}><Draft /></Row> })`
    let { mutants } = await listMutants({
      extends: ['react/strict'],
      filename: 'list.tsx',
      plugins: { react },
      code,
    })
    expect(
      mutants.toSorted((a, b) => b.mutator.localeCompare(a.mutator)),
    ).toMatchObject([
      {
        code: code.replace('<Draft', `<Draft${RANDOM_KEY}`),
        mutator: 'react/element-remount',
      },
      { code: code.replace('item.id', 'i'), mutator: 'react/element-key' },
    ])
  })

  it.each(['recommended', 'strict'])(
    'keeps the core changes in %s without duplicates',
    async preset => {
      let options = { filename: 'editor.tsx', extends: [preset], code: EDITOR }
      let core = await listMutants(options)
      let { mutants, skipped } = await listMutants({ ...LISTING, ...options })

      expect(
        mutants.filter(item => item.mutator === 'react/element-remount'),
      ).toMatchObject([{ focus: { replacement: RANDOM_KEY } }])
      expect(
        mutants
          .filter(item => item.mutator !== 'react/element-remount')
          .map(item => item.code),
      ).toStrictEqual(core.mutants.map(item => item.code))
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/element-remount',
          rule: 'duplicate',
        }),
      )
    },
  )
})
