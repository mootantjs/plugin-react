import type {
  MutatorContext,
  SyntaxHelpers,
  InferredType,
  Replacement,
  Mutator,
  Binding,
  AST,
} from 'mootant'

import { getPropertyName, isReactCall } from './shared/is-react-call'
import { isStableHookValue } from './shared/is-stable-hook-value'
import { getResults } from './shared/get-single-use-component'
import { getLocalFunction } from './shared/get-local-function'
import { rejectOptions } from './shared/reject-options'
import { getStatePair } from './shared/get-state-pair'
import { unwrapChain } from './shared/unwrap-chain'
import { walk } from './shared/walk'

/**
 * A call in an effect that updates state of the same component.
 */
interface StateUpdate {
  /**
   * Names of the current state, or null for other parts of its pattern.
   */
  state: (Binding | null)[]

  /**
   * Call of the setter.
   */
  call: AST.CallExpression

  /**
   * Call of useState.
   */
  hook: AST.CallExpression
}

/**
 * Names of the React hooks whose second argument is a list of dependencies that
 * decides when the effect runs again.
 */
const EFFECT_HOOKS = { names: ['useLayoutEffect', 'useEffect'] }

/**
 * Array methods that return an item of the array instead of a new object.
 */
const ITEM_FUNCTIONS = new Set<undefined | string>(['findLast', 'find', 'at'])

/**
 * Browser functions that describe an element with a new object on each call.
 */
const MEASURING_FUNCTIONS = new Set<undefined | string>([
  'getBoundingClientRect',
  'getComputedStyle',
])

/**
 * Empties the dependency list of an effect or leaves it out. Removing single
 * dependencies is left to the built-in array-element mutator, and so is
 * emptying a longer list while one of its removals will run.
 */
export let effectDependencies: Mutator = {
  create(context) {
    let { syntax } = context
    return {
      CallExpression(node) {
        let [effect, argument] = node.arguments
        if (
          node.arguments.length !== 2 ||
          effect!.type === 'SpreadElement' ||
          !isReactCall(node.callee, EFFECT_HOOKS, context)
        ) {
          return []
        }
        let dependencies = syntax.unwrapExpression(argument!)
        if (
          dependencies.type !== 'ArrayExpression' ||
          dependencies.elements.includes(null)
        ) {
          return []
        }
        let replacements: Replacement[] = []
        let { elements } = dependencies
        if (elements.length > 0) {
          let empty: Replacement = { node: dependencies, text: '[]' }
          let owner = syntax.getEnclosingFunction(node)
          /**
           * For a list of one, the removal by array-element writes the same
           * file, and Mootant reports `[]` as its duplicate.
           */
          let removed =
            elements.length > 1 ?
              elements.find(element =>
                isRemovedByArrayElement(element!, owner, context),
              )
            : undefined
          if (removed) {
            empty.skip = {
              reason: `array-element removes ${writePath(removed, context)}, and a test that notices the missing dependency also fails when the list is empty`,
              by: { mutator: 'array-element', node: removed },
              rule: 'dependency-removals',
            }
          } else if (
            elements.every(element =>
              isStableDependency(element!, owner, context),
            )
          ) {
            empty.skip = {
              reason:
                'all dependencies have stable identities, so clearing the list cannot change when the effect runs',
              rule: 'stable-dependencies',
            }
          }
          replacements.push(empty)
        }
        let removal: Replacement = { node: argument!, text: '' }
        if (storesSameValues(node, dependencies, context)) {
          removal.skip = {
            reason:
              'the effect only stores dependencies or constants in refs or state that nothing else changes, so running it after every render stores the same values',
            rule: 'idempotent-effect',
          }
        } else if (
          !context.settings.timeouts &&
          mayRenderForever(node, context)
        ) {
          removal.skip = {
            reason:
              'the effect stores a new value in the state of its component on each run, so without the list the component may render forever',
            rule: 'endless-render',
          }
        }
        replacements.push(removal)
        return replacements
      },
    }
  },
  meta: {
    description:
      'Empties or removes the dependency array of useEffect and useLayoutEffect.',
    url: 'https://react.mootant.org/mutators/effect-dependencies',
    validateOptions: rejectOptions,
    /**
     * Neither mutant counts for the solitary rule, since a test that kills one
     * may also pass without the whole effect: a test that checks that a
     * rerender does not repeat the effect kills the removed argument, and one
     * that checks that a value the effect wrote is back to its first value
     * after a change kills the emptied list, such as `[a, b]` → `[]` with
     * array-element off. Counted, they would drop the removal of the whole
     * call, which such tests miss.
     */
    countsForSolitary: false,
  },
}

