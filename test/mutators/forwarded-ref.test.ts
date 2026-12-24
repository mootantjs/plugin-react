// eslint-disable-line unicorn/name-replacements -- Match the mutator filename.
import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/forwarded-ref': 'on' } as const
const INPUT = '<input aria-label={label} ref={ref} />'
const CHANGE = {
  mutator: 'react/forwarded-ref',
  replacement: 'undefined',
  original: 'ref',
}
const LABEL = {
  replacement: 'undefined',
  mutator: 'jsx-element',
  original: 'label',
}
const REMOVAL = {
  replacement: 'undefined',
  mutator: 'return-value',
  original: INPUT,
}

describe.concurrent('forwardedRef', () => {
  it.each([
    `function TextInput({ label, ref }) { return ${INPUT} }`,
    'const Field = ({ ref }) => <label>Name<input ref={ref} /></label>',
    'memo(function Row({ ref }) { return <input ref={ref} /> })',
    'const Field = ({ ref }) => items.map(item => <li><input ref={ref} /></li>)',
    'forwardRef((props, ref) => <input ref={ref} />)',
    'forwardRef(function MyInput({ label }, ref) { return <input ref={ref} /> })',
    'forwardRef((props, ref) => <Box ref={ref} />)',
    'function Wrapper({ ref }) { return <Field ref={ref} /> }',
    'const Field = ({ ref }) => <UI.Field ref={ref} />',
  ])('disconnects the received ref in %s', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('ref={ref}', 'ref={undefined}'),
    ])
  })

  it.each([
    { params: '{ ref: inputRef }', value: 'inputRef' },
    { params: "{ 'ref': input }", value: 'input' },
    { value: 'props.ref', params: 'props' },
    { value: '(props as Props).ref', params: 'props' },
    { params: '{ ref }', value: 'ref!' },
    { value: 'ref as React.Ref<HTMLInputElement>', params: '{ ref }' },
    { expected: '(undefined)', params: '{ ref }', value: '(ref)' },
  ])(
    'replaces $value while keeping outer parentheses',
    async ({ expected = 'undefined', params, value }) => {
      let prefix = `function Field(${params}) { return <input ref={`
      let mutants = await listMutations(`${prefix}${value}} /> }`, {
        mutators: MUTATORS,
      })

      expect(mutants).toStrictEqual([`${prefix}${expected}} /> }`])
    },
  )

  it.each([
    'React.forwardRef',
    'forwardRef<HTMLInputElement, Props>',
    "import { forwardRef as wrap } from 'react'; wrap",
    "import R from 'react'; R.forwardRef",
    "import * as R from 'react'; R.forwardRef",
  ])('recognizes the second parameter passed to %s', async callee => {
    let mutants = await listMutations(
      `${callee}((props, inputRef) => <input ref={inputRef} />)`,
      { mutators: MUTATORS },
    )

    expect(mutants).toStrictEqual([
      `${callee}((props, inputRef) => <input ref={undefined} />)`,
    ])
  })

  it.each([
    'function Field() { let ref = useRef(null); return <input ref={ref} /> }',
    'function Field() { let ref = createRef(); return <input ref={ref} /> }',
    'const Field = ({ ref }) => <input ref={node => ref(node)} />',
    'const Field = ({ ref }) => <input ref={mergeRefs(ref, local)} />',
    'const Field = ({ ref }) => <input data-ref={ref} />',
    'const Field = ({ ref }) => <input ns:ref={ref} />',
    'const Field = ({ ref }) => <input ref />',
    'const Field = ({ ref = null }) => <input ref={ref} />',
    'const Field = ({ [ref]: input }) => <input ref={input} />',
    'const Field = props => <input ref={props.input} />',
    'const Field = props => <input ref={props["ref"]} />',
    'const Field = ({ props }) => <input ref={props.ref} />',
    'function Field(props, ref) { return <input ref={ref} /> }',
    'function Field(props, ref) { return <input ref={ref} /> } forwardRef(Field)',
    'const Field = (a, props) => <input ref={props.ref} />',
    'const Field = (a, { ref }) => <input ref={ref} />',
    'memo((props, ref) => <input ref={ref} />)',
    'forwardRef(other, (props, ref) => <input ref={ref} />)',
    'forwardRef((props, { ref }) => <input ref={ref} />)',
    'items.map(item => <input ref={item.ref} />)',
    'items.map(({ ref }) => <input ref={ref} />)',
    'const Field = ({ ref }) => items.map(ref => <input ref={ref} />)',
    'function Field({ ref }) { { let ref = other; return <input ref={ref} /> } }',
    "import { forwardRef } from 'other'; forwardRef((p, ref) => <input ref={ref} />)",
    'function forwardRef() {} forwardRef((p, ref) => <input ref={ref} />)',
    'function Field({ ref }) { useImperativeHandle(ref, create); return <input /> }',
  ])('leaves %s alone', async code => {
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each(['example.jsx', 'example.tsx'])(
    'places a change in %s without skips',
    async filename => {
      let { mutants, skipped } = await listMutants({
        code: 'const Field = props => <input ref={props.ref} />',
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
        filename,
      })

      expect(mutants).toMatchObject([
        { replacement: 'undefined', original: 'props.ref' },
      ])
      expect(skipped).toStrictEqual([])
    },
  )

  it('ignores the forwarded ref after a JSX comment', async () => {
    let { mutants, ignored } = await listMutants({
      code: `const Field = ({ ref }) => <label>
  Name
  {/* mootant-ignore-next-line react/forwarded-ref: focus checked elsewhere */}
  <input ref={ref} />
</label>`,
      filename: 'field.tsx',
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([CHANGE])
  })

  it.each([
    {
      skips: [
        {
          ...REMOVAL,
          by: { mutator: LABEL.mutator },
          rule: 'solitary',
        },
      ],
      expected: [LABEL, CHANGE],
      preset: 'recommended',
    },
    {
      expected: [REMOVAL, LABEL, CHANGE],
      preset: 'strict',
      skips: [],
    },
  ])(
    'counts the ref change for the solitary rule in $preset',
    async ({ expected, preset, skips }) => {
      let { mutants, skipped } = await listMutants({
        code: `function TextInput({ ref, label }: {
          ref?: React.Ref<HTMLInputElement>
          label: string
        }) { return ${INPUT} }`,
        filename: 'text-input.tsx',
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
