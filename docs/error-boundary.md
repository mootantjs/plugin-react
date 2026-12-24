---
title: error-boundary
description:
  Removes an error boundary or empties its fallback. Tests catch these mutants
  by making a child throw during rendering and checking what the page shows in
  its place.
shortDescription: Removes an error boundary or empties its fallback.
example:
  before: '<ErrorBoundary fallback={…}>{widget}</ErrorBoundary>'
  after: '<>{widget}</>'
keywords:
  - mutation testing
  - react
  - error boundary
  - fallback
  - react-error-boundary
  - javascript
  - typescript
---

This mutator removes an
[error boundary](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary),
as if it had been forgotten:
`<ErrorBoundary fallback={…}>{widget}</ErrorBoundary>` becomes `<>{widget}</>`.
It also empties the fallback: `fallback={<p>Widget failed</p>}` becomes
`fallback={null}`. Tests catch these mutants when they render a child that
throws and check what the page shows in its place, such as the message
`Widget failed`.

## Changes

### Remove the boundary

The mutator replaces the opening and closing tags with a fragment, leaving the
children in place.

| Code                                                               | Mutant                       |
| ------------------------------------------------------------------ | ---------------------------- |
| `<ErrorBoundary fallback={<p>Oops</p>}><Widget /></ErrorBoundary>` | `<><Widget /></>`            |
| `<main><Guard>{widget}</Guard></main>`                             | `<main><>{widget}</></main>` |

An error that the boundary would have caught reaches the next boundary up the
tree. If none catches it, React removes the whole tree. Reports show the opening
tag change, such as `<Guard>` → `<>`.

### Empty the fallback

The boundary still catches errors, but the mutator replaces its `fallback`
expression with `null`. This is a separate mutant.

| Code                              | Mutant              |
| --------------------------------- | ------------------- |
| `fallback={<p>Widget failed</p>}` | `fallback={null}`   |
| `fallback={(<ErrorMessage />)}`   | `fallback={(null)}` |

### Recognized elements

The mutator recognizes two kinds of boundaries:

- The named export `ErrorBoundary` from
  [react-error-boundary](https://github.com/bvaughn/react-error-boundary),
  including aliases such as `import { ErrorBoundary as Guard }`.
- A class declared in this file with a
  [static getDerivedStateFromError](https://react.dev/reference/react/Component#static-getderivedstatefromerror)
  or
  [componentDidCatch](https://react.dev/reference/react/Component#componentdidcatch)
  method or field. The member name must be written directly.

A tag uses the nearest declaration of its name. A parameter named
`ErrorBoundary` hides an import with the same name. Namespace members such as
`<Boundaries.ErrorBoundary>`, type-only imports, class expressions and custom
boundaries from other files get no mutants.

The mutator leaves `fallbackRender` and `FallbackComponent` alone. Mootant's
built-in mutators can change the function passed to `fallbackRender`.

## Kill a surviving mutant

Render a child that throws, and check what the page shows in its place. Take
this component:

```tsx
import { ErrorBoundary } from 'react-error-boundary'

export function Dashboard({ widget }: { widget: React.ReactNode }) {
  return (
    <main>
      <h1>Dashboard</h1>
      <ErrorBoundary fallback={<p>Widget failed</p>}>{widget}</ErrorBoundary>
    </main>
  )
}
```

A test with a widget that works does not catch
`<ErrorBoundary fallback={<p>Widget failed</p>}>{widget}</ErrorBoundary>` →
`<>{widget}</>`: both versions show the widget. Render one that throws:

```tsx
it('shows a message when the widget fails', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let Broken = () => {
    throw new Error('No data')
  }
  render(<Dashboard widget={<Broken />} />)
  expect(screen.getByText('Widget failed')).toBeDefined()
})
```

With the mutant, nothing catches the error: React removes the whole page, and
`render` throws `No data`.

The spy hides the error that React
[reports to the console](https://react.dev/blog/2024/04/25/react-19-upgrade-guide#errors-in-render-are-not-re-thrown).
Call `vi.restoreAllMocks()` in `afterEach`, or the spy also hides the errors of
later tests in the file.

Other cases need these checks:

- `fallback={<p>Widget failed</p>}` → `fallback={null}`: check the message, as
  this test does. A test that checks only the heading misses the mutant, since
  the boundary still catches the error.
- A boundary inside another one: check that the content around the inner
  boundary is still there. With the mutant, the outer boundary catches the error
  and replaces this content too.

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

To enable the mutator individually, set `'react/error-boundary': 'on'` in
[`mutators`](https://mootant.org/guide/configuration#mutators). Set it to
`'off'` to disable it. This mutator has no options.

A comment above the opening tag ignores both changes if the fallback is on the
same line. Between JSX elements, write it in braces:

```tsx
<main>
  {/* mootant-ignore-next-line react/error-boundary: covered elsewhere */}
  <ErrorBoundary fallback={<p>Widget failed</p>}>{widget}</ErrorBoundary>
</main>
```

When the fallback has its own line, the first comment ignores only the removal.
Add the second comment to ignore the fallback too:

```tsx
<main>
  {/* mootant-ignore-next-line react/error-boundary: covered elsewhere */}
  <ErrorBoundary
    // mootant-ignore-next-line react/error-boundary: covered elsewhere
    fallback={<p>Widget failed</p>}
  >
    {widget}
  </ErrorBoundary>
</main>
```

After `return (`, start the first comment with `//` too.

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                                                                                                    | Example                                                                                     | Rule                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------- |
| Only static content without refs or form actions, or children protected by another boundary                                               | `<ErrorBoundary><p>Static {1}</p></ErrorBoundary>` → `<><p>Static {1}</p></>`               | `react/no-throwing-child`, equivalent  |
| A class that the file uses once and does not export already has a mutant that disables it, `true` → `false` in `getDerivedStateFromError` | `<Guard>{widget}</Guard>` → `<>{widget}</>` for a class `Guard`                             | `react/single-use-class`, subsumed     |
| A [condition](https://mootant.org/mutators/condition) mutant already empties the fallback                                                 | `fallback={compact ? null : <Message />}` → `fallback={null}`                               | `react/conditional-fallback`, subsumed |
| A component that the file uses only as this fallback and does not export already has a mutant that renders nothing                        | `fallback={<Failed />}` → `fallback={null}` with `function Failed() { return <Message /> }` | `react/single-use-fallback`, subsumed  |

The first rule applies to both changes. It looks through built-in elements and
fragments but stops at a nested boundary. If a boundary or a built-in element
has no children between its tags, the rule checks its `children` prop. For
example, `<ErrorBoundary fallback={message} children={<Widget />} />` gets the
empty fallback. A spread such as `{...props}` on a boundary without children
between the tags can pass children too, unless a `children` prop comes after it.
This rule is a heuristic, since an inner boundary can itself throw.

React 19 also passes an error from a ref callback or a form action to the
nearest boundary. So the rule counts a built-in element whose `ref` may be a
function, a `<form>` whose `action` may be a function and a form with such a
`formAction` on an element inside it, such as a button. A spread on a built-in
element can pass a ref too. A ref object from `useRef` or `createRef` and a
quoted action cannot throw. React throws the error of a `formAction` at its
form, so the button counts only when the form is inside the boundary as well.
This boundary gets both mutants:

```tsx
<ErrorBoundary fallback={<p>There was an error</p>}>
  <form action={search}>
    <input name="query" />
    <button type="submit">Search</button>
  </form>
</ErrorBoundary>
```

A ref or an action can also be the second item that `useState`, `useReducer`,
`useActionState` or the deprecated `useFormState` from `react-dom` returns, such
as `setNode` in `const [node, setNode] = useState(null)`. The rule does not
count it. Such a function only queues an update. React throws an error of the
reducer or the action in the component that calls the hook, above the boundary
that this component renders.

The two single-use rules are also heuristics. They rely on a built-in mutant, as
does `conditional-fallback`. The change comes back when that mutant does not
run, for example because its mutator is off. `conditional-fallback` checks a
condition with a branch that the mutator would leave alone, such as `null`. The
test of the condition can be a name, a member or a call such as `isCompact()`,
possibly negated or with optional chaining. The rule leaves `&&` alone. Dropping
its right side leaves a boolean. Versions of react-error-boundary before 4.1
throw an error for it, and a class can read it in its own way, so the plugin
keeps the empty fallback. `single-use-fallback` looks for a function component
that the file declares at its top level with `function` or `const`, without a
return type or a wrapper such as `memo`. Its only result must be a JSX element,
not a fragment. In `recommended` it requires an element without props or
children, since a finer mutant can displace
[return-value](https://mootant.org/mutators/return-value) under the `solitary`
rule. Text counts as a child only in a built-in element, as in `<p>Oops</p>`,
where [jsx-element](https://mootant.org/mutators/jsx-element) removes it.

The mutator never removes a self-closing boundary, one with a `key` or one that
takes its children from a prop or a spread. A fragment would lose the prop or
the key, which could change when React resets state or trigger a warning about
list keys. These boundaries can still get an empty fallback. Custom boundaries
imported from another file are outside its scope.

The mutator leaves `fallback={null}` and quoted values such as `fallback="Oops"`
alone. For react-error-boundary it also leaves alone an empty fragment such as
`<></>` or `<>{null}</>`, which renders nothing. Versions of
react-error-boundary before 6.1.6 throw an error for `undefined`, and versions
before 4.1 also for `false` or `''`, so these values still get the change. The
plugin assumes version 4.0.12 or later. Earlier versions throw an error for
`null`, so there an empty fragment is not the same as `null`. A class can read
the prop in its own way. A default value replaces `undefined` but not `null`,
and `fallback ?? <Message />` replaces `null` but not `<></>`. So for a class,
`undefined` and `<></>` still get the change.

In `recommended`, Mootant's `solitary` rule skips the
[return-value](https://mootant.org/mutators/return-value) change that replaces
everything that `Dashboard` returns with `undefined`. The test of `Dashboard`
catches that mutant too. In `strict`, Mootant keeps it next to the two mutants
of the boundary.