/**
 * Checks that an update can store another value than the run before: a new
 * object or array, or a result calculated from the state itself. One of several
 * possible values is enough, but an update that can also keep the state as it
 * is may stop by itself. An unknown function mostly returns a new object when
 * the state holds only objects.
 *
 * @param update - State update in the effect.
 * @param effect - Function passed to the effect hook.
 * @param context - Mutator context of the file.
 * @returns Whether each run of the effect can make React render again.
 */
function storesNewValue(
  { state, call, hook }: StateUpdate,
  effect: AST.Node,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax, hints } = context
  let type = hook.typeArguments?.params[0]
  let [first] = hook.arguments
  let holdsObjects = isObject(
    type ? hints.getAnnotationType(type) : first && hints.getType(first),
  )
  let previous = [...state]
  let values: AST.Node[] = call.arguments.slice(0, 1)
  let found = false
  while (values.length > 0) {
    let value = unwrapChain(values.pop()!, context)
    switch (value.type) {
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        previous.push(...value.params.map(name => sourceCode.getBinding(name)))
        values.push(...getResults(value).filter(result => result !== null))
        break
      case 'ConditionalExpression':
        values.push(value.consequent, value.alternate)
        break
      case 'LogicalExpression':
        values.push(value.left, value.right)
        break
      case 'BinaryExpression':
      case 'UnaryExpression':
        found ||= mentions(value, previous)
        break
      case 'CallExpression': {
        let name = syntax.getMemberPath(value.callee)?.at(-1)
        found ||=
          isObject(hints.getType(value)) ||
          (holdsObjects ?
            !ITEM_FUNCTIONS.has(name)
          : MEASURING_FUNCTIONS.has(name))
        break
      }
      case 'Identifier': {
        if (mentions(value, previous)) {
          return false
        }
        /**
         * Only the names of the effect get a new value on each run. Each step
         * goes back in the code, so the search ends.
         */
        let declaration = sourceCode.getBinding(value)?.declaration
        if (
          declaration?.type === 'VariableDeclarator' &&
          declaration.id.type === 'Identifier' &&
          declaration.init &&
          declaration.start >= effect.start &&
          declaration.end <= value.start
        ) {
          values.push(declaration.init)
        }
        break
      }
      default:
        found ||= isObject(hints.getType(value))
    }
  }
  return found
}

/**
 * Recognizes an effect that gives its component new state on each run, such as
 * `useEffect(() => { setOpen([...rows]) }, [rows])`. Without the list, each new
 * value causes a render, and each render runs the effect again. React ends such
 * a loop with an error for a layout effect. It also does so for an async
 * effect, since it calls the promise as a cleanup function. Nested functions
 * run later, if at all, so they do not count, but a function that the effect
 * calls by name does, such as one that measures now and on each resize. An
 * async one lets the test go on, so it does not count either.
 *
 * An effect that reads what it writes, in state or in a ref, may stop by
 * itself. It can read a name calculated from that value too. The list also
 * counts: with the state in it, even the original runs again after each
 * update.
 *
 * @param call - Call of the effect hook.
 * @param context - Mutator context of the file.
 * @returns Whether the effect stores a new value and nothing shows that it
 *   stops.
 */
