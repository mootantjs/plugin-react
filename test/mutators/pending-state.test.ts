import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/pending-state': 'on' } as const

const TRANSITION = 'const [isPending, startTransition] = useTransition(); '

const BUTTON = '<button disabled={isPending}>Save</button>'

const SAVE_BUTTON = `function SaveButton() {
  const { pending } = useFormStatus()
  return <button type="submit" disabled={pending}>Save</button>
}`

const POST_FORM = `function PostForm({ save }: { save: (title: string) => Promise<string> }) {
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

describe.concurrent('pendingState', () => {
  it.each([
    ['const { pending } = useFormStatus()', 'pending'],
    ['const { pending: submitting } = useFormStatus()', 'submitting'],
    ["const { 'pending': busy } = useFormStatus()", 'busy'],
    ['const status = useFormStatus()', 'status.pending'],
    ['let status = useFormStatus()', '(status!).pending'],
    ['const [busy, start] = useTransition()', 'busy'],
    ['let [busy] = useTransition()', 'busy'],
    ['const [busy] = useTransition() as Transition', 'busy as boolean'],
    [
      'const [state, formAction, saving] = useActionState(save, null)',
      'saving',
    ],
    [
      "import { useTransition as hook } from 'react'; const [busy] = hook()",
      'busy',
    ],
    ["import React from 'react'; const [busy] = React.useTransition()", 'busy'],
    [
      "import * as R from 'react'; const [,,busy] = R.useActionState(save, null)",
      'busy',
    ],
    ['const [,,busy] = React.useActionState(save, null)', 'busy'],
    [
      "import { useFormStatus as hook } from 'react-dom'; const { pending } = hook()",
      'pending',
    ],
    [
      "import DOM from 'react-dom'; const status = DOM.useFormStatus()",
      'status.pending',
    ],
    [
      "import * as ReactDOM from 'react-dom'; const { pending } = ReactDOM.useFormStatus()",
      'pending',
    ],
    ['const { pending } = ReactDOM.useFormStatus()', 'pending'],
    ["const status = ReactDOM['useFormStatus']()", 'status.pending'],
  ])('recognizes the flag from %s', async (declaration, flag) => {
    let code = `${declaration}; <button disabled={${flag}} />`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      `${declaration}; <button disabled={false} />`,
    ])
  })

  it.each([
    ['<Spinner active={isPending} />', '<Spinner active={false} />'],
    ['<button disabled={(isPending)} />', '<button disabled={(false)} />'],
    [
      '<button disabled={isPending as boolean} />',
      '<button disabled={false} />',
    ],
  ])('replaces only the expression in %s', async (before, after) => {
    let mutants = await listMutations(TRANSITION + before, {
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([TRANSITION + after])
  })

  it('changes each attribute separately', async () => {
    let code =
      'const [,,isPending] = useActionState(save, null); <button disabled={isPending} aria-busy={isPending} />'
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        code.replace('disabled={isPending}', 'disabled={false}'),
        code.replace('aria-busy={isPending}', 'aria-busy={false}'),
      ].toSorted(),
    )
  })

  it.each([
    'isPending && <p>Saving</p>',
    "<button>{isPending ? 'Saving' : 'Save'}</button>",
    '<button>{String(isPending)}</button>',
    '<button>{isPending}</button>',
    '<button disabled={isPending || manual} />',
    '<button disabled={!isPending} />',
    '<button disabled={isPending && manual} />',
    '<button disabled={isPending ? true : manual} />',
    '<button onClick={startTransition} />',
    'function render(isPending) { return <button disabled={isPending} /> }',
    'function render() { let isPending; return <button disabled={isPending} /> }',
    'const busy = isPending; <button disabled={busy} />',
  ])('leaves %s alone', async body => {
    let mutants = await listMutations(TRANSITION + body, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([
    ['const [pending, setPending] = useState(false)', 'pending'],
    ['const [message, formAction] = useActionState(save, null)', 'formAction'],
    ['const [message, formAction] = useActionState(save, null)', 'message'],
    ['const status = useFormStatus()', 'status.data'],
    ['const status = useFormStatus()', "status['pending']"],
    ['const status = useFormStatus()', 'status'],
    ['const { pending } = useFormStatus()', 'pending.pending'],
    ['const { data: pending } = useFormStatus()', 'pending'],
    ["const { ['pending']: flag } = useFormStatus()", 'flag'],
    ['const { ...status } = useFormStatus()', 'status.pending'],
    ['const { pending = false } = useFormStatus()', 'pending'],
    ['const [pending] = useTransition()', 'pending.pending'],
    ['const [pending] = useCustomHook()', 'pending'],
    ['var [pending] = useTransition()', 'pending'],
    ['let [pending] = useTransition(); pending = false', 'pending'],
    ['let status = useFormStatus(); status = other', 'status.pending'],
    ['const useTransition = other; const [busy] = useTransition()', 'busy'],
    [
      "import { useTransition } from 'react-dom'; const [busy] = useTransition()",
      'busy',
    ],
    [
      "import { useActionState } from 'react-dom'; const [,,busy] = useActionState(save, null)",
      'busy',
    ],
    [
      "import { useFormStatus } from 'react'; const { pending } = useFormStatus()",
      'pending',
    ],
    [
      "import ReactDOM from 'react'; const status = ReactDOM.useFormStatus()",
      'status.pending',
    ],
    ['const { pending } = React.useFormStatus()', 'pending'],
    ['const { pending } = ReactDOM[key]()', 'pending'],
    ['const { pending } = ReactDOM[0]()', 'pending'],
    ['const { pending } = getHook()()', 'pending'],
    ['const [busy] = ReactDOM.useTransition()', 'busy'],
  ])('does not propose a change for %s', async (declaration, flag) => {
    let { mutants, skipped } = await listMutants({
      code: `${declaration}; <button disabled={${flag}} />`,
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toStrictEqual([])
  })

  it('leaves private methods with hook names alone', async () => {
    let code = `class Form {
      static #useFormStatus() { return this.state }
      render() {
        const status = Form.#useFormStatus()
        return <button disabled={status.pending} />
      }
    }`
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    `return isPending ? <p>Busy</p> : ${BUTTON}`,
    `return !isPending ? ${BUTTON} : null`,
    `return !isPending && ${BUTTON}`,
    `return isPending || ${BUTTON}`,
    `return !isPending && enabled && ${BUTTON}`,
    `return isPending || hidden || ${BUTTON}`,
    `if (isPending) return <Spinner />; return ${BUTTON}`,
    `if (isPending) { return null } return <form>${BUTTON}</form>`,
    `if (isPending) throw new Error('Busy'); return ${BUTTON}`,
    `if (isPending) return null; else render(); return ${BUTTON}`,
    `if (isPending) { return null } else { render() } return ${BUTTON}`,
    `if (isPending) { throw new Error('Busy') } else render(); return ${BUTTON}`,
    `if (isPending) return null; else if (ready) render(); return ${BUTTON}`,
    `if (isPending) return null; else return ${BUTTON}`,
    `if (isPending) render(); else { return <form>${BUTTON}</form> }`,
    `if (isPending) return null; else if (ready) return ${BUTTON}`,
    `if (!isPending) return ${BUTTON}`,
    `return (isPending as boolean) ? null : <div>{(${BUTTON})}</div>`,
  ])('skips a flag known to be false in %s', async body => {
    let { mutants, skipped } = await listMutants({
      code: `function Form() { ${TRANSITION}${body} }`,
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason: 'isPending is always false here',
        rule: 'react/known-false',
        category: 'equivalent',
        original: 'isPending',
        replacement: 'false',
        heuristic: false,
        by: null,
      },
    ])
  })

  it('matches the same pending member in a form status guard', async () => {
    let { mutants, skipped } = await listMutants({
      code: 'const status = useFormStatus(); status.pending ? null : <button disabled={status.pending} />',
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason: 'status.pending is always false here',
        rule: 'react/known-false',
      },
    ])
  })

  it.each([
    `return isPending ? ${BUTTON} : null`,
    `return !isPending ? null : ${BUTTON}`,
    `return isPending && ${BUTTON}`,
    `return !isPending || ${BUTTON}`,
    `return isPending ?? ${BUTTON}`,
    `return (!isPending || enabled) && ${BUTTON}`,
    `return ${BUTTON} ? one : two`,
    `return ${BUTTON} || other`,
    `const [busy] = useTransition(); return busy ? null : ${BUTTON}`,
    `const [busy] = useTransition(); if (busy) return null; else return ${BUTTON}`,
    `if (isPending) render(); return ${BUTTON}`,
    `if (isPending) { render() } return ${BUTTON}`,
    `if (isPending) render(); else return null; return ${BUTTON}`,
    `if (isPending) render(); else throw new Error('Idle'); return ${BUTTON}`,
    `if (isPending) return ${BUTTON}; else return null`,
    `if (ready) return null; else return ${BUTTON}`,
    `if (!isPending) render(); else return ${BUTTON}`,
    `if (!isPending) return null; return ${BUTTON}`,
    `if (!isPending) throw new Error('Idle'); return ${BUTTON}`,
    `function check() { if (isPending) return null } return ${BUTTON}`,
    `if (isPending) return null; function Inner() { return ${BUTTON} }`,
    `if (isPending) return null; { ${TRANSITION}return ${BUTTON} }`,
    `const view = ${BUTTON}; if (isPending) return null; return view`,
  ])('keeps the mutant when the flag may be true in %s', async body => {
    let code = `function Form() { ${TRANSITION}${body} }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{isPending}', '{false}')])
  })

  it.each(['status', 'status.data', 'other.pending'])(
    'keeps status.pending under a guard on %s',
    async guard => {
      let code = `const status = useFormStatus(); const other = useFormStatus(); ${guard} ? null : <button disabled={status.pending} />`
      let mutants = await listMutations(code, { mutators: MUTATORS })

      expect(mutants).toStrictEqual([
        code.replace('{status.pending}', '{false}'),
      ])
    },
  )

  it.each(['form.jsx', 'form.tsx'])(
    'places the mutant in nested JSX in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: `${TRANSITION}<form><div>${BUTTON}</div></form>`,
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        { original: 'isPending', replacement: 'false' },
      ])
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps the lookup key and message mutants in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        filename: 'post-form.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        code: POST_FORM,
        skipped: true,
      })

      let changes = mutants.map(({ replacement, original, mutator }) => [
        mutator,
        original,
        replacement,
      ])
      expect(
        changes.filter(([, source]) => source === 'isPending'),
      ).toStrictEqual([['jsx-element', 'isPending', 'false']])
      expect(changes).toContainEqual(['string-literal', "'title'", "''"])
      expect(changes).toContainEqual([
        'logical-operator',
        'message && <p>{message}</p>',
        'message',
      ])
      expect(changes).toContainEqual([
        'logical-operator',
        'message && <p>{message}</p>',
        '<p>{message}</p>',
      ])
      expect(
        skipped!.filter(skip => skip.mutator === 'react/pending-state'),
      ).toMatchObject([{ by: { mutator: 'jsx-element' }, rule: 'duplicate' }])
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps false on aria-busy next to the built-in change in %s',
    async preset => {
      let { mutants } = await listMutants({
        code: `${TRANSITION}<button aria-busy={isPending} />`,
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
      })

      expect(
        mutants
          .filter(({ original }) => original === 'isPending')
          .map(({ replacement, mutator }) => [mutator, replacement]),
      ).toStrictEqual([
        ['jsx-element', 'undefined'],
        ['react/pending-state', 'false'],
      ])
    },
  )

  it('keeps the built-in change where the flag is known to be false', async () => {
    let { mutants, skipped } = await listMutants({
      code: `function Form() { ${TRANSITION}return isPending ? null : ${BUTTON} }`,
      extends: ['recommended'],
      filename: 'example.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(
      mutants
        .filter(({ code }) => code.includes('disabled={false}'))
        .map(({ mutator }) => mutator),
    ).toStrictEqual(['jsx-element'])
    expect(
      skipped!.filter(skip => skip.mutator === 'react/pending-state'),
    ).toMatchObject([{ rule: 'react/known-false', replacement: 'false' }])
  })

  it.each([
    {
      element: '<button type="submit"',
      by: 'jsx-element',
      code: SAVE_BUTTON,
    },
    {
      element: '<form action={formAction}>',
      by: 'jsx-element',
      code: POST_FORM,
    },
    {
      element: "save(String(data.get('title')))",
      by: 'string-literal',
      code: POST_FORM,
    },
  ])(
    'checks the return of $element in both presets',
    async ({ element, code, by }) => {
      let { skipped } = await listMutants({
        extends: ['recommended'],
        filename: 'example.tsx',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
        code,
      })
      let { mutants } = await listMutants({
        filename: 'example.tsx',
        extends: ['strict'],
        plugins: { react },
        mutators: MUTATORS,
        code,
      })

      expect(
        skipped!.find(skip => skip.original.startsWith(element)),
      ).toMatchObject({
        replacement: 'undefined',
        mutator: 'return-value',
        by: { mutator: by },
        rule: 'solitary',
      })
      expect(
        mutants.find(
          mutant =>
            mutant.mutator === 'return-value' &&
            mutant.original.startsWith(element),
        ),
      ).toMatchObject({
        replacement: 'undefined',
        mutator: 'return-value',
      })
    },
  )
})
