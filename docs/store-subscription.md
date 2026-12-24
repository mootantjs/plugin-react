---
title: store-subscription
description:
  Passes useSyncExternalStore a subscribe function that never subscribes, so the
  component misses store changes. Tests catch these mutants by changing the
  store after the first render and checking the new value.
shortDescription: Disconnects a component from external store updates.
example:
  before: 'useSyncExternalStore(store.subscribe, store.getSnapshot)'
  after: 'useSyncExternalStore(() => () => {}, store.getSnapshot)'
keywords:
  - mutation testing
  - react
  - useSyncExternalStore
  - external stores
  - subscriptions
  - javascript
  - typescript
---

This mutator removes the subscription to a store, as if `subscribe` did nothing:
`useSyncExternalStore(store.subscribe, store.getSnapshot)` becomes
`useSyncExternalStore(() => () => {}, store.getSnapshot)`. React then does not
learn
[when to read the store again](https://react.dev/reference/react/useSyncExternalStore#subscribing-to-an-external-store).
Tests catch these mutants when they change the store after the first render and
check the new value, such as a count that goes from 0 to 5.

## Changes

The mutator replaces the first argument of `useSyncExternalStore` with a
function that returns an empty cleanup without subscribing. Both snapshot
readers stay in place.

| Code                                                       | Mutant                                                         |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| `useSyncExternalStore(store.subscribe, store.getSnapshot)` | `useSyncExternalStore(() => () => {}, store.getSnapshot)`      |
| `useSyncExternalStore(subscribe, get, getServerSnapshot)`  | `useSyncExternalStore(() => () => {}, get, getServerSnapshot)` |
| `useSyncExternalStore(store.subscribe as Subscribe, get)`  | `useSyncExternalStore(() => () => {}, get)`                    |
| `useSyncExternalStore((store.subscribe), get)`             | `useSyncExternalStore((() => () => {}), get)`                  |

### Recognized calls

The mutator recognizes named imports of `useSyncExternalStore` from `react` and
their aliases, members of default and namespace imports such as
`React.useSyncExternalStore` and `React['useSyncExternalStore']`, and global
`useSyncExternalStore` and `React`. Optional calls, parentheses and TypeScript
wrappers around the hook work too.

The hook must take at least two arguments. The first can be a name, a member
such as `store.subscribe`, `store['subscribe']` or `store?.subscribe`, or a
bound method such as `store.subscribe.bind(store)`. Parentheses around that
argument stay in place. TypeScript wrappers such as `as`, `satisfies` and `!` go
away with the argument.

The mutator leaves alone spread arguments in the first position and other calls
such as `makeSubscribe(store)`. It ignores shadowed imports, CommonJS `require`
and imports from other packages, including `use-sync-external-store/shim`. For
an inline subscription such as `listener => store.subscribe(listener)`, the
built-in [return-value](https://mootant.org/mutators/return-value) mutator
already changes the body to `undefined`.

## Kill a surviving mutant

Change the store while the component is on the screen, and check the new value.
Take this store and the component that reads it:

```tsx
import { useSyncExternalStore } from 'react'

let count = 0
let listeners = new Set<() => void>()

export let store = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  getSnapshot: () => count,
  set(next: number) {
    count = next
    listeners.forEach(listener => listener())
  },
}

export function Counter() {
  let value = useSyncExternalStore(store.subscribe, store.getSnapshot)
  return <p>Count: {value}</p>
}
```

A test that checks only the first count does not catch
`useSyncExternalStore(store.subscribe, store.getSnapshot)` →
`useSyncExternalStore(() => () => {}, store.getSnapshot)`: both versions read
the store when they render. Change the count after that:

```tsx
it('follows the store', () => {
  render(<Counter />)
  act(() => store.set(5))
  expect(screen.getByText('Count: 5')).toBeDefined()
})
```

With the mutant, React does not learn about the change, and the component still
shows `Count: 0`.

Do not render the component again between the change and the check: each render
reads the store, so the mutant would show the new count too. The tests of a file
share the store, so set it back before each one.

Other cases need these checks:

- A snapshot of one part of the store, such as `() => store.getSnapshot().user`:
  change this part, and check the new value.
- A subscription to a browser event, such as `offline`: after the render, mock
  `navigator.onLine` as `false`, trigger the event on `window`, and check what
  the component shows.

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

To enable the mutator individually, set `'react/store-subscription': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options.

For a call on one line, put an
[ignore comment](https://mootant.org/mutators#ignore-mutants) above that line.
Otherwise put it above the first argument:

```ts
let value = useSyncExternalStore(
  // mootant-ignore-next-line react/store-subscription: store changes checked elsewhere
  store.subscribe,
  store.getSnapshot,
)
```

A next-line comment above `let value` misses this mutant. You can also wrap the
whole call in `mootant-ignore-start` and `mootant-ignore-end`.

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                              | Example                                                                          | Rule                                |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------- |
| A local subscription function has only one use, and a built-in mutator already removes work from it | `subscribe` → `() => () => {}` for `const subscribe = cb => store.subscribe(cb)` | `react/local-subscribe`, subsumed   |
| A local subscription function only returns an empty cleanup, so it already subscribes to nothing    | `subscribe` → `() => () => {}` for `const subscribe = () => () => {}`            | `react/empty-subscribe`, equivalent |

In React's
[online status example](https://react.dev/learn/you-might-not-need-an-effect#subscribing-to-an-external-store),
`subscribe` listens for the browser's `online` and `offline` events. A test that
catches the removal of the `offline` listener also fails when the component
never subscribes.

The `local-subscribe` rule is a heuristic. Among the statements directly in the
function body, it looks for an active
[statement-removal](https://mootant.org/mutators/statement-removal) on a call,
including an optional call such as `onSubscribe?.(listener)`, or a plain
assignment. A call inside an `if`, a loop or a `try` does not count, and neither
does a returned one. The rule also looks for an active `return-value` on the
body of an arrow function without braces and without a declared return type, as
in `cb => store.subscribe(cb)`. If the function has other uses or no such
removal is available, the call gets its own mutant. An exported function keeps
the mutant too. Another module may call it, and the tests of that module can
catch the removal without checking this component.

Both rules look through `useCallback` imported from `react`, as in
`const subscribe = useCallback(cb => store.subscribe(id, cb), [id])`.

The `local-subscribe` rule also covers a method of an object literal in the same
file, as in
`useSyncExternalStore(counterStore.subscribe, counterStore.getSnapshot)`. The
object must be a `const` or `let` that the file does not export or pass along
whole, and no other code may read its `subscribe`. A spread, a computed key or
`this` in the object keeps the mutant too. They can replace the method or let
other code call it.

In `recommended`, a change to `'offline'` can displace the removal of
`window.addEventListener('offline', listener)` under the `solitary` rule. The
plugin keeps its mutant in that case. It relies on direct or optional calls with
simple reads as arguments. While
[method-call](https://mootant.org/mutators/method-call) is active, a called
method must also have a familiar name, as in `listeners.add(listener)` and
`store.subscribe(cb)`: with `listeners.push(listener)`, the mutant stays. In
`strict`, Mootant can keep both the changed event name and the removed listener,
so the plugin can leave the subscription to the built-in mutator. There it also
counts `await`, `new`, `delete`, `void` before a call, updates and compound
assignments.

A hydration check such as
`useSyncExternalStore(subscribe, () => true, () => false)` often passes a
`subscribe` that does nothing, as in `const subscribe = () => () => {}`. The
mutant subscribes to nothing too, so the plugin skips it as equivalent. The
`empty-subscribe` rule needs a function that only returns an empty function,
takes only plain parameters, is neither `async` nor a generator, and is never
reassigned. For a named function, other uses and exports do not matter here. A
method of an object literal needs the same conditions as `local-subscribe`,
since other code could replace it.

This rule is a heuristic. The mutant passes a new function on each render, so
React calls it again after each commit and checks the snapshot then. With a
stable `getSnapshot`, declared at module level or wrapped in `useCallback`, the
original passes the same functions each time, and React skips this check. A test
can notice the difference when the value changes without a store event, for
example in a layout effect. An inline `getSnapshot` makes React check after each
commit anyway, and a constant snapshot such as `() => true` cannot change.
