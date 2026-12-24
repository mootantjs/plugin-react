---
title: suspense-fallback
description:
  Replaces the fallback of a Suspense boundary with null, or a quoted value with
  an empty string. Tests catch this mutant by checking the loading indicator
  before the content appears.
shortDescription: Hides the loading indicator of a Suspense boundary.
example:
  before: '<Suspense fallback={<Spinner />}>'
  after: '<Suspense fallback={null}>'
keywords:
  - mutation testing
  - react
  - Suspense
  - fallback
  - lazy
  - javascript
  - typescript
---

This mutator removes the fallback of a
[Suspense boundary](https://react.dev/reference/react/Suspense), as if it had
been forgotten: `fallback={<Spinner />}` becomes `fallback={null}`. The boundary
then shows nothing while its content loads. Tests catch these mutants when they
check what the page shows before the content is ready, such as the message
`Loading chart`.

## Changes

The mutator replaces the expression in `fallback` with `null` and a quoted value
with an empty string. It keeps the boundary and its children in place.

| Code                                          | Mutant              |
| --------------------------------------------- | ------------------- |
| `fallback={<Spinner />}`                      | `fallback={null}`   |
| `fallback={spinner}`                          | `fallback={null}`   |
| `fallback={items.length && <Spinner />}`      | `fallback={null}`   |
| `fallback={slow ? <Spinner /> : <p>Wait</p>}` | `fallback={null}`   |
| `fallback={custom ?? <Spinner />}`            | `fallback={null}`   |
| `fallback={(<p>Loading</p>)}`                 | `fallback={(null)}` |
| `fallback="Loading"`                          | `fallback=""`       |

Mootant's built-in mutators can still change parts of the fallback, such as the
size in `<Spinner size={2} />`.

### Recognized elements

The mutator recognizes named imports of `Suspense` from `react`, including
aliases such as `import { Suspense as Boundary } from 'react'`. It also
recognizes `<React.Suspense>` when `React` is the default or namespace import of
`react`.

Global names, type-only imports, local names that shadow an import and
components from other modules get no mutants. The boundary needs an explicit
`fallback` prop with a value in braces or quotes.

## Kill a surviving mutant

Check what the page shows before the content is ready. Take this component:

```tsx
import { lazy, Suspense } from 'react'

const Chart = lazy(() => import('./chart'))

export function Report() {
  return (
    <Suspense fallback={<p>Loading chart</p>}>
      <Chart />
    </Suspense>
  )
}
```

A test that only waits for the chart does not catch
`fallback={<p>Loading chart</p>}` → `fallback={null}`: the chart appears in both
versions. Check the page right after the first render:

```tsx
it('shows a message while the chart loads', () => {
  render(<Report />)
  expect(screen.getByText('Loading chart')).toBeDefined()
})
```

With the mutant, the page stays empty until the chart appears.

React [keeps the component](https://react.dev/reference/react/lazy) that `lazy`
loaded, so later renders show the chart at once. Give this test a file of its
own, where no earlier test loads the chart.

Other cases need these checks:

- `fallback="Loading"` → `fallback=""`: look for the text in the same way.
- A component that reads a promise with `use`: render it inside
  `await act(async () => { … })` with a promise that never resolves, such as
  `new Promise(() => {})`, and check the message. After a plain `render`, React
  warns that `act` was not awaited.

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

To enable the mutator individually, set `'react/suspense-fallback': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options.

Put an ignore comment above the line with the fallback expression. Between JSX
elements, write it in braces:

```tsx
<main>
  {/* mootant-ignore-next-line react/suspense-fallback: checked elsewhere */}
  <Suspense fallback={<Spinner />}>
    <Chart />
  </Suspense>
</main>
```

Elsewhere, such as inside a tag or after `return (`, start it with `//`.

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                                             | Example                                                                                          | Rule                                    |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | --------------------------------------- |
| Only static content, or children inside another Suspense boundary                                                  | `fallback={<p>Loading page</p>}` → `fallback={null}` on the outer boundary in `Artist` below     | `react/no-suspending-child`, equivalent |
| A [condition](https://mootant.org/mutators/condition) mutant already empties the fallback                          | `fallback={slow ? null : <Spinner />}` → `fallback={null}`                                       | `react/conditional-fallback`, subsumed  |
| A [logical-operator](https://mootant.org/mutators/logical-operator) mutant already empties the fallback            | `fallback={!ready && <Spinner />}` → `fallback={null}`                                           | `react/conditional-fallback`, subsumed  |
| A component that the file uses only as this fallback and does not export already has a mutant that renders nothing | `fallback={<Spinner />}` → `fallback={null}` with `function Spinner() { return <CircleIcon /> }` | `react/single-use-fallback`, subsumed   |

In `Artist`, the inner boundary shows `Loading albums` while `Albums` loads. The
heading can render immediately, so the mutator skips the change to
`Loading page`:

```tsx
function Artist() {
  return (
    <Suspense fallback={<p>Loading page</p>}>
      <h1>Artist</h1>
      <Suspense fallback={<p>Loading albums</p>}>
        <Albums />
      </Suspense>
    </Suspense>
  )
}
```

The first rule looks through built-in elements and fragments, stopping at nested
Suspense boundaries. When the boundary or a built-in element has no children
between its tags, the rule checks its last `children` prop or spread. For
example, `<Suspense fallback={spinner} children={<Chart />} />` gets a mutant. A
spread such as `{...props}` can pass children too, so the boundary gets a mutant
when no `children` prop comes after the spread. The rule treats components and
dynamic children such as `{children}` as possible sources of suspension. This is
a heuristic. An inner fallback can itself suspend, and
[other conditions can activate Suspense](https://react.dev/reference/react/Suspense#what-activates-a-suspense-boundary),
such as waiting for a stylesheet.

The last two rules depend on a built-in mutant, in the fallback itself or in the
component that it renders. The change comes back when that mutant does not run,
for example because its mutator is off. Each rule has its own conditions:

- `conditional-fallback` checks conditions with an empty branch, such as `null`,
  `false` or `<></>`. The test is a name, a member or a call such as `isSlow()`,
  possibly negated or with optional chaining. A comparison such as
  `items.length > 0` keeps the fallback change. For `&&`, the rule requires a
  JSX element on the right and, on the left, a test that Mootant's type hints
  know to be a boolean, such as `!ready`. Dropping the right side of
  `items.length && <Spinner />` leaves a number that React can display, even
  when it is zero.
- `single-use-fallback` looks for a function component that the file declares at
  its top level with `function` or `const`, without a return type or a wrapper
  such as `memo`. Its only result must be a JSX element, not a fragment. In
  `recommended` it relies only on an element without props or children. A change
  to a prop or child could displace
  [return-value](https://mootant.org/mutators/return-value) under the `solitary`
  rule. Text counts as a child only in a built-in element, as in
  `<p>Loading</p>`, where
  [jsx-element](https://mootant.org/mutators/jsx-element) removes it. A
  component returning the literal `'Loading'` keeps the fallback change too,
  since `return-value` leaves literals alone. The rule is a heuristic because
  returning `undefined` can still run effects.

A fallback that already renders nothing gets no mutant: a missing fallback,
`null`, the global `undefined`, `void 0`, `true`, `false`, an empty string or a
fragment of such values, such as `<></>` or `<>{null}</>`. The same goes for
such a value on the right of a logical operator, as in `!ready && <></>`, if the
left side is a name, a member or a negation of one and Mootant's type hints know
that it is a boolean. Mootant cannot switch a mutant on in a quoted value with a
backslash, a control character such as a line break, or a character reference
such as `&hellip;`, so the mutator leaves such a value alone.

In `recommended`, Mootant's `solitary` rule skips the
[return-value](https://mootant.org/mutators/return-value) change that replaces
the whole boundary with `undefined`. The test above catches that mutant too. In
`strict`, Mootant keeps both mutants.
