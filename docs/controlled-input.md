---
title: controlled-input
description:
  Makes a controlled form field uncontrolled, or an uncontrolled one read-only.
  Tests catch these mutants by editing a field, then checking the saved value
  and the field after a reset.
shortDescription: Changes whether React controls a form field.
example:
  before: '<input value={query} onChange={update} />'
  after: '<input defaultValue={query} onChange={update} />'
keywords:
  - mutation testing
  - react
  - controlled input
  - defaultValue
  - defaultChecked
  - javascript
  - typescript
---

This mutator changes whether React controls a form field, as if the code used
the wrong attribute: `value={query}` becomes `defaultValue={query}`, and
`defaultValue="Draft"` becomes `value="Draft"`. Tests catch these mutants when
they edit a field and check what the form saves and what the field shows after a
reset, such as a search field that is empty after each search.

## Changes

### Make a controlled field uncontrolled

React keeps a
[controlled field](https://react.dev/reference/react-dom/components/input#controlling-an-input-with-a-state-variable)
in sync with its `value` or `checked` prop. Changing the prop to `defaultValue`
or `defaultChecked` gives the field an initial value. Once the user edits it,
the handler can still update state, but a later reset can leave the user's input
on screen.

| Code                                                          | Mutant                                                               |
| ------------------------------------------------------------- | -------------------------------------------------------------------- |
| `<input value={query} onChange={update} />`                   | `<input defaultValue={query} onChange={update} />`                   |
| `<input type="checkbox" checked={agree} onChange={toggle} />` | `<input type="checkbox" defaultChecked={agree} onChange={toggle} />` |
| `<textarea value={note} onInput={update} />`                  | `<textarea defaultValue={note} onInput={update} />`                  |
| `<select value={id} onChange={pick} />`                       | `<select defaultValue={id} onChange={pick} />`                       |

### Make an uncontrolled field read-only

A field with an
[initial value](https://react.dev/reference/react-dom/components/input#providing-an-initial-value-for-an-input)
can accept edits without a handler. Changing the attribute to `value` or
`checked` makes React restore the supplied value after each edit.

| Code                                                   | Mutant                                          |
| ------------------------------------------------------ | ----------------------------------------------- |
| `<input name="title" defaultValue="Draft" />`          | `<input name="title" value="Draft" />`          |
| `<input type="checkbox" name="done" defaultChecked />` | `<input type="checkbox" name="done" checked />` |

The mutator leaves out `readOnly` to reproduce the missing handler. In
development React can
[report the missing handler](https://react.dev/reference/react-dom/components/input#my-text-input-doesnt-update-when-i-type-into-it)
through `console.error`. If your tests fail on console errors, a test that only
renders the field can catch this mutant.

### Recognized fields

The mutator recognizes `input`, `textarea` and `select`. Only `input` gets
changes to `checked` and `defaultChecked`. Components such as `TextField` and
`Form.Input` define their own props and get no changes.

- A controlled field needs an explicit `onChange` or `onInput` and a value in
  braces, such as `value={query}`. A handler in a spread does not count. On an
  input with `type="checkbox"` or `type="radio"`, `value` is form data, so the
  mutator changes only `checked`.
- An uncontrolled field can have a quoted value, an expression in braces or a
  bare attribute such as `defaultChecked`. The mutator leaves it alone if it has
  `onChange`, `onInput`, `readOnly`, `disabled`, `type="hidden"` or a spread
  that could supply a handler.
- The user cannot edit the value of an input with `type="checkbox"`, `"radio"`,
  `"button"` or `"image"`. React applies `defaultValue` there like `value`, so
  the mutator changes only `defaultChecked`. On `type="submit"` and
  `type="reset"`, React ignores `defaultValue` when it first renders the button.
  There `value` changes the label, and the mutator keeps the change.
- Neither change creates a duplicate attribute. A field with both `value` and
  `defaultValue` keeps both, and the same applies to `checked` and
  `defaultChecked`.

## Kill a surviving mutant

Edit the field, then make the component set another value, such as in a reset,
and check what the field shows. Take this component:

```tsx
import { useState } from 'react'

export function Search({ onSearch }: { onSearch: (query: string) => void }) {
  let [query, setQuery] = useState('')

  function search() {
    onSearch(query)
    setQuery('')
  }

  return (
    <>
      <input
        aria-label="Query"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      <button onClick={search}>Search</button>
    </>
  )
}
```

A test that checks only the query passed to `onSearch` does not catch
`value={query}` → `defaultValue={query}`: typing updates the state in both
versions. Check the field after the search:

```tsx
it('clears the field after a search', () => {
  render(<Search onSearch={() => {}} />)
  let field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: 'cats' } })
  fireEvent.click(screen.getByRole('button'))
  expect(field).toHaveProperty('value', '')
})
```

With the mutant, the field still shows `cats`.

Without the edit, both versions show the same text: a text field that starts
empty follows `defaultValue` until the user edits it. Keep the check of
`onSearch` too: it catches `setQuery(event.target.value)` → `undefined` from
[return-value](https://mootant.org/mutators/return-value), which this test
misses.

Other cases need these checks:

- `checked={agree}` → `defaultChecked={agree}`: tick the box, reset the state
  and check that the box is empty.
- A handler that trims the input: type a space and then `a`, and check that the
  field shows `a` without the space. A test that checks only the saved value
  misses a space left on screen.
- A `select` whose options load later: render it without the options, add them
  and check which one is chosen.
- A field that takes the place of another one, as in
  `sent ? <input … /> : <input … />`: fill in the first field, go on to the
  second one and check that it is empty. The change of the first field shows
  only after the user goes back: fill in both fields, go back and check that the
  first one shows its own text.
- An `async` handler that saves before it calls the setter: click the box and
  check that it stays as it was until the save is done.
- A checkbox in `<form action={save}>`: tick it, submit the form and check that
  the box is empty. React resets the form after the action, even when `agree` is
  still `true`. With the mutant, the box stays ticked.
- `defaultValue="Draft"` → `value="Draft"`: edit the field, submit the form and
  check that it saves the edited text. The mutant keeps `Draft`, so a test that
  submits the form as it is does not catch it.
- `defaultChecked` → `checked`: clear the box and check that it stays empty.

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
[`mutators`](https://mootant.org/guide/configuration#mutators):

```ts
export default defineConfig({
  mutators: { 'react/controlled-input': 'on' },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options.

Reports show the change on the attribute name, even when the mutant replaces all
the JSX around the field. On a multi-line input, a comment above the opening
`<input` misses a `value` on a later line, so put the
[ignore comment](https://mootant.org/mutators#ignore-mutants) immediately above
the attribute:

```tsx
<input
  aria-label="Query"
  // mootant-ignore-next-line react/controlled-input: reset checked elsewhere
  value={query}
  onChange={e => setQuery(e.target.value)}
/>
```

For a field on one line, put the comment above the field. Between JSX elements,
write it in braces:

```tsx
<form>
  {/* mootant-ignore-next-line react/controlled-input: edits checked elsewhere */}
  <input defaultValue="Draft" />
</form>
```

## Skipped changes

Mootant leaves out this change. `npx mootant list src --skipped` shows it with
the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                             | Example                                                                                           | Rule                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Only this field changes its state, so it shows the same either way | `value={comment}` → `defaultValue={comment}` next to `onChange={e => setComment(e.target.value)}` | `react/own-changes-only`, equivalent |

This change stays skipped.

In the example, `comment` comes from
`const [comment, setComment] = useState('')`. The first value can also be an
expression, as in `useState(name)`. The state only follows the edits of this
field, so React never has another value to put into it. Every use of the setter
must be in the `onChange` or `onInput` handler of the field and pass on the edit
as it is:

- `setComment(e.target.value)` or `setOn(e.target.checked)`, also with
  `currentTarget`.
- `setOn(!on)` or `setOn(prev => !prev)` for a checkbox.
- `setShown(!e.target.checked)` for a checkbox with `checked={!shown}`.

The handler can be written in place or be a function of the same file that
nothing else uses. This includes a function wrapped in `useCallback` imported
from `react`.

The mutator keeps the change when something else can change the state or the
field:

- Other code uses the setter, such as a reset button, a child component or a
  decorator.
- The handler changes the input, as with `trim()` or `Number(…)`, or can reject
  an edit before it calls the setter.
- An `async` handler does something else first, as in `await save(!on)`. Until
  it calls the setter, a controlled checkbox shows the old state.
- A loop, a nested function such as a `map` callback or a variable with several
  uses can render more than one field with the same state.
- Another field with the same tag can take its place, as in
  `sent ? <input … /> : <input … />`. React reuses the element on the page, and
  without `value` it still shows the text of the other field.
- A `select` has anything but `<option>` and `<optgroup>` written in place, such
  as `{countries.map(…)}`. The browser chooses another option when the chosen
  one is missing.
- A range takes `min`, `max` or `step` from a variable, as in `max={stock}`. The
  browser moves the value into the new limits.
- A checkbox, a `select` or a number field is inside a form that the component
  can reset. The mutator looks for `action={save}`, `formAction={save}` and the
  word `reset` anywhere in the component, as in `type="reset"`, `form.reset()`
  or `requestFormReset`. A link to `/reset-password` keeps the change too. A
  text field keeps its text after a reset, so its change is still skipped.
- The field is a radio button, which the browser clears when the user picks
  another one. An input with `checked` but without a literal `type` could be a
  radio button too.
- The field has a spread such as `{...props}`, which can bring another value or
  handler.

The mutator also keeps the change when the state is an object, as in
`value={form.name}`, or comes from `useReducer`. If only the edits of the field
change this value, both versions show the same, and no test can catch the
mutant. Put an ignore comment above it.

This rule is a heuristic. It misses a form that a parent component or a function
outside the component resets, an `<option>` whose value changes, and code that
writes to the field through a ref. It never skips a change to an uncontrolled
field.