function mayRenderForever(
  call: AST.CallExpression,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let effect = syntax.unwrapExpression(call.arguments[0]!)
  if (
    (effect.type !== 'ArrowFunctionExpression' &&
      effect.type !== 'FunctionExpression') ||
    effect.async ||
    !isReactCall(call.callee, { names: ['useEffect'] }, context)
  ) {
    return false
  }
  let owner = syntax.getEnclosingFunction(call)
  let updates: StateUpdate[] = []
  let written: (Binding | null)[] = []
  let reads: AST.Node[] = [call.arguments[1]!]
  let followed = new Set<AST.Node>([effect])
  walk(effect.body!, function visit(node) {
    switch (node.type) {
      case 'ArrowFunctionExpression':
      case 'FunctionDeclaration':
      case 'FunctionExpression':
        return false
      case 'AssignmentExpression': {
        let holder = getCurrentObject(node.left)
        written.push(holder && sourceCode.getBinding(holder))
        walk(node.right, visit)
        return false
      }
      case 'CallExpression': {
        let update = getStateUpdate(node, owner, context)
        if (update) {
          written.push(...update.state)
          updates.push(update)
        }
        let binding = sourceCode.getBinding(node.callee)
        let called = binding && getLocalFunction(binding, context)
        if (called && !called.async && !followed.has(called)) {
          followed.add(called)
          walk(called.body!, visit)
        }
        return !update
      }
      case 'Identifier':
        reads.push(node, sourceCode.getBinding(node)?.declaration ?? node)
        return false
      default:
        return true
    }
  })
  return (
    updates.some(update => storesNewValue(update, effect, context)) &&
    reads.every(read => !mentions(read, written))
  )
}

/**
 * Recognizes an effect such as `useEffect(() => { ref.current = value },
 * [value])` or `useEffect(() => { setMounted(true) }, [])`. When the
 * dependencies stay the same, each ref and state already holds the value the
 * effect would store, so running it again changes nothing.
 *
 * @param call - Call of the effect hook.
 * @param dependencies - Unwrapped list of dependencies.
 * @param context - Mutator context of the file.
 * @returns Whether the effect only stores dependencies or constants in local
 *   refs and state that nothing else changes.
 */
function storesSameValues(
  call: AST.CallExpression,
  dependencies: AST.ArrayExpression,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let effect = syntax.unwrapExpression(call.arguments[0]!)
  if (
    effect.type !== 'ArrowFunctionExpression' ||
    effect.async ||
    effect.params.length > 0
  ) {
    return false
  }
  if (effect.body.type !== 'BlockStatement') {
    return setsConstant(syntax.unwrapExpression(effect.body), call, context)
  }
  let paths = new Set(
    dependencies.elements.map(element => getPath(element!, syntax)),
  )
  let owner = syntax.getEnclosingFunction(call)
  let targets = new Set<AST.Node>()
  let holders = new Set<Binding>()
  for (let statement of effect.body.body) {
    let expression =
      statement.type === 'ExpressionStatement' ?
        syntax.unwrapExpression(statement.expression)
      : statement
    if (setsConstant(expression, call, context)) {
      continue
    }
    if (
      expression.type !== 'AssignmentExpression' ||
      expression.operator !== '='
    ) {
      return false
    }
    let path = getPath(expression.right, syntax)
    let holder = getCurrentObject(expression.left)
    let binding = holder && sourceCode.getBinding(holder)
    if (
      path === null ||
      !holder ||
      !binding ||
      !paths.has(path) ||
      !keepsRenderValue(expression.right, context) ||
      !isStableDependency(holder, owner, context)
    ) {
      return false
    }
    targets.add(holder)
    holders.add(binding)
  }
  return [...holders].every(binding =>
    binding.references.every(
      reference => targets.has(reference) || readsCurrent(reference, context),
    ),
  )
}

/**
 * Matches a call of a setter of the same component. A dispatch function does
 * not count, since a reducer can return the state it got or its first state.
 *
 * @param call - Call in the effect.
 * @param owner - Function that calls the effect hook.
 * @param context - Mutator context of the file.
 * @returns The call with its hook, or null for any other call.
 */
function getStateUpdate(
  call: AST.CallExpression,
  owner: AST.Node | null,
  context: MutatorContext,
): StateUpdate | null {
  let { sourceCode, syntax } = context
  let setter = sourceCode.getBinding(syntax.unwrapExpression(call.callee))
  if (
    setter?.declaration.type !== 'VariableDeclarator' ||
    !isStableDependency(call.callee, owner, context)
  ) {
    return null
  }
  let hook = syntax.unwrapExpression(setter.declaration.init!)
  if (
    hook.type !== 'CallExpression' ||
    !isReactCall(hook.callee, { names: ['useState'] }, context)
  ) {
    return null
  }
  let names: (Binding | null)[] = []
  walk(setter.declaration.id, node => {
    names.push(sourceCode.getBinding(node))
  })
  return { state: names.filter(name => name !== setter), hook, call }
}

