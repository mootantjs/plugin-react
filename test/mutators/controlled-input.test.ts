import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/controlled-input': 'on' } as const

const SEARCH = `export function Search({ onSearch }: { onSearch: (q: string) => void }) {
  let [query, setQuery] = useState('')
  function submit(event: React.FormEvent) {
    event.preventDefault()
    onSearch(query)
    setQuery('')
  }
  return (
    <form onSubmit={submit}>
      <input
        aria-label="Query"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      <button>Search</button>
    </form>
  )
}`

const POST = `export function PostForm({ save }: { save: (title: string) => Promise<string> }) {
  const [message, formAction, isPending] = useActionState(
    async (_previous: string | null, data: FormData) => {
      return save(String(data.get('title')))
    },
    null,
  )
  return (
    <form action={formAction}>
      <input aria-label="Title" name="title" defaultValue="Draft" />
      <button type="submit" disabled={isPending}>Save</button>
      {message && <p>{message}</p>}
    </form>
  )
}`

const HANDLER = `function Search({ onSearch }) {
  let [query, setQuery] = useState('')
  function handleChange(e) {
    setQuery(e.target.value.trimStart())
    onSearch(e.target.value)
  }
  return <input aria-label="Search" value={query} onChange={handleChange} />
}`

const LIST =
  'items.map(item => <li key={item.id}><input defaultValue={item.name} /></li>)'

