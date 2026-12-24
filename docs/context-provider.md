---
title: context-provider
description:
  Removes a context provider, so its consumers read an outer provider or the
  default value. Tests catch these mutants by rendering a consumer inside the
  provider and checking which value it reads.
shortDescription: Removes a context provider and keeps its children.
example:
  before: '<ThemeContext value="dark">{children}</ThemeContext>'
  after: '<>{children}</>'
keywords:
  - mutation testing
  - react
  - context provider
  - createContext
  - useContext
  - javascript
  - typescript
---

This mutator removes a context provider, as if it had been forgotten:
`<ThemeContext value="dark">{children}</ThemeContext>` becomes
`<>{children}</>`. The components inside then read the value of an outer
provider or the
[default value](https://react.dev/reference/react/useContext#returns) of the
context. Tests catch these mutants when they check which value a component
inside the provider reads, such as a dark theme where the default is light.

## Changes

The mutator replaces both tags of a provider with a fragment. The children stay
in place and all attributes of the provider disappear. Reports show the opening
tag changing to `<>`.

| Code                                                                 | Mutant                             |
| -------------------------------------------------------------------- | ---------------------------------- |
| `<ThemeContext value={theme}>{children}</ThemeContext>`              | `<>{children}</>`                  |
| `<UserContext.Provider value={user}><Menu /></UserContext.Provider>` | `<><Menu /></>`                    |
| `<A value="x"><B value="y">{children}</B></A>`                       | `<><B value="y">{children}</B></>` |
| `<A value="x"><B value="y">{children}</B></A>`                       | `<A value="x"><>{children}</></A>` |

Each nested provider gets its own mutant. The built-in mutators can still change
the default value, the expression passed to `value` and the children.

### Recognized providers

The mutator recognizes both `<Ctx.Provider>` and the
[React 19 shorthand](https://react.dev/blog/2024/12/05/react-19#context-as-a-provider)
`<Ctx>` when a declaration in the same file creates the context with
`createContext`. It recognizes named imports from `react`, aliases, members of a
default or namespace import such as `React['createContext']`, and the global
names `createContext` and `React`.

For a context imported from another file, the mutator requires the explicit
`.Provider` property. An imported `<Ctx value={v}>` could be an ordinary
component. A parameter or local declaration with the same name hides the outer
context.

The provider must have a `value` attribute and children between its tags.
Comments and multiline indentation alone do not count. If the provider gets its
children only through a `children` prop, removing the tag would lose those
children. Providers with a `key` are left alone because removing the key could
also change when React resets state or leave a list item without a key.

## Kill a surviving mutant

Check the value that a component inside the provider reads. Take these
components:

```tsx
import { createContext, useContext } from 'react'

const ThemeContext = createContext('light')

export function DarkMode({ children }: { children: React.ReactNode }) {
  return <ThemeContext value="dark">{children}</ThemeContext>
}

export function ThemeLabel() {
  return <p>Theme: {useContext(ThemeContext)}</p>
}
```

A test that renders other content in `DarkMode` does not catch
`<ThemeContext value="dark">{children}</ThemeContext>` → `<>{children}</>`: both
versions render the children. Render a component that reads the theme:

```tsx
it('gives its children the dark theme', () => {
  render(
    <DarkMode>
      <ThemeLabel />
    </DarkMode>,
  )
  expect(screen.getByText('Theme: dark')).toBeDefined()
})
```

With the mutant, the label reads the default value and shows `Theme: light`.

Other cases need these checks:

- Nested providers: for each provider, render a component that reads its value,
  and check that value.
- A value equal to the default: put the provider inside another one with a
  different value, and check that the inner value wins.
- A context with the default `null` and a hook that throws without a provider:
  render a component with this hook inside the provider. With the mutant, the
  hook throws.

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

To enable the mutator individually, set `'react/context-provider': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options.

To ignore a provider, put the comment above its opening tag. If the tag starts
on the `return` line, place the comment above `return`:

```tsx
function DarkMode({ children }: { children: React.ReactNode }) {
  // mootant-ignore-next-line react/context-provider: theme checked elsewhere
  return <ThemeContext value="dark">{children}</ThemeContext>
}
```

Between JSX elements, write the comment in braces:

```tsx
<main>
  {/* mootant-ignore-next-line react/context-provider: theme checked elsewhere */}
  <ThemeContext value="dark">{children}</ThemeContext>
</main>
```

## Skipped changes

This mutator has no skip rules of its own. In `recommended`, the `solitary` rule
skips the surrounding [return-value](https://mootant.org/mutators/return-value)
mutant. A test that finds the consumer's text also fails when the whole element
disappears. In `strict`, both mutants remain.
