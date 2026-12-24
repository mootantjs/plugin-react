---
title: event-handler
description:
  Leaves out an event handler, callback prop or form action passed by name.
  Tests catch these mutants by interacting with the element and checking the
  callback or its result.
shortDescription: Leaves out an event handler, callback prop or form action.
example:
  before: '<button onClick={onClose}>'
  after: '<button onClick={undefined}>'
keywords:
  - mutation testing
  - react
  - event handlers
  - form actions
  - useActionState
  - javascript
  - typescript
---

This mutator leaves out an event handler, as if the code forgot to
[pass it to the element](https://react.dev/learn/responding-to-events#passing-event-handlers-as-props):
`<button onClick={onClose}>` becomes `<button onClick={undefined}>`. It also
leaves out callback props and form actions. A component gets an empty function:
`<Button onPress={onSelect} />` becomes `<Button onPress={() => {}} />`. Tests
catch these mutants when they use the element as a user does and check the
result, such as a click that closes a dialog.

## Changes

### Leave out an event handler or callback prop

The mutator replaces the expression inside the braces. A built-in element gets
`undefined`, or `void 0` if `undefined` may be shadowed. A component gets an
empty function.

| Code                                  | Mutant                          |
| ------------------------------------- | ------------------------------- |
| `<button onClick={onClose}>`          | `<button onClick={undefined}>`  |
| `<button onClick={props.onClose}>`    | `<button onClick={undefined}>`  |
| `<button onClick={this.handleClick}>` | `<button onClick={undefined}>`  |
| `<button onClick={store.reset}>`      | `<button onClick={undefined}>`  |
| `<button onClick={user?.logout}>`     | `<button onClick={undefined}>`  |
| `<button onClick={handlers['save']}>` | `<button onClick={undefined}>`  |
| `<Button onPress={onSelect} />`       | `<Button onPress={() => {}} />` |
| `<Field onChange={setName} />`        | `<Field onChange={() => {}} />` |

A component may rely on its callback. Without it, the code may not type-check,
or the component may crash or hide its button. Such a mutant would hide that no
test checks the callback. With an empty function, the component still works, so
the mutant survives until a test checks what the callback does.

If a callback must return a value, such as a promise, the empty function does
not [type-check](https://mootant.org/guide/configuration#typecheck). If such a
mutant survives the tests, `mootant run` with TypeScript 6 or earlier reports it
as `CompileError` and leaves it out of the score.

### Leave out `action` or `formAction`

A function passed to
[`action`](https://react.dev/reference/react-dom/components/form#handle-form-submission-with-an-action-prop)
handles form submission. A submit button can override it with `formAction`.
Removing the override can make the button run the form's action instead of its
own.

| Code                            | Mutant                            |
| ------------------------------- | --------------------------------- |
| `<form action={formAction}>`    | `<form action={''}>`              |
| `<button formAction={publish}>` | `<button formAction={undefined}>` |
| `<Form action={formAction} />`  | `<Form action={() => {}} />`      |

On a `<form>` element, the mutator writes an empty string. React then does not
call the function, and the browser submits the form to the current URL, as it
does with no action. Parentheses around the value stay, as in `action={('')}`.
The built-in [jsx-element](https://mootant.org/mutators/jsx-element) mutator
writes the same text, so Mootant usually lists the plugin's copy as a
`duplicate` in `list --skipped`. If the `local-handler` rule skips the plugin's
change, the list shows that rule instead, and the mutant of `jsx-element` stays.

A submit button gets `undefined`. Without `formAction`, the button runs the
form's action, while an empty `formAction` would skip that action too. A
component gets an empty function, as for its other callbacks.

These props also accept URLs, so the mutator only changes names from two kinds
of declarations:

- The second item in a declaration such as
  `let [state, formAction] = useActionState(save, null)`. The mutator recognizes
  [`useActionState`](https://react.dev/reference/react/useActionState#use-with-a-form)
  imported from `react` by name or alias, or as a member of a default or
  namespace import. It also recognizes global `useActionState` and
  `React.useActionState`.
- A function declared in the same file, including an arrow or function
  expression assigned directly to a `const` or `let`.

URLs, imported functions, props, members such as `props.action` and the results
of `useCallback` and `useReducer` get no mutants in `action` or `formAction`.
The mutator does not recognize the deprecated `useFormState` from `react-dom`,
so an action from `useFormState` gets no mutant either.

### Keep an empty change handler on a field

On an `input`, `textarea` or `select`, the mutator replaces `onChange` and
`onInput` with an empty function.

| Code                                      | Mutant                                      |
| ----------------------------------------- | ------------------------------------------- |
| `<input value={q} onChange={onType} />`   | `<input value={q} onChange={() => {}} />`   |
| `<textarea value={t} onInput={onType} />` | `<textarea value={t} onInput={() => {}} />` |

With `undefined`, React can
[warn about a missing handler](https://react.dev/reference/react-dom/components/input#my-text-input-doesnt-update-when-i-type-into-it).
A test that fails on console errors could then catch the mutant just by
rendering the field. The empty function avoids the warning. Type into the field
and check the edited value or the result of the edit.

Other handlers of a field, such as `onFocus`, still get `undefined`.

### Recognized handlers

The mutator recognizes event handlers on any JSX element by an attribute name
that starts with `on` followed by an uppercase letter, as in `onClick` or
`onSelect`. The value must be a name or a member, including computed members and
optional chains. Reports show the whole expression, including parentheses and
TypeScript wrappers, as in `props.onOpen!` → `undefined`.

The mutator leaves alone `null`, `undefined`, calls, conditional expressions and
logical expressions. For inline functions such as `onClick={() => onClose()}`,
Mootant's built-in mutators already change the function body.

## Kill a surviving mutant

Use the element as a user does, and check what its handler changes. Take this
component:

```tsx
export function Dialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Status"
    >
      <p>Saved</p>
      <button onClick={onClose}>Close</button>
    </div>
  )
}
```

A test that only finds the button does not catch `onClick={onClose}` →
`onClick={undefined}`: both versions show it. Click the button:

```tsx
it('calls onClose when the user clicks Close', () => {
  let onClose = vi.fn()
  render(<Dialog onClose={onClose} />)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalledOnce()
})
```

With the mutant, the click does nothing.

Other cases need these checks:

- `<Button onPress={onSelect} />` → `<Button onPress={() => {}} />`: press the
  button that the component shows, and check what `onSelect` does.
- `<form action={formAction}>` → `<form action={''}>`: submit the form, and wait
  for what the action does, such as a message that the post is saved.
- `<button formAction={publish}>` → `<button formAction={undefined}>`: click
  this button, and check that its own action ran, not the action of the form.
- `onChange={onType}` → `onChange={() => {}}` on a field with a `value`: type
  into the field, and check the edited value or the result of the edit.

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

The preset works under any namespace. To enable just this mutator from the
plugin, use its full id in
[`mutators`](https://mootant.org/guide/configuration#mutators):

```ts
export default defineConfig({
  mutators: {
    'react/event-handler': 'on',
  },
  plugins: { react },
})
```

Set it to `'off'` to disable it. This mutator has no options. To ignore one
change, put a comment just above the line with the handler expression. Between
JSX elements, write it in braces:

```tsx
<div>
  {/* mootant-ignore-next-line react/event-handler: covered elsewhere */}
  <button onClick={onClose}>Close</button>
</div>
```

Elsewhere, such as inside a tag or after `return (`, start it with `//`.

## Skipped changes

Mootant leaves out these changes. `npx mootant list src --skipped` shows them
with the category and the rule;
[Skipped changes](https://mootant.org/mutators#skipped-changes) explains the
categories.

| Reason                                                       | Example                                                             | Rule                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------- |
| A built-in mutator already removes work from the handler     | `onClick={save}` → `onClick={undefined}`                            | `react/local-handler`, subsumed   |
| The handler is an empty function, so it already does nothing | `onPress={noop}` → `onPress={() => {}}` for `const noop = () => {}` | `react/empty-handler`, equivalent |

The `local-handler` rule applies when the attribute is the only reference to a
function in the same file and a built-in mutator will remove work from it. For
event handlers this includes a function wrapped in `useCallback` imported from
`react`, as in `const save = useCallback(() => onSave(), [onSave])`. The rule
also applies to local functions passed to `action` and `formAction`. A JSX tag
counts as another use. If a file renders `<Handler />` and also passes
`onClick={Handler}`, the attribute keeps its mutant. An exported function keeps
the mutant too. Another module may call it, and the tests of that module can
catch the removal without using this element.

The built-in mutator depends on the function:

- For `function save() { onSave() }`, the rule points to
  [statement-removal](https://mootant.org/mutators/statement-removal) on
  `onSave()`. Among the statements directly in the function body, it looks for
  the first eligible call, including an optional call such as `onSave?.()`, or
  plain assignment. A call inside an `if`, a loop or a `try` does not count, and
  neither does a returned one. It skips log messages and calls to methods of the
  first parameter such as `event.preventDefault()`, also with `void` or `await`
  in front.
- For `const reset = () => onReset()`, the rule points to
  [return-value](https://mootant.org/mutators/return-value) on `onReset()`.
  Returning `undefined` skips the call. With a declared return type, as in
  `const reset = (): void => onReset()`, the attribute keeps its mutant.

This rule is a heuristic. Removing one statement can leave other work in the
handler. If the built-in mutator is off or all eligible changes are ignored, the
plugin still changes the attribute. It also keeps the change for literal returns
and handlers that only log a message.

In `recommended`, the `solitary` rule can drop a removal in favor of a finer
mutant. For example, a change to `1` in `onSave(1)` can displace the removal of
the call. The plugin therefore relies on direct or optional calls with simple
reads as arguments, such as `user?.name` or `value as Theme`. With
[method-call](https://mootant.org/mutators/method-call) active, it only counts
familiar action and listener methods such as `store.dispatch(action)` and
`props.onSave()`.

In `strict`, Mootant keeps a removal even with a finer mutant inside. There the
rule also counts calls with any arguments, `await`, `new`, `delete`, `void`
before a call, updates such as `count++` and compound assignments such as
`total += 1`. It leaves out a statement that only waits for a timer of
`node:timers/promises`, such as `await setTimeout(100)`, because Mootant does
not remove it.

The `empty-handler` rule applies to event handlers and callback props, on
built-in elements and on components. The mutant does nothing either. The
function must be declared in the same file, directly or inside `useCallback`
imported from `react`. It must have an empty body, take only plain parameters,
be neither `async` nor a generator, and never be reassigned. Other uses and
exports do not matter here. An imported `noop` keeps its mutant, because the
mutator does not look into other files. An empty function in `action` or
`formAction` keeps its mutant too: without `formAction`, a button runs the
form's action.

This rule is also a heuristic. On a component, the mutant passes a new function
on each render, so a component wrapped in `memo` renders again. A test that
counts renders can notice this.
