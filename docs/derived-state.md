---
title: derived-state
description:
  Keeps a value derived from props or state at its first render, as if it were
  copied into state. Tests catch these mutants by changing the inputs and
  checking the new value.
shortDescription: Stops a calculated value from changing after the first render.
example:
  before: 'const total = price * count'
  after: 'const total = useMemo(() => price * count, [])'
keywords:
  - mutation testing
  - react
  - derived state
  - useMemo
  - useState
  - javascript
  - typescript
---

This mutator makes a calculated value stay the same after the first render, as
if the component had
[copied it into state](https://react.dev/learn/choosing-the-state-structure#don-t-mirror-props-in-state):
`const total = price * count` becomes
`const total = useMemo(() => price * count, [])`. Tests catch these mutants when
they change the props or the state after the first render and check the
calculated value, such as the total after the user adds an item.

## Changes

Each matching `const` gets a separate mutant. The mutator wraps the whole
initializer and leaves changes inside the expression to Mootant's built-in
mutators.

| Code                                     | Mutant                                                      |
| ---------------------------------------- | ----------------------------------------------------------- |
| `const total = price * count`            | `const total = useMemo(() => price * count, [])`            |
| `const upper = first.toUpperCase()`      | `const upper = useMemo(() => first.toUpperCase(), [])`      |
| `const style = { color: first }`         | `const style = useMemo(() => ({ color: first }), [])`       |
| `const label = (first + last) as string` | `const label = useMemo(() => (first + last) as string, [])` |

The mutator uses the first available import from `react` in this order.

| Import                                                          | Replacement for `price * count`          |
| --------------------------------------------------------------- | ---------------------------------------- |
| `import { useMemo } from 'react'`                               | `useMemo(() => price * count, [])`       |
| `import React from 'react'` or `import * as React from 'react'` | `React.useMemo(() => price * count, [])` |
| `import { useState } from 'react'`                              | `useState(() => price * count)[0]`       |

With an empty dependency array, `useMemo` reuses the first result when the
inputs change. The `useState` form uses a lazy initializer and never calls the
setter. For example, `useState(() => props.onClick)[0]` keeps the first click
handler without calling it during render.

Aliases keep their local names. For example,
`import { useMemo as useCached } from 'react'` gives
`useCached(() => price * count, [])`. Type-only imports, globals and imports
shadowed by a local name do not count. Without a usable import, the mutator
makes no change.

The `useState` form can widen a literal type. For example, TypeScript can infer
`string` for `useState(() => done ? 'done' : 'todo')[0]` where the code requires
`'done' | 'todo'`. If the mutant survives the tests and fails type checking,
`mootant run` reports it as `CompileError`.

### Recognized declarations

The `const` must declare a single name for the value, directly in the body of a
component or custom hook. A component name starts with a capital letter. A hook
name starts with `use` followed by a capital letter or a digit. The name can
come from the function or the variable holding it. For inline callbacks, the
mutator recognizes only the first argument of React's `memo` and `forwardRef`,
including imported aliases. It follows nested wrappers such as
`const Row = memo(forwardRef((props, ref) => { … }))`. It leaves alone the
comparator of `memo` and callbacks passed to `items.map`.

The calculation must read at least one of these inputs outside nested functions:

- A parameter of that function, including `props.name`, a destructured prop such
  as `first` in `function Profile({ first })`, or an argument of a custom hook
  like `useGreeting(name)`.
- The first item destructured from an array returned by a call, such as `count`
  in `const [count, setCount] = useState(0)`. The same pattern covers
  `useReducer` and other functions that return a pair.

The mutator leaves these cases alone:

- `let`, `var`, destructuring declarations, declarations in nested blocks,
  ordinary helpers, async functions and generators.
- Declarations after a possible early `return` in the same function. The new
  hook must run on every render.
- Literals, a name alone like `const color = messageColor`, functions, JSX
  elements and fragments, including those in parentheses or TypeScript wrappers.
- Calculations that already call a hook or `use` outside a nested function,
  including `useState(first)[0]` and `useContext(Ctx) + first`.
- Calculations that read only other local variables. For example, after
  `const { first, last } = user` inside the body, `first + last` gets no mutant.
  Neither does `theme.name` after `const theme = useContext(Ctx)`.
- A parameter read only inside a callback. If `items` comes from the module,
  `items.find(item => item.id === selectedId)` gets no mutant for the
  `selectedId` prop.

## Kill a surviving mutant

Change the props or the state after the first render, and check the new value.
Take this component:

```tsx
import { useState } from 'react'

export function CartLine({ price }: { price: number }) {
  const [count, setCount] = useState(1)
  const total = price * count
  return (
    <p>
      Total: {total}
      <button onClick={() => setCount(count + 1)}>Add one</button>
    </p>
  )
}
```

A test that checks only the first total does not catch `price * count` →
`useState(() => price * count)[0]`: both versions start with the same total. Add
an item:

```tsx
it('updates the total when an item is added', () => {
  render(<CartLine price={10} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add one' }))
  expect(screen.getByText('Total: 20')).toBeDefined()
})
```

With the mutant, the cart still shows `Total: 10`.

The mutator writes `useState` here, since this file does not import `useMemo`.

Other cases need these checks:

- A value from props, such as `price * count` with another `price`: call
  `rerender` with the new props and check the value.
- A custom hook, such as `useGreeting(name)`: call it with `renderHook`, then
  `rerender` with another name and check the result.

## Configuration

Only the plugin's `strict` preset enables this mutator. A component can have
many calculated values, and each one needs a test that changes its inputs.
Register the plugin and use both strict presets together:

```ts
import { react } from '@mootant/plugin-react'
import { defineConfig } from 'mootant'

export default defineConfig({
  extends: ['strict', 'react/strict'],
  plugins: { react },
})
```

To enable this mutator individually, set `'react/derived-state': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options.

If the inputs never change while the component is mounted, the mutant can behave
like the original. To ignore it, put a comment above the line where the
calculation starts:

```ts
// mootant-ignore-next-line react/derived-state: props never change
const fullName = `${first} ${last}`
```

## Skipped changes

This mutator has no skip rules of its own. When a custom hook returns a
calculated value, Mootant's `recommended` preset can skip the
[return-value](https://mootant.org/mutators/return-value) mutant of the hook
under the `solitary` rule. A test that checks the updated value also fails if
the hook returns `undefined`. Mootant's `strict` preset keeps both mutants.
