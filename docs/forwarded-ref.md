---
title: forwarded-ref
description:
  Leaves the ref that a component receives unattached to the element it renders.
  Tests catch these mutants by passing a ref and checking which DOM node it
  points to.
shortDescription: Leaves a forwarded ref unattached.
example:
  before: '<input ref={ref} />'
  after: '<input ref={undefined} />'
keywords:
  - mutation testing
  - react
  - forwardRef
  - createRef
  - javascript
  - typescript
---

This mutator leaves out the ref that a component receives, as if the component
[forgot to pass it on](https://react.dev/reference/react/forwardRef#my-component-is-wrapped-in-forwardref-but-the-ref-to-it-is-always-null):
`<input ref={ref} />` becomes `<input ref={undefined} />`, so the `ref.current`
of the parent stays `null`. Tests catch these mutants when they pass a ref and
check which element it holds, such as the input of a text field.

## Changes

The mutator sets a JSX `ref` attribute to `undefined` when the component passes
on a ref that it received. The target can be a built-in element or another
component.

| Code                              | Mutant                                  |
| --------------------------------- | --------------------------------------- |
| `<input ref={ref} />`             | `<input ref={undefined} />`             |
| `<input ref={props.ref} />`       | `<input ref={undefined} />`             |
| `<Box ref={ref} label={label} />` | `<Box ref={undefined} label={label} />` |
| `<UI.Field ref={inputRef} />`     | `<UI.Field ref={undefined} />`          |

If `Box` ignores its ref, the mutant behaves exactly like the original. A
survivor here can reveal a broken link between the parent and the DOM node.

### Recognized refs

The mutator recognizes two ways to receive a ref:

- A
  [ref prop in React 19](https://react.dev/blog/2024/12/05/react-19#ref-as-a-prop)
  read directly from the first parameter. This includes `props.ref`, `{ ref }`
  and an alias such as `{ ref: inputRef }`.
- The second parameter of an inline function passed as the first argument to
  `forwardRef`, as in `forwardRef((props, ref) => <input ref={ref} />)`. Passing
  a function by name, as in `forwardRef(MyInput)`, gets no mutant.

The function can be an arrow or a regular function. A function passed to a call
qualifies only as the first argument of React's `memo` or `forwardRef`. Both
work with named imports and aliases from `react`, default and namespace imports,
and the global names `memo`, `forwardRef` and `React`.

A nested callback can still use the enclosing component's ref. The mutator
leaves alone the parameters of a callback passed to a call, as in
`items.map(item => <input ref={item.ref} />)`. A function anywhere else counts
as a component, and its first parameter as props. This includes a render prop in
JSX children, in an attribute or in an object. For example,
`<InView>{({ ref }) => <div ref={ref} />}</InView>` gets a mutant that writes
`ref={undefined}`.

If `undefined` may be shadowed, the mutator writes `void 0`. Parentheses stay in
place, so `ref={(ref)}` becomes `ref={(undefined)}`. TypeScript wrappers such as
`!` disappear with the expression. Local refs from `useRef` or `createRef`,
default values like `{ ref = null }`, callback refs, calls like
`mergeRefs(ref, local)` and uses outside a `ref` attribute get no mutants.

## Kill a surviving mutant

Pass a ref to the component and check which element it holds. Take this
component:

```tsx
interface TextInputProps {
  label: string
  ref?: React.Ref<HTMLInputElement>
}

export function TextInput({ label, ref }: TextInputProps) {
  return (
    <input
      aria-label={label}
      ref={ref}
    />
  )
}
```

A test that finds the input by its label does not catch `ref={ref}` →
`ref={undefined}`: both versions render the input. Pass a ref:

```tsx
it('passes its ref to the input', () => {
  let ref = createRef<HTMLInputElement>()
  render(
    <TextInput
      label="Name"
      ref={ref}
    />,
  )
  expect(ref.current).toBe(screen.getByLabelText('Name'))
})
```

With the mutant, `ref.current` stays `null`.

Compare the ref with the element: `expect(ref.current).toBeDefined()` accepts
`null` too.

Other cases need these checks:

- `<Box ref={ref} />` → `<Box ref={undefined} />`: check the element in the ref
  too. If `Box` does not pass its ref on, this check fails in both versions.
- A ref that the parent uses in a handler: trigger the handler and check its
  result, such as the input that gets the focus.

## Configuration

Register the plugin and add its preset after Mootant's own
[preset](https://mootant.org/guide/configuration#presets):

```ts
import { react } from '@mootant/plugin-react'
import { defineConfig } from 'mootant'

export default defineConfig({
  extends: ['recommended', 'react/recommended'],
  plugins: { react },
})
```

To enable just this mutator from the plugin, use its full id in
[`mutators`](https://mootant.org/guide/configuration#mutators), with the
namespace that you registered instead of `react`:

```ts
export default defineConfig({
  mutators: { 'react/forwarded-ref': 'on' },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options. To ignore one ref,
put a comment above the line with the ref expression. Between JSX elements,
write it in braces:

```tsx
<label>
  Name
  {/* mootant-ignore-next-line react/forwarded-ref: focus checked elsewhere */}
  <input ref={ref} />
</label>
```

Elsewhere, such as inside a tag or after `return (`, start it with `//`.

## Skipped changes

This mutator has no skip rules of its own. In `recommended`, Mootant's
`solitary` rule skips the
[return-value](https://mootant.org/mutators/return-value) change that replaces
the whole input with `undefined`. The test above also catches that mutant
because it needs to find the input. In `strict`, Mootant keeps both mutants.
