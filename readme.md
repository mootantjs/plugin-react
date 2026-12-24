# Mootant React Plugin

<a href="https://raw.githubusercontent.com/mootantjs/mootant/main/assets/logo-light.svg#gh-light-mode-only">
  <img
    src="https://raw.githubusercontent.com/mootantjs/mootant/main/assets/logo-light.svg"
    alt="Mootant Logo"
    align="right"
    width="160"
  />
</a>

<a href="https://raw.githubusercontent.com/mootantjs/mootant/main/assets/logo-dark.svg#gh-dark-mode-only">
  <img
    src="https://raw.githubusercontent.com/mootantjs/mootant/main/assets/logo-dark.svg"
    alt="Mootant Logo"
    align="right"
    width="160"
  />
</a>

[![Version](https://img.shields.io/npm/v/@mootant/plugin-react.svg?color=b8f12a&labelColor=f4f2ec)](https://npmjs.com/package/@mootant/plugin-react)
[![Code Coverage](https://img.shields.io/codecov/c/github/mootantjs/plugin-react.svg?color=b8f12a&labelColor=f4f2ec)](https://codecov.io/gh/mootantjs/plugin-react)
[![GitHub License](https://img.shields.io/badge/license-MIT-232428.svg?color=b8f12a&labelColor=f4f2ec)](https://github.com/mootantjs/plugin-react/blob/main/license.md)

Find the gaps in your React tests.

[Mootant](https://mootant.org) makes small changes to your code and shows which
ones your tests miss. This plugin adds changes specific to React: for example,
it removes the dependency array of `useEffect`, so the effect runs after every
render. Tests that render only once miss it.

## Install

Install the plugin next to Mootant:

```sh
npm install --save-dev mootant @mootant/plugin-react
```

## Usage

Register the plugin in `mootant.config.ts` and add its preset after Mootant's
own:

```ts
import { react } from '@mootant/plugin-react'
import { defineConfig } from 'mootant'

export default defineConfig({
  extends: ['recommended', 'react/recommended'],
  plugins: { react },
})
```

The preset works under any namespace. In `mutators` and in ignore comments, name
a mutator by its full id with the namespace you chose, such as
`react/effect-dependencies`. To pick mutators one by one, leave out the preset
and turn them on in `mutators`; [Plugins](https://mootant.org/advanced/plugins)
explains the ids.

Use `extends: ['strict', 'react/strict']` to also test values derived from props
or state, list keys on imported components, state preserved across renders and
unique ids across instances.

## Mutators

| Mutator                                                                         | Example                                                                                                                | Preset                                                    |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [`children-slot`](https://react.mootant.org/mutators/children-slot)             | `<Card>{children}</Card>` → `<Card>{null}</Card>`                                                                      | `recommended`                                             |
| [`context-provider`](https://react.mootant.org/mutators/context-provider)       | `<ThemeContext value="dark">{children}</ThemeContext>` → `<>{children}</>`                                             | `recommended`                                             |
| [`controlled-input`](https://react.mootant.org/mutators/controlled-input)       | `value={query}` → `defaultValue={query}`                                                                               | `recommended`                                             |
| [`derived-state`](https://react.mootant.org/mutators/derived-state)             | `const total = price * count` → `const total = useMemo(() => price * count, [])`                                       | `strict`                                                  |
| [`effect-dependencies`](https://react.mootant.org/mutators/effect-dependencies) | `useEffect(connect, [roomId])` → `useEffect(connect)`                                                                  | `recommended`                                             |
| [`effect-event`](https://react.mootant.org/mutators/effect-event)               | `useEffectEvent(() => notify(theme))` → `() => notify(theme)`                                                          | `recommended`                                             |
| [`element-key`](https://react.mootant.org/mutators/element-key)                 | `items.map(item => <Row key={item.id} />)` → `items.map((item, index) => <Row key={index} />)`                         | `recommended` (also imported list components in `strict`) |
| [`element-remount`](https://react.mootant.org/mutators/element-remount)         | `<Draft />` → `<Draft key={Math.random()} />`                                                                          | `strict`                                                  |
| [`error-boundary`](https://react.mootant.org/mutators/error-boundary)           | `<ErrorBoundary fallback={…}>{widget}</ErrorBoundary>` → `<>{widget}</>`                                               | `recommended`                                             |
| [`event-handler`](https://react.mootant.org/mutators/event-handler)             | `<button onClick={onClose}>` → `<button onClick={undefined}>`                                                          | `recommended`                                             |
| [`flush-sync`](https://react.mootant.org/mutators/flush-sync)                   | `flushSync(() => setTags(next))` → `(() => setTags(next))()`                                                           | `recommended`                                             |
| [`forwarded-ref`](https://react.mootant.org/mutators/forwarded-ref)             | `<input ref={ref} />` → `<input ref={undefined} />`                                                                    | `recommended`                                             |
| [`leaked-render`](https://react.mootant.org/mutators/leaked-render)             | `{count > 0 && <Badge />}` → `{count && <Badge />}`                                                                    | `recommended`                                             |
| [`pending-state`](https://react.mootant.org/mutators/pending-state)             | `<Button disabled={isPending}>` → `<Button disabled={false}>`                                                          | `recommended`                                             |
| [`state-snapshot`](https://react.mootant.org/mutators/state-snapshot)           | `setQuery(text); onSearch(text)` → `setQuery(text); onSearch(query)`                                                   | `recommended`                                             |
| [`state-updater`](https://react.mootant.org/mutators/state-updater)             | `setCount(c => c + 1)` → `setCount(count + 1)`                                                                         | `recommended`                                             |
| [`store-subscription`](https://react.mootant.org/mutators/store-subscription)   | `useSyncExternalStore(store.subscribe, store.getSnapshot)` → `useSyncExternalStore(() => () => {}, store.getSnapshot)` | `recommended`                                             |
| [`suspense-fallback`](https://react.mootant.org/mutators/suspense-fallback)     | `<Suspense fallback={<Spinner />}>` → `<Suspense fallback={null}>`                                                     | `recommended`                                             |
| [`use-id`](https://react.mootant.org/mutators/use-id)                           | `const id = useId()` → `const id = 'id'`                                                                               | `strict`                                                  |

## Contributing

See the
[Contributing Guide](https://github.com/mootantjs/plugin-react/blob/main/contributing.md).

## License

MIT &copy; [Azat S.](https://azat.io)
