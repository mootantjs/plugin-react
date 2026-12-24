---
title: state-updater
description:
  Applies a state updater to the state of the render that created it instead of
  the pending state. Tests catch these mutants by checking the result of several
  updates.
shortDescription: Applies a state updater to a captured state value.
example:
  before: 'setCount(c => c + 1)'
  after: 'setCount(count + 1)'
keywords:
  - mutation testing
  - react
  - useState
  - state updaters
  - javascript
  - typescript
---

This mutator replaces an updater function with a value, as if the code always
saw the latest state: `setCount(c => c + 1)` becomes `setCount(count + 1)`. On
every tick, an interval can then read the same
[snapshot of state](https://react.dev/learn/state-as-a-snapshot) and set the
same number. Tests catch these mutants by checking the result of several updates
from one render, such as a timer that shows 3 seconds after three ticks.

## Changes

### Read captured state

React queues an
[updater function](https://react.dev/reference/react/useState#updating-state-based-on-the-previous-state)
and passes it the pending state. This mutator makes the setter receive a value
computed from the state visible when the callback was created.

| Code                                | Mutant                       |
| ----------------------------------- | ---------------------------- |
| `setCount(c => c + 1)`              | `setCount(count + 1)`        |
| `setItems(prev => [...prev, item])` | `setItems([...items, item])` |
| `setForm(f => ({ ...f, name }))`    | `setForm({ ...form, name })` |
| `setOpen(o => !o)`                  | `setOpen(!open)`             |

For an arrow with an expression body and a single name as its parameter, the
mutator replaces reads of that parameter with the state name. It leaves alone
references to a different variable of the same name.

### Call the updater immediately

For a block body, a destructured parameter or a parameter that the updater
reassigns, the mutator calls the updater with the captured state. It also uses
this form when inserting the state name inside the body would read a different
variable or the parameter appears in a JSX tag or a TypeScript type query. For
example, calling `(Prev => <Prev />)(view)` keeps the component reference.
Writing `<view />` would render a built-in tag instead.

| Code                                        | Mutant                                               |
| ------------------------------------------- | ---------------------------------------------------- |
| `setItems(prev => { return prev.slice() })` | `setItems((prev => { return prev.slice() })(items))` |
| `setPos(({ x, y }) => ({ x: x + 1, y }))`   | `setPos((({ x, y }) => ({ x: x + 1, y }))(pos))`     |
| `setN(prev => (prev as typeof prev) + 1)`   | `setN((prev => (prev as typeof prev) + 1)(n))`       |

### Recognized calls

The mutator follows the second name in a declaration such as
`const [count, setCount] = useState(0)`. Both names must stay unchanged. A `let`
declaration works too. The state name must still refer to that variable at the
setter call.

It recognizes named imports of `useState` from `react`, aliases, members of a
default or namespace import and the global names `useState` and `React`. It
leaves alone setters from other hooks, `useReducer` dispatches and class methods
such as `this.setState`.

The setter must receive one inline arrow or function expression with exactly one
parameter. Async functions, generators, functions with a TypeScript `this`
parameter and functions passed by name, as in `setCount(increment)`, get no
mutants. Parentheses and TypeScript wrappers around the setter or argument make
no difference.

The mutator makes the change where an earlier update may be pending or the
callback may see stale state. In these examples, `add` stands for
`() => setCount(c => c + 1)`:

- The setter runs inside a callback of a timer, a `useInterval` hook,
  `requestAnimationFrame`, `queueMicrotask`, `then`, `catch`, `finally`,
  `addEventListener`, `subscribe`, `on` or `observe`. A `setTimeout` or
  `requestAnimationFrame` that its effect starts again after each change of the
  state is an exception; see [Skipped changes](#skipped-changes). An interval
  keeps its mutant.
- A `useEffect`, `useLayoutEffect` or `useInsertionEffect` callback returns,
  stores or passes on a function that calls the setter. A call that the effect
  makes itself does not qualify.
- A `new Promise` executor stores or passes on a function that calls the setter.
  The executor runs right away, so a direct call there counts as a call in the
  function that creates the promise.
- A `startTransition` callback calls the setter before an `await`. React shows
  the update only when the whole transition ends, so a second click still sees
  the old state. A callback without an `await` runs right away, so a call in it
  counts as a call in the function around it. So does a call in the callback of
  `flushSync` or `unstable_batchedUpdates`, or in an updater of another state.
  The mutator knows React's `startTransition` and the function that
  `useTransition` returns, such as `start` in
  `const [isPending, start] = useTransition()`. That name must be declared with
  `const` or `let` and stay unchanged.
- An event handler, or another function in the component, hands a function that
  calls the setter to other code. That code may call it after the next render.
  The function can be an argument, as in `upload(file, add)`, or part of an
  object or JSX, as in `upload(file, { onDone: add })` or
  `show(<button onClick={add} />)`. An assignment to a property, as in
  `reader.onload = add`, counts too. `createElement` and `cloneElement` count
  like JSX.
- The dependency list of `useCallback` or `useMemo` omits the state. The hook
  then keeps the functions it received, also one inside another call, as in
  `useCallback(debounce(add), [])`.
- The initial value of `useState`, `useReducer` or `useRef` contains a function
  that calls the setter, as in `useRef(add)` or
  `useState(() => createApi(add))`. React keeps that value, so the function
  always reads the state of the first render.
- The component assigns a function that calls the setter to a ref, as in
  `saved.current = add`. An interval or a listener can call it twice before
  React renders again.
- A custom hook returns a function that calls the setter, as in
  `return { count, add }`, a component passes one in the `value` of a context,
  as in `<Cart value={{ add }}>`, or `useImperativeHandle` gives one to the
  parent. Any component can call it twice before the next render.
- The call follows an `await` or a `for await` loop in the same function, or
  sits in a loop body. A function created after the `await` qualifies too. The
  mutator does not check whether the `await` runs first, so one in
  `if (id) { await save(); return }` before the call counts too.
- The call sits directly in a callback of `forEach`, `map`, `flatMap`, `filter`,
  `reduce`, `reduceRight`, `some`, `every`, a `find` method or `Array.from`. The
  array method runs it once per element, like a loop body. A handler created
  inside such a callback, like `onClick` in a list item, does not qualify.
- An earlier statement of the same block, or of a block around it in the same
  function, calls the setter. For example, `setCount(0); setCount(c => c + 1)`
  should always end at `1`. A call that may not have run, such as one in another
  branch of an `if` or in another `case`, does not count.

### Functions used by name

A function declaration has a name, and so does a function stored in a variable,
directly or through `useCallback` or `useEffectEvent`. Its updates count at each
place that uses the name, as if its code stood there. Take
`const add = () => setCount(c => c + 1)`. The updater gets a mutant when the
component calls `setInterval(add, 1000)` or `files.forEach(add)`, or runs
`await save(); add()`. With `onClick={add}` alone it does not.

- A call such as `reset()` or `const done = reset()` counts like an earlier call
  of the setter, as in `add(); add()` or `reset(); setCount(c => c + 1)`. So
  does a call of an array method whose callback updates the state, as in
  `files.forEach(add); add()`. A call deeper in an expression, as in
  `if (!reset())`, does not. Neither does a call of a function that updates the
  state only after an `await` or in a callback that runs later.
- A function that calls itself repeats its updates like a loop.
- `add` changes whenever the state does, so its name in a dependency list counts
  like the state.
- A function from `useEffectEvent` reads the latest state on every call. An
  interval, a listener or a loop can call it twice before React renders again,
  so the mutant stays. A callback that runs once, as in `setTimeout` or `then`,
  and an `await` before the call qualify only when an effect updates the state
  in another place too, as in `load().then(add).finally(add)`.

The mutator does not follow a function through a prop or into another hook, so
`useMutation({ onSuccess: add })` alone gives no mutant, although the hook can
call `add` twice before the next render. It also does not follow a variable that
holds an object with the function. So a provider with
`const value = useMemo(() => ({ count, add }), [count])` and `value={value}`
gets no mutant, although its `add` can run twice before the next render too.

## Kill a surviving mutant

Run the callback several times, and check the result of all updates. Take this
component:

```tsx
import { useEffect, useState } from 'react'

export function Stopwatch() {
  let [seconds, setSeconds] = useState(0)
  useEffect(() => {
    let id = setInterval(() => setSeconds(value => value + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return <p>{seconds} s</p>
}
```

A test that waits for one second does not catch `setSeconds(value => value + 1)`
→ `setSeconds(seconds + 1)`: both versions show `1 s`. Wait for three:

```tsx
it('counts every second', () => {
  vi.useFakeTimers()
  render(<Stopwatch />)
  act(() => {
    vi.advanceTimersByTime(3000)
  })
  expect(screen.getByText('3 s')).toBeDefined()
})
```

With the mutant, every tick adds 1 to the `seconds` of the first render, and the
stopwatch stays at `1 s`.

Call `vi.useRealTimers()` in `afterEach`: with the fake timers on, a later test
of the file that waits with `findBy` times out.

Other cases need these checks:

- An update after an `await` or in an async transition: click twice before the
  first save finishes, let both finish, and check that the count went up by two.
- An update in a callback that a handler hands to other code, such as
  `reader.onload`, `onDone` or a button in a toast: start two of them before the
  first callback runs, and check that both updates count. TanStack Query calls
  the `onSuccess` of `mutate(id, { onSuccess: add })` only for the last call.
  There, change the state in another way while the request runs. If nothing else
  changes it, or if the other code always calls the function right away, no test
  can catch the mutant, so ignore it as shown [below](#configuration).
- An update in a function that a hook keeps, as in
  `useCallback(debounce(add), [])`: let it run twice with a render in between,
  and check that both updates count.
- An update in a function that a hook returns, a context provides or a parent
  gets through a ref: call the function twice inside one `act` call or one
  handler, and check that both updates count.
- An update in a loop, in a callback of `forEach` or in a function that a
  handler calls several times: make at least two updates, and check the result
  of all of them.
- An update after another one in the same handler: check the result of both.
  After `setCount(0)`, start from a count other than 0.
- An effect that sets up its interval, listener or subscription again after each
  change of the state, or a function that the component assigns to a ref: make
  the callback run twice inside one `act` call, and check the result of both
  runs. React renders only after the call.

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
  mutators: { 'react/state-updater': 'on' },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options. To ignore one
update, put a comment above the line where the updater starts:

```ts
// mootant-ignore-next-line react/state-updater: ticks checked elsewhere
setSeconds(value => value + 1)
```

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories. Both rules are heuristics.

| Reason                                                  | Example                                                                                  | Rule                                 |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------ |
| The handler sees the latest state                       | `setCount(c => c + 1)` → `setCount(count + 1)` in `onClick={() => setCount(c => c + 1)}` | `react/fresh-state`, equivalent      |
| The effect starts the timer again for each state change | `setLeft(s => s - 1)` → `setLeft(left - 1)` in the countdown below                       | `react/fresh-state`, equivalent      |
| The updater returns the same value for any state        | `setNode(cur => (cur === el ? cur : el))` → `setNode(node === el ? node : el)`           | `react/ignored-previous`, equivalent |

These changes stay skipped.

React usually updates the state before the next click. In a direct click handler
the first updater then receives the value of the current render. So does the
first updater in each branch of an `if` or a `switch`. A child component could
still save the handler and call it later, or call two handlers in one event, as
a combobox does when you pick an option. An effect can run right after another
effect that sets the same state. A pending transition can hold an update back
while its async action runs or a child suspends. The mutator does not look for
any of these.

A later updater in the same handler keeps its mutant. Consider a button that
[queues three updates](https://react.dev/learn/queueing-a-series-of-state-updates):

```ts
function addThree() {
  setCount(c => c + 1)
  setCount(c => c + 1)
  setCount(c => c + 1)
}
```

The first call gets `fresh-state`, and the next two get a mutant each. A test
that clicks once and checks that the count went up by three catches both.

An effect can keep a timer just as current. This countdown lists `left` in its
dependencies, so the effect starts a new timer after each change. The cleanup
cancels the old timer first, so every timer reads the latest `left`:

```ts
useEffect(() => {
  if (left === 0) {
    return
  }
  const id = setTimeout(() => setLeft(s => s - 1), 1000)
  return () => clearTimeout(id)
}, [left])
```

This covers the first argument of `setTimeout` or `requestAnimationFrame`,
written in place or passed by name. It may call the setter directly, through a
function or inside `startTransition` from React or `useTransition`, unless that
transition contains an `await`. The effect must keep the id in a variable
declared in its body or in a block of an `if` directly in it. The variable must
never be reassigned. The body or block with the declaration must end with a
return. Every return after the declaration must give a cleanup that cancels the
id with `clearTimeout` or `cancelAnimationFrame` before any `return` or `throw`
statement. `if (id)` or `id &&` may guard that call. An effect without a
dependency list also qualifies, since it runs after every render.

The mutant stays when the callback can still read an old value. Without the
state in the dependencies or without such a cleanup, an old timer can fire. The
callback may also run again when it starts a timer or uses its own name or the
name of its effect. The mutant also stays when an effect may update the same
state outside the callback. A second timer or an interval can then change the
state before this timer fires, even in a test that only advances the timers. The
mutator looks for the setter in effect callbacks and in the functions they use.
Such a function is a function declaration, or a variable set to a function or to
the result of `useCallback`, `useMemo` or `useEffectEvent`. It looks no deeper,
so it misses updates through a custom hook, a child component, a decorator or a
function that such a function calls.

When the rule applies, the mutant differs only if the timer fires after the
state changes and before the effect runs again. A test can do that by changing
the state and firing the timer inside one `act` call.

An updater that ignores the state it receives sets the same value as the mutant.
Both `setItems(_prev => next)` and `setItems(next)` store `next`. The updater
`cur => (cur === el ? cur : el)` always returns `el`, and so does the mutant
`node === el ? node : el`. React calls a function value as an updater, so
`setHandler(_ => handler)` can still differ from `setHandler(handler)` when a
prop or another unknown value holds a function. The value compared with the
state must be a name, a member such as `ref.current` or a literal, so that
reading it twice changes nothing.

An updater that may return a function or class keeps its mutant wherever it
runs. This covers one written in place, such as `_ => () => run()`, a branch
such as `_ => (open ? () => close() : null)` and a block body that returns a
function. It also covers a name declared with a function or class that nothing
reassigns, such as `f` in `_ => { const f = () => run(); return f }`. The mutant
passes that function to the setter, and React calls it as an updater.
