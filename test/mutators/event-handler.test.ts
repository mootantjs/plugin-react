import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/event-handler': 'on' } as const

const DIALOG = `function Dialog({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog">
      <p>Saved</p>
      <button onClick={onClose}>Close</button>
    </div>
  )
}`

const POST_FORM = `function PostForm({ save }: { save: (title: string) => Promise<string> }) {
  let [message, formAction, isPending] = useActionState(
    async (_previous: string | null, data: FormData) => {
      return save(String(data.get('title')))
    },
    null,
  )
  return (
    <form action={formAction}>
      <input aria-label="Title" name="title" defaultValue="Draft" />
      <button type="submit" disabled={isPending}>
        Save
      </button>
      {message && <p>{message}</p>}
    </form>
  )
}`

describe.concurrent('eventHandler', () => {
  it.each(['<Handler />', '<Handler.Item />', '<Handler.Item.View />'])(
    'keeps a handler also referenced by %s',
    async tag => {
      let code = `function Handler() { save() } const page = <><button onClick={Handler} />${tag}</>`
      let mutants = await listMutations(code, {
        mutators: { ...MUTATORS, 'statement-removal': 'on' },
      })
      expect(mutants).toContain(code.replace('{Handler}', '{undefined}'))
    },
  )

  it('does not count a shadowing JSX name as a reference', async () => {
    let code =
      'function Handler() { save() } function View(Handler) { return <Handler /> } const view = <><ui.Row/><svg:path/><button onClick={Handler} /></>'
    let mutants = await listMutations(code, {
      mutators: { ...MUTATORS, 'statement-removal': 'on' },
    })
    expect(mutants).not.toContain(code.replace('{Handler}', '{undefined}'))
  })

  it.each([
    'onClose',
    'props.onClose',
    'this.handleClick',
    'store.reset',
    'user?.logout',
    'user?.logout!',
    "handlers['save']",
    '(onClose)',
    'props.onOpen!',
    'onClose as () => void',
  ])('replaces the whole handler expression %s', async handler => {
    let mutants = await listMutations(`<button onClick={${handler}} />`, {
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual(['<button onClick={undefined} />'])
  })

  it('reports the parentheses even on a nested field', async () => {
    let { mutants } = await listMutants({
      code: '<><input value={q} onChange={(props.onType!)} /></>',
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants).toMatchObject([
      {
        focus: { original: '(props.onType!)', replacement: '() => {}' },
        code: '<><input value={q} onChange={() => {}} /></>',
      },
    ])
  })

  it.each([
    'function Dialog({ onClose }) { return <button onClick={onClose} /> }',
    '<div>{open && <button onClick={onClose}>x</button>}</div>',
  ])('leaves out the callback in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{onClose}', '{undefined}')])
  })

  it.each([
    '<Button onPress={onSelect} />',
    '<Field onChange={onSelect} />',
    '<Field value={v} onChange={onSelect} />',
    '<Fields.Input value={v} onChange={onSelect} />',
    'function Dialog({ onSelect }) { return <Modal onSelect={onSelect} /> }',
    'items.map(item => <Item key={item.id} onSelect={onSelect} />)',
    "import { onSelect } from './actions'; <Item onSelect={onSelect} />",
    'let [, onSelect] = useReducer(reduce, 0); <Item onSelect={onSelect} />',
  ])('passes an empty function to the component in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{onSelect}', '{() => {}}')])
  })

  it.each([
    '<input value={q} onChange={onType} />',
    '<textarea value={t} onChange={onType} />',
    '<select onChange={onType} value={v} />',
    '<input type="checkbox" checked={on} onChange={onType} />',
    '<input {...props} value={q} onChange={onType} />',
    '<input value={q} onInput={onType} />',
    '<textarea value={t} onInput={onType} />',
    '<select onInput={onType} value={v} />',
    '<input {...field} onChange={onType} />',
    '<input defaultValue="a" onChange={onType} />',
    '<input type="checkbox" checked={on} onInput={onType} />',
  ])('keeps an empty change handler on %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{onType}', '{() => {}}')])
  })

  it.each([
    '<my-field value={v} onChange={setName} />',
    '<svg:text onClick={setName} />',
    '<input value={q} onFocus={setName} />',
  ])('writes undefined for the handler on %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{setName}', '{undefined}')])
  })

  it.each([
    { callee: 'useActionState', prefix: '' },
    { callee: 'React.useActionState', prefix: '' },
    { callee: "React['useActionState']", prefix: '' },
    {
      prefix: "import { useActionState } from 'react'; ",
      callee: 'useActionState',
    },
    {
      prefix: "import { useActionState as useSave } from 'react'; ",
      callee: 'useSave',
    },
    { prefix: "import React from 'react'; ", callee: 'React.useActionState' },
    { prefix: "import * as R from 'react'; ", callee: 'R.useActionState' },
  ])(
    'recognizes the action from $prefix$callee',
    async ({ prefix, callee }) => {
      let declaration = `${prefix}let [state, formAction] = ${callee}(save, null); `
      let mutants = await listMutations(
        `${declaration}<form action={formAction} />`,
        {
          mutators: MUTATORS,
        },
      )

      expect(mutants).toStrictEqual([`${declaration}<form action={''} />`])
    },
  )

  it.each([
    { value: 'save', mutant: "''" },
    { value: 'save as Action', mutant: "''" },
    { value: 'save!', mutant: "''" },
    { value: '(save)', mutant: "('')" },
    { value: '(save as Action)', mutant: "('')" },
  ])(
    'writes an empty action for the form in action={$value}',
    async ({ mutant, value }) => {
      let declaration = 'let [, save] = useActionState(run, null); '
      let mutants = await listMutations(
        `${declaration}<form action={${value}}><button /></form>`,
        { mutators: MUTATORS },
      )

      expect(mutants).toStrictEqual([
        `${declaration}<form action={${mutant}}><button /></form>`,
      ])
    },
  )

  it.each([
    '<Form action={save} />',
    '<ui.form action={save} />',
    '<Form action={(save)} />',
    '<SubmitButton formAction={save} />',
  ])('passes an empty action to the component in %s', async element => {
    let declaration = 'let [, save] = useActionState(run, null); '
    let mutants = await listMutations(`${declaration}${element}`, {
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([
      `${declaration}${element.replace(/\{\(?save\)?\}/u, '{() => {}}')}`,
    ])
  })

  it.each([
    '<my-form action={save} />',
    '<form><button formAction={save} /></form>',
    '<form formAction={(save)}><button /></form>',
    '<form><button formAction={(save)} /></form>',
  ])(
    'writes undefined for an action other than the action of a native form in %s',
    async element => {
      let declaration = 'let [, save] = useActionState(run, null); '
      let mutants = await listMutations(`${declaration}${element}`, {
        mutators: MUTATORS,
      })

      expect(mutants).toStrictEqual([
        `${declaration}${element.replace(/\{\(?save\)?\}/u, '{undefined}')}`,
      ])
    },
  )

  it('recognizes the action of a submit button', async () => {
    let declaration = 'const [, publish] = useActionState(save, null); '
    let mutants = await listMutations(
      `${declaration}<button formAction={publish} />`,
      {
        mutators: MUTATORS,
      },
    )

    expect(mutants).toStrictEqual([
      `${declaration}<button formAction={undefined} />`,
    ])
  })

  it.each([
    'function publish() { save() }',
    'let publish = function () { save() }',
    'const publish = (() => save()) as Action',
  ])(
    'disconnects each use of a shared form action in %s',
    async declaration => {
      let code = `${declaration}; <form action={publish}><button formAction={publish} /></form>`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual(
        [
          code.replace('formAction={publish}', 'formAction={undefined}'),
          code.replace('action={publish}', "action={''}"),
        ].toSorted(),
      )
    },
  )

  it.each([
    'function save() { onSave() }',
    "import { useCallback } from 'react'; const save = useCallback(() => onSave(), [onSave])",
  ])(
    'disconnects both references even with core mutators on in %s',
    async declaration => {
      let code = `${declaration}; <button onClick={save} onFocus={save} />`
      let { mutants } = await listMutants({
        extends: ['recommended'],
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        code,
      })

      expect(
        mutants
          .filter(mutant => mutant.mutator === 'react/event-handler')
          .map(mutant => mutant.code),
      ).toStrictEqual([
        code.replace('onClick={save}', 'onClick={undefined}'),
        code.replace('onFocus={save}', 'onFocus={undefined}'),
      ])
    },
  )

  it.each([
    '<button onClick={() => onClose()} />',
    '<button onClick={function () { onClose() }} />',
    '<button onClick={undefined} onFocus={null} />',
    '<Dialog onClose={undefined} />',
    '<Dialog buttonProps={buttonProps} />',
    '<button onClick={open ? a : b} />',
    '<button onClick={open && onClose} />',
    '<button onClick={makeHandler(id)} />',
    '<button onClick={makeHandler?.(id)} />',
    '<button onClick />',
    '<button onclick={save} on-click={save} onClick:once={save} />',
    '<input value={name} ref={inputRef} />',
    '<form action="/search"><button formAction="/other" /></form>',
    '<form action={props.action} />',
    '<form action={submit} />',
    'function Form({ action }) { return <form action={action} /> }',
    "import { submitPost } from './post'; <button formAction={submitPost} />",
    'let action; <form action={action} />',
    'var action = () => save(); <form action={action} />',
    'let action = url; <form action={action} />',
    'let { action } = props; <form action={action} />',
    'let [state, dispatch] = useReducer(reduce, 0); <form action={dispatch} />',
    'let [state] = useActionState(save, null); <form action={state} />',
    'let [, action] = pair; <form action={action} />',
    'let [, action] = custom.useActionState(save, null); <form action={action} />',
    'let [, action] = React[hook](save, null); <form action={action} />',
    'class Hooks { #useActionState() {} render(React) { let [, action] = React.#useActionState(save, null); return <form action={action} /> } }',
    'let [, action] = getReact().useActionState(save, null); <form action={action} />',
    'let [, action] = getHook()(save, null); <form action={action} />',
    "import { useActionState } from 'other'; let [, action] = useActionState(save, null); <form action={action} />",
    "import React from 'other'; let [, action] = React.useActionState(save, null); <form action={action} />",
    'function Form(useActionState) { let [, action] = useActionState(save, null); return <form action={action} /> }',
    'function Form(React) { let [, action] = React.useActionState(save, null); return <form action={action} /> }',
    "import { useCallback } from 'react'; const save = useCallback(() => publish(), []); <form action={save} />",
  ])('ignores %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([
    'function save() { onSave() }',
    'const save = () => onSave()',
    'function save() { console.log("clicked") }',
    'const save = () => console.info("next")',
  ])(
    'keeps the only use when core mutators are off in %s',
    async declaration => {
      let mutants = await listMutations(
        `${declaration}; <button onClick={save} />`,
        {
          mutators: MUTATORS,
        },
      )

      expect(mutants).toStrictEqual([
        `${declaration}; <button onClick={undefined} />`,
      ])
    },
  )

  it.each([
    { declaration: 'function save() {\n  onSave()\n  notify()\n}', line: 2 },
    {
      declaration:
        'function save() {\n  // mootant-ignore-next-line statement-removal\n  onSave()\n  notify()\n}',
      line: 4,
    },
    {
      declaration: 'function save(e) {\n  e.preventDefault()\n  onSave()\n}',
      line: 3,
    },
    {
      declaration: 'function save() {\n  console.log("saving")\n  onSave()\n}',
      line: 3,
    },
    { declaration: 'const save = (e) => { store.save(e) }', line: 1 },
    { declaration: 'let save = () => { target.value = value }', line: 1 },
    { declaration: 'function save() {\n  onSave?.()\n}', line: 2 },
    { declaration: 'function save() {\n  props.onSave?.(value)\n}', line: 2 },
    {
      declaration:
        'function save(next) {\n  setTheme(next as Theme)\n  notify()\n}',
      line: 2,
    },
    {
      declaration:
        'function save(e) {\n  setName((e.target as HTMLInputElement).value)\n  notify()\n}',
      line: 2,
    },
    {
      declaration:
        'function save(next) {\n  (onSave as Save)?.(next!)\n  notify()\n}',
      line: 2,
    },
    {
      declaration:
        'function save() {\n  props?.onSave(user?.id)\n  notify()\n}',
      line: 2,
    },
    {
      declaration:
        "import { useCallback } from 'react'; const save = useCallback(() => { onSave(value) }, [onSave, value])",
      line: 1,
    },
    {
      declaration:
        "import { useCallback as memo } from 'react'; const save = memo(function () { onSave() }, [])",
      line: 1,
    },
  ])(
    'names the first active statement in $declaration',
    async ({ declaration, line }) => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}; <button onClick={save} />`,
        extends: ['recommended'],
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({ mutator: 'statement-removal', line }),
      )
      expect(
        skipped!.find(skip => skip.mutator === 'react/event-handler'),
      ).toMatchObject({
        reason:
          'save is used only here, and removing a statement of it already makes the handler skip that work',
        by: { mutator: 'statement-removal', line },
        rule: 'react/local-handler',
        category: 'subsumed',
        original: 'save',
        heuristic: true,
      })
    },
  )

  it.each([
    'const reset = () => onSave()',
    'const reset = () => onReset?.()',
    'const reset = () => value',
    "import { useCallback } from 'react'; const reset = useCallback(() => onReset(), [onReset])",
    "import React from 'react'; const reset = React.useCallback(() => setValue(value), [])",
    "import * as R from 'react'; const reset = R.useCallback(() => onReset(), [])!",
  ])('names the return value of the arrow in %s', async declaration => {
    let { mutants, skipped } = await listMutants({
      code: `${declaration}; <button onClick={reset} />`,
      extends: ['recommended'],
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toContainEqual(
      expect.objectContaining({
        replacement: 'undefined',
        mutator: 'return-value',
      }),
    )
    expect(
      skipped!.find(skip => skip.mutator === 'react/event-handler'),
    ).toMatchObject({
      reason:
        'reset is used only here, and returning undefined from it already makes the handler skip that work',
      by: { mutator: 'return-value', line: 1 },
      rule: 'react/local-handler',
      category: 'subsumed',
      original: 'reset',
      heuristic: true,
    })
  })

  it.each([
    'setTheme(event.target.value as Theme)',
    'setTheme(event.target?.value)',
  ])(
    'names the removal of %s, not the one that state-snapshot displaces',
    async setter => {
      let { mutants, skipped } = await listMutants({
        code: `function Picker({ onChange }) {
  let [theme, setTheme] = useState('light')
  function change(event) {
    ${setter}
    onChange(event.target.value)
  }
  return <Select value={theme} onValueChange={change} />
}`,
        extends: ['recommended', 'react/recommended'],
        filename: 'example.tsx',
        plugins: { react },
        skipped: true,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({ mutator: 'statement-removal', line: 4 }),
      )
      expect(skipped).toMatchObject([
        { by: { mutator: 'react/state-snapshot' }, rule: 'solitary', line: 5 },
        {
          by: { mutator: 'statement-removal', line: 4 },
          mutator: 'react/event-handler',
          rule: 'react/local-handler',
        },
      ])
    },
  )

  it.each([
    'const noop = () => {}',
    'let noop = function () {}',
    'function noop(event) {}',
    'export function noop() {}',
    "import { useCallback } from 'react'; const noop = useCallback(() => {}, [])",
  ])('skips each use of an empty function in %s', async declaration => {
    let { mutants, skipped } = await listMutants({
      code: `${declaration}; <><button onClick={noop} /><Field onChange={noop} /></>`,
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject(
      ['undefined', '() => {}'].map(replacement => ({
        reason:
          'noop is an empty function, so the handler already does nothing',
        rule: 'react/empty-handler',
        category: 'equivalent',
        original: 'noop',
        heuristic: true,
        replacement,
      })),
    )
  })

  it.each([
    'const noop = async () => {}',
    'function* noop() {}',
    'const noop = (id = nextId()) => {}',
    'const noop = () => undefined',
    'function noop() { save() }',
    'let noop = () => {}; noop = save',
  ])('keeps a handler that may do something in %s', async declaration => {
    let code = `${declaration}; <Field onChange={noop} />`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{noop}', '{() => {}}')])
  })

  it.each([
    { element: '<button formAction={noop} />', replacement: 'undefined' },
    { element: '<Form action={noop} />', replacement: '() => {}' },
    { element: '<form action={noop} />', replacement: "''" },
  ])(
    'keeps the mutant of an empty action in $element',
    async ({ replacement, element }) => {
      let code = `function noop() {} ${element}`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual([
        code.replace('{noop}', `{${replacement}}`),
      ])
    },
  )

  it.each([
    { element: '<button formAction={publish} />', replacement: 'undefined' },
    { element: '<form action={publish} />', replacement: "''" },
  ])(
    'skips a local action used only by $element',
    async ({ replacement, element }) => {
      let { skipped } = await listMutants({
        code: `function publish() { save() } ${element}`,
        extends: ['recommended'],
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(
        skipped!.find(skip => skip.mutator === 'react/event-handler'),
      ).toMatchObject({
        reason:
          'publish is used only here, and removing a statement of it already makes the handler skip that work',
        by: { mutator: 'statement-removal', line: 1 },
        rule: 'react/local-handler',
        original: 'publish',
        replacement,
      })
    },
  )

  it.each([
    { declaration: 'export function save() {\n  onSave()\n}' },
    { declaration: 'export const save = () => onSave()' },
    { declaration: 'export default function save() {\n  onSave()\n}' },
    { declaration: 'function save() {\n  onSave()\n}\nexport { save }' },
    { declaration: 'const save = () => onSave()\nexport { save as default }' },
    { declaration: 'function save() {\n  onSave()\n}\nexport default save' },
    { declaration: 'declare const save = () => onSave()' },
    {
      declaration: 'export let save = async () => {\n  await onSave(1)\n}',
      preset: 'strict',
    },
    {
      declaration: 'export function save() {\n  publish()\n}',
      attribute: 'formAction',
    },
  ])(
    'keeps the mutant of an exported function in $declaration',
    async ({ preset = 'recommended', attribute = 'onClick', declaration }) => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}; <button ${attribute}={save} />`,
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
      })

      expect(
        mutants.find(mutant => mutant.mutator === 'react/event-handler'),
      ).toMatchObject({ replacement: 'undefined', original: 'save' })
      expect(skipped).not.toContainEqual(
        expect.objectContaining({ mutator: 'react/event-handler' }),
      )
    },
  )

  it.each([
    "function save() { console.log('clicked') }",
    "const save = () => console.info('next')",
    "import { useCallback } from 'react'; const save = useCallback(() => { console.log('clicked') }, [])",
    "import { useCallback } from 'other'; const save = useCallback(() => run(), [])",
    'const save = useCallback(() => run(), [])',
    'const save = React.useCallback(() => run(), [])',
    "import { useCallback } from 'react'; const save = useCallback(onSave, [])",
    "import { useCallback } from 'react'; const save = useCallback(...args)",
    "import { useCallback } from 'react'; const save = useCallback()",
    'function save() { return onSave() }',
    'function save(e) { e.preventDefault() }',
    'function save(e = fallback) { e.preventDefault() }',
    'function save(event) { event.stopPropagation() }',
    'function save() { result }',
    'function save() { count++ }',
    'function save() { total += 1 }',
    'async function save() { await onSave() }',
    'function save() { onSave(1) }',
    'function save() { onSave?.(1) }',
    'function save() { onSave(items[0]) }',
    'function save() { onSave(title.trim().length) }',
    "function save() { getStore('cart').save() }",
    'function save() { items.reverse() }',
    'const save = () => title.trim()',
    'const save = () => onSave(getId())',
    'const save = () => store[method]()',
    'const save = (): void => onSave()',
    'const save = () => 1',
    'const save = () => undefined',
    'const save = () => void onSave()',
    'const save = () => onSave(1)',
    'const save = () => onSave?.(1)',
    "import React from 'react'; const save = React.useCallback(() => setValue(''), [])",
    'function save() {\n  // mootant-ignore-next-line statement-removal\n  onSave()\n}',
    'const save = () =>\n  // mootant-ignore-next-line return-value\n  onSave()',
    'const save = () => (\n  // mootant-ignore-next-line return-value\n  onSave()\n)',
  ])('keeps the handler without an active removal in %s', async declaration => {
    let { mutants } = await listMutants({
      code: `${declaration}; <button onClick={save} />`,
      extends: ['recommended'],
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(
      mutants.find(mutant => mutant.mutator === 'react/event-handler'),
    ).toMatchObject({
      replacement: 'undefined',
      original: 'save',
    })
  })

  it('finds the first statement removal that survives solitary', async () => {
    let { mutants, skipped } = await listMutants({
      code: 'function save() { onSave(1)\n notify() }\n<button onClick={save} />',
      extends: ['recommended'],
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })
    expect(mutants).toContainEqual(
      expect.objectContaining({ mutator: 'statement-removal', line: 2 }),
    )
    expect(
      skipped!.find(skip => skip.mutator === 'react/event-handler'),
    ).toMatchObject({
      by: { mutator: 'statement-removal', line: 2 },
      rule: 'react/local-handler',
    })
  })

  it.each([
    'function save() {\n  onSave?.(1)\n}',
    'async function save() {\n  await onSave({ id })\n}',
    'function save() {\n  store.count++\n}',
    'function save() {\n  store.total += 1\n}',
    'function save() {\n  new Toast(message)\n}',
    'function save() {\n  delete cache[key]\n}',
    'function save() {\n  void onSave?.()\n}',
    'async function save() {\n  await new Promise(done => setTimeout(done, 100))\n}',
  ])('names the removal that strict keeps in %s', async declaration => {
    let { mutants, skipped } = await listMutants({
      code: `${declaration}\n<button onClick={save} />`,
      filename: 'example.tsx',
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toContainEqual(
      expect.objectContaining({ mutator: 'statement-removal', line: 2 }),
    )
    expect(
      skipped!.find(skip => skip.mutator === 'react/event-handler'),
    ).toMatchObject({
      reason:
        'save is used only here, and removing a statement of it already makes the handler skip that work',
      by: { mutator: 'statement-removal', line: 2 },
      rule: 'react/local-handler',
      original: 'save',
    })
  })

  it.each([
    'function save(event) {\n  void event.preventDefault()\n  onSave()\n}',
    'async function save(event) {\n  await event.preventDefault()\n  onSave()\n}',
    'async function save(event) {\n  void (await event.stopPropagation?.())\n  onSave()\n}',
  ])(
    'looks past void and await before an event method in strict in %s',
    async declaration => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}\n<button onClick={save} />`,
        filename: 'example.tsx',
        extends: ['strict'],
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({ mutator: 'statement-removal', line: 3 }),
      )
      expect(
        skipped!.find(skip => skip.mutator === 'react/event-handler'),
      ).toMatchObject({
        by: { mutator: 'statement-removal', line: 3 },
        rule: 'react/local-handler',
      })
    },
  )

  it.each([
    'function save() { void value }',
    'function save() { -count }',
    'const save = () => console.info(value)',
    'function save(event) { void event.preventDefault() }',
    'async function save(event) { await event.preventDefault() }',
  ])(
    'keeps the handler without a removal in strict in %s',
    async declaration => {
      let { mutants } = await listMutants({
        code: `${declaration}; <button onClick={save} />`,
        filename: 'example.tsx',
        extends: ['strict'],
        plugins: { react },
        mutators: MUTATORS,
      })

      expect(
        mutants.find(mutant => mutant.mutator === 'react/event-handler'),
      ).toMatchObject({
        replacement: 'undefined',
        original: 'save',
      })
    },
  )

  it.each([
    "import { setTimeout } from 'node:timers/promises'; async function save() { await setTimeout(100) }",
    'async function save() { await scheduler.wait(100) }',
  ])(
    'keeps the handler that only waits for a timer in %s',
    async declaration => {
      let { mutants, skipped } = await listMutants({
        code: `${declaration}; <button onClick={save} />`,
        filename: 'example.tsx',
        extends: ['strict'],
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(skipped).toContainEqual(
        expect.objectContaining({
          mutator: 'statement-removal',
          rule: 'timer-delay',
        }),
      )
      expect(
        mutants.find(mutant => mutant.mutator === 'react/event-handler'),
      ).toMatchObject({
        replacement: 'undefined',
        original: 'save',
      })
    },
  )

  it('leaves a simple method call to statement-removal when method-call is off', async () => {
    let { mutants } = await listMutants({
      code: 'function save() { items.reverse() } <button onClick={save} />',
      mutators: { ...MUTATORS, 'statement-removal': 'on' },
      filename: 'example.tsx',
      plugins: { react },
    })

    expect(mutants).toMatchObject([{ mutator: 'statement-removal' }])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'places the change in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: '<button onClick={onClose} />',
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        { replacement: 'undefined', original: 'onClose' },
      ])
    },
  )

  it('enables the handler in the recommended preset under an alias', async () => {
    let { mutants } = await listMutants({
      code: '<button onClick={onClose} />',
      extends: ['ui/recommended'],
      filename: 'example.tsx',
      plugins: { ui: react },
    })

    expect(mutants).toMatchObject([
      {
        mutator: 'ui/event-handler',
        replacement: 'undefined',
        original: 'onClose',
      },
    ])
  })

  it('honors a JSX ignore comment above the button', async () => {
    let { mutants, ignored } = await listMutants({
      code: [
        '<div>',
        '  {/* mootant-ignore-next-line react/event-handler: covered elsewhere */}',
        '  <button onClick={onClose}>Close</button>',
        '</div>',
      ].join('\n'),
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([
      { mutator: 'react/event-handler', original: 'onClose', line: 3 },
    ])
  })

  it.each(['recommended', 'strict'])(
    'keeps the click handler mutant in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        filename: 'dialog.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code: DIALOG,
      })

      expect(
        mutants.find(mutant => mutant.mutator === 'react/event-handler'),
      ).toMatchObject({
        replacement: 'undefined',
        original: 'onClose',
      })
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/event-handler',
          rule: 'duplicate',
        }),
      )
    },
  )

  it.each([
    { preset: 'recommended', value: 'formAction' },
    { value: 'formAction', preset: 'strict' },
    { preset: 'recommended', value: '(formAction)' },
  ])(
    'keeps both the action {$value} and its lookup key in $preset',
    async ({ preset, value }) => {
      let code = POST_FORM.replace('{formAction}', `{${value}}`)
      let { mutants, skipped } = await listMutants({
        filename: 'post-form.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
        code,
      })

      expect(
        mutants.filter(mutant => mutant.original === 'formAction'),
      ).toMatchObject([
        {
          code: code.replace(
            `{${value}}`,
            `{${value.replace('formAction', "''")}}`,
          ),
          mutator: 'jsx-element',
          replacement: "''",
        },
      ])
      expect(
        skipped!.filter(skip => skip.mutator === 'react/event-handler'),
      ).toMatchObject([
        {
          by: { mutator: 'jsx-element' },
          original: 'formAction',
          replacement: "''",
          rule: 'duplicate',
        },
      ])
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'string-literal',
          original: "'title'",
          replacement: "''",
        }),
      )
    },
  )

  it.each([
    { element: '<div role="dialog">', code: DIALOG },
    { element: '<form action={formAction}>', code: POST_FORM },
  ])(
    'subsumes the return of $element in recommended',
    async ({ element, code }) => {
      let { skipped } = await listMutants({
        extends: ['recommended'],
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
        code,
      })

      expect(
        skipped!.find(skip => skip.original.startsWith(element)),
      ).toMatchObject({
        by: { mutator: 'jsx-element' },
        replacement: 'undefined',
        mutator: 'return-value',
        rule: 'solitary',
      })
    },
  )

  it('keeps the return of the whole dialog in strict', async () => {
    let { mutants } = await listMutants({
      filename: 'dialog.tsx',
      extends: ['strict'],
      plugins: { react },
      mutators: MUTATORS,
      code: DIALOG,
    })

    expect(
      mutants.find(
        mutant =>
          mutant.mutator === 'return-value' &&
          mutant.original.startsWith('<div role="dialog">'),
      ),
    ).toMatchObject({
      replacement: 'undefined',
      mutator: 'return-value',
    })
  })
})
