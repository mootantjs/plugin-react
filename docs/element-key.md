---
title: element-key
description:
  Makes React match a keyed JSX element by its position, as an index key or a
  missing key does. Tests catch this by changing the position or the key of an
  edited item and checking its state.
shortDescription: Replaces a list key with an index or removes a reset key.
example:
  before: 'items.map(item => <Row key={item.id} />)'
  after: 'items.map((item, index) => <Row key={index} />)'
keywords:
  - mutation testing
  - react
  - list keys
  - preserving state
  - resetting state
  - javascript
  - typescript
---

This mutator makes React match list items by their position, as if the list had
no stable keys: `key={item.id}` becomes `key={index}`. Outside a list, it
removes a key that resets a component: `<Note key={userId} />` becomes
`<Note key={undefined} />`. Tests catch these mutants when they change the
position or the key of an element and check its state, such as a check mark that
stays with its task when a new task appears above it.

## Changes

### Use the index as a list key

The mutator uses the callback's second runtime parameter as the key.
TypeScript's leading `this` parameter does not count. For a callback with one
required parameter, the mutator adds an index parameter.

| Code                                            | Mutant                                              |
| ----------------------------------------------- | --------------------------------------------------- |
| `items.map(item => <Row key={item.id} />)`      | `items.map((item, index) => <Row key={index} />)`   |
| `items.map((item, i) => <Row key={item.id} />)` | `items.map((item, i) => <Row key={i} />)`           |
| `items.map(({ id }) => <Row key={id} />)`       | `items.map(({ id }, index) => <Row key={index} />)` |

