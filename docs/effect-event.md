---
title: effect-event
description:
  Replaces an Effect Event with a plain function that sees the props and state
  of one render. Tests catch these mutants by changing a prop that does not
  restart the effect, then triggering the event and checking which value it
  reads.
shortDescription: Replaces an Effect Event with its callback.
example:
  before: 'useEffectEvent(() => notify(theme))'
  after: '() => notify(theme)'
keywords:
  - mutation testing
  - react
  - useEffectEvent
  - effect events
  - stale closures
  - javascript
  - typescript
---

This mutator replaces an
[Effect Event](https://react.dev/reference/react/useEffectEvent) with its
callback, as if the hook had been forgotten:
`useEffectEvent(() => notify(theme))` becomes `() => notify(theme)`. An Effect
Event reads the props and state of the latest render, but the callback keeps
those of the render that created it. Tests catch these mutants when they change
a value that does not restart the effect, trigger the event and check that it
reads the new value, such as the theme of a notification.

## Changes

The mutator replaces a call to `useEffectEvent` with its argument. Reports show
the hook name disappearing on the line of the call.

| Code                                    | Mutant                |
| --------------------------------------- | --------------------- |
| `useEffectEvent(() => notify(theme))`   | `() => notify(theme)` |
| `useEffectEvent(callback)`              | `callback`            |
| `React.useEffectEvent(tick as Handler)` | `tick as Handler`     |

### Recognized calls

React introduced `useEffectEvent` in
[React 19.2](https://react.dev/blog/2025/10/01/react-19-2#use-effect-event). The
mutator recognizes named imports from `react` and their aliases, members such as
`React.useEffectEvent` and `React['useEffectEvent']` of default and namespace
imports, and the global names `useEffectEvent` and `React`.

The hook must take exactly one argument. Parentheses and TypeScript wrappers
around the hook are allowed. Those around the argument stay in the mutant. The
mutator leaves alone spread arguments, local names that shadow the import,
imports from other modules and CommonJS `require`.

## Kill a surviving mutant

Change a prop that does not restart the effect, then trigger the event and check
which value it reads. The change matters when the event runs after a later
render, for example from a timer or a subscription. Take this hook:

```ts
import { useEffect, useEffectEvent } from 'react'

export function useOnlineNotice(
  theme: string,
  notify: (theme: string) => void,
): void {
  let onOnline = useEffectEvent(() => notify(theme))
  useEffect(() => {
    let listener = () => onOnline()
    window.addEventListener('online', listener)
    return () => window.removeEventListener('online', listener)
  }, [])
}
```

A test that triggers the event right after the first render does not catch
`useEffectEvent(() => notify(theme))` → `() => notify(theme)`: both versions
read the same theme. Change the theme before the event:

```ts
it('notifies in the current theme', () => {
  let notify = vi.fn()
  let { rerender } = renderHook(theme => useOnlineNotice(theme, notify), {
    initialProps: 'light',
  })
  rerender('dark')
  fireEvent(window, new Event('online'))
  expect(notify).toHaveBeenCalledWith('dark')
})
```

With the mutant, the listener keeps the function of the first render, which
notifies in the light theme.

Other cases need these checks:

- A callback that reads state: change the state as a user does, then trigger the
  event.
- A callback that a timer calls: change the value that it reads, then advance
  the timers.
- A callback that a connection calls: pass a fake connection that keeps its
  handlers, change the value that the callback reads, then call the handlers.
  Check also that the hook connected only once: in a new connection, both
  versions read the new value.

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

To enable the mutator individually, set `'react/effect-event': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options.

Put an [ignore comment](https://mootant.org/mutators#ignore-mutants) above the
line of the hook call:

```ts
// mootant-ignore-next-line react/effect-event: latest values checked elsewhere
let onOnline = useEffectEvent(() => notify(theme))
```

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                                             | Example                                                                                                                     | Rule                                  |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| The callback reads only stable values from the component, and the code only calls the event and never passes it on | `useEffectEvent(() => setCount(c => c + 1))` → `() => setCount(c => c + 1)`                                                 | `react/stable-reads`, equivalent      |
| Every call of the event stands directly in the body of an effect                                                   | `useEffectEvent(url => logVisit(url, cart))` → `url => logVisit(url, cart)` with `useEffect(() => { onVisit(url) }, [url])` | `react/same-render-calls`, equivalent |

These changes stay skipped. Both rules are heuristics.

The `stable-reads` rule recognizes the setter from `useState`, the dispatch
function from `useReducer`, the start function from
[useTransition](https://react.dev/reference/react/useTransition#starttransition)
and the ref object from `useRef`, unless the file reassigns them. It allows
imports, module values and the callback's own parameters and local variables. It
does not cover an event that reads `count`, as in `setCount(count + 1)`.

The `same-render-calls` rule covers an event that runs only together with an
effect:

```ts
let onVisit = useEffectEvent((visitedUrl: string) => {
  logVisit(visitedUrl, cart.length)
})
useEffect(() => {
  onVisit(url)
}, [url])
```

React runs an effect right after the render that created it. The callback comes
from the same render, so it reads the same `cart` with and without the hook. The
effect must be an unnamed function written in a call of `useEffect`,
`useLayoutEffect` or `useInsertionEffect` in the same component. A call of the
event in a nested function or class, such as a listener, a timer or the cleanup,
can run after a later render, so it keeps the mutant. For the same reason, a
call in an `async` effect keeps it, and so does one in a named function such as
`useEffect(function poll() { … })`, which can pass itself to a timer.

Both rules apply only to an event assigned to a `const` or `let` name. Returning
that name, passing it to another function or including it in a dependency array
can expose the
[identity of the function](https://react.dev/reference/react/useEffectEvent#caveats),
so the mutator keeps the change in these cases.