/**
 * Matches a call such as `setMounted(true)` that alone changes its state. A
 * second call, or a use of the setter as a value, can store something else.
 *
 * @param node - Statement of the effect or its unwrapped expression.
 * @param call - Call of the effect hook.
 * @param context - Mutator context of the file.
 * @returns Whether the state keeps the constant after the first run.
 */
function setsConstant(
  node: AST.Node,
  call: AST.CallExpression,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  if (
    node.type !== 'CallExpression' ||
    node.arguments.length !== 1 ||
    !isStableDependency(node.callee, syntax.getEnclosingFunction(call), context)
  ) {
    return false
  }
  let setter = getStatePair(node.callee, context)?.setter
  let value = syntax.unwrapExpression(node.arguments[0]!)
  return (
    setter !== undefined &&
    value.type === 'Literal' &&
    !('regex' in value) &&
    setter.references.every(
      reference =>
        isWithin(reference, node.callee) ||
        isWithin(reference, call.arguments[1]!),
    )
  )
}

/**
 * Checks that a stored value stays as the render read it. A reassigned or
 * global name, `this` and the current value of a ref can change after the
 * render without a new one, and then the dependencies miss the change.
 *
 * @param node - Right side of an assignment, with a property path.
 * @param context - Mutator context of the file.
 * @returns Whether the path starts at a name of the file that is never
 *   reassigned and reads no `current` property.
 */
function keepsRenderValue(node: AST.Node, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let root = syntax.unwrapExpression(node)
  while (root.type === 'ChainExpression' || root.type === 'MemberExpression') {
    if (
      root.type === 'MemberExpression' &&
      getPropertyName(root) === 'current'
    ) {
      return false
    }
    root = syntax.unwrapExpression(
      root.type === 'ChainExpression' ? root.expression : root.object,
    )
  }
  let binding = root.type === 'Identifier' ? sourceCode.getBinding(root) : null
  return binding?.writes.length === 0
}

/**
 * Writes a name or a path of names on one line, without wrappers, spaces or
 * comments, such as `room?.id` or `rooms[index]`.
 *
 * @param node - Name or path of names.
 * @param context - Mutator context of the file.
 * @returns Text of the path.
 */
function writePath(node: AST.Node, context: MutatorContext): string {
  let { sourceCode, syntax } = context
  let value = syntax.unwrapExpression(node)
  if (value.type === 'ChainExpression') {
    value = syntax.unwrapExpression(value.expression)
  }
  if (value.type !== 'MemberExpression') {
    return sourceCode.getText(value)
  }
  let object = writePath(value.object, context)
  let link = value.optional ? '?.' : ''
  if (value.computed) {
    return `${object}${link}[${writePath(value.property, context)}]`
  }
  return `${object}${link || '.'}${sourceCode.getText(value.property)}`
}

/**
 * Accepts a name or a path of names, such as `roomId`, `room?.id` or
 * `rooms[index]`. Of the built-in mutators, only optional-chaining changes
 * something inside it, and its mutants do not count for the solitary rule.
 *
 * @param node - Element of the dependency list or a computed key in it.
 * @param syntax - Syntax helpers of the file.
 * @returns Whether the node reads a name, its properties or optional links.
 */
function isNameOrPath(node: AST.Node, syntax: SyntaxHelpers): boolean {
  let value = syntax.unwrapExpression(node)
  while (
    value.type === 'ChainExpression' ||
    value.type === 'MemberExpression'
  ) {
    if (value.type === 'ChainExpression') {
      value = syntax.unwrapExpression(value.expression)
    } else if (value.computed && !isNameOrPath(value.property, syntax)) {
      return false
    } else {
      value = syntax.unwrapExpression(value.object)
    }
  }
  return value.type === 'Identifier'
}

/**
 * Accepts a use of the ref that only reads its current value. Passing the ref
 * itself, as in `ref={ref}`, lets other code write to it. Mootant leaves some
 * uses out of its runtime tree, such as `export { ref }`, a decorator, an enum
 * member and the argument of `import()`. The tree cannot show what they do with
 * the ref, so they do not count as reads.
 *
 * @param reference - Reference to the ref outside the effect.
 * @param context - Mutator context of the file.
 * @returns Whether the use cannot change the current value.
 */