describe.concurrent('controlledInput', () => {
  it.each([
    '<input value={query} onChange={e => setQuery(e.target.value)} />',
    '<textarea value={note} onInput={update} />',
    '<select value={id} onChange={pick}><option /></select>',
    '<input {...props} value={query} onChange={update} />',
    '<input xml:lang="en" value={query} onInput={update} />',
    'function Field() { return <input value={query} onChange={update} /> }',
    '<><div><input value={query} onChange={update} /></div></>',
    '<div>{open && <input value={query} onChange={update} />}</div>',
    'open ? <textarea value={note} onInput={update} /> : null',
    '<input type={kind} value={v} onChange={update} />',
    HANDLER,
    SEARCH,
  ])('stops controlling value in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('value={', 'defaultValue={')])
  })

  it.each(['checkbox', 'radio'])('only changes checked on a %s', async type => {
    let code = `<input type="${type}" value={id} checked={on} onChange={toggle} />`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('checked', 'defaultChecked')])
  })

  it.each([
    '<input name="title" defaultValue="Draft" />',
    '<input defaultValue />',
    '<input defaultValue={title} />',
    '<textarea defaultValue="Draft" />',
    '<textarea defaultValue={note} />',
    '<select defaultValue="Draft" />',
    '<select defaultValue={id} />',
    '<input type="text" defaultValue="Draft" />',
    '<input type="submit" defaultValue="Send" />',
    '<input type={"reset"} defaultValue={label} />',
    LIST,
    POST,
  ])('controls the value in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('defaultValue', 'value')])
  })

  it.each([
    '<input type="checkbox" name="done" defaultChecked />',
    '<input type="radio" defaultChecked={done} />',
    '<input type="checkbox" defaultValue="yes" defaultChecked />',
    '<input type={"radio"} defaultValue={id} defaultChecked={done} />',
  ])('controls the checked state in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('defaultChecked', 'checked')])
  })

  it.each([
    '<input value={v} />',
    '<input value={v} readOnly />',
    '<input value="x" onChange={h} />',
    '<input checked onChange={h} />',
    '<input value={v} defaultValue={v} onChange={h} />',
    '<input checked={v} defaultChecked onChange={h} />',
    '<TextField value={v} onChange={h} />',
    '<Form.Input value={v} onChange={h} />',
    '<input value={v} {...{ onChange: h }} />',
    '<select checked={v} onChange={h} />',
    '<textarea defaultChecked />',
    '<input defaultValue="x" onChange={h} />',
    '<input defaultValue="x" onInput={h} />',
    '<input defaultValue="x" readOnly />',
    '<input defaultChecked disabled />',
    '<input defaultValue="x" {...props} />',
    '<input defaultValue="x" type="hidden" />',
    '<input defaultValue="x" type={"hidden"} />',
    '<input type="checkbox" defaultValue="yes" />',
    '<input type="radio" defaultValue={id} />',
    '<input type="button" defaultValue="Open" />',
    '<input type={"image" as const} defaultValue="Map" />',
    '<input type={"checkbox"} value={id} onChange={toggle} />',
    '<input type={"radio" as const} value={id} onChange={toggle} />',
    '<input defaultValue="x" value={v} />',
    '<input defaultChecked checked={v} />',
    'delete (<input defaultValue="x" />)',
  ])('leaves %s alone', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([
    ['', "useState('')", 'e => setComment(e.target.value)'],
    ['', 'useState()', 'e => setComment(e.currentTarget.value)'],
    ['', 'useState()', 'e => { return setComment(e.target.value) }'],
    [
      '',
      'useState()',
      'e => { const now = time(); log(now); setComment(e.target.value) }',
    ],
    [
      '',
      'React.useState(`draft`)',
      'function (e) { setComment(e.target.value) }',
    ],
    [
      "import { useState as state } from 'react'",
      "state('')",
      'e => setComment(e.currentTarget.value)',
    ],
    [
      "import React from 'react'",
      "React.useState('')",
      'e => setComment(e.target.value)',
    ],
    [
      "import * as React from 'react'",
      "React.useState('')",
      'e => setComment(e.target.value)',
    ],
    ['', 'useState(props.comment)', 'e => setComment(e.target.value)'],
    ['', `useState(\`Dear \${name}\`)`, 'e => setComment(e.target.value)'],
    ['', 'useState(() => read())', 'e => setComment(e.target.value)'],
  ])(
    'skips a field that only copies its edits with %s %s',
    async (prefix, init, handler) => {
      let { mutants, skipped } = await listMutants({
        code: `${prefix}
        function Comment() {
          let [comment, setComment] = ${init}
          return <textarea value={comment} onChange={${handler}} />
        }`,
        filename: 'comment.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([
        {
          reason:
            'only this field changes comment, so the field shows the same either way',
          rule: 'react/own-changes-only',
          category: 'equivalent',
          heuristic: true,
        },
      ])
    },
  )

  it.each([
    ['on', '() => setOn(!on)'],
    ['on', 'e => setOn(e.target.checked)'],
    ['on', 'e => setOn(e.currentTarget.checked)'],
    ['on', '() => setOn(previous => !previous)'],
    ['!on', '() => setOn(!on)'],
    ['!on', '() => setOn((previous: boolean) => !previous)'],
    ['!on', 'e => setOn(!e.target.checked)'],
  ])(
    'skips a checkbox that shows %s and only mirrors edits with %s',
    async (shown, handler) => {
      let { mutants, skipped } = await listMutants({
        code: `const [on, setOn] = useState(false)
        const field = <input type="checkbox" checked={(${shown} as boolean)} onInput={${handler}} />`,
        filename: 'field.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([{ rule: 'react/own-changes-only' }])
    },
  )

  it.each([
    ['on', 'e => setOn(!e.target.checked)'],
    ['on', '() => setOn(previous => previous)'],
    ['on', '() => setOn(previous => !other)'],
    ['on', '() => setOn(() => !on)'],
    ['on', '() => setOn(!other)'],
    ['on', '() => setOn(!unknown)'],
    ['on', 'on => setOn(!on)'],
    ['!on', 'e => setOn(e.target.checked)'],
    ['!on', 'e => setOn(on)'],
    ['-on', 'e => setOn(!on)'],
  ])(
    'keeps a checkbox that shows %s and changes with %s',
    async (shown, handler) => {
      let code = `const [on, setOn] = useState(false); const other = true;
        <input type="checkbox" checked={${shown}} onChange={${handler}} />`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual([
        code.replace('checked={', 'defaultChecked={'),
      ])
    },
  )

  it.each([
    'function change(e) { setOn(e.target.checked); track(e) }',
    'const change = (e => setOn(e.target.checked)) as ChangeHandler',
    'let change = function () { setOn(!on) }',
    'const change = useCallback(e => setOn(e.target.checked), [])',
    'const change = React.useCallback(() => setOn(previous => !previous), [])',
    'const change = useCallback(() => { setOn(!on) }, [track, on])',
    'async function change() { setOn(!on); await save(!on) }',
    'const change = async e => setOn(e.target.checked)',
    'const change = e => setOn(e.target.checked); @track(<input />) class Box {}',
  ])('skips a checkbox with its own handler in %s', async handler => {
    let { mutants, skipped } = await listMutants({
      code: `import React, { useCallback, useState } from 'react'
        function Setting({ initial }) {
          const [on, setOn] = useState(initial)
          ${handler}
          return <input type="checkbox" checked={on} onChange={change} />
        }`,
      filename: 'setting.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/own-changes-only' }])
  })

  it.each([
    'const change = e => setOn(e.target.checked); const clear = () => change(EMPTY)',
    'let change = e => setOn(e.target.checked); if (locked) change = undefined',
    'const change = once(e => setOn(e.target.checked))',
    'const change = useStable(() => setOn(!on), [on])',
    'const change = async () => { await save(!on); setOn(!on) }',
    'async function change() { const saved = await save(!on); setOn(!on) }',
  ])('keeps a checkbox with the handler in %s', async handler => {
    let code = `import { useCallback, useState } from 'react'
      import { useCallback as useStable } from './hooks'
      function Setting({ initial }) {
        const [on, setOn] = useState(initial)
        ${handler}
        return <input type="checkbox" checked={on} onChange={change} />
      }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('checked={on}', 'defaultChecked={on}'),
    ])
  })

  it('keeps a field with a global useCallback', async () => {
    let code = `const [name, setName] = useState('')
      const change = useCallback(e => setName(e.target.value), [])
      const field = <input value={name} onChange={change} />`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('value={', 'defaultValue={')])
  })

  it.each([
    '<select VALUE><option>Free</option> or <option value="pro">Pro</option></select>',
    '<select VALUE>{/* Plans */}<option value={basic.id}>{basic.title}</option></select>',
    '<select VALUE><optgroup label="Paid"><option>Pro</option></optgroup></select>',
    '<input type="range" VALUE />',
    '<input type="range" min="0" max={100} step={0.5} VALUE />',
    '<input type={"range"} min={-10} max={10} VALUE />',
    '<input type="number" max={stock} VALUE />',
    '<input type="date" min={today} VALUE />',
    '<input type={shown ? "text" : "password"} VALUE />',
  ])('skips a field that only an edit changes in %s', async field => {
    let { mutants, skipped } = await listMutants({
      code: `const [plan, setPlan] = useState(initial)
        const field = ${field.replace('VALUE', 'value={plan} onChange={e => setPlan(e.target.value)}')}`,
      filename: 'field.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/own-changes-only' }])
  })

  it.each([
    '<select VALUE>{plans.map(item => <option key={item}>{item}</option>)}</select>',
    '<select VALUE><option>Free</option>{paid && <option>Pro</option>}</select>',
    '<select VALUE><optgroup label="Paid"><option>Pro</option>{more}</optgroup></select>',
    '<select VALUE><PaidPlans /></select>',
    '<select VALUE><><option>Free</option></></select>',
    '<select {...props} VALUE />',
    '<input VALUE {...props} />',
    '<input type="range" min={low} VALUE />',
    '<input type="range" max={total} VALUE />',
    '<input type={"range" as const} step={size} VALUE />',
    '<input type={type} max={total} VALUE />',
  ])('keeps a field that the browser can change in %s', async field => {
    let code = `const [plan, setPlan] = useState(initial); ${field.replace('VALUE', 'value={plan} onChange={e => setPlan(e.target.value)}')}`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('value={', 'defaultValue={')])
  })

  it.each(['type="radio"', 'type={type}', ''])(
    'keeps the checked state of an input with %s',
    async type => {
      let code = `const [on, setOn] = useState(false); <input ${type} checked={on} onChange={e => setOn(e.target.checked)} />`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual([
        code.replace('checked={', 'defaultChecked={'),
      ])
    },
  )

  it.each([
    'return <form>PHONE CODE</form>',
    'return <form>{!sent && PHONE}{sent && CODE}</form>',
    'return <>{sent ? CODE : <b>{phone}</b>}PHONE</>',
    'return sent ? CODE : <textarea value={phone} readOnly />',
    'if (!sent) return null; return CODE',
    'const field = CODE; return <form>{field}</form>',
    'const [field] = layout(CODE); return <form>{field}</form>',
  ])('skips a field with its own place in %s', async body => {
    let { mutants, skipped } = await listMutants({
      code: `function Login({ phone, sent }) {
        const [code, setCode] = useState('')
        ${body
          .replace('PHONE', '<input value={phone} readOnly />')
          .replace(
            'CODE',
            '<input value={code} onChange={e => setCode(e.target.value)} />',
          )}
      }`,
      filename: 'login.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/own-changes-only' }])
  })

  it.each([
    'return sent ? CODE : PHONE',
    'return <form>{sent ? <label>Code CODE</label> : <label>Phone PHONE</label>}<input name="note" /></form>',
    'return <form>{(!sent && PHONE) || CODE}</form>',
    'if (!sent) return PHONE; return CODE',
    'switch (step) { case 1: return PHONE; default: return CODE }',
    'let field = PHONE; if (sent) field = CODE; return <form>{field}</form>',
    'const field = CODE; return <><header>{field}</header><footer>{field}</footer></>',
  ])('keeps a field without its own place in %s', async body => {
    let code = `function Login({ phone, sent, step }) {
      const [code, setCode] = useState('')
      ${body
        .replace('PHONE', '<input value={phone} readOnly />')
        .replace(
          'CODE',
          '<input value={code} onChange={e => setCode(e.target.value)} />',
        )}
    }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('value={code}', 'defaultValue={code}'),
    ])
  })

  describe.each([
    '<input type="checkbox" checked={plan} onChange={e => setPlan(e.target.checked)} />',
    '<input type="number" value={plan} onChange={e => setPlan(e.target.value)} />',
    '<select value={plan} onChange={e => setPlan(e.target.value)}><option>Free</option></select>',
  ])('the field %s', field => {
    it.each([
      'return <form onSubmit={submit}>FIELD</form>',
      'return <form action="/save">FIELD<button formAction="/draft">Draft</button></form>',
      'return <>FIELD<form action={save} /></>',
      'return <Card action={menu}>FIELD</Card>',
      'const field = FIELD; return <form onSubmit={submit}>{field}</form>',
    ])('is skipped without a reset in %s', async body => {
      let { mutants, skipped } = await listMutants({
        code: `function Plan({ save, submit }) {
          const [plan, setPlan] = useState(initial)
          ${body.replace('FIELD', field)}
        }`,
        filename: 'plan.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([{ rule: 'react/own-changes-only' }])
    })

    it.each([
      'return <form action={save}><div>FIELD</div></form>',
      'return <form>FIELD<button formAction={save}>Save</button></form>',
      'return <form>FIELD<button type="reset">Clear</button></form>',
      'return <form onSubmit={e => { submit(e); e.currentTarget.reset() }}>FIELD</form>',
      'return <form onSubmit={e => send(() => requestFormReset(e.target))}>FIELD</form>',
      'return <form onSubmit={submit}>FIELD<ResetButton /></form>',
      'return <Form.Root action={save}>FIELD</Form.Root>',
      'const field = FIELD; return <form action={save}>{field}</form>',
    ])('keeps its change with a reset in %s', async body => {
      let code = `function Plan({ save, submit }) {
        const [plan, setPlan] = useState(initial)
        ${body.replace('FIELD', field)}
      }`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual([
        code
          .replace('checked={', 'defaultChecked={')
          .replace('value={', 'defaultValue={'),
      ])
    })
  })

  it.each([
    '<input name="title" VALUE />',
    '<input type="date" VALUE />',
    '<input type="range" VALUE />',
    '<textarea VALUE />',
  ])('skips %s, which keeps its text after a reset', async field => {
    let { mutants, skipped } = await listMutants({
      code: `const [title, setTitle] = useState('')
        const form = <form action={save}>
          ${field.replace('VALUE', 'value={title} onChange={e => setTitle(e.target.value)}')}
          <button type="reset">Clear</button>
        </form>`,
      filename: 'form.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/own-changes-only' }])
  })

  it.each([
    'e => setName(e.target.value.trim())',
    'e => valid(e.target.value) && setName(e.target.value)',
    'e => { if (e.target.value.length > 3) return; setName(e.target.value) }',
    'e => { if (valid(e)) setName(e.target.value) }',
    'e => { const changed = valid(e) && setName(e.target.value) }',
    'e => { return valid(e) && setName(e.target.value) }',
    'e => setName(Number(e.target.value))',
    'e => setName(e.target.value.slice(1))',
    'e => setName(e.target.value.toUpperCase())',
    'e => setName(e.target.checked)',
    'e => setName(e.other.value)',
    'e => setName(e[target].value)',
    'e => setName(other.target.value)',
    '(_, e) => setName(e.target.value)',
    'e => { if (ready) { let e = other; setName(e.target.value) } }',
    '() => setName(e.target.value)',
    'e => setName(e.value)',
    'e => { let x = e.target.value; setName(x) }',
    'e => setName(e.target.value, e)',
    '() => setName()',
    'e => { setName(e.target.value); setName("") }',
    '() => setName(!name)',
    'e => { let update = setName; update(e.target.value) }',
    'e => other(setName)',
    'e => other(e => setName(e.target.value))',
    'handleChange',
    'setName',
  ])('keeps the change for %s', async handler => {
    let code = `const [name, setName] = useState(''); <input value={name} onChange={${handler}} />`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('value={', 'defaultValue={')])
  })

  it.each([
    "const [form, setForm] = useState(''); <input value={form.name} onChange={e => setForm(e.target.value)} />",
    "const [name] = useState(''); <input value={name} onChange={update} />",
    "const [value, name] = useState(''); <input value={name} onChange={update} />",
    "const [name, setName, saved] = useState(''); <input value={saved} onChange={e => setName(e.target.value)} />",
    "const [name, setName] = useState(''); setName(''); <input value={name} onChange={e => setName(e.target.value)} />",
    "const [name, setName] = useState(''); <input value={name} onChange={update} onBlur={e => setName(e.target.value)} />",
    "import { useState } from 'other'; const [name, setName] = useState(''); <input value={name} onChange={e => setName(e.target.value)} />",
    "const [name, setName] = useCustom(''); <input value={name} onChange={e => setName(e.target.value)} />",
    "const [name, setName] = useState(''); <input value={!name} onChange={e => setName(!e.target.value)} />",
  ])('keeps a field without a matching local setter in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('value={', 'defaultValue={')])
  })

  it.each([
    'const load = () => import(getPath(setName))',
    '@subscribe(setName) class Row {}',
    'enum Entry { Name = register(setName) }',
  ])('keeps a setter reference outside the runtime tree in %s', async extra => {
    let code = `function Form() {
      const [name, setName] = useState('')
      ${extra}
      return <input value={name} onChange={e => setName(e.target.value)} />
    }`
    let { mutants } = await listMutants({
      extends: ['recommended', 'react/recommended'],
      filename: 'form.tsx',
      plugins: { react },
      code,
    })
    expect(
      mutants.find(change => change.mutator === 'react/controlled-input')?.code,
    ).toBe(code.replace('value={', 'defaultValue={'))
  })

  it.each([
    'return items.map(i => FIELD)',
    'return items.map(i => <label>Item {i.id} FIELD</label>)',
    'return Array.from(items, i => FIELD)',
    'return items.map(function (i) { return FIELD })',
    'function Row(i) { return FIELD } return items.map(Row)',
    'for (let i of items) rows.push(FIELD)',
    'for (let i in items) rows.push(FIELD)',
    'for (let i = first; i; i = i.next) rows.push(FIELD)',
    'let i = first; while (i) { rows.push(FIELD); i = i.next }',
    'let i = first; do { rows.push(FIELD); i = i.next } while (i)',
  ])('keeps a repeated field sharing the same state in %s', async body => {
    let field =
      '<input key={i.id} value={q} onChange={e => setQ(e.target.value)} />'
    let code = `function Form(items){ const [q, setQ] = useState(''); ${body.replace('FIELD', field)} }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace('value={', 'defaultValue={')])
  })

  it('keeps both fields when they share a setter', async () => {
    let code = `const [name, setName] = useState('')
      const fields = <>
        <input value={name} onChange={e => setName(e.target.value)} />
        <textarea value={name} onInput={e => setName(e.target.value)} />
      </>`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('<input value', '<input defaultValue'),
      code.replace('<textarea value', '<textarea defaultValue'),
    ])
  })

  it.each(['form.jsx', 'form.tsx'])(
    'focuses on the attribute inside the form in %s',
    async filename => {
      let form = `<form>
  <input
    value={query}
    onChange={update}
  />
</form>`
      let { mutants } = await listMutants({
        code: `function Search() { return ${form} }`,
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        {
          focus: {
            replacement: 'defaultValue',
            original: 'value',
            column: 5,
            line: 3,
          },
          code: `function Search() { return ${form.replace('value', 'defaultValue')} }`,
        },
      ])
    },
  )

  it.each([
    `<form>
      {/* mootant-ignore-next-line react/controlled-input: reset checked elsewhere */}
      <input value={query} onChange={update} />
    </form>`,
    `<input
      // mootant-ignore-next-line react/controlled-input: reset checked elsewhere
      value={query}
      onChange={update}
    />`,
  ])('ignores the change on the next line of %s', async code => {
    let { mutants, ignored } = await listMutants({
      filename: 'form.tsx',
      plugins: { react },
      mutators: MUTATORS,
      code,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ reason: 'reset checked elsewhere' }])
  })

  it('keeps the change when only the opening line of the tag is ignored', async () => {
    let { mutants, ignored } = await listMutants({
      code: `<form>
        {/* mootant-ignore-next-line react/controlled-input: reset checked elsewhere */}
        <input
          value={query}
          onChange={update}
        />
      </form>`,
      filename: 'form.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(ignored).toStrictEqual([])
    expect(mutants).toMatchObject([{ focus: { original: 'value' } }])
  })

  describe.each([
    ['Search', SEARCH, '<form'],
    ['PostForm', POST, '<form'],
    ['a named handler', HANDLER, '<input'],
    ['a list item', LIST, '<li'],
  ])('the return of %s', (_, code, tag) => {
    it('is skipped as solitary in recommended', async () => {
      let { mutants, skipped } = await listMutants({
        extends: ['recommended'],
        filename: 'form.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
        code,
      })

      /**
       * Newer cores can also change the form action before reaching the field.
       */
      let action = mutants.find(
        mutant =>
          mutant.mutator === 'jsx-element' && mutant.original === 'formAction',
      )
      let rename = mutants.find(
        mutant => mutant.mutator === 'react/controlled-input',
      )
      expect(rename).toBeDefined()
      let first = action ?? rename!
      expect(
        skipped!.find(skip => skip.original.startsWith(tag)),
      ).toMatchObject({
        by: { mutator: first.mutator, id: first.id },
        replacement: 'undefined',
        mutator: 'return-value',
        rule: 'solitary',
      })
    })

    it('stays in strict', async () => {
      let { mutants } = await listMutants({
        filename: 'form.tsx',
        extends: ['strict'],
        plugins: { react },
        mutators: MUTATORS,
        code,
      })

      expect(
        mutants.find(
          mutant =>
            mutant.original.startsWith(tag) &&
            mutant.mutator === 'return-value',
        ),
      ).toMatchObject({
        replacement: 'undefined',
      })
    })
  })

  describe.each(['recommended', 'strict'])('with the %s preset', preset => {
    it('keeps the change to the handler alongside the rename', async () => {
      let { mutants, skipped } = await listMutants({
        filename: 'form.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code: SEARCH,
      })

      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/controlled-input',
          rule: 'duplicate',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({ mutator: 'react/controlled-input' }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          original: 'setQuery(e.target.value)',
          replacement: 'undefined',
          mutator: 'return-value',
        }),
      )
    })

    it('keeps the changes to the lookup key and the quoted default value', async () => {
      let { mutants, skipped } = await listMutants({
        filename: 'form.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code: POST,
      })

      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/controlled-input',
          rule: 'duplicate',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          focus: expect.objectContaining({
            original: 'defaultValue',
            replacement: 'value',
          }) as unknown,
          mutator: 'react/controlled-input',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'string-literal',
          original: "'title'",
          replacement: "''",
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'string-literal',
          original: '"Draft"',
          replacement: '""',
        }),
      )
    })
  })
})
