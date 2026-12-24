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

const ROW = 'function Row() { useState(false); return <li /> }\n'

const COUNTER = `import { Rival } from './rival'
function Counter() { useState(0); return <p /> }
function Other() { return <i /> }
`

const TEMPLATE_KEY = `\`row-\${item.id}\``

const TODOS = `function Row({ label }: { label: string }) {
  let [done, setDone] = useState(false)
  return (
    <li>
      <label>
        <input type="checkbox" checked={done} onChange={() => setDone(!done)} />
        {label}
      </label>
    </li>
  )
}

function Todos({ items }: { items: { id: string; name: string }[] }) {
  return <ul>{items.map(item => <Row key={item.id} label={item.name} />)}</ul>
}`

const NOTES = `function Notes({ userId }: { userId: string }) {
  return <Note key={userId} userId={userId} />
}

function Note({ userId }: { userId: string }) {
  let [text, setText] = useState('')
  return (
    <textarea
      aria-label={\`Note for \${userId}\`}
      value={text}
      onChange={event => setText(event.target.value)}
    />
  )
}`

describe.concurrent('elementKey', () => {
  it.each([
    [
      '(item?: Item) => <input key={item?.id} />',
      '(item?: Item) => <input key={undefined} />',
    ],
    [
      '({ id }?: Item) => <input key={id} />',
      '({ id }?: Item) => <input key={undefined} />',
    ],
    [
      'function(this: void, item: Item, i: number){return <input key={item.id} />}',
      'function(this: void, item: Item, i: number){return <input key={i} />}',
    ],
    [
      'function(this: void, item: Item){return <input key={item.id} />}',
      'function(this: void, item: Item, index: number){return <input key={index} />}',
    ],
    [
      'function(this: void){return <input key={id} />}',
      'function(this: void){return <input key={undefined} />}',
    ],
  ])('reads the runtime parameters of %s', async (before, after) => {
    let { mutants } = await listMutants({
      ...LISTING,
      code: `items.map(${before})`,
      extends: ['recommended'],
    })
    expect(
      mutants
        .filter(item => item.mutator === 'react/element-key')
        .map(item => item.code),
    ).toStrictEqual([`items.map(${after})`])
  })

  it('recognizes a callback index after an erased TypeScript this parameter', async () => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: 'items.map(function(this: void, item: Item, i: number){return <input key={i} />})',
    })
    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/index-key' }])
  })

  it.each([
    `\`\${item.id}\``,
    `\`row-\${getId(item)}\``,
    `\`row-\${item[getId()]}\``,
    `\`row-\${item[true]}\``,
    `\`row-\${getItem()?.id}\``,
    `\`row-\${index + 1}\``,
    `\`\${item.id}-\${getId(item)}\``,
    '0',
  ])(
    'keeps the index when string-literal preserves the varying part of %s',
    async key => {
      let code = `items.map((item, i) => <input key={${key}} />)`
      let { mutants } = await listMutants({
        ...LISTING,
        extends: ['recommended'],
        code,
      })
      expect(
        mutants.find(item => item.mutator === 'react/element-key')?.code,
      ).toBe(code.replace(key, 'i'))
    },
  )

  it.each([
    'function View({ Item, id }) { return <Item key={id} /> }',
    'function View(id) { function Item() { return <input /> } return <Item key={id} /> }',
  ])('resolves the shadowing component in %s', async source => {
    let code = `function Item() { return <b/> } ${source}`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('key={id}', 'key={undefined}'),
    ])
  })

  it.each([
    [
      'item => <Row key={item.id} label={item.name} />',
      '(item, index) => <Row key={index} label={item.name} />',
    ],
    ['(item, i) => <Row key={item.id} />', '(item, i) => <Row key={i} />'],
    [
      'async /* ( */ item => <Row key={item.id} />',
      'async /* ( */ (item, index) => <Row key={index} />',
    ],
    [
      'async /* a */ (item) => /* b */ <Row key={item.id} />',
      'async /* a */ (item, index) => /* b */ <Row key={index} />',
    ],
    [
      '({ id, name }) => <Row key={id} label={name} />',
      '({ id, name }, index) => <Row key={index} label={name} />',
    ],
    [
      '(item: Item) => <Row key={item.id} />',
      '(item: Item, index: number) => <Row key={index} />',
    ],
    [
      '({ id }: Item = EMPTY) => <Row key={id} />',
      '({ id }: Item = EMPTY, index: number) => <Row key={index} />',
    ],
    [
      'function (item) { return <Row key={item.id} /> }',
      'function (item, index) { return <Row key={index} /> }',
    ],
    [
      'item => <Row key={item.id} n={index} />',
      '(item, i) => <Row key={i} n={index} />',
    ],
    [
      'item => <Row key={item.id} n={i + index} />',
      '(item, position) => <Row key={position} n={i + index} />',
    ],
    [
      'item => <Row key={item.id} n={i + index + position} />',
      'item => <Row key={undefined} n={i + index + position} />',
    ],
    [
      'item => <div><Row key={item.id} /></div>',
      'item => <div><Row key={undefined} /></div>',
    ],
    [
      'item => { if (!item) return null; return <Row key={item.id} /> }',
      '(item, index) => { if (!item) return null; return <Row key={index} /> }',
    ],
    [
      'item => { if (item) return <Row key={item.id} />; return null }',
      '(item, index) => { if (item) return <Row key={index} />; return null }',
    ],
    [
      'item => { switch (item.kind) { case 1: return <Row key={item.id} />; default: return null } }',
      '(item, index) => { switch (item.kind) { case 1: return <Row key={index} />; default: return null } }',
    ],
    [
      'item => item.ok ? <Row key={item.id} /> : null',
      '(item, index) => item.ok ? <Row key={index} /> : null',
    ],
    [
      'item => item.ok && (<Row key={item.id} /> as JSX.Element)',
      '(item, index) => item.ok && (<Row key={index} /> as JSX.Element)',
    ],
    [
      'item => item.other || <Row key={item.id} />',
      '(item, index) => item.other || <Row key={index} />',
    ],
    [
      'item => item.other ?? <Row key={item.id} />',
      '(item, index) => item.other ?? <Row key={index} />',
    ],
    [
      'item => <Row key={(item.id as string)} />',
      '(item, index) => <Row key={index} />',
    ],
    [
      '(item, i) => <Row key={(item.id as string)} />',
      '(item, i) => <Row key={i} />',
    ],
    [
      '(...args) => <Row key={args[0].id} />',
      '(...args) => <Row key={undefined} />',
    ],
    ['() => <Row key={id} />', '() => <Row key={undefined} />'],
    [
      '(item, { length }) => <Row key={item.id} />',
      '(item, { length }) => <Row key={undefined} />',
    ],
  ])('matches the item by position for %s', async (before, after) => {
    let mutants = await listMutations(`${ROW}items.map(${before})`, OPTIONS)

    expect(mutants).toStrictEqual([`${ROW}items.map(${after})`])
  })

  it.each([
    'items.flatMap(item => <Row key={item.id} />)',
    'items?.map(item => <Row key={item.id} />)',
    'Array.from(items, item => <Row key={item.id} />)',
    '<div>{items.length > 0 && <ul>{items.map(item => <Row key={item.id} />)}</ul>}</div>',
  ])('adds an index in %s', async source => {
    let mutants = await listMutations(ROW + source, OPTIONS)
    expect(mutants).toStrictEqual([
      ROW +
        source
          .replace('item =>', '(item, index) =>')
          .replace('item.id', 'index'),
    ])
  })

  it.each(['list.jsx', 'list.tsx'])('focuses the key in %s', async filename => {
    let { mutants } = await listMutants({
      ...LISTING,
      code: 'items.map(item => (\n  <input key={item.id} />\n))',
      filename,
    })

    expect(mutants).toMatchObject([
      {
        replacement: '(item, index) => (\n  <input key={index} />\n)',
        focus: { replacement: 'index', original: 'item.id', line: 2 },
        original: 'item => (\n  <input key={item.id} />\n)',
      },
    ])
  })

  it('targets just the key with an existing index', async () => {
    let { mutants } = await listMutants({
      ...LISTING,
      code: 'items.map((item, i) => <input key={item.id} />)',
    })
    expect(mutants).toMatchObject([{ original: 'item.id', replacement: 'i' }])
    expect(mutants[0]!.focus).toBeUndefined()
  })

  it('ignores a reset key on the line after a JSX comment', async () => {
    let { mutants, ignored } = await listMutants({
      ...LISTING,
      code: [
        '<div>',
        '  {/* mootant-ignore-next-line react/element-key: reset checked elsewhere */}',
        '  <Note key={userId} />',
        '</div>',
      ].join('\n'),
    })
    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([{ mutator: 'react/element-key', line: 3 }])
  })

  it('ignores a mutation focused on the line after a JSX comment', async () => {
    let { mutants, ignored } = await listMutants({
      ...LISTING,
      code: [
        '<div>',
        '  {/* mootant-ignore-next-line react/element-key: order never changes */}',
        '  {items.map(item => <input key={item.id} />)}',
        '</div>',
      ].join('\n'),
    })
    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([
      { mutator: 'react/element-key', focus: { line: 3 } },
    ])
  })

  it.each([
    'function Profile() { useState(null); return null }',
    'export function Profile() { React.useRef(null); return null }',
    'export default class Profile extends Component {}',
    'const Profile = class {}',
    'let Profile = () => <input />',
    'const Profile = () => <Local />; function Local() { return <select /> }',
    'const Profile = () => <Local />; function Local() { return <><Profile /><input /></> }',
    'function Profile() { return <div ref={element} /> }',
    'function Profile() { return <Child /> }',
    "import Profile from './profile'",
  ])('removes a reset key from %s', async declaration => {
    let code = `${declaration}; <Profile key={userId} userId={userId} />`
    let mutants = await listMutations(code, OPTIONS)
    expect(mutants).toStrictEqual([
      code.replace('key={userId}', 'key={undefined}'),
    ])
  })

  it.each([
    'function List(Array) { return Array.from(items, item => <Row key={item.id} />) }',
    'Other.from(items, item => <Row key={item.id} />)',
    'items.reduce(item => <Row key={item.id} />, 0)',
    "items['map'](item => <Row key={item.id} />)",
    'map(item => <Row key={item.id} />)',
    'const render = item => <Row key={item.id} />',
    'flag ? <Row key={item.id} /> : <Row label={name} />',
    'flag ? <Row key={item.id} /> : <Other />',
    'flag ? null : <Row key={item.id} />',
    'const part = <Row key={item.id} /> ? x : y',
  ])('treats the key as a reset in %s', async source => {
    let mutants = await listMutations(ROW + source, OPTIONS)
    expect(mutants).toStrictEqual([
      ROW + source.replace('item.id', 'undefined'),
    ])
  })

  it('reads Array and String as globals outside a namespace body', async () => {
    let namespace = 'export namespace Rows { export type Props = {} }\n'
    let list = `${ROW}${namespace}Array.from(items, item => <Row key={item.id} />)`
    await expect(listMutations(list, OPTIONS)).resolves.toStrictEqual([
      list.replace('item =>', '(item, index) =>').replace('item.id', 'index'),
    ])
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: `${ROW}${namespace}items.map((item, i) => <Row key={String(i)} />)`,
    })
    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/index-key' }])
  })

  it.each([
    ['Array.from(items, item => <Row key={item.id} />)', 'item.id', 'void 0'],
    ['items.map((item, i) => <Row key={String(i)} />)', 'String(i)', 'i'],
  ])(
    'does not rely on a global in a namespace body in %s',
    async (source, key, replacement) => {
      let code = `${ROW}namespace Rows { export const list = ${source} }`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(key, replacement),
      ])
    },
  )

  it.each([
    '<li key={item.id}><input /></li>',
    '<li key={item.id} ref={row} />',
    '<li key={item.id} {...props} />',
    '<li key={item.id}>{format(item)}</li>',
    '<li key={item.id}>{format(item, name => <b>{name}</b>)}</li>',
    '<li key={item.id}>{item.done ? renderDate(item) : item.name}</li>',
    '<li key={item.id}>{item.done ? item.name : renderForm(item)}</li>',
    '<li key={item.id}>{item.open && renderForm(item)}</li>',
    '<li key={item.id}>{renderDate(item) || item.name}</li>',
    '<li key={item.id}>{renderDate(item) ?? item.name}</li>',
    '<li key={item.id}>{item.open ? <input /> : item.name}</li>',
    '<li key={item.id}>{item.open && <Badge />}</li>',
    '<li key={item.id} icon={<canvas />} />',
    '<li key={item.id}><Badge /></li>',
    '<li key={item.id}><UI.Card /></li>',
    '<Fragment key={item.id}><input /></Fragment>',
    '<React.Fragment key={item.id}><input /></React.Fragment>',
  ])('uses the callback index for a stateful subtree in %s', async element => {
    let code = `import { Fragment } from 'react'; import { Badge } from './badge'; items.map((item, i) => ${element})`
    let mutants = await listMutations(code, OPTIONS)
    expect(mutants).toStrictEqual([code.replace('item.id', 'i')])
  })

  it.each([
    '<input key="a" />',
    '<input key={undefined} />',
    '<input key={(undefined)} />',
    '<input {...{ key }} />',
    '<input />',
    '<input key />',
    '<input ns:key={item.id} />',
    'items.map(item => [<input key={item.id} />])',
    'items.flatMap(item => [<dt key={item.id} />, <dd key={item.other}><input /></dd>])',
    'items.flatMap(item => { if (item.pair) return [<input key={item.id} />]; return null })',
  ])('leaves %s alone', async code => {
    let mutants = await listMutations(code, OPTIONS)
    expect(mutants).toStrictEqual([])
  })

  it('skips a key that is already the callback index', async () => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: 'items.map((item, index) => <li key={index}>{item.name}</li>)',
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'the key is already the index, which React uses for an element without a key',
        replacement: 'undefined',
        rule: 'react/index-key',
        category: 'equivalent',
        original: 'index',
        heuristic: true,
      },
    ])
  })

  it('treats every return of the callback as a list item', async () => {
    let code = `${ROW}items.map((item, index) => { switch (item.kind) { case 'a': return <Row key={index} />; default: return <li key={item.id}><input /></li> } })`
    let { mutants, skipped } = await listMutants({ ...LISTING, code })

    expect(mutants.map(mutant => mutant.code)).toStrictEqual([
      code.replace('item.id', 'index'),
    ])
    expect(skipped).toMatchObject([
      { replacement: 'undefined', rule: 'react/index-key', original: 'index' },
    ])
  })

  it.each([
    'String(i)',
    'i.toString()',
    `\`\${i}\``,
    "'' + i",
    'String(i) as string',
  ])(
    'skips the change of %s, which is already the key React makes',
    async key => {
      let code = `${ROW}items.map((item, i) => <Row key={${key}} />)`
      let { mutants, skipped } = await listMutants({ ...LISTING, code })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([
        {
          reason:
            'the key is the index as a string, and React turns every key into a string',
          rule: 'react/index-key',
          category: 'equivalent',
          heuristic: false,
          replacement: 'i',
          original: key,
        },
      ])
    },
  )

  it.each([
    `\`row-\${i}\``,
    `\`\${i + 1}\``,
    "'row-' + i",
    "i + 'x'",
    "'a' + i + 1",
    'i + 1',
    '1 + i',
    'i - 1',
    'String(i + 1)',
    '(i + 1).toString()',
  ])('skips the index change for the index-only key %s', async key => {
    let code = `${ROW}items.map((item, i) => <Row key={${key}} />)`
    let { mutants, skipped } = await listMutants({ ...LISTING, code })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'the key is built from the index alone, so React already matches the elements by position',
        rule: 'react/index-derived-key',
        category: 'equivalent',
        replacement: 'i',
        heuristic: true,
        original: key,
      },
    ])
  })

  it.each([
    {
      rule: 'react/index-derived-key',
      declaration: 'const n = i + 1',
      replacement: 'i',
      heuristic: true,
      key: 'n',
    },
    {
      declaration: `let n = \`\${i}\``,
      rule: 'react/index-key',
      replacement: 'i',
      heuristic: false,
      key: 'n',
    },
    {
      declaration: 'const n = i; const m = n',
      replacement: 'undefined',
      rule: 'react/index-key',
      heuristic: true,
      key: 'm',
    },
  ])(
    'follows $declaration to the index',
    async ({ declaration, replacement, heuristic, rule, key }) => {
      let code = `${ROW}items.map((item, i) => { ${declaration}; return <Row key={${key}} /> })`
      let { mutants, skipped } = await listMutants({ ...LISTING, code })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([
        { original: key, replacement, heuristic, rule },
      ])
    },
  )

  it.each([
    [
      '{ for (const i of item.cells) { return <Row key={item.id} /> } return null }',
      'item.id',
    ],
    [
      '{ if (item.x) { const i = item.pos; return <Row key={item.id} /> } return null }',
      'item.id',
    ],
    [
      "{ const n = 'r' + i; if (item.x) { const i = 0; return <Row key={n} /> } return null }",
      'n',
    ],
  ])(
    'writes undefined where a declaration hides the index in %s',
    async (body, key) => {
      let code = `${ROW}rows.push(...items.map((item, i) => ${body}))`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(`key={${key}}`, 'key={undefined}'),
      ])
    },
  )

  it('removes a string of a hidden index like the index itself', async () => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: `${ROW}items.map((item, i) => { const n = String(i); if (item.x) { const i = 0; return <Row key={n} /> } return null })`,
    })
    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'the key is already the index, which React uses for an element without a key',
        replacement: 'undefined',
        rule: 'react/index-key',
        heuristic: true,
        original: 'n',
      },
    ])
  })

  it.each([
    'i % 2',
    'i * 2',
    'Math.floor(i / 2)',
    'i + item.id',
    'i + i',
    'i + true',
    'i + 1.5',
    'i + 9007199254740992',
    "'row-' - i",
    'String(i) - 1',
    '-i',
    'i.toString(2)',
    'i?.toString()',
    'String(i, 2)',
    'String(...[i])',
    'format(i)',
    `\`\${i}-\${item.id}\``,
    `\`\${i}\${i}\``,
    '`row`',
  ])('keeps the index change for %s', async key => {
    let code = `${ROW}items.map((item, i) => <Row key={${key}} />)`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace(key, 'i'),
    ])
  })

  it.each([
    [
      'function List(String) { return items.map((item, i) => <Row key={String(i)} />) }',
      'String(i)',
    ],
    [
      'rows.map((row, r) => row.cells.map((cell, i) => <Row key={String(r)} />))',
      'String(r)',
    ],
    [
      'items.map((item, i) => { let n = i + 1; n++; return <Row key={n} /> })',
      'n',
    ],
    [
      'items.map((item, i) => { const n = n + 1; return <Row key={n} /> })',
      'n',
    ],
    [
      'declare const n = String(1)\nnamespace Sizes { export const small = 1 }\nitems.map((item, i) => <Row key={n} />)',
      'n',
    ],
  ])(
    'keeps the index change for a key that may vary in %s',
    async (source, key) => {
      let code = ROW + source
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(`key={${key}}`, 'key={i}'),
      ])
    },
  )

  it.each([
    [
      'item.a ? <Row key={i} a /> : <Row key={i} />',
      [
        'item.a ? <Row key={undefined} a /> : <Row key={i} />',
        'item.a ? <Row key={i} a /> : <Row key={undefined} />',
      ],
    ],
    [
      'item.a ? <Row key={i} /> : <Row />',
      ['item.a ? <Row key={undefined} /> : <Row />'],
    ],
    [
      "item.a ? <Row key={'r' + i} /> : <Row key={String(i)} />",
      ['item.a ? <Row key={i} /> : <Row key={String(i)} />'],
    ],
    [
      '{ if (item.a) return <Row key={i} />; return <Row key={i + 1} /> }',
      [
        '{ if (item.a) return <Row key={i} />; return <Row key={i} /> }',
        '{ if (item.a) return <Row key={undefined} />; return <Row key={i + 1} /> }',
      ],
    ],
    [
      "item.a ? <Row key={i} /> : <Row key={'r' + i} />",
      ['item.a ? <Row key={i} /> : <Row key={i} />'],
    ],
    [
      "item.a ? <Row key={'r' + i} /> : <Row key={i + 1} />",
      ['item.a ? <Row key={i} /> : <Row key={i + 1} />'],
    ],
    [
      'item.a ? <Row key={i} /> : <Row key={item.id} />',
      [
        'item.a ? <Row key={i} /> : <Row key={i} />',
        'item.a ? <Row key={undefined} /> : <Row key={item.id} />',
      ],
    ],
    [
      'item.a ? <Row key={i} /> : <Row key="0" />',
      ['item.a ? <Row key={undefined} /> : <Row key="0" />'],
    ],
    [
      'item.a ? <Row key={i} /> : <Row key={0} />',
      [
        'item.a ? <Row key={i} /> : <Row key={i} />',
        'item.a ? <Row key={undefined} /> : <Row key={0} />',
      ],
    ],
    [
      'item.a ? <Row key={i} /> : <Row key={undefined} />',
      ['item.a ? <Row key={undefined} /> : <Row key={undefined} />'],
    ],
    [
      'item.a ? <Row key={i} /> : <Row key />',
      ['item.a ? <Row key={undefined} /> : <Row key />'],
    ],
    [
      'item.a ? <Row key={i} /> : <Row {...item} />',
      ['item.a ? <Row key={undefined} /> : <Row {...item} />'],
    ],
    [
      'item.a ? <Row key={i} /> : renderRow(item)',
      ['item.a ? <Row key={undefined} /> : renderRow(item)'],
    ],
    [
      "item.a ? <Row key={'r' + i} /> : row",
      ['item.a ? <Row key={i} /> : row'],
    ],
    [
      'item.custom || <Row key={i} />',
      ['item.custom || <Row key={undefined} />'],
    ],
    [
      'item.custom ?? <Row key={i} />',
      ['item.custom ?? <Row key={undefined} />'],
    ],
  ])(
    'keeps the change when another item with the same tag may match in %s',
    async (body, after) => {
      let code = `${ROW}items.map((item, i) => ${body})`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual(
        after
          .map(result => `${ROW}items.map((item, i) => ${result})`)
          .toSorted(),
      )
    },
  )

  it('keeps the change of a fragment that may take the place of another', async () => {
    let code = `import { Fragment } from 'react'; items.map((item, i) => item.a ? <Fragment key={i}><input /></Fragment> : <><input /></>)`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('key={i}', 'key={undefined}'),
    ])
  })

  it.each([
    ["item.a ? <Row key={'r' + i} /> : <Row />", ['react/index-derived-key']],
    [
      'item.a ? <Row key={i} /> : <Other key={i} />',
      ['react/index-key', 'react/index-key'],
    ],
    ['<Row key={i}><Row /></Row>', ['react/index-key']],
    [
      "<Row key={'r' + i} onClick={() => <Row />}>{item.rows.map((row, j) => <Row key={j} />)}</Row>",
      ['react/index-derived-key', 'react/index-key'],
    ],
    [
      "item.a ? <Row key={'a' + i} /> : <Row key={'b' + i} />",
      ['react/index-derived-key', 'react/index-derived-key'],
    ],
    ['item.a && <Row key={i} />', ['react/index-key']],
    ['item.a ? <Row key={i} /> : undefined', ['react/index-key']],
    ['item.a ? <Row key={i} /> : <Row key="x" />', ['react/index-key']],
    ['item.a ? <Row key={i} /> : <>{item.name}</>', ['react/index-key']],
    ['item.a ? <Row key={i} /> : [<Row key="x" />]', ['react/index-key']],
    ['{ if (item.a) return <Row key={i} />; return }', ['react/index-key']],
    ['item.a ? <Row key={i} /> : () => null', ['react/index-key']],
  ])(
    'skips the index key when no item with the same tag can match it in %s',
    async (body, rules) => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        code: `${ROW}items.map((item, i) => ${body})`,
      })

      expect(mutants).toStrictEqual([])
      expect(skipped!.map(skip => skip.rule)).toStrictEqual(rules)
    },
  )

  it.each([
    'export function Rows() { return LIST }',
    'export default function Rows() { return LIST }',
    'export const Rows = () => LIST',
    'function Rows() { return LIST } export { Rows }',
  ])('skips the index key in an exported component %s', async source => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code:
        ROW + source.replace('LIST', 'items.map((item, i) => <Row key={i} />)'),
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/index-key' }])
  })

  it.each(['i', "'r' + i"])(
    'keeps the index change when flatMap spreads a returned array for %s',
    async key => {
      let code = `${ROW}items.flatMap((item, i) => item.pair ? [<dt key={'t' + i} />, <dd key={'d' + i} />] : <Row key={${key}} />)`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(
          `<Row key={${key}} />`,
          `<Row key={${key === 'i' ? 'undefined' : 'i'}} />`,
        ),
      ])
    },
  )

  it.each(
    [
      'const List = ({ head }) => <ul>{[...(head ? [<li key="h" />] : []), ...LIST]}</ul>',
      'const List = ({ head }) => <ul>{head.concat(LIST)}</ul>',
      'const rows = [<li key="h" />]; rows.push(...LIST)',
      'const List = ({ head }) => <ul>{[head, LIST].flat()}</ul>',
      'const List = () => <ul>{LIST.filter(Boolean)}</ul>',
      'const List = () => <List rows={LIST} />',
      'const List = ({ groups }) => <ul>{groups.flatMap(group => LIST)}</ul>',
      'const lists = groups.map(group => LIST); const List = () => <ul>{[].concat(...lists)}</ul>',
      'const renderRows = () => LIST; const List = () => <ul>{renderRows()}{[<li key="h" />, ...renderRows()]}</ul>',
      'function renderRows() { return LIST } const List = () => <ul>{[...renderRows()]}</ul>',
      'function renderGroup(group) { return LIST } const List = ({ groups }) => <ul>{groups.flatMap(renderGroup)}</ul>',
      "import { useMemo } from 'react'; function List() { const rows = useMemo(() => LIST, [items]); return <ul>{[...rows]}</ul> }",
      'let rows = LIST; rows = rows.slice(1)',
      'const [first] = LIST',
      'export const rows = LIST',
      'const rows = LIST; export { rows }',
      'const rows = LIST; export { rows as default }',
      'const rows = LIST; export default rows',
      'function renderRows() { return LIST } export { renderRows }',
      'function renderRows() { return LIST } export type { renderRows }',
      'function renderRows() { return LIST } export default renderRows',
      'function renderRows() { return LIST } export = renderRows',
      'export function renderRows() { return LIST }',
      'export default function renderRows() { return LIST }',
      'export const renderRows = () => LIST',
      'export default () => LIST',
      'const List = ({ head }) => <List rows={[head, LIST]} />',
      'console.log(LIST)',
    ].flatMap(source => [
      ['i', source, 'undefined'],
      ["'r' + i", source, 'i'],
    ]),
  )(
    'keeps the change of key={%s} when the list may join other children in %s',
    async (key, source, after) => {
      let list = `items.map((item, i) => <Row key={${key}} />)`
      let code = ROW + source.replace('LIST', list)
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(`key={${key}}`, `key={${after}}`),
      ])
    },
  )

  it.each(
    [
      'const List = () => <ul>{LIST}</ul>',
      'function List() { return LIST }',
      'const List = () => LIST',
      'const rows = LIST; const List = () => <ul>{rows}</ul>',
      'const rows = items?.map((item, i) => <Row key={KEY} />); const List = () => rows && rows.length > 0 && <ul>{rows}</ul>',
      'const rows = LIST; function List() { if (!rows) return null; return <ul>{rows}</ul> }',
      'const rows = LIST; function List() { if (rows) return <ul>{rows}</ul>; return null }',
      'const rows = LIST; const List = () => (rows ? <ul>{rows}</ul> : null)',
      'const List = ({ children }) => <ul>{children || LIST}</ul>',
      'const List = () => <ul>{items.length > 0 && LIST}</ul>',
      'const renderRows = () => LIST; const List = () => <ul>{renderRows()}</ul>',
      'function renderRows() { return LIST } const List = () => <ul>{renderRows()}</ul>',
      'function renderGroup(group) { return LIST } const List = ({ groups }) => <ul>{groups.map(renderGroup)}</ul>',
      'function List() { return LIST } List.displayName = "List"',
      'const List = ({ groups }) => groups.map(group => <ul>{LIST}</ul>)',
      'const List = ({ groups }) => groups.map(group => LIST)',
      "import { useMemo } from 'react'; function List() { const rows = useMemo(() => LIST, [items]); return <ul>{rows}</ul> }",
      'const List = () => <Table render={() => LIST} />',
      'function a() { return b() } function b() { return flag ? a() : LIST }',
      'const List = () => <ul>{[<li key="h" />, LIST]}</ul>',
      'const List = ({ head }) => <ul>{[head, flag ? LIST : null]}</ul>',
      'function renderRows() { return LIST } type Rows = ReturnType<typeof renderRows>; const List = () => <ul>{renderRows()}</ul>',
    ].flatMap(source => [
      ['i', source, 'react/index-key'],
      ["'r' + i", source, 'react/index-derived-key'],
    ]),
  )(
    'skips the change of key={%s} in a list that React renders alone in %s',
    async (key, source, rule) => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        code:
          ROW +
          source
            .replace('LIST', 'items.map((item, i) => <Row key={KEY} />)')
            .replace('KEY', key),
      })
      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([{ heuristic: true, rule }])
    },
  )

  it.each([
    ['list.jsx', 'return LIST'],
    ['list.jsx', 'const rows = LIST\nreturn rows'],
    ['list.cjs', 'return LIST'],
  ])(
    'keeps the index change for a list returned outside a function in %s',
    async (filename, source) => {
      let list = 'items.map((item, i) => <Row key={i} />)'
      let code = `${ROW}${source.replace('LIST', list)}`
      let { mutants } = await listMutants({ ...LISTING, filename, code })
      expect(mutants.map(mutant => mutant.code)).toStrictEqual([
        code.replace('key={i}', 'key={undefined}'),
      ])
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps the return of an early item with an index key in %s',
    async preset => {
      let { mutants } = await listMutants({
        ...LISTING,
        code: `${ROW}items.map((item, index) => { if (item.dots) return <Row key={index} />; return <li key={index} /> })`,
        extends: [preset],
      })
      expect(mutants).toContainEqual(
        expect.objectContaining({
          original: '<Row key={index} />',
          replacement: 'undefined',
          mutator: 'return-value',
        }),
      )
    },
  )

  it.each([
    "'row'",
    TEMPLATE_KEY,
    `\`x-\${item?.id}\``,
    `\`x-\${item[0]}\``,
    `\`x-\${item[id]}\``,
    `\`x-\${this.id}\``,
    `\`x-\${item["id"]}\``,
  ])('leaves %s to string-literal only when it runs', async key => {
    let code = `items.map((item, i) => <input key={${key}} />)`
    let { skipped } = await listMutants({
      ...LISTING,
      mutators: { ...OPTIONS.mutators, 'string-literal': 'on' },
      code,
    })
    expect(
      skipped!.find(skip => skip.mutator === 'react/element-key'),
    ).toMatchObject({
      reason:
        'the built-in string-literal mutant empties the key, which also matches the elements by position',
      by: { mutator: 'string-literal' },
      rule: 'react/equal-keys',
      category: 'subsumed',
      heuristic: true,
    })
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace(key, 'i'),
    ])
  })

  it.each(["to ? to.id : 'none'", 'to ? 1 : to.id', 'to ? `none` : to.id'])(
    'leaves the constant branch of %s to condition only while active',
    async expression => {
      let code = `<input key={${expression}} />`
      let { skipped } = await listMutants({
        ...LISTING,
        mutators: { ...OPTIONS.mutators, condition: 'on' },
        code,
      })
      expect(
        skipped!.find(skip => skip.mutator === 'react/element-key'),
      ).toMatchObject({
        reason:
          'the built-in condition mutant at to makes the key constant, which also matches the elements by position',
        by: { mutator: 'condition' },
        rule: 'react/equal-keys',
        category: 'subsumed',
        heuristic: true,
      })
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        '<input key={undefined} />',
      ])
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps index changes when comparison mutants preserve distinct keys in %s',
    async preset => {
      let code =
        'items.map((item, i) => <input key={item.id > 0 ? item.id : "new"} />)'
      let { mutants } = await listMutants({
        ...LISTING,
        extends: [preset],
        code,
      })
      expect(
        mutants.find(mutant => mutant.mutator === 'react/element-key')?.code,
      ).toBe('items.map((item, i) => <input key={i} />)')
    },
  )

  it.each(['i', 'item.id'])(
    'does not rely on a reassigned index for key={%s}',
    async key => {
      let code = `items.map((item, i) => { i = item.id; return <input key={${key}} /> })`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(`key={${key}}`, 'key={undefined}'),
      ])
    },
  )

  it.each(['a.id : b.id', `\`a-\${a.id}\` : undefined`])(
    'keeps a key with no constant branch in c ? %s when condition is active',
    async branches => {
      let { mutants } = await listMutants({
        ...LISTING,
        mutators: { ...OPTIONS.mutators, condition: 'on' },
        code: `<input key={c ? ${branches}} />`,
      })
      expect(
        mutants.find(mutant => mutant.mutator === 'react/element-key'),
      ).toMatchObject({ code: '<input key={undefined} />' })
    },
  )

  it.each([
    [
      '<div>{isA ? (<Counter key={a.id} />) : <Counter key={b.id} />}</div>',
      ['a.id', 'b.id'],
    ],
    ['<div>{isA ? <Counter key={1} /> : <Counter />}</div>', ['1']],
    [
      '<div>{isA ? <Counter key={1} /> : <Counter key={2} />}</div>',
      ['1', '2'],
    ],
    ["<div>{isA ? <Counter key={'a'} /> : null}</div>", ["'a'"]],
    ['<Layout>{custom ? <Counter key={1} /> : <Rival />}</Layout>', ['1']],
  ])('removes each reset key in %s', async (source, keys) => {
    let code = COUNTER + source
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual(
      keys
        .map(key => code.replace(`key={${key}}`, 'key={undefined}'))
        .toSorted(),
    )
  })

  it.each([
    'items.map(item => <li key={item.id}>{item.name}</li>)',
    'items.map(item => <li key={item.id} onClick={() => pick(item.id)}>{item?.name}</li>)',
    'function Plain() { return <span /> } items.map(item => <Plain key={item.id} label={item.name ?? "x"} />)',
    'const Item = () => <span />; items.map(item => <Item key={item.id} />)',
    "items.map(item => <li key={item.id}>{isDone(item) ? 'Done' : item.name}</li>)",
    'items.map(item => <li key={item.id}>{hasError(item) && <b>{item.error}</b>}</li>)',
    'items.map(item => <li key={item.id}>{item.name || <i>None</i>}{item.label ?? <></>}</li>)',
    'items.map(item => <li key={item.id}>{item.price.toFixed(2)}{item.date?.toString()}</li>)',
    'items.map(item => <li key={item.id}>{getTags(item).length}{getSize(item) + 1}</li>)',
    'items.map(item => <li key={item.id}>{format(item)?.label}{item.path.split("/")[0]}{[item.first, item.last]}</li>)',
    'items.map(item => <li key={item.id}>{item.cells.map(cell => { if (!cell) return; return <b>{cell}</b> })}</li>)',
    'items.map(item => <li key={item.id}>{item.tags.length > 0 && <p>{item.tags.map(tag => tag.name)}</p>}</li>)',
    'items.map(item => <li key={item.id}>{Array.from(item.tags, tag => tag ? <b>{tag}</b> : null)}</li>)',
    'function Item() { return <Item /> } <Item key={id} />',
    '<section key={id}>{id}</section>',
    '<li key={id}>{item?.[field]}{this.title}</li>',
    '<li key={id}>{id + 1}{`text`}{/* comment */}</li>',
    "<li key={id}>{open ? 'Open' : <i>{closed && title}</i>}</li>",
    "import { Fragment } from 'react'; items.map(item => <Fragment key={item.id}>{item.name}</Fragment>)",
    "import { Fragment as Group } from 'react'; <Group key={id}>{title}</Group>",
    "import R from 'react'; <R.Fragment key={id} />",
    "import * as R from 'react'; <R.Fragment key={id} />",
  ])('skips a subtree without state in %s', async code => {
    let { mutants, skipped } = await listMutants({ ...LISTING, code })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'the element holds no state, ref or component, so React renders the same DOM by position',
        rule: 'react/stateless-element',
        category: 'equivalent',
        heuristic: true,
      },
    ])
  })

  it.each([
    "import Row from './row'; items.map((item, i) => <Row key={item.id} />)",
    "import { Row as Item } from './row'; items.map((item, i) => <Item key={item.id} />)",
    'items.map((item, i) => <UI.Card key={item.id} />)',
    'items.map((item, i) => <UI.List.Row key={item.id} />)',
    "import { motion } from 'motion/react'; items.map((item, i) => <motion.li key={item.id} />)",
    'const UI = widgets; items.map((item, i) => <UI.Card key={item.id} />)',
    'var Item = component; items.map((item, i) => <Item key={item.id} />)',
    "import Row from './row'; items.map((item, i) => { if (item.ok) return <Row key={item.id} />; return null })",
    "import Row from './row'; items.map((item, i) => <Row key={item.id} {...item}>{item.name}{format(item)}</Row>)",
    "import { Row, Badge } from './ui'; items.map((item, i) => <Row key={item.id} icon={<Badge />}><Badge /></Row>)",
    "import { Row, Badge } from './ui'; items.map((item, i) => <Row key={item.id} ref={row}><Badge ref={badge} /></Row>)",
    "import { FormattedMessage } from 'react-intl'; items.map((item, i) => <FormattedMessage key={item.id} id={item.id} defaultMessage={item.text} />)",
    "import Row from './row'; items.map((item, i) => <Row key={item.id}>{props => <li ref={props.ref} />}</Row>)",
    "import Row from './row'; const Label = props => <b {...props} />; items.map((item, i) => <Row key={item.id}><Label /></Row>)",
  ])(
    'skips an opaque component only with local components in %s',
    async code => {
      let { mutants, skipped } = await listMutants({ ...LISTING, code })
      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([
        {
          reason:
            'the list item is a component that the mutator cannot look into, and it may hold no state',
          rule: 'react/opaque-component',
          category: 'noise',
          heuristic: true,
        },
      ])

      let all = await listMutations(code, {
        mutators: { 'react/element-key': ['on', { components: 'all' }] },
      })
      expect(all).toStrictEqual([code.replace('item.id', 'i')])
    },
  )

  it.each([
    "const TABS = ['home', 'about']; <ul>{TABS.map(tab => <Row key={tab} />)}</ul>",
    "const TABS = [{ id: 'home', icon: <svg /> }]; <ul>{TABS.map(({ id }) => <Row key={id} />)}</ul>",
    "let TABS = [{ meta: { id: 'home' } }]; <ul>{TABS.map(tab => <Row key={tab.meta.id} />)}</ul>",
    '<ul>{TABS.map(tab => <Row key={tab} />)}</ul>; const TABS = Object.keys(LABELS)',
    'export const TABS: Tab[] = getTabs(); <ul>{TABS.map(tab => <Row key={tab.id} />)}</ul>',
    "const TABS = ['home']; <ul>{TABS.map(tab => <Row key={tab} />)}</ul>; export { TABS }",
    "const TABS = ['home'] as const; type Tab = (typeof TABS)[number]; <ul>{TABS.map((tab: Tab) => <Row key={tab} />)}</ul>",
    'let first; const TABS = [...MAIN, ...MORE]; first = TABS[0]; const same = TABS[1] === first; <ul>{TABS.map(tab => <Row key={tab} />)}</ul>',
    '<ul>{[1, 2, 3].map(step => <Row key={step} />)}</ul>',
    "<ul>{(['up', 'down'] as const).map(side => <Row key={side} />)}</ul>",
    '<>{[1, 2, 3].map(step => <Row key={step} />)}</>',
    '<Steps>{[1, 2, 3].map(step => <Row key={step} />)}</Steps>',
    '<ul>{open && [1, 2, 3].map(step => <Row key={step} />)}</ul>',
    '<ul>{open ? [1, 2, 3].map(step => <Row key={step} />) : null}</ul>',
    '<ul>{open ? [1, 2, 3].map(step => <Row key={step} />) : <UI.Empty />}</ul>',
    "<ul>{closed ? <li>None</li> : [1, 2, 3].map(step => <Row key={step} />) || ''}</ul>",
    '<Steps>{open && <ul>{[1, 2, 3].map(step => <Row key={step} />)}</ul>}</Steps>',
    '<ul>{[1, 2, 3].map(step => { if (step > count) return null; return <Row key={step} /> })}</ul>',
    '<ul>{[1, 2, 3].map(step => step > count ? <li /> : <Row key={step} />)}</ul>',
    '<ul>{[1, 2, 3].flatMap(step => step > count ? null : <Row key={step} />)}</ul>',
  ])('skips the key of an item that never moves in %s', async source => {
    let { mutants, skipped } = await listMutants({
      ...LISTING,
      code: ROW + source,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'the list never changes, so React matches the same elements by position',
        rule: 'react/constant-list',
        category: 'equivalent',
        heuristic: true,
      },
    ])
  })

  it.each([
    ["const TABS = ['home']; TABS.length = 0; <ul>{LIST}</ul>"],
    ['let TABS: string[] = []; TABS = getTabs(); <ul>{LIST}</ul>'],
    ['const TABS = createTabs(); <ul>{LIST}</ul>'],
    ["import { TABS } from './tabs'; <ul>{LIST}</ul>"],
    [
      'function Tabs({ home, about }) { const TABS = [home, about]; return <ul>{LIST}</ul> }',
    ],
    ['<ul>{LIST}</ul>', "['home', last]"],
    ['<ul>{LIST}</ul>', "['home', , 'about']"],
    ['<ul>{LIST}</ul>', '[1, 2, 3].filter(isOpen)'],
    ["const TABS = ['home']; const tabs = LIST; <ul>{tabs}</ul>"],
    ["const TABS = ['home']; <ul>{[...LIST, more]}</ul>"],
    ["const TABS = ['home']; <Tabs items={LIST} />"],
    ["const TABS = ['home']; <ul>{children ?? LIST}</ul>"],
    ["const TABS = ['home']; <ul>{admin ? ADMIN.map(renderTab) : LIST}</ul>"],
    ['const TABS = [1, 2]; <ul>{last ? <Row key="2" /> : LIST}</ul>'],
    ['const TABS = [1, 2]; <ul>{last ? [<Row key="2" />] : LIST}</ul>'],
    ['const TABS = [1, 2]; <ul>{last ? <><Row key="2" /></> : LIST}</ul>'],
  ])(
    'keeps the index change for a list that may change in %s',
    async (source, tabs = 'TABS') => {
      let code = `${ROW}${source.replace('LIST', `${tabs}.map((tab, i) => <Row key={tab.id} />)`)}`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace('tab.id', 'i'),
      ])
    },
  )

  it.each([
    'copyWithin',
    'reverse',
    'unshift',
    'splice',
    'shift',
    'fill',
    'push',
    'sort',
    'pop',
  ])('keeps the index change for a list that %s may change', async method => {
    let code = `${ROW}const TABS = ['home']; TABS.${method}(1); <ul>{TABS.map((tab, i) => <Row key={tab} />)}</ul>`
    await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
      code.replace('key={tab}', 'key={i}'),
    ])
  })

  it.each([
    ['<Row key={version} />', 'version'],
    ['<Row key={getId(tab)} />', 'getId(tab)'],
    ['<Row key={tab[field]} />', 'tab[field]'],
    ['tab.custom ? renderTab(tab) : <Row key={tab.id} />', 'tab.id'],
    ['tab.id === open ? <Row key={tab.id} /> : <Row key="closed" />', 'tab.id'],
    [
      'tab.id === open ? <Row key={tab.id} /> : [<Row key={tab.id} />]',
      'tab.id',
    ],
  ])(
    'keeps the index change for a list that never changes with %s',
    async (body, key) => {
      let code = `${ROW}const TABS = [{ id: 'home' }]; const Tabs = ({ open, version }) => <ul>{TABS.flatMap((tab, i) => ${body})}</ul>`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace(`key={${key}}`, 'key={i}'),
      ])
    },
  )

  it.each([
    ['<ul>{LIST}</ul>', ['react/constant-list']],
    ['<>{LIST}</>', ['react/constant-list']],
    ['<Tabs>{LIST}</Tabs>', []],
  ])(
    'skips an imported item that never moves only outside components in %s',
    async (source, rules) => {
      let list = 'TABS.map((tab, i) => <Tab key={tab.id} />)'
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        code: `import { Tabs, Tab } from './tabs'; const TABS = [{ id: 'home' }]; ${source.replace('LIST', list)}`,
        mutators: { 'react/element-key': ['on', { components: 'all' }] },
      })
      expect(skipped!.map(skip => skip.rule)).toStrictEqual(rules)
      expect(mutants).toHaveLength(1 - rules.length)
    },
  )

  it.each([
    '<Row key={item.id} defaultValue={item.name} />',
    '<Row key={item.id} defaultOpen={item.open} />',
    '<Row key={item.id}><input /></Row>',
    '<Row key={item.id}><Badge defaultExpanded /></Row>',
    '<Row key={item.id}><Counter /></Row>',
    '<Row key={item.id} icon={<Counter />} />',
    '<Row key={item.id}>{item.open && <Counter />}</Row>',
    '<Row key={item.id}>{item.tags.map(tag => <Counter tag={tag} />)}</Row>',
    '<Row key={item.id}>{counter}</Row>',
    '<Row key={item.id}><Panel /></Row>',
    '<Row key={item.id}><Tag /></Row>',
  ])(
    'keeps the change of an opaque component around state in %s',
    async element => {
      let code = `import { Row, Badge } from './ui'
function Counter() { useState(0); return <b /> }
const counter = <Counter />
const Panel = () => <p>{counter}</p>
const Tag = observer(() => useTag().name)
items.map((item, i) => ${element})`
      await expect(listMutations(code, OPTIONS)).resolves.toStrictEqual([
        code.replace('item.id', 'i'),
      ])
    },
  )

  it('extends recommended in strict and includes imported items', async () => {
    let options = {
      code: "import Row from './row'; useEffect(subscribe, []); items.map((item, i) => <Row key={item.id} />)",
      filename: 'example.tsx',
      plugins: { react },
      skipped: true,
    }
    let recommended = await listMutants({
      ...options,
      extends: ['react/recommended'],
    })
    let strict = await listMutants({ ...options, extends: ['react/strict'] })

    expect(recommended.skipped).toMatchObject([
      { rule: 'react/opaque-component' },
    ])
    expect(strict.mutants.map(mutant => mutant.mutator)).toStrictEqual([
      'react/effect-dependencies',
      'react/element-key',
    ])
  })

  it.each([
    [{ components: 'locale' }, '"components" is not "local" or "all"'],
    [{ components: ['all'] }, '"components" is not "local" or "all"'],
    [{ components: undefined }, '"components" is not "local" or "all"'],
    [{ component: 'all' }, '"component" is not an option, use "components"'],
  ])('rejects the options %o', async (options, problem) => {
    await expect(
      listMutants({
        ...LISTING,
        mutators: { 'react/element-key': ['on', options] },
        code: '<input key={id} />',
      }),
    ).rejects.toThrow(
      `the options of "react/element-key" are invalid: ${problem}`,
    )
  })

  it.each(['recommended', 'strict'])(
    'keeps the row return in %s with a new parameter',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        extends: [preset],
        code: TODOS,
      })
      expect(mutants).toContainEqual(
        expect.objectContaining({
          original: '<Row key={item.id} label={item.name} />',
          replacement: 'undefined',
          mutator: 'return-value',
        }),
      )
      expect(mutants).toContainEqual(
        expect.objectContaining({ mutator: 'react/element-key' }),
      )
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/element-key',
          rule: 'duplicate',
        }),
      )
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps the reset key in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        extends: [preset],
        code: NOTES,
      })
      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'react/element-key',
          replacement: 'undefined',
          original: 'userId',
        }),
      )
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/element-key',
          rule: 'duplicate',
        }),
      )
    },
  )

  it.each([
    { code: TODOS, tag: '<ul>' },
    { tag: '<Note key=', code: NOTES },
    { code: TODOS.replace('item =>', '(item, i) =>'), tag: '<Row key=' },
  ])(
    'subsumes the return of $tag only in recommended',
    async ({ code, tag }) => {
      let recommended = await listMutants({
        ...LISTING,
        extends: ['recommended'],
        code,
      })
      let strict = await listMutants({ ...LISTING, extends: ['strict'], code })

      expect(
        recommended.skipped!.find(skip => skip.original.startsWith(tag)),
      ).toMatchObject({
        by: { mutator: 'react/element-key' },
        mutator: 'return-value',
        rule: 'solitary',
      })
      expect(
        strict.mutants.find(mutant => mutant.original.startsWith(tag)),
      ).toMatchObject({
        replacement: 'undefined',
        mutator: 'return-value',
      })
    },
  )

  it.each(['recommended', 'strict'])(
    'keeps the template mutant of string-literal in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        ...LISTING,
        code: TODOS.replace('item.id', TEMPLATE_KEY),
        extends: [preset],
      })

      expect(mutants).toContainEqual(
        expect.objectContaining({
          mutator: 'string-literal',
          original: TEMPLATE_KEY,
          replacement: "''",
        }),
      )
      expect(skipped).toContainEqual(
        expect.objectContaining({
          mutator: 'react/element-key',
          rule: 'react/equal-keys',
        }),
      )
    },
  )
})