function readsCurrent(reference: AST.Node, context: MutatorContext): boolean {
  let { syntax } = context
  if (!syntax.isRuntimeNode(reference)) {
    return false
  }
  let { parent, key } = syntax.getContextSlot(reference)
  let member = key === 'object' ? parent : null
  if (!member || getCurrentObject(member) === null) {
    return false
  }
  return (
    syntax.isValuePosition(member) ||
    syntax.getContextSlot(member).key === 'callee'
  )
}

/**
 * Matches a dependency that stays the same object across renders: a ref, or a
 * setter, dispatch or start function that a hook of the same component returns.
 * An ambient declaration does not call the hook at run time.
 *
 * @param element - Element of the dependency list or a function that the effect
 *   calls.
 * @param owner - Function that calls the effect hook, or null at the top level.
 * @param context - Mutator context of the file.
 * @returns Whether the dependency never changes.
 */
function isStableDependency(
  element: AST.Node,
  owner: AST.Node | null,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let binding = sourceCode.getBinding(syntax.unwrapExpression(element))
  return (
    owner !== null &&
    binding !== null &&
    isStableHookValue(binding, context) &&
    syntax.isRuntimeNode(binding.declaration) &&
    syntax.getEnclosingFunction(binding.declaration) === owner
  )
}

/**
 * Tells whether array-element will run the removal of a dependency. The
 * built-in mutator may skip a dependency that stays the same across renders,
 * and the solitary rule drops the removal of an element with a finer mutant
 * inside, such as `count > 0`. A name or a path of names holds none.
 *
 * @param element - Element of the dependency list, as the list holds it.
 * @param owner - Function that calls the effect hook, or null at the top level.
 * @param context - Mutator context of the file.
 * @returns Whether the removal of the element is a mutant of the run.
 */
function isRemovedByArrayElement(
  element: AST.Node,
  owner: AST.Node | null,
  context: MutatorContext,
): boolean {
  return (
    context.isActive('array-element', element) &&
    isNameOrPath(element, context.syntax) &&
    !isStableDependency(element, owner, context)
  )
}

/**
 * Finds the ref in an expression such as `ref.current`.
 *
 * @param node - Assignment target or member expression.
 * @returns The name before `.current`, or null for any other expression.
 */
function getCurrentObject(node: AST.Node): AST.Node | null {
  if (
    node.type !== 'MemberExpression' ||
    getPropertyName(node) !== 'current' ||
    node.object.type !== 'Identifier'
  ) {
    return null
  }
  return node.object
}

/**
 * Checks that code reads one of the names.
 *
 * @param node - Name, expression or declaration to search.
 * @param names - Bindings to look for, or null for unknown ones.
 * @returns Whether the node holds a reference to one of them.
 */
function mentions(node: AST.Node, names: (Binding | null)[]): boolean {
  return names.some(name =>
    name?.references.some(reference => isWithin(reference, node)),
  )
}

/**
 * Checks for a type whose values React compares by identity, so that a new one
 * never equals the one before.
 *
 * @param type - Type of a value or a state, if any.
 * @returns Whether the type is known to allow only objects and arrays.
 */
function isObject(type: InferredType | undefined): boolean {
  return (
    type?.kinds?.every(kind => kind === 'object' || kind === 'array') ?? false
  )
}

/**
 * Names a dependency or a stored value by its path, such as `props.value`.
 * Calls, literals and spreads have none: a call or an object literal can make a
 * new value on each run.
 *
 * @param node - Element of the list or the right side of an assignment.
 * @param syntax - Syntax helpers of the file.
 * @returns A key of the path, or null for any other value.
 */
function getPath(node: AST.Node, syntax: SyntaxHelpers): string | null {
  let path = syntax.getMemberPath(node)
  return path && JSON.stringify(path)
}

/**
 * Compares positions, so it also accepts nodes outside the runtime tree.
 *
 * @param node - Node to look for.
 * @param container - Node that may hold it.
 * @returns Whether the first node is the second one or a part of it.
 */
function isWithin(node: AST.Node, container: AST.Node): boolean {
  return node.start >= container.start && node.end <= container.end
}
