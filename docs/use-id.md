---
title: use-id
description:
  Replaces the id from useId with one fixed id, so all instances of a component
  share it. Tests catch these mutants by rendering two instances and checking
  that each label finds its own input.
shortDescription: Makes component instances share an id.
example:
  before: 'const id = useId()'
  after: "const id = 'id'"
keywords:
  - mutation testing
  - react
  - useId
  - accessibility
  - javascript
  - typescript
---

This mutator replaces an id from
[`useId`](https://react.dev/reference/react/useId) with a fixed one, as if the
component appeared only once on the page: `const id = useId()` becomes
`const id = 'id'`. Tests catch these mutants when they render two instances of
the component and check both, such as two fields whose labels find their own
inputs.

## Changes

Each mutant replaces one call. All instances of the component use the same
string at that call site.

| Code                                       | Mutant                                  |
| ------------------------------------------ | --------------------------------------- |
| `const id = useId()`                       | `const id = 'id'`                       |
| `const hint = React.useId()`               | `const hint = 'id'`                     |
| `return { input: useId(), hint: useId() }` | `return { input: 'id', hint: useId() }` |
| `return { input: useId(), hint: useId() }` | `return { input: useId(), hint: 'id' }` |

The built-in [string-literal](https://mootant.org/mutators/string-literal)
mutator handles suffixes such as `'-hint'` in `id + '-hint'`.

### Recognized calls

The call must have no arguments. The mutator recognizes named imports from
`react`, including aliases, and members of default or namespace imports such as
`React.useId` and `React['useId']`. It also recognizes the globals `useId` and
`React`.

Parentheses and TypeScript wrappers such as `as` and `!` around the hook make no
difference. An optional call such as `React?.useId()` or `React.useId?.()` is
replaced as a whole. A longer chain such as `React?.useId().length` is left
alone, as are imports from other modules, CommonJS `require` and local names
that shadow the hook.

## Kill a surviving mutant

Render two instances of the component and check that each label finds its own
input. Take this component:

```tsx
import { useId } from 'react'

export function Field({ label }: { label: string }) {
  let id = useId()
  return (
    <p>
      <label htmlFor={id}>{label}</label>
      <input id={id} />
    </p>
  )
}
```

A test with one field does not catch `useId()` → `'id'`: its label still finds
the input. Render two fields:

```tsx
it('labels each of two fields', () => {
  render(
    <>
      <Field label="First name" />
      <Field label="Last name" />
    </>,
  )
  let [, second] = screen.getAllByRole('textbox')
  expect(screen.getByLabelText('Last name')).toBe(second)
})
```

With the mutant, both labels point to the first input.

Other cases need these checks:

- An id for `aria-describedby`: render two instances with different hints, and
  check the description of the second.
- A custom hook that returns ids: call it in two components on one page, and
  check that the ids differ.

## Configuration

Only the plugin's `strict` preset enables this mutator. When the component
appears just once, the fixed id can work as well as a generated one. Register
the plugin and use both strict presets together:

```ts
import { react } from '@mootant/plugin-react'
import { defineConfig } from 'mootant'

export default defineConfig({
  extends: ['strict', 'react/strict'],
  plugins: { react },
})
```

To enable the mutator individually, set `'react/use-id': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options. To ignore a call, put a
comment above it:

```ts
// mootant-ignore-next-line react/use-id: the component renders once
const id = useId()
```

## Skipped changes

This mutator has no skip rules of its own. When a custom hook returns an object
of ids, Mootant's `recommended` preset can skip removals of the properties and
the returned object under the `solitary` rule. A test that checks the label
associations also fails when a field has no id. The `strict` preset keeps all
these changes.
