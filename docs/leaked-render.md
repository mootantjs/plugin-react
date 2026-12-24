---
title: leaked-render
description:
  Leaves a number on the left of a rendered &&, so React shows 0 instead of
  nothing. Tests catch these mutants by checking the text that remains when the
  condition is false.
shortDescription: Lets a zero appear in conditional JSX.
example:
  before: '{count > 0 && <Badge />}'
  after: '{count && <Badge />}'
keywords:
  - mutation testing
  - react
  - leaked render
  - conditional rendering
  - JSX
  - javascript
  - typescript
---

This mutator leaves a number on the left of `&&` in JSX, as if React treated `0`
like `false`: `{count > 0 && <Badge />}` becomes `{count && <Badge />}`, which
[shows a `0`](https://react.dev/learn/conditional-rendering#logical-and-operator-)
for a count of 0. Tests catch these mutants with a value of 0 and a check of the
whole text, such as the heading of an inbox without new messages.

## Changes

The mutator replaces a comparison or a conversion to a boolean with the value it
tests. When this value is `0` or `NaN`, `&&` returns it, and React shows it as
text. React shows nothing for `false`.

| Code                              | Mutant                        |
| --------------------------------- | ----------------------------- |
| `{count > 0 && <Badge />}`        | `{count && <Badge />}`        |
| `{items?.length > 0 && <List />}` | `{items?.length && <List />}` |
| `{!!items.length && <List />}`    | `{items.length && <List />}`  |
| `{Boolean(tags.size) && <p />}`   | `{tags.size && <p />}`        |
| `{flag && (count > 0) && <b />}`  | `{flag && (count) && <b />}`  |

Each matching operand before the last gets a separate mutant.
`{a > 0 && (b > 0 && <b />)}` gets both `a > 0` → `a` and `b > 0` → `b`. The
final operand in `{flag && count > 0}` gets no change.

### Recognized conditions

- `x > 0`, `x >= 1`, `0 < x`, `1 <= x`, `x !== 0`, `x != 0`, `0 !== x` and
  `0 != x` become `x` regardless of its type. Other comparisons such as `x > 1`,
  `x >= 0`, `x === 0` and `x > 0n` stay intact.
- `!!x` and `Boolean(x)` become `x` only for a `.length` or `.size` property or
  when Mootant's type hints say `x` can be a number. The call must use the
  global `Boolean` with one argument and no spread.

For a destructured prop such as `{ count }: { count: number }`, the mutator also
changes `!!count` to `count` and `Boolean(count)` to `count`. An imported props
type leaves the prop's type unknown.

The mutator looks for `&&` in the children of JSX elements and fragments. It
follows either branch of `?:` and the right side of a logical expression, as in
`{flag || (count > 0 && <b />)}`. It leaves the `||` and `??` operators
themselves alone.

A returned chain or an arrow function body also qualifies if the chain ends in a
JSX element, a fragment or a conditional expression with one of them in a
branch. Examples include `return count > 0 && <b />`,
`items.map(item => item.n > 0 && <li />)` and
`return count > 0 && (active ? <b /> : null)`. The mutator changes
`{count > 0 && 'text'}` inside JSX but leaves `return count > 0 && 'text'` and
`return count > 0 && (count === 1 ? 'item' : 'items')` alone.

Conditions in `if`, loops and the test of `?:` get no mutants here. Neither does
the value of an attribute like `render={count > 0 && <b />}`. In
`<Box content={<p>{count > 0 && <b />}</p>} />` the chain is a child of `<p>`,
so it qualifies.

## Kill a surviving mutant

Render the component with a value of 0 and check the whole text. Take this
component:

```tsx
export function Inbox({ unread }: { unread: number }) {
  return (
    <h1>
      Inbox
      {unread > 0 && <span> ({unread} new)</span>}
    </h1>
  )
}
```

A test that looks only for the text `new` does not catch `unread > 0` →
`unread`: neither version renders the `<span>` for 0. Compare the whole heading:

```tsx
it('shows only the title without new messages', () => {
  render(<Inbox unread={0} />)
  expect(screen.getByRole('heading').textContent).toBe('Inbox')
})
```

With the mutant, the heading reads `Inbox0`. The same test catches `unread > 0`
→ `unread >= 0` from
[comparison-operator](https://mootant.org/mutators/comparison-operator), which
shows `Inbox (0 new)`.

Other cases need these checks:

- `!!items.length` → `items.length`: render an empty list, and check the whole
  text around it.
- `{flag && count > 0 && <Badge />}`: render it with a true `flag` and a `count`
  of 0, and check the whole text. With a false `flag`, the code never reads
  `count`.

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
  mutators: { 'react/leaked-render': 'on' },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options. To ignore a
condition, put a comment above its line. Between JSX elements, write it in
braces:

```tsx
<p>
  {/* mootant-ignore-next-line react/leaked-render: count is always positive */}
  {count > 0 && <Badge />}
</p>
```

Elsewhere, such as after `return (`, start it with `//`.

## Skipped changes

This mutator has no skip rules of its own. For an identifier `x` of unknown
type, `!!x` and `Boolean(x)` get no mutant and no entry in `list --skipped`.

A test that expects no text at all also passes if the entire component returns
`undefined`. For that reason, a leaked number alone never causes the `solitary`
rule to drop the surrounding
[return-value](https://mootant.org/mutators/return-value) mutant.