[React uses keys to track list items](https://react.dev/learn/rendering-lists#why-does-react-need-keys)
through insertions, removals and reordering. Both a missing key and an index key
make React match rows by position. A missing key can trigger a console warning,
which can fail a test on the first render. The index avoids that warning.
Reports show the change on the key, such as `item.id` → `index`, even when the
callback gains a parameter.

The new parameter is the first of `index`, `i` and `position` that does not
occur as a word in the callback. Next to a parameter with a type it gets one
too, as in `(item: Item, index: number)`, because strict TypeScript does not
infer it for a list of type `any`. If all three names occur, the mutator writes
`undefined` instead. It also uses `undefined` when there are no parameters, the
only parameter is optional or a rest parameter, or the second parameter is not a
simple name. Reassigning the index also rules it out as a positional key, and so
does a declaration that hides its name at the key, such as a loop variable with
the same name. If `undefined` may be shadowed, it writes `void 0`.

### Remove a reset key

Outside a list, changing a key tells React to
[reset the state of a subtree](https://react.dev/learn/preserving-and-resetting-state#option-2-resetting-state-with-a-key).
The mutator replaces the key with `undefined`. With `<Note key={undefined} />`,
a note typed for one user stays in the field for the next one.

| Code                                       | Mutant                                        |
| ------------------------------------------ | --------------------------------------------- |
| `<Profile key={userId} userId={userId} />` | `<Profile key={undefined} userId={userId} />` |
| `<Note key={userId} />`                    | `<Note key={undefined} />`                    |

### Recognized keys

The mutator looks for a JSX attribute of the form `key={expression}`. It leaves
alone keys in spread props, `key={undefined}` and quoted keys such as `key="a"`.

A list item is an element returned by an inline arrow or function expression
passed to `.map`, `.flatMap` or the global `Array.from`. The mutator checks a
concise arrow body and every `return` of a block, such as an early `return` in
an `if` or a `switch`. It also checks both branches of `?:` and the right side
of `&&`, `||` and `??`. A key inside a list item, as in
`item => <div><Row key={item.id} /></div>`, is a reset key. An array returned by
the callback can contain siblings that need distinct keys. The mutator leaves
their keys alone to avoid duplicate or missing keys.

The mutator checks whether the element or its descendants can hold state. It
looks for fields and media elements, attributes such as `ref` and
`defaultValue`, spread props and children such as `{format(item)}` that could
render a component. A plain value such as `{item.name}` counts as text, and so
does a call that returns text by Mootant's type hints, such as
`{item.price.toFixed(2)}`. A property of a list item counts as text even when
its type is `ReactNode`, as in `{section.content}`, although it may hold a
field. A conditional or a logical operator counts by the values that it can
give: `{item.done ? 'Done' : 'Open'}` is text, and
`{item.error && <b>{item.error}</b>}` counts like its `<b>`. A nested list
counts by what its inline callback returns, as in
`{item.tags.map(tag => <i>{tag}</i>)}`. The mutator follows a local variable to
the values written to it, and they count as if they were written in place:
`{body}` counts like `<Form />` after `const body = <Form />`. The mutator also
checks JSX in props. A local class counts as stateful, as does a local component
that calls a hook or renders a stateful subtree.

Under a reset key, any `children` name and any `.children` member, such as
`{children}` and `{props.children}`, count as possible state, because such a key
usually exists to reset content that the element passes on. So does a parameter
or a property of one when the annotation on the parameter names a React node
type, such as `content: ReactNode` or `page: JSX.Element`, also through a local
interface or type alias. A type written elsewhere, such as `FC<Props>` on the
component, and a node type imported under another name do not count. An ambient
variable such as `declare const body: ReactNode` counts by its annotation too. A
parameter without a React node type, such as `{label}`, counts as text.

The mutator looks through React fragments and follows components declared in the
same file, including render functions passed to React's `memo` and `forwardRef`
and constants such as `const Row = BaseRow`. It follows a `let`, a function or a
class too, unless the file assigns it again. A call around an inline component,
such as `observer(() => <li />)`, counts as a component of the file too. The
mutator cannot look into other values, so they count as components from another
file: `UI.Card`, `rows[kind]`, `editing ? EditRow : ViewRow`,
`lazy(() => import('./row'))`, `styled(Card)(styles)`, `connect(select)(Row)`
and `withProps(Card, () => ({ icon: <svg /> }))`. The mutator also recognizes
imported hooks under aliases. If a parameter or local declaration shadows an
outer component, the mutator uses the binding in scope at the tag.

## Kill a surviving mutant

Give a row some state, then change its position, and check that the state moved
with it. Take this component:

```tsx
interface Todo {
  id: string
  name: string
}

export function Todos({ todos }: { todos: Todo[] }) {
  return todos.map((todo, index) => (
    <label key={todo.id}>
      <input type="checkbox" />
      {index + 1}. {todo.name}
    </label>
  ))
}
```

A test that ticks a row and adds another one below it does not catch
`key={todo.id}` → `key={index}`: the ticked row keeps its position. Add the new
row above it:

```tsx
it('keeps the check mark when a row is added above', () => {
  let tea = { id: 'tea', name: 'Tea' }
  let milk = { id: 'milk', name: 'Milk' }
  let { rerender } = render(<Todos todos={[tea]} />)
  fireEvent.click(screen.getByLabelText('1. Tea'))
  rerender(<Todos todos={[milk, tea]} />)
  expect(screen.getByLabelText('2. Tea')).toHaveProperty('checked', true)
})
```

With the mutant, the check mark stays in the first row, which is now `Milk`.

Other cases need these checks:

- A list that removes or sorts its rows: give a row some state, then remove a
  row above it or change the order so that the row moves, and check that the
  state moved with it.
- `<Note key={userId} />` → `<Note key={undefined} />`: type a note, render
  `Note` for another user, and check that the field is empty.

No test can catch the change to a constant key in
`{open ? <Note key={1} /> : null}`, because React removes `Note` with or without
the key. Remove the key, or leave the mutant out with an ignore comment, as
shown in [Configuration](#configuration).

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

To enable the mutator individually, set `'react/element-key': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. To ignore a particular key, put a comment immediately
above the line of the key expression. Between JSX elements, write it in braces:

```tsx
<div>
  {/* mootant-ignore-next-line react/element-key: reset checked elsewhere */}
  <Note key={userId} />
</div>
```

Elsewhere, such as inside a tag or after `=> (`, start it with `//`.

### components

The default, `'local'`, skips a list item that is itself a component defined
outside this file, such as an imported `Row` or `UI.Card`, or a component that
the mutator cannot follow, such as `rows[kind]`. Its state is unknown. The item
still gets a mutant when this file shows state in it: a prop that starts a
state, such as `defaultValue` or `defaultOpen`, a field or a local component
with state. The mutator looks for them on the item, among its children and in
props such as `icon={<Clock />}`. A `ref`, spread props, text, a call such as
`{format(item)}` and other components from outside this file do not count here.
A built-in element that contains an imported component still gets a mutant.
Reset keys on imported components also get mutants.

Set `components` to `'all'` to include list items from other files:

```ts
export default defineConfig({
  mutators: {
    'react/element-key': ['on', { components: 'all' }],
  },
  plugins: { react },
})
```

Mootant reports an error for any other value and for an unknown option.

The `react/strict` preset uses `'all'` by default. Combine it with the strict
preset of Mootant using `extends: ['strict', 'react/strict']`.

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                                   | Example                                                                                 | Rule                                  |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------- |
| The key is already the index or its string                                                               | `key={String(i)}` → `key={i}` in `(item, i) => <Row key={String(i)} />`                 | `react/index-key`, equivalent         |
| The key is built from the index with constant text or a whole number                                     | ``key={`row-${i}`}`` → `key={i}` in ``(item, i) => <Row key={`row-${i}`} />``           | `react/index-derived-key`, equivalent |
| A built-in mutator can make the keys equal                                                               | `key={to ? to.id : 'none'}` → `key={index}`                                             | `react/equal-keys`, subsumed          |
| The mutator cannot look into the list item, this file shows no state in it and `components` is `'local'` | `<UI.Card key={item.id} />` → `<UI.Card key={index} />`                                 | `react/opaque-component`, noise       |
| A simple subtree looks the same after reordering                                                         | `<li key={item.id}>{item.name}</li>` → `<li key={index}>{item.name}</li>`               | `react/stateless-element`, equivalent |
| The list never changes                                                                                   | `key={step}` → `key={index}` in `<ol>{[1, 2, 3].map(step => <Step key={step} />)}</ol>` | `react/constant-list`, equivalent     |

The `index-key` rule covers the index and its string, such as `String(i)`,
`` `${i}` `` and `'' + i`. React turns every key into a string, so `String(i)`
and `i` are the same key. The `index-derived-key` rule covers other keys built
from the index alone, such as `` `row-${i}` ``, `'row-' + i` and `i + 1`. Both
rules also follow a local constant. Each such key differs at every position, so
React already matches the elements by position.

Both rules need React to get the list as an array of its own: as a JSX child, a
returned value, a plain element of an array that React gets that way or a
variable used only that way. A spread, `concat`, `push`, `flat` or `filter` puts
the items into another array at other positions, and so does a `flatMap`
callback that returns an array for some items, as in
`item.done ? [] : <Row key={i} />`. There the index is not the position of the
item, so the mutator keeps the change. A template such as `` `row-${i}` `` is an
exception, here and in the cases below: the `equal-keys` rule still skips it.
When a local function returns the list, each call of that function must give the
list alone. A `return` outside a function, which a CommonJS file allows, keeps
the change. So does an export of the list or of the function, because another
file may join the list with other children: an export declaration such as
`export function renderRows`, an export specifier such as `export { rows }`, and
`export default` or `export =` with the list or the function. A component, whose
name starts with a capital letter, always gives the list alone. Other ways to
hand out the function, such as an object property, `module.exports` or a
constant alias, still count as rendered alone, and so does a class method. That
is one reason these skips are heuristic.

The rules also do not apply when another item of the callback has the same tag
and a key that can equal this key before or after the change. Then that item may
take the place of this one. An item without a key counts only when the change
removes this key. A key from the index with no other text, such as `i + 1`, can
equal `i` at another position. Keys with different constant text, such as
`'a' + i` and `'b' + i`, never do. A returned call, a variable or the left side
of `||` or `??` may give such an item too, so the mutator keeps the change. The
string of the index is skipped in every case where the change writes the index,
because the change keeps the same key. Where a declaration hides the index name,
the change writes `undefined`, and the conditions above apply.

The `equal-keys` rule applies while
[string-literal](https://mootant.org/mutators/string-literal) can empty a string
or template key, or [condition](https://mootant.org/mutators/condition) can
force a simple condition to select a constant string or number. For a comparison
such as `item.id > 0`, the mutator keeps the index change because changing the
comparison can leave distinct keys. The change of the key comes back when that
built-in mutant does not run, for example because its mutator is off. A template
made entirely of interpolations keeps its index mutant. So does a template whose
interpolations include a call such as `getId(item)`, since stripping the text
around that call can leave every key unique.

The `constant-list` rule covers a list that is the same in every render: an
array of strings and numbers in place, such as `[1, 2, 3]`, or an array at the
top level of the file that the file only reads. Each item keeps its position and
its key, so the index tells the items apart as well. The key must be the item or
a property of it, such as `tab.id`, because any other value may change and reset
the items. The list must be a JSX child. No other element of the same type may
take the place of an item: the rule checks the other returns of the callback and
the other branches around the list. A component from another file may read the
keys of its own items, as tabs and menus do. So an imported item such as
`<Tab key={tab.id} />` counts only when the list is in a built-in element or in
`<>`. The rule misses two cases. An early `return` or another branch may show
the same list in a parent of the same type. A component around the list may read
the keys of items from this file, as a grid that places them by key does.

Only the skip of the string of the index is certain, because React turns the
index into that same string. The other skips of `index-key` and those of
`index-derived-key` rely on the mutator seeing every item that may share the key
and every use of the list. Removing the index also makes React warn about the
missing key. The other rules are heuristics too: equal keys can trigger a
warning (`equal-keys`), an imported component may hold state
(`opaque-component`), a test may keep a reference to a DOM node across renders
(`stateless-element`) and other code may change an array that it gets from this
file (`constant-list`).
