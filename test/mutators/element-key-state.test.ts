import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const OPTIONS = { mutators: { 'react/element-key': 'on' } } as const

const LISTING = {
  ...OPTIONS,
  filename: 'example.tsx',
  plugins: { react },
  skipped: true,
}

describe.concurrent('elementKey component state', () => {
  it.each([
    "import { memo } from 'react'; function Editor() { return <input /> } const Note = memo(Editor)",
    "import { useState as state } from 'react'; function Note() { const [x] = state(''); return <p>{x}</p> }",
    "import { memo as cache, forwardRef as wrap } from 'react'; const Editor = () => <textarea />; const Note = cache(wrap(Editor))",
  ])('removes the reset key in recommended for %s', async declaration => {
    let code = `${declaration}; <Note key={currentId} />`
    let { mutants } = await listMutants({
      extends: ['recommended', 'react/recommended'],
      filename: 'example.tsx',
      plugins: { react },
      code,
    })
    expect(
      mutants.filter(item => item.mutator === 'react/element-key'),
    ).toMatchObject([{ code: code.replace('currentId', 'undefined') }])
  })

  it.each([
    "import { useState as state } from 'react'; function Note(state) { return state() } <Note key={id} />",
    "import { useState as state } from 'react'; const Note = () => tools.state(); <Note key={id} />",
    "import { memo } from 'react'; const Note = memo(() => <p />, () => <input />); <Note key={id} />",
  ])('ignores state outside the render function in %s', async code => {
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([])
  })

  it('resolves the component visible at each wrapper', async () => {
    let code = `import { memo } from 'react'
function Editor() { return <input /> }
const Note = memo(Editor)
function Page() {
  const Editor = () => <span />
  const Note = memo(Editor)
  return <Note key={localId} />
}
const view = <Note key={currentId} />`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('currentId', 'undefined'),
    ])
  })

  it.each([
    "import { memo } from 'react'\nimport Editor from './editor'\nconst Note = memo(Editor)\n",
    "import Editor from './editor'\nconst Note = Editor\n",
    "import { EditNote, ViewNote } from './notes'\nconst Note = editing ? EditNote : ViewNote\n",
    "import * as notes from './notes'\nconst Note = notes[kind]\n",
    "import { lazy } from 'react'\nconst Note = lazy(() => import('./note'))\n",
    "import { lazy } from 'react'\nconst Note = lazy(() => loadNote())\n",
    "import dynamic from 'next/dynamic'\nconst Note = dynamic(() => import('./note'))\n",
    'function Editor() { return <span /> }\nconst Note = wrap(Editor)\n',
    'const Note = styled.div`color: red;`\n',
    'const Note = Other\nconst Other = Note\n',
    "import { Card } from './card'\nconst Note = styled(Card)(({ theme }) => ({ padding: theme.spacing(1) }))\n",
    'const Note = loadable(() => load())\n',
    'const Note = connect(select)(() => <li />)\n',
    "import { lazy } from 'react'\nconst Note = withSuspense(() => { const Lazy = lazy(() => import('./note')); return <Lazy /> })\n",
    "import { Field } from './field'\nlet Note = () => <li />\nif (flag) Note = Field\n",
    "import { Card } from './card'\nconst Note = withProps(Card, () => ({ icon: <svg /> }))\n",
    "import { Card } from './card'\nconst Note = withRender(Card, () => () => <svg />)\n",
    "import { Card } from './card'\nconst Note = withView(Card, () => { const icon = <svg />; return icon })\n",
    "import * as UI from './ui'\nconst Note = withView(() => [<svg />], UI.Card)\n",
    "import card from './card'\nconst Note = withView(card, () => (track(), <svg />))\n",
    'const Note = withView(Card as Shape, () => { const icon = <svg />; return icon })\n',
    "import * as UI from './ui'\nimport { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), flag ? UI.Card : Card)\n",
    "import * as UI from './ui'\nimport { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), UI.Card ?? Card)\n",
    "import { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), styled(Card))\n",
    "import { Card } from './card'\nconst card = Card\nconst Note = withProps(() => ({ icon: <svg /> }), card)\n",
    'const Note = withProps(() => ({ icon: <svg /> }), components?.Card)\n',
    "import { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), styled(Card)(css))\n",
    "import { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), styled(Card)`color: red;`)\n",
    "import { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), flag ? options : Card)\n",
    "import * as UI from './ui'\nconst Note = withProps(() => ({ icon: <svg /> }), flag ? UI.Card : options)\n",
    "import { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), custom ?? Card)\n",
    "import * as UI from './ui'\nconst Note = withProps(() => ({ icon: <svg /> }), UI.Card || custom)\n",
    "import { Card } from './card'\nconst Note = withProps(() => ({ icon: <svg /> }), compose(options, Card))\n",
    "import { Field } from './field'\nfunction Note() { return <i /> }\nNote = Field\n",
    "import { Field } from './field'\nclass Note extends Component { render() { return <i /> } }\nif (flag) Note = Field\n",
    "import { Field } from './field'\nfunction Editor() { return <span /> }\nexport function swap() { Editor = Field }\nconst Note = Editor\n",
    'declare function Note(): JSX.Element\n',
    'declare class Note extends Component {}\n',
    'const Note = observer(class extends Component { render() { return renderNote(this.props) } })\n',
  ])('treats a component from %s as external', async declaration => {
    let reset = `${declaration}const view = <Note key={currentId} />`
    let list = `${declaration}items.map((item, i) => <Note key={item.id} />)`
    await expect(listMutations(reset, OPTIONS)).resolves.toStrictEqual([
      reset.replace('currentId', 'undefined'),
    ])
    let { mutants, skipped } = await listMutants({ ...LISTING, code: list })
    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/opaque-component' }])
    let all = await listMutations(list, {
      mutators: { 'react/element-key': ['on', { components: 'all' }] },
    })
    expect(all).toStrictEqual([list.replace('item.id', 'i')])
  })

  it('keeps the reset key of a component that an unknown call returns', async () => {
    let code =
      "import { memo } from 'react'; function Editor() { return <span /> } function Page(memo) { const Note = memo(Editor); return <Note key={id} /> }"
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('key={id}', 'key={undefined}'),
    ])
  })

  it.each([
    'function Note() { return <i /> }\nNote = Counter\n',
    'function Base() { return <i /> }\nexport function swap() { Base = Counter }\nconst Note = Base\n',
  ])('keeps the constant key after %s', async declaration => {
    let code = `function Counter() { const [count] = useState(0); return <b>{count}</b> }\n${declaration}const view = <div>{open ? <Note key={1} /> : <Counter />}</div>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('key={1}', 'key={undefined}'),
    ])
  })

  it.each([
    'function Editor() { return <input /> }\nconst Note = Editor\n',
    'const Editor = () => <input />\nconst Alias = Editor\nconst Note = Alias as typeof Editor\n',
    "import { memo } from 'react'\nconst Editor = memo(() => <input />)\nconst Note = Editor\n",
    'class Editor extends Component {}\nconst Note = Editor\n',
    'const Note = observer(() => <input />)\n',
    'const Note = observer(() => useNote().text)\n',
    'const Note = observer(class extends Component { render() { return <p /> } })\n',
    'const Note = observer(({ open }) => (open ? <input /> : null))\n',
    'const Note = observer(function Render({ open }) { if (open) return open && <><input /></>; return })\n',
    'const Note = observer(() => { const el = <input />; return el })\n',
    'const Note = observer(({ note }) => { let content; if (note.editing) content = <input defaultValue={note.text} />; else content = <span>{note.text}</span>; return content })\n',
    "import { memo } from 'react'\nconst Note = memo(track('note', () => [<input key=\"a\" />], { pure: true }, options))\n",
    'const options = { pure: true }\nconst Note = observer(() => (track(), <input />), options)\n',
    'const defaults = { pure: true }\nconst options = flag ? defaults : (custom ?? configure(defaults))\nconst Note = observer(() => (track(), <input />), options)\n',
    'const first = second\nconst second = first\nconst Note = observer(() => (track(), <input />), first, getOptions())\n',
    "import { Card } from './card'\nconst Note = withView(Card, ({ open }) => (open ? <input /> : null))\n",
    "import { Card } from './card'\nconst Note = withView(Card, function Render({ open }) { if (open) return open && <><input /></>; return })\n",
    "import { Card } from './card'\nconst Note = withView(Card, () => { useTheme(); return { icon: <svg /> } })\n",
  ])('follows the component from %s to its state', async declaration => {
    let reset = `${declaration}const view = <Note key={currentId} />`
    let list = `${declaration}items.map((item, i) => <Note key={item.id} />)`
    await expect(listMutations(reset, OPTIONS)).resolves.toStrictEqual([
      reset.replace('currentId', 'undefined'),
    ])
    await expect(listMutations(list, OPTIONS)).resolves.toStrictEqual([
      list.replace('item.id', 'i'),
    ])
  })

  it.each([
    'function Editor() { return <span /> }\nconst Note = Editor\n',
    "function Note() { return <span /> }\nNote.displayName = 'Note'\n",
    'const Note = observer(() => <span />)\n',
    'const Note = observer(function Render() { return <p>Note</p> })\n',
    'const Note = observer(() => { const el = <span />; return el })\n',
    'let Note = () => <span />\n',
    'const Note = withProps(() => ({ icon: <svg /> }), styled.div`color: red;`)\n',
  ])('skips the keys of a stateless component from %s', async declaration => {
    let code = `${declaration}const view = <Note key={currentId} />\nitems.map((item, i) => <Note key={item.id} />)`
    let { mutants, skipped } = await listMutants({ ...LISTING, code })
    expect(mutants).toStrictEqual([])
    expect(skipped!.map(skip => skip.rule)).toStrictEqual([
      'react/stateless-element',
      'react/stateless-element',
    ])
  })

  it.each([
    [
      "import { Fragment } from 'react'; const Scope = ({ pathname, children }) => <Fragment key={pathname}>{children}</Fragment>",
      'pathname',
    ],
    [
      'const User = ({ userId, children }) => <div key={userId}>{children}</div>',
      'userId',
    ],
    [
      'const User = ({ userId, children }) => <div key={userId}><main>{children}</main></div>',
      'userId',
    ],
    [
      'function User(props) { return <section key={props.userId}>{props.children}</section> }',
      'props.userId',
    ],
    [
      'class User extends Component { render() { return <section key={this.props.userId}>{this.props?.children}</section> } }',
      'this.props.userId',
    ],
    [
      'function User({ userId, open }) { const body = open ? <Form /> : null; return <div key={userId}>{body}</div> }',
      'userId',
    ],
    [
      'function User({ userId }) { const rows = [<Form />]; return <ul key={userId}>{rows}</ul> }',
      'userId',
    ],
    [
      "import type { ReactNode } from 'react'; function Scope({ id, content }: { id: string; content: ReactNode }) { return <div key={id}>{content}</div> }",
      'id',
    ],
    [
      "import * as React from 'react'; function Scope({ id, content: body = null }: { id: string; content?: React.ReactNode } = {}) { return <div key={id}>{body}</div> }",
      'id',
    ],
    [
      "function Scope({ id, 'page': page }: { id: string; 'page': JSX.Element | null }) { return <main key={id}>{page}</main> }",
      'id',
    ],
    [
      'function Scope(id: string, rows: readonly React.JSX.Element[]) { return <ul key={id}>{rows}</ul> }',
      'id',
    ],
    [
      'function Scope(props: { id: string; slots: { header: ReactElement } }) { return <div key={props.id}>{props.slots.header}</div> }',
      'props.id',
    ],
    [
      'interface Base { content: ReactNode }\ninterface Props extends Base, React.HTMLAttributes<HTMLDivElement> { id: string }\nfunction Scope({ id, content }: Props) { return <div key={id}>{content}</div> }',
      'id',
    ],
    [
      'type Content = ReactPortal | string\ninterface Base { id: string }\ninterface Props extends Base { content: Content }\nfunction Scope({ id, content }: Base & Props & External) { return <div key={id}>{content}</div> }',
      'id',
    ],
    [
      'function Scope({ id }) { const outlet = useOutlet(); return <div key={id}>{outlet}</div> }',
      'id',
    ],
    [
      'function Scope({ id, open }) { const rows = [...renderRows()]; const body = open && <main>{rows}</main>; return <div key={id}>{body}</div> }',
      'id',
    ],
    [
      'function Scope({ id, open }) { let body = null; if (open) body ??= <Form />; return <div key={id}>{body}</div> }',
      'id',
    ],
    [
      'function Scope({ id, slots }) { let body; ({ body } = slots); return <div key={id}>{body}</div> }',
      'id',
    ],
    [
      'function Scope({ id, bodies }) { for (const body of bodies) { return <div key={id}>{body}</div> } }',
      'id',
    ],
    [
      "import type { ReactNode } from 'react'\ndeclare const body: ReactNode\nfunction Scope({ id }) { return <div key={id}>{body}</div> }",
      'id',
    ],
    [
      'declare let body: JSX.Element | null\nfunction Scope({ id }) { return <div key={id}>{body}</div> }',
      'id',
    ],
    [
      'declare let body: unknown\nbody = <Form />\nfunction Scope({ id }) { return <div key={id}>{body}</div> }',
      'id',
    ],
    [
      'let body = null\n@register(body = <p>{label}</p>)\nclass Store {}\nfunction Scope({ id }) { return <div key={id}>{body}</div> }',
      'id',
    ],
    [
      'function Scope({ id, open, children }) { return <div key={id}>{open ? children : null}</div> }',
      'id',
    ],
    [
      'function Scope({ id, children }) { return <div key={id}>{children ?? <p>None</p>}</div> }',
      'id',
    ],
    [
      'function Scope({ id, open }) { return <div key={id}>{open ? renderPanel(id) : null}</div> }',
      'id',
    ],
    [
      'function Scope({ id, open }) { return <div key={id}>{open && <Form />}</div> }',
      'id',
    ],
  ])('removes the reset key around the content of %s', async (code, key) => {
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace(`key={${key}}`, 'key={undefined}'),
    ])
  })

  it.each([
    'const Label = ({ id, label }) => <p key={id}>{label}</p>',
    "function Label({ id }) { const text = 'Hi'; const shown = id === 1; return <p key={id}>{text}{shown}</p> }",
    'function Layout({ children }) { return <main>{children}</main> } <Layout key={id} />',
    'function Layout({ children }) { return <main>{children}</main> } <Layout key={id}>Text</Layout>',
    'function Scope({ id }) { const body = <p>Hi {id}</p>; return <div key={id}>{body}{body}</div> }',
    "function Tags({ id }) { const tags = ['a', , 'b' + id, `c`, id ? 'd' : null, ...[]]; return <ul key={id}>{tags}</ul> }",
    'function Scope({ id, title, render, ...rest }: { id: string; title: string; render: () => ReactNode }) { return <h1 key={id}>{title}{render}{rest}</h1> }',
    'function Scope({ id, [field]: value }: { id: string; slot: ReactNode }) { return <p key={id}>{value}</p> }',
    'function Scope(props: Props, id: number) { return <p key={id}>{props.content}{props[field]}{this.props.content}</p> }',
    'type Props = Other\ntype Other = Props\ntype Tree = string | Tree[]\ninterface Slots { header: ReactNode }\nfunction Scope({ id, slots, menu, tree, icon }: Props & { slots: Slots; menu: { header: ReactNode }; tree: Tree; icon: Element }) { return <p key={id}>{slots}{menu}{tree}{icon}</p> }',
    "function Scope({ id }) { let label = 'a'; label += id; let count = 0; count++; let empty; let a = null; let b = a; a = b; return <p key={id}>{label}{count}{empty}{a}</p> }",
    'function Scope({ id, item, slots }) { const { body } = slots; for (const name in item) { return <p key={id}>{name}{body}</p> } }',
    'declare const title: string\ndeclare let count: number\ndeclare var raw\ncount++\nfunction Scope({ id }) { return <p key={id}>{title}{count}{raw}</p> }',
    "function Price({ id, n, tags }) { const label = n.toFixed(2); const text = tags.join(', '); return <p key={id}>{label}{text}</p> }",
    "function Price({ id, n, error }) { return <p key={id}>{n > 0 ? n.toFixed(2) : 'Free'}{error && <b>{error}</b>}</p> }",
    'function Scope({ id }) { const menu = isAdmin(id) && <b>Admin</b>; return <p key={id}>{menu}{isOwner(id) && <b>Owner</b>}</p> }',
    'function Scope({ id, label }) { return <p key={id} render={class { @track(<Field>{label}</Field>) show() {} }}>{label}</p> }',
  ])('skips the key when no content can hold state in %s', async code => {
    let { mutants, skipped } = await listMutants({ ...LISTING, code })
    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/stateless-element' }])
  })

  it.each([
    'const body = <Form />\nitems.map((item, i) => <li key={item.id}>{body}</li>)',
    'items.map((item, i) => { const body = item.open ? <Form /> : null; return <li key={item.id}>{body}</li> })',
    'items.map((item, i) => { const rows = [<Form key="a" />]; return <li key={item.id}>{rows}</li> })',
    'items.map((item, i) => { let body = null; if (item.open) body = <Form />; return <li key={item.id}>{body}</li> })',
    'items.map((item, i) => { const rows = item.rows.map(row => <Form row={row} />); return <li key={item.id}>{rows}</li> })',
    'items.map((item, i) => { const body = useMemo(() => <Form />, []); return <li key={item.id}>{item.open && body}</li> })',
    'items.map((item, i) => { const control = item.render(item); return <li key={item.id}>{control}</li> })',
    'items.map((item, i) => <li key={item.id}>{item.rows.map(row => <Form row={row} />)}</li>)',
    'items.map((item, i) => <li key={item.id}>{item.rows.map(row => renderRow(row))}</li>)',
    'items.map((item, i) => <li key={item.id}>{item.rows.map(renderRow)}</li>)',
    'const Body = ({ open }) => <p>{open ? <Form /> : null}</p>\nitems.map((item, i) => <li key={item.id}><Body /></li>)',
    'const Body = ({ id }) => <p>{useOpen(id) ? 1 : 2}</p>\nitems.map((item, i) => <li key={item.id}><Body /></li>)',
    'const Body = ({ id }) => <p>{useOpen(id) && <b />}</p>\nitems.map((item, i) => <li key={item.id}><Body /></li>)',
  ])('follows variables and nested lists of a list item in %s', async list => {
    let code = `function Form() { const [text] = useState(''); return <p>{text}</p> }\n${list}`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('item.id', 'i'),
    ])
  })

  it.each([
    'items.map((item, i) => { const body = <span>{item.name}</span>; return <li key={item.id}>{body}</li> })',
    'items.map((item, i) => { let body = <i>{item.name}</i>; if (item.bold) body = <b>{body}</b>; return <li key={item.id}>{body}</li> })',
    'items.map((item, i) => { const label = item.price.toFixed(2); const shown = item.open && item.name; return <li key={item.id}>{label}{shown}</li> })',
    'items.map((item, i) => { const tags = item.tags.map(tag => <b>{tag}</b>); return <li key={item.id}>{tags}</li> })',
    "import type { ReactNode } from 'react'\ndeclare const body: ReactNode\nitems.map(({ id, children }, i) => <li key={id}>{children}{body}</li>)",
  ])('counts other values of list item variables as text in %s', async code => {
    let { mutants, skipped } = await listMutants({ ...LISTING, code })
    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/stateless-element' }])
  })
})
