import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/children-slot': 'on' } as const
const SECTION = `<section>
      <h2>{title}</h2>
      {children}
    </section>`
const CHANGE = {
  mutator: 'react/children-slot',
  original: 'children',
  replacement: 'null',
}
const REMOVAL = {
  replacement: 'undefined',
  mutator: 'return-value',
  original: SECTION,
}

describe.concurrent('childrenSlot', () => {
  it.each([
    'function Card({ children }) { return <div className="card">{children}</div> }',
    'const Card = ({ children }) => <div>{children}</div>',
    'const Card = ({ children }) => <>{children}</>',
    'const Card = ({ children }) => <Ctx value={v}>{children}</Ctx>',
    'const Card = ({ children }) => <div>{/* body */}{children}</div>',
    'const Card = ({ children }) => <>{show && <section>{children}</section>}</>',
    'const Card = ({ children }) => items.map(item => <li key={item}>{children}</li>)',
    'memo(function Card({ children }) { return <div>{children}</div> })',
    'forwardRef(({ children }, ref) => <div ref={ref}>{children}</div>)',
    'export default ({ children }) => <div>{children}</div>',
    "import { memo as wrap } from 'react'; wrap((({ children }) => <p>{children}</p>) as Card)",
  ])('removes the children in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('{children}', '{null}')])
  })

  it.each([
    { value: 'props.children', params: 'props' },
    { value: '(props as Props).children', params: 'props' },
    { params: '{ children: content }', value: 'content' },
    { params: '{ children }', value: '(children)', expected: '(null)' },
    { value: 'children as React.ReactNode', params: '{ children }' },
    { value: 'children satisfies React.ReactNode', params: '{ children }' },
    { params: '{ children }', value: 'children!' },
  ])(
    'replaces $value while keeping outer parentheses',
    async ({ expected = 'null', params, value }) => {
      let prefix = `const Card = (${params}) => <div>{`
      let mutants = await listMutations(`${prefix}${value}}</div>`, {
        mutators: MUTATORS,
      })

      expect(mutants).toStrictEqual([`${prefix}${expected}}</div>`])
    },
  )

  it('changes each occurrence separately', async () => {
    let prefix = 'const Card = ({ children }) => '
    let mutants = await listMutations(
      `${prefix}<div>{children}{children}</div>`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([
      `${prefix}<div>{children}{null}</div>`,
      `${prefix}<div>{null}{children}</div>`,
    ])
  })

  it.each([
    '<div>{children}</div>',
    'function wrap(children) { return <div>{children}</div> }',
    'function wrap(a, props) { return <div>{props.children}</div> }',
    'function wrap(a, { children }) { return <div>{children}</div> }',
    "const Card = ({ children = 'x' }) => <div>{children}</div>",
    'const Card = ({ [children]: content }) => <div>{content}</div>',
    'const Card = ({ title: children }) => <div>{children}</div>',
    'function Card(props) { const { children } = props; return <div>{children}</div> }',
    'const Card = ({ children }) => <Slot content={children} />',
    'const Card = ({ children }) => <div>{[children]}</div>',
    'const Card = ({ children }) => <div>{children(1)}</div>',
    'const Card = ({ children }) => <div>{open && children}</div>',
    'const Card = ({ children }) => <div>{open ? children : null}</div>',
    "const Card = ({ children }) => <div>{children ?? 'none'}</div>",
    'const Card = props => <div>{props?.children}</div>',
    "const Card = props => <div>{props['children']}</div>",
    'const Card = ({ ...rest }) => <div>{rest.children}</div>',
    'const Card = ({ props }) => <div>{props.children}</div>',
    'class Card { render() { return <div>{this.props.children}</div> } }',
    'items.map(item => <li>{item.children}</li>)',
    'items.map(({ children }) => <li>{children}</li>)',
    'const Card = ({ children }) => items.map(children => <li>{children}</li>)',
    'memo(Card, ({ children }) => <p>{children}</p>)',
    "import { memo } from 'other'; memo(props => <div>{props.children}</div>)",
  ])('leaves %s alone', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'places a change in %s without skips',
    async filename => {
      let { mutants, skipped } = await listMutants({
        code: 'const Card = props => <div>{props.children}</div>',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
        filename,
      })

      expect(mutants).toMatchObject([
        { original: 'props.children', replacement: 'null' },
      ])
      expect(skipped).toStrictEqual([])
    },
  )

  it('ignores the children after a JSX comment', async () => {
    let { mutants, ignored } = await listMutants({
      code: `const Card = ({ children }) => <div>
  {/* mootant-ignore-next-line react/children-slot: covered elsewhere */}
  {children}
</div>`,
      filename: 'card.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([CHANGE])
  })

  it.each([
    {
      skips: [
        { ...REMOVAL, by: { mutator: 'jsx-element' }, rule: 'solitary' },
        { ...CHANGE, by: { mutator: 'jsx-element' }, rule: 'duplicate' },
      ],
      expected: [
        { mutator: 'jsx-element', replacement: 'null', original: 'title' },
        { ...CHANGE, mutator: 'jsx-element' },
      ],
      preset: 'recommended',
    },
    {
      expected: [
        REMOVAL,
        { mutator: 'jsx-element', replacement: 'null', original: 'title' },
        { ...CHANGE, mutator: 'jsx-element' },
      ],
      skips: [{ ...CHANGE, by: { mutator: 'jsx-element' }, rule: 'duplicate' }],
      preset: 'strict',
    },
  ])(
    'counts the missing children for the solitary rule in $preset',
    async ({ expected, preset, skips }) => {
      let { mutants, skipped } = await listMutants({
        code: `function Card({ title, children }: {
  title: string
  children?: React.ReactNode
}) {
  return (
    ${SECTION}
  )
}`,
        filename: 'card.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        skipped: true,
      })

      expect(mutants).toMatchObject(expected)
      expect(skipped).toMatchObject(skips)
    },
  )
})
