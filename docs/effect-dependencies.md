---
title: effect-dependencies
description:
  Empties or removes the dependency array of useEffect and useLayoutEffect.
  Tests catch these mutants by rendering again with changed and with unchanged
  dependencies and checking whether the effect runs.
shortDescription: Empties or removes an effect's dependency array.
example:
  before: 'useEffect(connect, [roomId])'
  after: 'useEffect(connect)'
keywords:
  - mutation testing
  - react
  - effect dependencies
  - useEffect
  - useLayoutEffect
  - javascript
  - typescript
---

This mutator changes when an effect runs: `useEffect(connect, [roomId])` becomes
`useEffect(connect)`, which runs after every render, or
`useEffect(connect, [])`, which runs only when the component mounts. Tests catch
these mutants by checking whether the effect runs again when its dependencies
change and when they do not, such as a chat that reconnects only when the room
changes.

## Changes

### Empty the dependency array

Unless [array-element](https://mootant.org/mutators/array-element) removes one
of its dependencies (see [Skipped changes](#skipped-changes)), a nonempty
dependency array becomes `[]`:

| Code                                      | Mutant                         |
| ----------------------------------------- | ------------------------------ |
| `useEffect(connect, [roomId, serverUrl])` | `useEffect(connect, [])`       |
| `useLayoutEffect(measure, [width])`       | `useLayoutEffect(measure, [])` |

The effect still runs when the component mounts, but changes to dependencies no
longer cause it to run again.

Removing individual dependencies, such as `[roomId, serverUrl]` → `[roomId]`,
belongs to the built-in array-element mutator, which Mootant's presets turn on.
For `[width]`, its removal writes the same code as `[]`, and Mootant keeps one
mutant. For a longer list, a test that catches a removed dependency also catches
the empty list. So the mutator skips `[]` when array-element removes a
dependency that can change, such as `roomId`.

### Remove the dependency argument

The mutator also leaves out the dependency array, even an empty one:

| Code                                | Mutant                     |
| ----------------------------------- | -------------------------- |
| `useEffect(connect, [roomId])`      | `useEffect(connect)`       |
| `useEffect(connect, [])`            | `useEffect(connect)`       |
| `useLayoutEffect(measure, [width])` | `useLayoutEffect(measure)` |

Without the dependency argument, the effect
[runs after every render](https://react.dev/reference/react/useEffect#parameters),
even when the values it uses have not changed. Reports show this change on the
array, such as `[roomId]` → (empty). Each change above is a separate mutant,
unless it is one of the [skipped changes](#skipped-changes).

### Recognized calls

The mutator changes calls of `useEffect` and `useLayoutEffect` from React:

- Named imports from `react` and their aliases, such as
  `import { useEffect as useReactEffect } from 'react'`.
- Members of the default or namespace import of `react`, such as
  `React.useEffect`.
- `useEffect`, `useLayoutEffect` and `React` that the file does not declare, as
  with automatic imports or the UMD build of React 18 and earlier.

Parentheses and TypeScript wrappers, such as `as` and `!`, around the hook or
the array make no difference. A local name that shadows the import, an import
from another module and a CommonJS `require` are left alone.

The call must have exactly two arguments, and the second one must be an array
literal without holes. A dependency list in a variable, a spread argument and a
custom hook that wraps `useEffect` get no mutants. Other hooks with
dependencies, such as `useMemo`, `useCallback` and `useInsertionEffect`, get
none either.

## Kill a surviving mutant

Render again with the same dependencies and with changed ones, and check whether
the effect runs. Take this hook:

```ts
import { useEffect } from 'react'

export function useRoom(
  roomId: string,
  connect: (roomId: string) => () => void,
): void {
  useEffect(() => connect(roomId), [roomId, connect])
}
```

A test that checks only the first connection does not catch
`useEffect(() => connect(roomId), [roomId, connect])` →
`useEffect(() => connect(roomId))`: both versions connect once. Render the hook
again with the same room:

```ts
it('does not reconnect to the same room', () => {
  let connect = vi.fn()
  let { rerender } = renderHook(() => useRoom('general', connect))
  rerender()
  expect(connect).toHaveBeenCalledOnce()
})
```

With the mutant, the second render connects again.

Keep `connect` the same across renders: with a new function, both versions
connect again. This test counts the runs of the effect, so it renders without
Strict Mode, as React Testing Library does by default. In Strict Mode, React
runs the effect twice when the component mounts.

Other cases need these checks:

- `[roomId, connect]` → `[connect]` from
  [array-element](https://mootant.org/mutators/array-element), and
  `[roomId, connect]` → `[]` when that mutator is off: render the hook again
  with another room, and check that it connects to this room.
- `[roomId, connect]` → `[roomId]`: render the hook again with another
  `connect`, and check that the hook calls the new one.
- `useEffect(subscribe, [])` → `useEffect(subscribe)`: render again and check
  that `subscribe` ran exactly once. This check also catches the removal of the
  whole effect.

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

The preset works under any namespace. In `mutators` and in ignore comments, name
the mutator by its full id with your namespace: `react/effect-dependencies`
under `react`. Without the preset, turn the mutator on in
[`mutators`](https://mootant.org/guide/configuration#mutators):

```ts
export default defineConfig({
  mutators: {
    'react/effect-dependencies': 'on',
  },
  plugins: { react },
})
```

Set it to `'off'` to turn it off. To ignore its mutants on one line, put an
ignore comment above the call:

```ts
// mootant-ignore-next-line react/effect-dependencies: updates checked elsewhere
useEffect(connect, [])
```

The line still gets `useEffect(connect, [])` → `;` from
[statement-removal](https://mootant.org/mutators/statement-removal). List both
mutators to ignore that mutant too.

The mutants of a multi-line effect stand on the line of the dependency array,
where `mootant list` shows them, so a next-line comment above the call does not
ignore them. Wrap the call in `mootant-ignore-start` and `mootant-ignore-end` to
ignore them:

```ts
// mootant-ignore-start react/effect-dependencies: updates checked elsewhere
useEffect(() => {
  connect(roomId, serverUrl)
}, [roomId, serverUrl])
// mootant-ignore-end
```

[Ignore mutants](https://mootant.org/mutators#ignore-mutants) lists the other
forms of the comment. This mutator has no options.

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                                         | Example                                                                                                   | Rule                                    |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Same code as the removal of the only dependency by [array-element](https://mootant.org/mutators/array-element) | `[roomId]` → `[]` in `useEffect(connect, [roomId])`                                                       | `duplicate`, duplicate                  |
| A test that catches a removed dependency also catches the empty list                                           | `[roomId, serverUrl]` → `[]`                                                                              | `react/dependency-removals`, subsumed   |
| All dependencies are stable throughout the life of this component                                              | `[setCount, ref]` → `[]`                                                                                  | `react/stable-dependencies`, equivalent |
| The effect only copies dependencies into refs that nothing else writes                                         | `useEffect(() => { ref.current = onChange }, [onChange])` → `useEffect(() => { ref.current = onChange })` | `react/idempotent-effect`, equivalent   |
| The effect only stores a constant in state that nothing else changes                                           | `useEffect(() => setMounted(true), [])` → `useEffect(() => setMounted(true))`                             | `react/idempotent-effect`, equivalent   |
| The effect may make the component render forever                                                               | `useEffect(() => setNames(rows.map(getName)), [rows])` → `useEffect(() => setNames(rows.map(getName)))`   | `react/endless-render`, timeout         |

The [`timeouts`](https://mootant.org/guide/configuration#timeouts) setting, on
in `strict`, brings back `endless-render`.

The `dependency-removals` rule needs a removal by array-element that will run.
In a list of two or more dependencies, the rule looks for the first dependency
that can change and is a name or a path of names, such as `roomId`, `room?.id`
or `rooms[index]`. The skip points to its removal. A stable value, such as a
setter or a ref of the component, does not count, and neither does a dependency
that an ignore comment for array-element covers. Nor does a dependency with a
finer mutant inside, such as `count > 0`: under the `solitary` rule that mutant
can displace its removal. Without such a dependency, as when array-element is
off, the mutator empties the list. The rule is a heuristic: an effect that
toggles state, such as `setOpen(open => !open)`, can leave the same state after
two reruns as after none. A test can then catch each removed dependency and miss
the empty list.

The `stable-dependencies` rule needs every dependency to be stable, so a single
one that can change keeps `[]` when the rule above does not apply. It recognizes
setters from `useState`, dispatch functions from `useReducer`, the start
function from `useTransition` and ref objects from `useRef` declared in the same
function without reassignment. A ref passed in as a prop can change. Removing
the argument remains a separate change even for a stable list because it repeats
the effect after every render.

The `idempotent-effect` rule covers an effect that only stores its dependencies
in refs, such as `useEffect(() => { latest.current = onChange }, [onChange])`.
When it runs again with the same dependencies, it stores the values that the
refs already hold. The effect must be an arrow function with a block body and no
parameters, `async` or cleanup. Each statement must assign `.current` of a ref
from `useRef` declared in the same function. Each right side must be a name or a
property path from the dependency list, such as `props.value`. A call or an
object literal there keeps the mutant, since it can make a new value on each
run. The path must start with a name declared in the file that is never
reassigned, and must not read `.current`. Otherwise the value can change without
a new render, and the dependencies miss the change. Elsewhere, the component may
only read `latest.current`. Writing it in a handler or passing the ref, as in
`ref={latest}`, keeps the mutant too.

A statement of such an effect may also store a constant in state, as in
`useEffect(() => { setMounted(true) }, [])`, and an effect with a single call
needs no block body. The call must pass one literal, such as `true`, `0` or
`null`, to a setter from `useState` declared in the same function. The setter
must have no other use, except in the dependency list of this effect. Otherwise
the state can change between two runs. Without its list,
`useEffect(() => { setOpen(false) }, [path])` closes a menu as soon as the user
opens it, and a test can catch that. This rule and `stable-dependencies` are
heuristics too.

The `endless-render` rule covers an effect that stores a new value in the state
of its component on each run:

```tsx
export function Contacts({ people, query }: Props) {
  let [found, setFound] = useState<Person[]>([])
  useEffect(() => {
    setFound(people.filter(person => person.name.includes(query)))
  }, [people, query])
  return <ContactList people={found} />
}
```

Without the list, each new array causes a render, and each render runs the
effect again. React does not stop this loop, so the mutant ends as `Timeout` and
can take much longer than the others. In `useLayoutEffect`, React throws an
error after about 50 renders, and in an `async` effect as soon as it runs again,
so the mutator keeps the change there.

The rule looks for calls of a setter from `useState` of the same component, in
the effect itself and in the functions of this file that the effect calls,
except `async` ones. It skips the change when the new state can be one of these
values:

- A new object, array or JSX element.
- The result of `getBoundingClientRect()` or `getComputedStyle()`.
- The result of any other function when the state holds only objects or arrays.
  Array methods such as `find` and `at` are exceptions, since they return an
  existing item.
- A value calculated from the state itself, as in
  `setCount(count => count + 1)`.

The effect may keep the value in a variable first.

The mutant stays when the effect shows that the loop can end by itself. React
does not render again for the same primitive or object, as in
`setName(user.name)`, and an updater can return the state it got. An effect can
also check the state or the ref that it writes, as in
`if (!names.includes(name)) setNames([...names, name])`.

The rule is a heuristic and does not find every endless effect. When the effect
sets state through a function from another file, such as one from a context, the
mutant stays and ends as `Timeout`. If it takes too long, leave it out with an
ignore comment, as shown in [Configuration](#configuration). The rule can also
skip a change whose loop ends by itself, for example when only one branch of an
`if` stores a new value or when a function such as `store.getItems()` returns
the same array each time. The `timeouts` setting brings back these changes too.
