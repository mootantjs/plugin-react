---
title: flush-sync
description:
  Runs the callback of flushSync without flushing its updates, so the code after
  it sees the old DOM. Tests catch these mutants by checking which element gets
  the focus or scrolls into view after an update.
shortDescription: Lets React batch updates inside flushSync.
example:
  before: 'flushSync(() => setTags(next))'
  after: '(() => setTags(next))()'
keywords:
  - mutation testing
  - react
  - flushSync
  - focus
  - javascript
  - typescript
---

This mutator removes a
[`flushSync`](https://react.dev/reference/react-dom/flushSync) call but still
runs its callback, as if the next line did not need the new DOM:
`flushSync(() => setTags(next))` becomes `(() => setTags(next))()`. React then
updates the DOM later, so the next line sees the old DOM. Tests catch these
mutants by checking what the code does with the DOM right after the update, such
as a new tag that gets the focus.

## Changes

The callback still runs once and requests the same state update. The mutator
keeps the callback as written, wraps it in parentheses and calls it.

| Code                                   | Mutant                          |
| -------------------------------------- | ------------------------------- |
| `flushSync(() => setTags(next))`       | `(() => setTags(next))()`       |
| `flushSync(() => { setOpen(true) })`   | `(() => { setOpen(true) })()`   |
| `flushSync(function () { save() })`    | `(function () { save() })()`    |
| `let n = flushSync(() => tags.length)` | `let n = (() => tags.length)()` |

Mootant's built-in mutators still change code inside the callback and can remove
the entire statement.

### Recognized calls

The call must have exactly one argument, an inline arrow or function expression,
including `async` functions. The mutator leaves alone functions passed by name,
as in `flushSync(update)`, spread arguments and calls with extra arguments.

The mutator recognizes named imports of `flushSync` from `react-dom`, including
aliases, and members of default and namespace imports such as
`ReactDOM.flushSync` and `ReactDOM['flushSync']`. It also recognizes the globals
`flushSync` and `ReactDOM`. A local name that shadows the import, CommonJS
`require` and imports from other modules, including `react`, are left alone.

Parentheses and TypeScript wrappers such as `as` and `!` around the callee or
callback make no difference. The mutator replaces a whole optional call such as
`ReactDOM?.flushSync(() => save())` or `ReactDOM.flushSync?.(() => save())`. It
leaves longer optional chains alone.

## Kill a surviving mutant

Check what the handler does with the DOM right after the update. Take this
component:

```tsx
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export function Tags() {
  let [tags, setTags] = useState(['Tag 1'])
  let list = useRef<HTMLUListElement>(null)

  function add(tag: string) {
    flushSync(() => setTags([...tags, tag]))
    list.current?.querySelector<HTMLElement>('li:last-child')?.focus()
  }

  return (
    <>
      <ul ref={list}>
        {tags.map(tag => (
          <li
            key={tag}
            tabIndex={-1}
          >
            {tag}
          </li>
        ))}
      </ul>
      <button onClick={() => add(`Tag ${tags.length + 1}`)}>Add</button>
    </>
  )
}
```

A test that counts the tags after a click does not catch
`flushSync(() => setTags([...tags, tag]))` →
`(() => setTags([...tags, tag]))()`: when the click is over, React has added the
tag in both versions. Check which tag has the focus:

```tsx
it('moves the focus to the added tag', () => {
  render(<Tags />)
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(document.activeElement?.textContent).toBe('Tag 2')
})
```

With the mutant, the list has no new tag yet when the handler moves the focus,
so `Tag 1` gets it.

Other cases need these checks:

- A scroll to the new item: assign a mock to `Element.prototype.scrollIntoView`,
  which jsdom does not have, and check in `mock.contexts` which element it was
  called on.
- A lookup that finds only the new item, such as
  `document.getElementById(id)?.focus()`: check the focus too. With the mutant,
  it stays where it was.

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

To enable the mutator individually, set `'react/flush-sync': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options. An ignore comment above the
call covers the change even when the callback spans several lines:

```ts
// mootant-ignore-next-line react/flush-sync: DOM after the update checked elsewhere
flushSync(() => {
  setTags(next)
})
```

## Skipped changes

This mutator has no skip rules of its own. In Mootant's `recommended` preset,
the `solitary` rule can skip the removal of the entire `flushSync` statement.
The focus test also fails when the handler never adds the tag. Mootant's
`strict` preset keeps both changes.
