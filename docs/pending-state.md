---
title: pending-state
description:
  Keeps a JSX attribute in its idle state while a transition, an action or a
  form submission is pending. Tests catch these mutants by checking the
  interface in its pending state.
shortDescription: Replaces a pending flag in a JSX attribute with false.
example:
  before: '<Button disabled={isPending}>'
  after: '<Button disabled={false}>'
keywords:
  - mutation testing
  - react
  - pending state
  - useTransition
  - useActionState
  - useFormStatus
  - javascript
  - typescript
---

This mutator replaces a pending flag in a JSX attribute with `false`, as if no
action were running: `<Button disabled={isPending}>` becomes
`<Button disabled={false}>`. Tests catch these mutants when they check the page
in its pending state, such as a Save button that is disabled while it saves.

## Changes

Each JSX attribute that receives a pending flag gets a separate mutant. This
includes props of components such as a spinner.

| Code                                  | Mutant                       |
| ------------------------------------- | ---------------------------- |
| `<Button disabled={pending}>`         | `<Button disabled={false}>`  |
| `<form aria-busy={isPending}>`        | `<form aria-busy={false}>`   |
| `<Spinner active={status.pending} />` | `<Spinner active={false} />` |

On a built-in element, as in `<button disabled={isPending}>`, Mootant's own
[jsx-element](https://mootant.org/mutators/jsx-element) makes the change to
`disabled`, and reports name that mutator. [Skipped changes](#skipped-changes)
lists the other attributes.

Parentheses stay in place. For example, `disabled={(isPending)}` becomes
`disabled={(false)}`. TypeScript wrappers around the flag disappear with it, so
`disabled={isPending as boolean}` becomes `disabled={false}`.

### Recognized flags

The mutator follows the declaration of each flag.

| Hook                                                                       | Flag               | Example                                                             |
| -------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------- |
| [useTransition](https://react.dev/reference/react/useTransition)           | First item         | `const [isPending, startTransition] = useTransition()`              |
| [useActionState](https://react.dev/reference/react/useActionState)         | Third item         | `const [state, formAction, isPending] = useActionState(save, null)` |
| [useFormStatus](https://react.dev/reference/react-dom/hooks/useFormStatus) | `pending` property | `const { pending: submitting } = useFormStatus()`                   |

Both `const { pending } = useFormStatus()` and `const status = useFormStatus()`
followed by `status.pending` work. A `let` declaration works too if the code
never reassigns the variable.

The mutator recognizes `useTransition` and `useActionState` from `react` and
`useFormStatus` from `react-dom`. It accepts named imports, aliases and members
of a default or namespace import. It also recognizes the hooks as global names
and as members of the globals `React` and `ReactDOM`. It does not recognize the
deprecated `useFormState` from `react-dom`, so the pending flag of
`useFormState` gets no mutants.

A shadowing parameter, a copy such as `const busy = isPending`, a flag managed
by `useState` and other properties such as `status.data` get no mutants here.
The flag must be the whole attribute value. The built-in mutators cover
expressions such as `disabled={isPending || manual}`, `disabled={!isPending}`
and `{isPending && <p>Saving</p>}`.

## Kill a surviving mutant

Keep the action running, and check what the user can do in the meantime. Take
this component, whose `Button` renders a `<button>` with the same props:

```tsx
import { useTransition } from 'react'

import { Button } from './button'

export function SaveButton({ save }: { save: () => Promise<void> }) {
  let [isPending, startTransition] = useTransition()
  return (
    <Button
      disabled={isPending}
      onClick={() => startTransition(save)}
    >
      Save
    </Button>
  )
}
```

A test that clicks the button once does not catch `disabled={isPending}` →
`disabled={false}`: both versions save. Click it again while it saves:

```tsx
it('ignores clicks while it saves', async () => {
  let { promise, resolve } = Promise.withResolvers<void>()
  let save = vi.fn(() => promise)
  render(<SaveButton save={save} />)
  fireEvent.click(screen.getByRole('button'))
  fireEvent.click(screen.getByRole('button'))
  await act(async () => resolve())
  expect(save).toHaveBeenCalledOnce()
})
```

With the mutant, the second click saves again.

Resolve the promise before you count the calls. With `useActionState`, the
second save starts only when the first one ends, so an earlier check does not
catch the mutant. An action that never ends also keeps the actions of later
tests in the file pending: React
[batches ongoing actions together](https://react.dev/reference/react/useActionState#caveats).

Other cases need these checks:

- `aria-busy={isPending}` → `aria-busy={false}`: check the attribute while the
  action runs.
- `<Spinner active={isPending} />` → `<Spinner active={false} />`: check that
  the spinner appears while the action runs.
- A flag from `useFormStatus`: render the component inside a `<form>` with an
  `action` that keeps running, and submit it. The hook reads only the form
  around the component.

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
  mutators: { 'react/pending-state': 'on' },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options. To ignore one
flag, put a comment above the line with the attribute. Between JSX elements,
write it in braces:

```tsx
<form action={formAction}>
  {/* mootant-ignore-next-line react/pending-state: checked elsewhere */}
  <Button disabled={isPending}>Save</Button>
</form>
```

Elsewhere, such as inside a tag or after `return (`, start it with `//`. On a
built-in `<button>`, name `jsx-element` in the comment too, as in
`react/pending-state, jsx-element`.

## Skipped changes

Mootant leaves out this change. `npx mootant list src --skipped` shows it with
the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                          | Example                                                                                              | Rule                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------- |
| The flag must already be false at the attribute | `disabled={pending}` → `disabled={false}` in `pending ? <Spinner /> : <Button disabled={pending} />` | `react/known-false`, equivalent |

This change stays skipped.

The `known-false` rule skips the change in these places:

- The attribute is in the second branch of `pending ? … : …` or the first branch
  of `!pending ? … : …`.
- The attribute is in the `else` branch of `if (pending)` or the first branch of
  `if (!pending)`.
- The element is on the right of `!pending && …` or `pending || …`.
- An earlier `if (pending)` in the same function, in the block of the attribute
  or an enclosing one, has a single `return` or `throw` as its first branch, as
  in `if (pending) return <Spinner />`, with or without an `else` branch.

The guard and attribute must refer to the same flag. For `status.pending` both
must read `pending` on the same object.

In `recommended`, Mootant's `solitary` rule can also skip the surrounding
[return-value](https://mootant.org/mutators/return-value) mutant. The test above
also catches that mutant because it needs to find the button.

The built-in [jsx-element](https://mootant.org/mutators/jsx-element) mutator
already changes common boolean attributes of a built-in element, such as
`disabled`, `hidden` and `readOnly`, to `false`. There Mootant keeps the
built-in change and lists `react/pending-state` as a `duplicate` in
`list --skipped`. ARIA state attributes differ. The built-in mutator changes
`aria-busy={isPending}` to `aria-busy={undefined}`, which removes the attribute.
The plugin writes `aria-busy={false}`, which React renders as
`aria-busy="false"`, so Mootant keeps both. The same holds for `defaultChecked`,
which the built-in mutator also sets to `undefined`. Attributes that the
built-in mutator leaves alone get only the plugin change. Examples are `inert`,
`data-pending`, `aria-hidden` on `<svg>`, `<img>` or `<i>`, attributes inside
`<svg>`, and props of components, such as `<Spinner active={isPending} />`.

The `react/known-false` rule skips only the plugin change. The built-in change
at the same spot stays, because only the plugin recognizes the flag.
