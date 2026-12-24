---
title: element-remount
description:
  Gives a stateful component a new key each time its parent renders, or an
  Activity a key that follows its mode, so React drops its state. Tests catch
  these mutants by rendering the parent again or switching the mode and checking
  the state.
shortDescription:
  Remounts a component when its parent renders or its mode changes.
example:
  before: '<Draft />'
  after: '<Draft key={Math.random()} />'
keywords:
  - mutation testing
  - react
  - preserving state
  - remount
  - Activity
  - javascript
  - typescript
---

This mutator gives a component a new key each time its parent renders, as if the
component were defined inside the parent: `<Draft />` becomes
`<Draft key={Math.random()} />`. React then creates the component again and
drops its state. An `Activity` gets a key that changes with its mode. Tests
catch these mutants when they render the parent again or switch the mode of an
`Activity` and check the state, such as a draft that stays in its field when the
theme changes.

## Changes

### Remount on every render

| Code                                   | Mutant                                                     |
| -------------------------------------- | ---------------------------------------------------------- |
| `<Draft />`                            | `<Draft key={Math.random()} />`                            |
| `<Draft title={title}>text</Draft>`    | `<Draft key={Math.random()} title={title}>text</Draft>`    |
| `<Picker<string> options={options} />` | `<Picker<string> key={Math.random()} options={options} />` |

Each time the parent renders, React sees a different key. The result is like
[defining a component inside another component](https://react.dev/learn/preserving-and-resetting-state#different-components-at-the-same-position-reset-state).
React creates the subtree again, losing its state and focus and running mount
effects again. In code compiled by
[React Compiler](https://react.dev/learn/react-compiler), the key changes only
when a value that the JSX around it uses changes.

### Remount when an Activity changes mode

[Activity](https://react.dev/reference/react/Activity#restoring-the-state-of-hidden-components)
keeps the state of hidden children. For `<Activity mode={mode}>`, the mutator
writes `<Activity key={mode} mode={mode}>`. Each switch between visible and
hidden now resets the subtree, much like removing it with a conditional render.

The key copies the mode expression exactly. If that expression has side effects,
the mutant runs them twice. Tests that render the children without `Activity` in
the test environment never exercise this change.

### Recognized elements

The mutator looks for a component such as `Draft` or `UI.Card` with no `key` or
spread props. It leaves alone built-in tags, fragments, list items and elements
with a key. [element-key](./element-key.md) covers existing keys, including list
keys. A component inside a list item can still get a new key. In
`items.map(item => <Row key={item.id}><Draft /></Row>)`, only `Draft` can get
one.

The component must be inside a function. JSX outside functions runs once, as in
`createRoot(root).render(<App />)` or a list of routes at the top of a module,
so a random key there never changes. The mutator also leaves a component alone
where `Math` may not be the global: in the scope of a declaration of `Math`,
inside a TypeScript namespace, in a file with `eval` or `with`, or in a Vue,
Svelte or Astro file.

For a random key, the mutator looks for evidence of state in the component, its
children and JSX in its props:

- Fields, media and other elements with browser state, such as `input`,
  `textarea`, `details` and `video`.
- Attributes such as `ref`, `defaultValue`, `defaultChecked` and `autoFocus`,
  and spread props on a component inside the subtree.
- A local class or a local component that calls a hook or renders another
  stateful subtree. The mutator follows the render function passed to `memo` or
  `forwardRef`, including a reference to a function in the same file. It ignores
  the comparator passed to `memo`. It also follows a constant that names another
  component, such as `const Draft = BaseDraft`.

Named imports can use aliases. For example, after
`import { useState as state } from 'react'`, a call to `state('')` counts as a
hook unless a local declaration shadows the import.

An imported component alone gives no evidence of state. Neither does a `let`, or
a function or a class that the file assigns again, since it may hold any
component. An imported `<Modal><Draft /></Modal>` with a local, stateful `Draft`
gets two separate mutants, one on each component. Spread props on a built-in tag
give no evidence either. A wrapper such as
`const Key = props => <kbd {...props} />` usually passes on text and a class, so
`<Key>Ctrl</Key>` gets no mutant.

For an `Activity` imported from `react`, including aliases and `React.Activity`,
a child such as `{children}`, an imported `<Sidebar />` or a component that the
file assigns again also counts, as do spread props on a built-in tag. A mode
expression gets only the mode key. A missing or literal mode, such as
`mode="hidden"`, leaves the component eligible for the ordinary random key.

## Kill a surviving mutant

Give the component some state, render its parent again, and check that the state
is still there. Take these components:

```tsx
function Draft() {
  return <textarea aria-label="Draft" />
}

export function Editor({ theme }: { theme: string }) {
  return (
    <main className={theme}>
      <Draft />
    </main>
  )
}
```

A test that types a draft and reads it back does not catch `<Draft />` →
`<Draft key={Math.random()} />`: typing does not render `Editor` again, so the
key stays the same. Change the theme after typing:

```tsx
it('keeps the draft when the theme changes', () => {
  let { rerender } = render(<Editor theme="light" />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Hi' } })
  rerender(<Editor theme="dark" />)
  expect(screen.getByLabelText('Draft')).toHaveProperty('value', 'Hi')
})
```

With the mutant, the editor in the dark theme has a new, empty field.

Find the field again after the change, as this test does: the old one is no
longer on the page but keeps its text. If a test mocks `Math.random()`, return
another number on each call: with a constant, the key never changes, and the
mutant survives.

Other cases need these checks:

- `<Activity mode={mode}>` → `<Activity key={mode} mode={mode}>`: type some
  text, hide the section and show it again, and check that the text is still
  there.
- A component that runs an effect when it mounts: render the parent again, and
  check that the effect ran only once.

## Configuration

Only the plugin's `strict` preset enables this mutator. Register the plugin and
use both strict presets together:

```ts
import { react } from '@mootant/plugin-react'
import { defineConfig } from 'mootant'

export default defineConfig({
  extends: ['strict', 'react/strict'],
  plugins: { react },
})
```

To enable the mutator individually, set `'react/element-remount': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options. To ignore one mutant, put a
comment above the component. Between JSX elements, write it in braces:

```tsx
<main>
  {/* mootant-ignore-next-line react/element-remount: draft checked elsewhere */}
  <Draft />
</main>
```

Elsewhere, such as after `return (`, start it with `//`.

## Skipped changes

This mutator has no skip rules. Elements without evidence of state produce no
mutants and no entries in `list --skipped`.
