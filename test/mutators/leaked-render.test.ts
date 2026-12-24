import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/leaked-render': 'on' } as const
const LISTING = {
  filename: 'example.tsx',
  plugins: { react },
  mutators: MUTATORS,
  skipped: true,
}

const INBOX = `function Inbox({ messages }: { messages: string[] }) {
  return (
    <section>
      {messages.length > 0 && (
        <ul>
          {messages.map(m => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
    </section>
  )
}`

describe.concurrent('leakedRender', () => {
  it.each([
    ['count > 0', 'count'],
    ['messages.length > 0', 'messages.length'],
    ['count >= 1', 'count'],
    ['0 < count', 'count'],
    ['1 <= count', 'count'],
    ['count !== 0', 'count'],
    ['count != 0', 'count'],
    ['0 !== count', 'count'],
    ['0 != count', 'count'],
    ['!!items.length', 'items.length'],
    ['Boolean(tags.size)', 'tags.size'],
    ['!!items?.length', 'items?.length'],
    ['user.count > 0', 'user.count'],
    ['items?.length > 0', 'items?.length'],
    ['count > (0 as const)', 'count'],
    ['(count > 0)', '(count)'],
  ])('exposes the value of %s', async (condition, value) => {
    let code = `<p>{${condition} && <Badge />}</p>`

    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([`<p>{${value} && <Badge />}</p>`])
  })

  it.each([
    ['function View(n: number) { return !!n && <b /> }', '!!n'],
    ['function View(n: number) { return Boolean(n) && <b /> }', 'Boolean(n)'],
    ['let n = 0; <p>{!!n && <b />}</p>', '!!n'],
    ['let n = 0; <p>{Boolean(n) && <b />}</p>', 'Boolean(n)'],
  ])('uses type hints in %s', async (code, condition) => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace(condition, 'n')])
  })

  it('uses the numeric hints of destructured props', async () => {
    let { mutants } = await listMutants({
      ...LISTING,
      code: 'function Inbox({count}: {count: number}) { return <>{!!count && <b />}{Boolean(count) && <i />}</> }',
      mutators: MUTATORS,
      plugins: { react },
    })
    expect(
      mutants.map(({ replacement, original }) => [original, replacement]),
    ).toStrictEqual([
      ['!!count', 'count'],
      ['Boolean(count)', 'count'],
    ])
  })

  it('uses the type of a numeric private field', async () => {
    let code =
      'class A { #size = 0; render() { return <p>{!!this.#size && <b />}</p> } }'
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace('!!this.#size', 'this.#size')])
  })

  it.each([
    '<>{flag ? count > 0 && <b /> : null}</>',
    '<p>{flag && count > 0 && <b />}</p>',
    '<p>{flag || (count > 0 && <b />)}</p>',
    '<Foo bar={<p>{count > 0 && <b />}</p>} />',
    "<p>{count > 0 && 'text'}</p>",
    'function View() { return count > 0 && <b /> }',
    'count => count > 0 && <></>',
    'count => count > 0 && (active ? <b /> : null)',
    "count => count > 0 && (active ? 'text' : <></>)",
    "count => count > 0 && (a ? 'text' : b ? <b /> : null)",
    'count => count > 0 && (active ? fallback || <b /> : null)',
    'count => count > 0 && (fallback || <b />)',
    'items.map(item => item.count > 0 && <li />)',
  ])('follows the rendered value in %s', async code => {
    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([code.replace('count > 0', 'count')])
  })

  it('visits each operand of a nested chain just once', async () => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: '<p>{a > 0 && (b > 0 && <b />)}</p>',
    })

    expect(mutants).toMatchObject([
      { original: 'a > 0', replacement: 'a' },
      { original: 'b > 0', replacement: 'b' },
    ])
    expect(skipped).toStrictEqual([])
  })

  it.each([
    'count > 5',
    'count > 1',
    'count >= 0',
    'count === 0',
    'count > 0n',
    'user !== null',
    '2 <= count',
    '1 < count',
    '!items.length',
    '!-n',
    '!!obj.count',
    '!!items[key]',
    'Boolean(items.length, b)',
    'Boolean(...args)',
    'Boolean()',
    'convert(items.length)',
    'other.Boolean(items.length)',
    '-count',
  ])('leaves the condition %s alone', async condition => {
    let code = `<p>{${condition} && <b />}</p>`

    await expect(
      listMutations(code, { mutators: MUTATORS }),
    ).resolves.toStrictEqual([])
  })

  it.each([
    'class A { #size = false; render() { return <p>{!!this.#size && <b />}</p> } }',
    '<button disabled={count > 0 && flag} />',
    '<Box render={count > 0 && <b />} />',
    'if (count > 0 && flag) submit()',
    'while (count > 0 && flag) submit()',
    '<p>{count > 0 ? <b /> : null}</p>',
    '<p>{count > 0 && flag ? <b /> : null}</p>',
    '<p>{count > 0 || <b />}</p>',
    '<p>{(count > 0 && flag) || <b />}</p>',
    '<p>{count > 0 ?? <b />}</p>',
    '<p>{flag && count > 0}</p>',
    "function View() { return count > 0 && 'text' }",
    "function View() { return count > 0 && (count === 1 ? 'item' : 'items') }",
    "count => count > 0 && (a ? 'text' : b ? renderBadge() : null)",
    'count => count > 0 && (active ? fallback || label : null)',
    'function View(user: { name: string }) { return !!user && <b /> }',
    'function View(flag: boolean) { return Boolean(flag) && <b /> }',
    'function View({count}: {count: string}) { return !!count && <b /> }',
    'function View({x}: {x: string} & {x: string | number}) { return !!x && <b /> }',
    'function View({x}: {x: string | number} & {x: string}) { return !!x && <b /> }',
    "import type { Props } from './types'; function View({count}: Props) { return !!count && <b /> }",
    'const [count] = useState(0); <p>{!!count && <b />}</p>',
    'function View(Boolean) { return Boolean(items.length) && <b /> }',
  ])('makes no proposal in %s', async code => {
    let { mutants, skipped } = await listMutants({ ...LISTING, code })

    expect(mutants).toStrictEqual([])
    expect(skipped).toStrictEqual([])
  })

  it('leaves a choice of plain values alone in a file without JSX', async () => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: [
        'export function pluralize(count: number) {',
        "  return count > 0 && (count === 1 ? 'item' : 'items')",
        '}',
        'export let limit = (list: string[]) =>',
        '  list.length > 0 && (list.length > 9 ? 9 : list.length)',
      ].join('\n'),
      filename: 'format.ts',
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toStrictEqual([])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'places the change in %s',
    async filename => {
      let { mutants } = await listMutants({
        ...LISTING,
        code: '<p>{count > 0 && <b />}</p>',
        filename,
      })

      expect(mutants).toMatchObject([
        { original: 'count > 0', replacement: 'count' },
      ])
    },
  )

  it('honors an ignore comment above the condition', async () => {
    let { mutants, ignored } = await listMutants({
      ...LISTING,
      code: `<p>
        {/* mootant-ignore-next-line react/leaked-render: count is always positive */}
        {count > 0 && <b />}
      </p>`,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ mutator: 'react/leaked-render' }])
  })

  it('keeps the return even when the leak is the only other mutant', async () => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: 'function View(n) { return n > 0 && <b>{n}</b> }',
      mutators: { ...MUTATORS, 'return-value': 'on' },
    })

    expect(mutants).toMatchObject([
      {
        original: 'n > 0 && <b>{n}</b>',
        replacement: 'undefined',
        mutator: 'return-value',
      },
      { mutator: 'react/leaked-render', original: 'n > 0', replacement: 'n' },
    ])
    expect(skipped).toStrictEqual([])
  })

  it.each(['recommended', 'strict'])(
    'preserves core changes in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        extends: [preset],
        code: INBOX,
      })

      expect(
        mutants.filter(change => change.original === 'messages.length > 0'),
      ).toMatchObject([
        { replacement: 'messages.length >= 0', mutator: 'comparison-operator' },
        { replacement: 'messages.length > 1', mutator: 'comparison-operator' },
        { mutator: 'react/leaked-render', replacement: 'messages.length' },
      ])
      expect(skipped).not.toContainEqual(
        expect.objectContaining({ rule: 'duplicate' }),
      )
      expect(skipped).toContainEqual(
        expect.objectContaining({
          replacement: 'messages.length != 0',
          rule: 'lower-bound',
        }),
      )
      expect(
        skipped!.filter(change => change.mutator === 'logical-operator'),
      ).toMatchObject([{ rule: 'R2' }, { rule: 'R2' }])
      expect(
        mutants.some(
          change =>
            change.mutator === 'return-value' &&
            change.original.startsWith('<section>'),
        ),
      ).toBe(preset === 'strict')
    },
  )
})
