---
title: state-snapshot
description:
  Reads the state variable after its setter call instead of the value just
  passed to the setter. Tests catch these mutants by checking what the code does
  after the setter call.
shortDescription: Reads the previous state after a setter call.
example:
  before: 'setQuery(text); onSearch(text)'
  after: 'setQuery(text); onSearch(query)'
keywords:
  - mutation testing
  - react
  - state snapshot
  - useState
  - javascript
  - typescript
---

This mutator makes the code read a state variable after its setter call, as if
the call had already changed it: `setQuery(text); onSearch(text)` becomes
`setQuery(text); onSearch(query)`. The code still sees the old `query`, since
each render has its own
[snapshot of state](https://react.dev/learn/state-as-a-snapshot). Tests catch
these mutants by checking what the code does after the setter call, such as the
text that a search gets.

## Changes

After a setter call, the mutator replaces a later read of the new value with the
state variable. Each read gets a separate mutant.

| Code                                                 | Mutant                                      |
| ---------------------------------------------------- | ------------------------------------------- |
| `setQuery(e.target.value); onSearch(e.target.value)` | `setQuery(e.target.value); onSearch(query)` |
| `setIsOn(nextIsOn); onChange(nextIsOn)`              | `setIsOn(nextIsOn); onChange(isOn)`         |
| `setData(next); await save(next)`                    | `setData(next); await save(data)`           |
| `setQuery(v); onPick(v as string)`                   | `setQuery(v); onPick(query as string)`      |

For `setCount(next); if (next > 3) alert(next)`, one mutant tests `count > 3`
and another calls `alert(count)`. If two setters receive the same value, a later
read can get two different substitutions. In `setA(v); setB(v); send(v)` the
changes are `setB(a)`, `send(a)` and `send(b)`.

### Recognized calls

The setter must be the second name in a declaration such as
`const [query, setQuery] = useState('')`. A `let` declaration also works if
neither name is reassigned. The mutator recognizes named imports of `useState`
from `react`, aliases, members of a default or namespace import and the global
names `useState` and `React`. It leaves alone custom hooks, `useReducer`,
setters received as props and class methods such as `this.setState`.

The call must stand on its own and take one argument. The argument must be a
name or a chain of properties such as `e.target.value` rooted in a parameter or
variable that the file never reassigns. A call, a computed key, a global such as
`window.name` and the state variable itself do not qualify.

The mutator looks in subsequent statements of the same block, switch case or
other statement list. It follows reads into nested functions and JSX. It
requires the same binding and property path, and the inserted state name must
still refer to the original state. It leaves alone shorthand properties such as
`{ next }` and longer paths such as `next.length`.

## Kill a surviving mutant

Check the value that the handler passes on, not only what the component shows.
Take this component:

```tsx
import { useState } from 'react'

export function Search({ onSearch }: { onSearch: (query: string) => void }) {
  let [query, setQuery] = useState('')

  function search(text: string) {
    setQuery(text)
    onSearch(text)
  }

  return (
    <input
      aria-label="Query"
      value={query}
      onChange={event => search(event.target.value)}
    />
  )
}
```

A test that checks the field and the number of searches does not catch
`onSearch(text)` → `onSearch(query)`: both versions show the new text and search
once. Check what the search gets:

```tsx
it('searches for the typed text', () => {
  let onSearch = vi.fn()
  render(<Search onSearch={onSearch} />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'tea' } })
  expect(onSearch).toHaveBeenCalledWith('tea')
})
```

With the mutant, `onSearch` gets `''`, the
[old value](https://react.dev/reference/react/useState#ive-updated-the-state-but-logging-gives-me-the-old-value)
of `query`.

Other cases need these checks:

- `await save(next)` → `await save(data)`: check what was saved.
- `onChange(nextIsOn)` → `onChange(isOn)`: check that the first click on a
  switch that is off passes `true`.
- `if (next > 3)` → `if (count > 3)`: take a step over the limit, such as from 3
  to 4, and check that the branch runs.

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

To enable the mutator individually, set `'react/state-snapshot': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options. To ignore one read, put a
comment above its line:

```ts
setQuery(text)
// mootant-ignore-next-line react/state-snapshot: search checked elsewhere
onSearch(text)
```

## Skipped changes

Mootant leaves out this change. `npx mootant list src --skipped` shows it with
the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                                  | Example                                                     | Rule                              |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------- |
| The change compares the state with itself, and a built-in mutant already makes this comparison constant | `next` → `value` in `setValue(next); if (next !== value) …` | `react/self-comparison`, subsumed |

The mutant `if (value !== value)` is always false unless the state is `NaN`.
[comparison-operator](https://mootant.org/mutators/comparison-operator) already
replaces `next !== value` with `false`. The rule covers all eight comparison
operators: `===`, `!==`, `==`, `!=`, `<`, `<=`, `>` and `>=`. With `<` and `>`,
the mutant is always false. The rule also covers `Object.is(next, value)`, since
`Object.is(value, value)` is always true.
[condition](https://mootant.org/mutators/condition) gives the same constant to
the whole test of `if`, `?:` or a loop, and to a negation whose value the code
uses, as in `return !Object.is(next, value)`.

With `<=` and `>=`, the mutant is true unless the state is `NaN` or `undefined`.
So these two keep the mutant when Mootant's type hints say that the state can be
`undefined`. The hints check the type of the new value, as for a parameter
declared `next?: number` or `next: number | undefined`. They also check the
`useState` call. It allows `undefined` when it has no argument, passes a value
that the hints show can be `undefined`, such as `undefined` or an optional
parameter `initial`, or names a type that includes it, as in
`useState<number | undefined>(0)`. A nested value such as `props.initial` does
not count. For a lazy initializer such as `useState(() => initial)`, the hints
check the return type of the function. If it has none, or the hints do not know
it, they check each value it returns instead. A bare `return` and a body that
does not end with `return` then count as `undefined`. A function passed by name,
as in `useState(createInitial)`, does not count.

The hints do not see the type of a nested value such as `item.rank`, of a call
such as `map.get(key)`, or of `any` and `unknown`. Such a value gets the skip
unless the `useState` call allows `undefined`. For a destructured value such as
`({ rank }: Item)`, the hints read the annotation, so an optional `rank` keeps
the mutant. The rule is a heuristic, since the state can be `undefined` where
the hints do not show it.

The mutant remains where no built-in mutant surely makes the comparison
constant. This includes an operand of `&&` or `||` that
[logical-operator](https://mootant.org/mutators/logical-operator) handles, as in
`if (next !== value && ready)`. It also includes a test that leaves an endless
loop such as `for (;;)` or `while (true)`, as in
`for (;;) { if (next === value) break }`. The same test inside `while (ok)` or
`for … of` gets the skip. A loop test that stays true keeps the mutant, as in
`while (next === value)`, and one that becomes false gets the skip, as in
`while (next !== value)`. An equality also keeps the mutant when Mootant's type
hints say that the new value can be a number, as for `next: number`: there
comparison-operator can swap the operator, as in `next < value`, instead of
writing this constant. A number in the `useState` call alone, as in
`useState(0)`, does not count. This exception applies to equalities only, so
`if (next > index)` gets the skip for numbers too. A statement such as
`next !== value && onChange(next)` still gets the skip. A comparison inside a
comparator of `sort` keeps the mutant too, since Mootant may leave that constant
to [method-call](https://mootant.org/mutators/method-call). The change comes
back when the built-in mutant does not run, for example because its mutator is
off.

In `recommended`, Mootant skips `onSearch(text)` → `;` from
[statement-removal](https://mootant.org/mutators/statement-removal) under the
`solitary` rule. A test that checks the argument also fails if the call is
missing. In `strict`, both mutants remain.
