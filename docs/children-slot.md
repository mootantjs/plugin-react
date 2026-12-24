---
title: children-slot
description:
  Leaves out the children a component receives. Tests catch these mutants by
  passing content between the tags and checking that the content appears.
shortDescription: Leaves out a component's children.
example:
  before: '<Card>{children}</Card>'
  after: '<Card>{null}</Card>'
keywords:
  - mutation testing
  - react
  - children
  - JSX
  - javascript
  - typescript
---

This mutator leaves out the
[children](https://react.dev/learn/passing-props-to-a-component#passing-jsx-as-children)
that a component receives, as if the code forgot to pass them on:
`<Card>{children}</Card>` becomes `<Card>{null}</Card>`. Tests catch these
mutants when they pass content to the component and check that it appears, such
as the text inside a card.

## Changes

Each place that renders the children gets a separate mutant. The surrounding
element, its attributes and its other children stay in place.

| Code                                         | Mutant                        |
| -------------------------------------------- | ----------------------------- |
| `<Card>{children}</Card>`                    | `<Card>{null}</Card>`         |
| `<Card>{props.children}</Card>`              | `<Card>{null}</Card>`         |
| `<Ctx value={v}>{children}</Ctx>`            | `<Ctx value={v}>{null}</Ctx>` |
| `<Card>{(children)}</Card>`                  | `<Card>{(null)}</Card>`       |
| `<Card>{children as React.ReactNode}</Card>` | `<Card>{null}</Card>`         |

Inside a built-in element or a fragment, as in `<div>{children}</div>`,
Mootant's own [jsx-element](https://mootant.org/mutators/jsx-element) makes the
same change, and reports name that mutator.

### Recognized children

The expression must be a direct child of a JSX element or fragment. The mutator
recognizes the `children` prop in the first parameter of an arrow or regular
function, in any of these forms:

- `function Card({ children })` renders `{children}`.
- `({ children: content }) => …` renders `{content}`.
- `function Card(props)` renders `{props.children}`.

Functions passed to calls qualify only as the first argument of React's `memo`
or `forwardRef`. A callback like `items.map(item => <li>{item.children}</li>)`
can be rendering data from a tree. The mutator leaves that field alone, but
still recognizes the enclosing component's `children` in
`items.map(item => <li>{children}</li>)`.

The mutator leaves alone default values, destructuring inside the function,
`this.props.children`, `props?.children`, `props['children']` and reads from
rest props. A parameter simply named `children` also gets no mutant.

An attribute such as `content={children}`, an array and a render prop call such
as `{children(1)}` fall outside this change. Mootant's built-in mutators handle
expressions like `{open && children}`, `{open ? children : null}` and
`{children ?? 'none'}`.

## Kill a surviving mutant

Pass content to the component and check that it appears. Take this component:

```tsx
import { Panel } from './panel'

interface CardProps {
  title: string
  children: React.ReactNode
}

export function Card({ title, children }: CardProps) {
  return (
    <Panel>
      <h2>{title}</h2>
      {children}
    </Panel>
  )
}
```

A test that checks only the heading does not catch `{children}` → `{null}`: both
versions show the title. Check the content:

```tsx
it('shows its content', () => {
  render(<Card title="Plan">Two seats</Card>)
  expect(screen.getByText('Two seats')).toBeDefined()
})
```

With the mutant, the card shows only its title.

Other cases need these checks:

- `<Modal>{children}</Modal>` → `<Modal>{null}</Modal>`: open the modal and
  check its content.
- `<Ctx value={v}>{children}</Ctx>` → `<Ctx value={v}>{null}</Ctx>`: render a
  text inside the provider and check it.

If no caller passes children, remove `{children}` instead of testing it.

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
  mutators: { 'react/children-slot': 'on' },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options. To ignore one
occurrence, put a comment above the line with the children. Between JSX
elements, write it in braces:

```tsx
<Panel>
  {/* mootant-ignore-next-line react/children-slot: covered elsewhere */}
  {children}
</Panel>
```

Elsewhere, such as after `return (`, start it with `//`. Inside a built-in
element or a fragment, name `jsx-element` in the comment instead.

## Skipped changes

This mutator has no skip rules of its own. In `recommended`, Mootant's
`solitary` rule skips the
[return-value](https://mootant.org/mutators/return-value) change that replaces
the whole panel with `undefined`. The test above catches that mutant too. In
`strict`, Mootant keeps both mutants.

The built-in [jsx-element](https://mootant.org/mutators/jsx-element) mutator
already replaces children rendered inside a built-in element or a fragment with
`null`. There Mootant keeps the built-in change and lists `react/children-slot`
as a `duplicate` in `list --skipped`. To ignore the change there, name
`jsx-element` in the ignore comment. Children passed on to a component, as in
`<Card>{children}</Card>`, get only the plugin change.
