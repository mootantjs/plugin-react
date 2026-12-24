import type { MutatorContext, Mutator, Binding, AST } from 'mootant'

import type { StatePair } from './shared/get-state-pair'

import { replaceExpression } from './shared/replace-expression'
import { rejectOptions } from './shared/reject-options'
import { getStatePair } from './shared/get-state-pair'
import { isReactCall } from './shared/is-react-call'
import { isShadowed } from './shared/is-shadowed'
import { walk } from './shared/walk'

/**
 * Way from the setter call to a place that runs or passes on a function around
 * it.
 */
interface Route {
  /**
   * State variable and its updates.
   */
  updates: StateUpdates

  /**
   * Functions on the way and the uses of their names, from the setter call
   * outward.
   */
  steps: AST.Node[]

  /**
   * Places checked before, so that each one counts once.
   */
  seen: Set<string>

  /**
   * Whether an effect event on the way reads the latest state when it runs. No
   * other place in an effect updates the state, so no update waits in the
   * queue.
   */
  latest: boolean

  /**
   * Whether the place only creates or passes on a function that updates the
   * state, as in `onClick={add}`. Something else calls it later, so loops and
   * earlier updates around the place do not count.
   */
  nested: boolean

  /**
   * Whether other code receives such a function, as in `upload(file, add)`. It
   * may call the function after a render.
   */
  handed: boolean
}

/**
 * One-shot timer that an effect starts and its cleanup should cancel.
 */
interface RenewedTimer {
  /**
   * Declaration of the timer id.
   */
  declarator: AST.VariableDeclarator

  /**
   * Effect callback that starts the timer.
   */
  effect: Callback

  /**
   * Name of the function that cancels the timer.
   */
  cancel: string

  /**
   * Binding of the timer id.
   */
  id: Binding
}

/**
 * State variable with what is found once for all its updates.
 */
interface StateUpdates extends StatePair {
  /**
   * Timings of the functions that call the setter.
   */
  timings: Map<AST.Node, Timing>

  /**
   * For each block, the end of the call in its first statement that updates the
   * state.
   */
  first: Map<AST.Node, number>
}

/**
 * How a function around the setter call runs, by the call that has it as its
 * callee or argument: right there, inside startTransition, as a Promise
 * executor or an updater of another state, once per array element, once but
 * later, later and many times or as an effect. A hook that keeps the function
 * when the state changes also counts as 'deferred', and any other place gives
 * null.
 */
type CallbackKind =
  | 'transition'
  | 'executor'
  | 'deferred'
  | 'repeated'
  | 'effect'
  | 'call'
  | 'loop'
  | null

/**
 * Function that holds the setter call or the code around it.
 */
type Callback = AST.ArrowFunctionExpression | AST.Function

/**
 * What state an updater sees where it runs: 'later' when the state may be stale
 * or another update may be queued, 'renewed' in a timer that its effect starts
 * again on every change of the state, 'fresh' otherwise.
 */
type Timing = 'renewed' | 'fresh' | 'later'

/**
 * Calls that run a callback once before they return.
 */
const IMMEDIATE_CALLS = new Set(['unstable_batchedUpdates', 'flushSync'])

/**
 * Calls that run a callback once, after the code that passes it.
 */
const DEFERRED_CALLS = new Set([
  'requestAnimationFrame',
  'queueMicrotask',
  'setTimeout',
  'finally',
  'catch',
  'then',
])

/**
 * Calls that keep a callback and can run it many times.
 */
const REPEATING_CALLS = new Set([
  'addEventListener',
  'setInterval',
  'useInterval',
  'subscribe',
  'observe',
  'on',
])

/**
 * Array methods that call a callback for each element before they return.
 */
const ITERATION_METHODS = new Set([
  'findLastIndex',
  'reduceRight',
  'findIndex',
  'findLast',
  'flatMap',
  'forEach',
  'filter',
  'reduce',
  'every',
  'find',
  'some',
  'map',
])

/**
 * Timers that call their callback once, with the call that cancels each.
 */
const TIMER_CANCELS = new Map([
  ['requestAnimationFrame', 'cancelAnimationFrame'],
  ['setTimeout', 'clearTimeout'],
])

/**
 * Calls that can schedule a callback again from inside a timer callback.
 */
const TIMER_CALLS = new Set<string | null>([
  'requestAnimationFrame',
  'setInterval',
  'setTimeout',
])

/**
 * Functions that run while the call that has them as its callee or argument
 * runs.
 */
const IN_PLACE = new Set<CallbackKind>([
  'transition',
  'executor',
  'call',
  'loop',
])

/**
 * Effects may install a callback once and keep it across renders.
 */
const EFFECT_HOOKS = {
  names: ['useInsertionEffect', 'useLayoutEffect', 'useEffect'],
}

/**
 * Hooks that keep a value until an item of the dependency list after their
 * callback changes.
 */
const MEMO_HOOKS = { names: ['useCallback', 'useMemo'] }

/**
 * Runs its second argument like an effect and gives the result to the parent.
 */
const HANDLE_HOOK = { names: ['useImperativeHandle'] }

/**
 * Hooks that keep the value they get on the first render.
 */
const INITIAL_HOOKS = { names: ['useReducer', 'useState', 'useRef'] }

/**
 * Calls that create an element, as JSX does.
 */
const ELEMENT_CALLS = { names: ['createElement', 'cloneElement'] }

/**
 * Runs its callback right away and marks the updates inside as a transition.
 */
const TRANSITION = { names: ['startTransition'] }

/**
 * Returns a function that starts a transition as the second element of its
 * result.
 */
const TRANSITION_HOOK = { names: ['useTransition'] }

/**
 * Returns a function that reads the latest state whenever it is called.
 */
const EVENT_HOOK = { names: ['useEffectEvent'] }

/**
 * Hooks that return the function they receive.
 */
const FUNCTION_HOOKS = { names: ['useEffectEvent', 'useCallback'] }

/**
 * Hooks that return the function they receive, or a value made by it.
 */
const HOLDER_HOOKS = { names: ['useEffectEvent', 'useCallback', 'useMemo'] }

/**
 * Name of a custom hook.
 */
const HOOK_NAME = /^use[0-9A-Z]/u

/**
 * Matches the value of a ref or a part of it, as in `saved.current = add`.
 */
const REF_VALUE = /\.current\b/u

/**
 * Ends of the first waits of functions, found once for all updates in each.
 */
let firstWaits = new WeakMap<AST.Node, number>()

/**
 * Computes the next value from the state captured by the render, so updates
 * that React has queued since that render can be lost.
 */
export let stateUpdater: Mutator = {
  create(context) {
    let { syntax } = context
    let states = new Map<Binding, StateUpdates>()
    return {
      CallExpression(node) {
        if (node.arguments.length !== 1) {
          return []
        }
        let updater = syntax.unwrapExpression(node.arguments[0]!)
        if (
          (updater.type !== 'ArrowFunctionExpression' &&
            updater.type !== 'FunctionExpression') ||
          updater.params.length !== 1 ||
          isThisParameter(updater.params[0]!) ||
          updater.async ||
          updater.generator
        ) {
          return []
        }
        let pair = getStatePair(node.callee, context)
        if (!pair || isShadowed(pair.state, node, context)) {
          return []
        }
        let { setter, state } = pair
        let text = getUpdateText(updater, state, context)
        let replacement = replaceExpression(node.arguments[0]!, text, context)
        if (mayReturnFunction(updater, context)) {
          return [replacement]
        }
        if (ignoresState(updater, context)) {
          replacement.skip = {
            reason:
              'the updater returns the same value whatever state it receives',
            rule: 'ignored-previous',
          }
          return [replacement]
        }
        let updates = states.get(setter)
        if (!updates) {
          let first = indexUpdates(setter, context)
          updates = { ...pair, timings: new Map(), first }
          states.set(setter, updates)
        }
        let timing = getTiming(
          node,
          {
            seen: new Set(),
            handed: false,
            latest: false,
            nested: false,
            steps: [],
            updates,
          },
          context,
        )
        if (timing !== 'later') {
          replacement.skip = {
            reason:
              timing === 'renewed' ?
                `the effect starts the timer again whenever ${state.name} changes and its cleanup cancels the old one, so ${state.name} holds the latest state when it fires`
              : `the updater runs before the next render, while ${state.name} still holds the latest state`,
            rule: 'fresh-state',
          }
        }
        return [replacement]
      },
    }
  },
  meta: {
    description:
      'Applies a state updater to the state of the render that created it instead of the pending state.',
    url: 'https://react.mootant.org/mutators/state-updater',
    validateOptions: rejectOptions,
  },
}

/**
 * Finds when a function that updates the state runs, by the place where the
 * function or its name stands. A function that is called there, a Promise
 * executor and the callback of startTransition or flushSync run their code in
 * that place, so a loop around the call still repeats the update. A function
 * that an effect or an executor only creates may run after the state has
 * changed, and so may one that an event handler hands to other code. When the
 * function has a name, the uses of the name count and the place of the function
 * itself does not.
 *
 * @param callback - Function around the update, or a use of its name.
 * @param route - Way from the setter call to the callback.
 * @param context - Mutator context of the file.
 * @returns 'later' when the updater can run with stale or queued state,
 *   'renewed' for a timer that its effect renews, 'fresh' otherwise.
 */
function getCallbackTiming(
  callback: AST.Node,
  route: Route,
  context: MutatorContext,
): Timing {
  let { updates, handed, latest, nested, steps, seen } = route
  let place = `${callback.start} ${handed} ${latest} ${nested}`
  if (seen.has(place)) {
    /**
     * A function that calls itself repeats the update like a loop.
     */
    return !nested && steps.includes(callback) ? 'later' : 'fresh'
  }
  seen.add(place)
  let next = { ...route, steps: [...steps, callback] }
  let kind = getCallbackKind(callback, context, [updates.state, ...next.steps])
  if (kind === 'deferred') {
    if (latest) {
      return getTiming(callback, next, context)
    }
    return !nested && isRenewedTimer(callback, next, context) ?
        'renewed'
      : 'later'
  }
  if (
    kind === 'repeated' ||
    (nested ?
      kind === 'effect' || kind === 'executor'
    : kind === 'loop' || (kind === 'transition' && isAsyncAction(next.steps)))
  ) {
    return 'later'
  }
  if (IN_PLACE.has(kind)) {
    let { parent: call } = context.syntax.getContextSlot(callback)
    return getTiming(call!, next, context)
  }
  let uses = getHolder(callback, FUNCTION_HOOKS, context)?.references.filter(
    use => context.syntax.isRuntimeNode(use),
  )
  if (!uses?.length) {
    if (handed) {
      return 'later'
    }
    next.nested = true
    return getTiming(callback, next, context)
  }
  let event = getHookCall(callback, EVENT_HOOK, context) !== null
  let timing: Timing = 'fresh'
  for (let use of uses) {
    next.latest =
      latest ||
      (event &&
        !updatesElsewhere({ ...next, steps: [...next.steps, use] }, context))
    let found = getCallbackTiming(use, next, context)
    if (found === 'later') {
      return found
    }
    if (found === 'renewed') {
      timing = found
    }
  }
  return timing
}

/**
 * Replaces reads of an arrow parameter by the state name. Calling the updater
 * immediately keeps a block, pattern, assignment or nested binding intact. It
 * also keeps a component like <Prev /> from becoming an intrinsic tag when the
 * state variable starts with a lowercase letter.
 *
 * @param updater - Function passed to the setter.
 * @param state - Name of the state variable.
 * @param context - Mutator context of the file.
 * @returns Expression that computes the next value in this render.
 */
function getUpdateText(
  updater: AST.ArrowFunctionExpression | AST.Function,
  state: AST.BindingIdentifier,
  context: MutatorContext,
): string {
  let { sourceCode, syntax } = context
  let [parameter] = updater.params
  if (
    updater.type === 'ArrowFunctionExpression' &&
    updater.body.type !== 'BlockStatement' &&
    parameter?.type === 'Identifier'
  ) {
    let binding = sourceCode.getBinding(parameter)!
    let body = syntax.unwrapParentheses(updater.body)
    let bodyText = sourceCode.getText(body)
    let reads = binding.references.filter(
      read => read.start >= body.start && read.end <= body.end,
    )
    if (
      binding.writes.length === 0 &&
      (!bodyText.includes('typeof') ||
        !hasTypeQuery(body, parameter, context)) &&
      reads.every(
        read =>
          read.type !== 'JSXIdentifier' &&
          syntax.isRuntimeNode(read) &&
          (parameter.name === state.name || !isShadowed(state, read, context)),
      )
    ) {
      let edits = reads.map(read => {
        let parent = sourceCode.getParent(read)
        let text =
          parent?.type === 'Property' && parent.shorthand ?
            `${parameter.name}: ${state.name}`
          : state.name
        return { start: read.start, end: read.end, text }
      })
      /**
       * A sequence must stay one setter argument even when the replacement is
       * hosted by the surrounding call.
       */
      let target = body.type === 'SequenceExpression' ? updater.body : body
      return sourceCode.editText(target, edits)
    }
  }
  return `(${sourceCode.getText(updater)})(${state.name})`
}

/**
 * Identifies functions that are called where they stand or passed directly to
 * schedulers and React hooks. An effect callback is current when it starts, but
 * a function it creates may outlive the render. A Promise executor runs while
 * the promise is created. An updater of another state sees the state of the
 * same render, but a function it creates may stay in that state.
 *
 * @param callback - Function around the setter call, or a use of its name.
 * @param context - Mutator context of the file.
 * @param sources - State variable and the functions and names that change with
 *   it. They matter only to a hook with a dependency list.
 * @returns How the callback can run, or null when its place does not tell.
 */
function getCallbackKind(
  callback: AST.Node,
  context: MutatorContext,
  sources: AST.Node[] = [],
): CallbackKind {
  let { syntax } = context
  let { parent, index, key } = syntax.getContextSlot(callback)
  if (key === 'callee') {
    return 'call'
  }
  if (parent?.type !== 'CallExpression' && parent?.type !== 'NewExpression') {
    return null
  }
  let callee = syntax.unwrapExpression(parent.callee)
  if (parent.type === 'NewExpression') {
    return (
        index === 0 && callee.type === 'Identifier' && callee.name === 'Promise'
      ) ?
        'executor'
      : null
  }
  if (
    (index === 0 && isReactCall(callee, EFFECT_HOOKS, context)) ||
    (index === 1 && isReactCall(callee, HANDLE_HOOK, context))
  ) {
    return 'effect'
  }
  if (getStatePair(callee, context)) {
    return 'executor'
  }
  if (isReactCall(callee, MEMO_HOOKS, context)) {
    if (!hasStateDependency(parent.arguments[index! + 1], sources, context)) {
      return 'deferred'
    }
    return isReactCall(callee, FUNCTION_HOOKS, context) ? null : 'call'
  }
  if (
    index === 0 &&
    (isReactCall(callee, TRANSITION, context) ||
      isTransitionStart(callee, context))
  ) {
    return 'transition'
  }
  let name = getCalleeName(parent, context)
  if (name !== null && IMMEDIATE_CALLS.has(name)) {
    return 'call'
  }
  if (name !== null && DEFERRED_CALLS.has(name)) {
    return 'deferred'
  }
  if (name !== null && REPEATING_CALLS.has(name)) {
    return 'repeated'
  }
  return isIteration(callee, index, context) ? 'loop' : null
}

/**
 * Finds the first statement that updates the state in each block. It calls the
 * setter, or a function that does so before it returns, as in `reset()`,
 * `files.forEach(reset)` or `const done = reset()`. A call in another branch or
 * inside a larger expression may not run, so it does not count.
 *
 * @param setter - Setter binding.
 * @param context - Mutator context of the file.
 * @returns The end of the call in that statement per block.
 */
function indexUpdates(
  setter: Binding,
  context: MutatorContext,
): StateUpdates['first'] {
  let { sourceCode, syntax } = context
  let index: StateUpdates['first'] = new Map()
  let seen = new Set<AST.Node>()
  let pending = [...setter.references]
  while (pending.length > 0) {
    let node = pending.pop()!
    if (seen.has(node) || !syntax.isRuntimeNode(node)) {
      continue
    }
    seen.add(node)
    pending.push(
      ...(getHolder(node, FUNCTION_HOOKS, context)?.references ?? []),
    )
    if (!IN_PLACE.has(getCallbackKind(node, context))) {
      continue
    }
    let call = syntax.getContextSlot(node).parent!
    let { parent: statement } = syntax.getContextSlot(call)
    if (statement?.type === 'VariableDeclarator') {
      statement = sourceCode.getParent(statement)
    }
    if (statement && syntax.getStatementList(statement)) {
      let block = sourceCode.getParent(statement)!
      index.set(block, Math.min(index.get(block) ?? Infinity, call.end))
    }
    let callback = syntax.getEnclosingFunction(call)
    if (callback && getFirstWait(callback) >= call.end) {
      pending.push(callback)
    }
  }
  return index
}

/**
 * Collects the values that the updater may return: the expression body or the
 * argument of each return, both branches of a conditional, both operands of a
 * logical expression, the last expression of a sequence and the value of an
 * assignment. React calls a function value as an updater, so when one of them
 * is a function or class written in place, or a name declared with one, the
 * mutant stores something else wherever the setter runs.
 *
 * @param updater - Function passed to the setter.
 * @param context - Mutator context of the file.
 * @returns Whether the updater may return a known function or class.
 */
function mayReturnFunction(
  updater: Callback,
  context: MutatorContext,
): boolean {
  let body = updater.body!
  let pending: AST.Node[] = []
  if (body.type === 'BlockStatement') {
    walk(body, node => {
      if (node.type === 'ReturnStatement' && node.argument) {
        pending.push(node.argument)
      }
      return !isFunction(node)
    })
  } else {
    pending.push(body)
  }
  while (pending.length > 0) {
    let node = context.syntax.unwrapExpression(pending.pop()!)
    switch (node.type) {
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'ClassExpression':
        return true
      case 'ConditionalExpression':
        pending.push(node.consequent, node.alternate)
        break
      case 'AssignmentExpression':
        pending.push(node.right)
        break
      case 'SequenceExpression':
        pending.push(node.expressions.at(-1)!)
        break
      case 'LogicalExpression':
        pending.push(node.left, node.right)
        break
      case 'Identifier':
        if (holdsFunction(node, context)) {
          return true
        }
        break
    }
  }
  return false
}

/**
 * Matches a conditional that returns the parameter when it is strictly equal to
 * a value and that value otherwise, with the operands in any order. The result
 * always equals the value. The value must be a literal or a name or member
 * chain, so that reading it twice has no side effects.
 *
 * @param body - Body of the updater without wrappers.
 * @param reads - Both reads of the parameter, in source order.
 * @param context - Mutator context of the file.
 * @returns Whether the expression keeps the parameter only when it is equal.
 */
function keepsEqualValue(
  body: AST.Node,
  reads: AST.Node[],
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  if (body.type !== 'ConditionalExpression') {
    return false
  }
  let test = syntax.unwrapExpression(body.test)
  if (
    test.type !== 'BinaryExpression' ||
    (test.operator !== '===' && test.operator !== '!==')
  ) {
    return false
  }
  let [kept, other] =
    test.operator === '===' ?
      [body.consequent, body.alternate]
    : [body.alternate, body.consequent]
  /**
   * The test comes before both branches, so its read is the first one.
   */
  let [compared, returned] = reads
  let left = syntax.unwrapExpression(test.left)
  let value = syntax.unwrapExpression(compared === left ? test.right : left)
  return (
    returned === syntax.unwrapExpression(kept) &&
    (compared === left || compared === syntax.unwrapExpression(test.right)) &&
    (value.type === 'Literal' || syntax.getMemberPath(value) !== null) &&
    sourceCode.getText(value) ===
      sourceCode.getText(syntax.unwrapExpression(other))
  )
}

/**
 * Finds when code that updates the state runs. Walks from the code to the
 * function around it and on to the places where that function runs, up to the
 * scope of the state. A loop on the way repeats the update, a statement before
 * it can make another one, and the state may change during an `await` before
 * it. A call runs after an `await` in its arguments, but before the end of one
 * around it. A function that the code only creates runs at another time, which
 * depends on who keeps or receives it.
 *
 * @param node - Call that updates the state, or a function that does so later
 *   or its name.
 * @param route - Way from the setter call to the node.
 * @param context - Mutator context of the file.
 * @returns 'later' when the updater can run with stale or queued state,
 *   'renewed' for a timer that its effect renews, 'fresh' otherwise.
 */
function getTiming(
  node: AST.Node,
  route: Route,
  context: MutatorContext,
): Timing {
  let { updates, handed, latest, nested, steps } = route
  let sources = [updates.state, ...steps]
  let child = node
  for (let parent of context.sourceCode.getAncestors(node).toReversed()) {
    if (parent === updates.setter.scope) {
      break
    }
    if (
      nested ?
        isKept(child, sources, context) || isShared(parent, context)
      : isLoopBody(child, parent) ||
        (updates.first.get(parent) ?? Infinity) <= child.start
    ) {
      return 'later'
    }
    if (isFunction(parent)) {
      if (!latest && getFirstWait(parent) < node.end) {
        return 'later'
      }
      if (steps.length > 0) {
        return getCallbackTiming(parent, { ...route, handed }, context)
      }
      let timing =
        updates.timings.get(parent) ?? getCallbackTiming(parent, route, context)
      updates.timings.set(parent, timing)
      return timing
    }
    handed = nested && isHandedOver(child, handed, context)
    child = parent
  }
  return 'fresh'
}

/**
 * Checks that an effect renews a one-shot timer. The effect starts the timer
 * again whenever the state changes, and its cleanup cancels the previous one.
 * The timer then fires before any other change of the state. A source that
 * fires repeatedly, such as an interval, a listener or a subscription, can fire
 * twice before React renders again, so it does not qualify. Neither does a
 * callback that can run again, nor a timer when an effect also updates the
 * state outside the callback.
 *
 * @param timer - Deferred callback that updates the state, or its name.
 * @param route - Way from the setter call to the timer, with the callback.
 * @param context - Mutator context of the file.
 * @returns Whether the timer always reads the latest state.
 */
function isRenewedTimer(
  timer: AST.Node,
  route: Route,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let sources = [route.updates.state, ...route.steps]
  let { parent: start, index } = syntax.getContextSlot(timer)
  let effect = syntax.getEnclosingFunction(timer)
  let hook = effect && getHookCall(effect, EFFECT_HOOKS, context)
  if (
    index !== 0 ||
    !effect ||
    !hook ||
    start?.type !== 'CallExpression' ||
    mayRunAgain(effect, route.steps, context)
  ) {
    return false
  }
  let name = getCalleeName(start, context)
  let cancel = name && TIMER_CANCELS.get(name)
  let { parent: declarator } = syntax.getContextSlot(start)
  if (
    !cancel ||
    declarator?.type !== 'VariableDeclarator' ||
    !hasStateDependency(hook.arguments[1], sources, context) ||
    updatesElsewhere(route, context)
  ) {
    return false
  }
  let id = sourceCode.getBinding(declarator.id)
  return (
    id?.writes.length === 0 &&
    cancelsTimer({ declarator, effect, cancel, id }, context)
  )
}

/**
 * Checks that the effect hands React a cleanup that cancels the timer on every
 * run that starts it. The id is declared in the effect body or in a block of an
 * `if` directly in it, so no `break` or `continue` can leave the block. The
 * block ends with a return, and every return after the declaration gives such a
 * cleanup.
 *
 * @param timer - Timer to cancel.
 * @param context - Mutator context of the file.
 * @returns Whether no run of the effect leaves the timer pending.
 */
function cancelsTimer(timer: RenewedTimer, context: MutatorContext): boolean {
  let { sourceCode } = context
  let declaration = sourceCode.getParent(timer.declarator)!
  let block = sourceCode.getParent(declaration)!
  let branch = sourceCode.getParent(block)!
  if (
    block.type !== 'BlockStatement' ||
    (block !== timer.effect.body &&
      (branch.type !== 'IfStatement' ||
        sourceCode.getParent(branch) !== timer.effect.body))
  ) {
    return false
  }
  let rest = block.body.filter(statement => statement.start > declaration.start)
  let cleanups: (AST.Node | null)[] = []
  for (let statement of rest) {
    walk(statement, node => {
      if (node.type === 'ReturnStatement') {
        cleanups.push(node.argument)
      }
      return !isFunction(node)
    })
  }
  return (
    rest.at(-1)?.type === 'ReturnStatement' &&
    cleanups.every(
      cleanup => cleanup !== null && callsCancel(cleanup, timer, context),
    )
  )
}

/**
 * Looks for another update of the state in an effect of the component: a
 * reference to the setter outside the callback of a renewed timer or the call
 * of an effect event, or the name of a function around another reference. A
 * second timer or an interval that an effect starts can change the state before
 * this code runs, even in a test that only advances the timers. So can another
 * callback of the same promise. Only one function deep: an update through a
 * custom hook or through a function that the named one calls is not seen. Names
 * outside the runtime tree, such as the one in `export { Countdown }`, do not
 * count. So an update through a decorator, which the tree leaves out, is not
 * seen either.
 *
 * @param route - Way from the setter call to the timer callback or to the use
 *   of the effect event.
 * @param context - Mutator context of the file.
 * @returns Whether an effect may update the state in another place.
 */
function updatesElsewhere(route: Route, context: MutatorContext): boolean {
  let { syntax } = context
  let checked = new Set<AST.Node>()
  return route.updates.setter.references.some(reference => {
    if (!syntax.isRuntimeNode(reference)) {
      return false
    }
    let uses = [reference]
    let callback = syntax.getEnclosingFunction(reference)
    while (callback && !checked.has(callback)) {
      checked.add(callback)
      uses.push(
        ...(getHolder(callback, HOLDER_HOOKS, context)?.references ?? []),
      )
      callback = syntax.getEnclosingFunction(callback)
    }
    return uses.some(
      use =>
        syntax.isRuntimeNode(use) && runsInEffect(use, route.steps, context),
    )
  })
}

/**
 * Recognizes the function that useTransition returns by the second name of a
 * declaration such as `const [isPending, start] = useTransition()`. It runs its
 * callback right away, like startTransition. A `var` may be declared again, so
 * the name must be a `const` or a `let` that nothing reassigns.
 *
 * @param callee - Called expression without wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the call starts a transition with its callback.
 */
function isTransitionStart(callee: AST.Node, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let binding = sourceCode.getBinding(callee)
  let declaration = binding?.declaration
  if (
    (binding?.kind !== 'const' && binding?.kind !== 'let') ||
    binding.writes.length > 0 ||
    declaration?.type !== 'VariableDeclarator' ||
    declaration.id.type !== 'ArrayPattern' ||
    declaration.id.elements[1] !== binding.identifier ||
    !declaration.init
  ) {
    return false
  }
  let init = syntax.unwrapExpression(declaration.init)
  return (
    init.type === 'CallExpression' &&
    isReactCall(init.callee, TRANSITION_HOOK, context)
  )
}

/**
 * Recognizes a call that cancels the timer, alone, after `void` or after a test
 * of the id with `&&`. A started timer always has an id that is truthy.
 *
 * @param expression - Expression of a cleanup.
 * @param timer - Timer to cancel.
 * @param context - Mutator context of the file.
 * @returns Whether evaluating the expression cancels the timer.
 */
function isCancel(
  expression: AST.Node,
  timer: RenewedTimer,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  let node = syntax.unwrapExpression(expression)
  if (node.type === 'UnaryExpression' && node.operator === 'void') {
    node = syntax.unwrapExpression(node.argument)
  }
  if (node.type === 'LogicalExpression') {
    return (
      node.operator === '&&' &&
      isTimerId(node.left, timer, context) &&
      isCancel(node.right, timer, context)
    )
  }
  return (
    node.type === 'CallExpression' &&
    getCalleeName(node, context) === timer.cancel &&
    isTimerId(node.arguments[0] ?? node, timer, context)
  )
}

/**
 * Recognizes a name that holds a function or class: a function or class
 * declaration, or a variable with one written in place as its value. Nothing
 * may reassign the name. A `var` declared again with another value still
 * counts, which only keeps a mutant.
 *
 * @param node - Name that the updater may return.
 * @param context - Mutator context of the file.
 * @returns Whether the name holds a function or class.
 */
function holdsFunction(node: AST.Node, context: MutatorContext): boolean {
  let binding = context.sourceCode.getBinding(node)
  if (!binding || binding.writes.length > 0) {
    return false
  }
  let { declaration, identifier, kind } = binding
  if (kind === 'function' || kind === 'class') {
    return true
  }
  if (
    declaration.type !== 'VariableDeclarator' ||
    declaration.id !== identifier ||
    !declaration.init
  ) {
    return false
  }
  let value = context.syntax.unwrapExpression(declaration.init)
  return isFunction(value) || value.type === 'ClassExpression'
}

/**
 * Recognizes a value that React keeps across renders: the initial value of a
 * state or a ref, the value given to a memo hook whose dependencies omit the
 * state, or a value assigned to a ref. A function in it keeps the state of the
 * render that created it. A ref usually serves a timer or a listener, which can
 * call the function twice before the next render assigns a new one.
 *
 * @param value - Function that updates the state, or a node around it.
 * @param sources - State variable and the functions and names that change with
 *   it.
 * @param context - Mutator context of the file.
 * @returns Whether a function in the value can outlive the render.
 */
function isKept(
  value: AST.Node,
  sources: AST.Node[],
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let { parent, index } = syntax.getContextSlot(value)
  if (parent?.type === 'AssignmentExpression') {
    return REF_VALUE.test(sourceCode.getText(parent.left))
  }
  if (parent?.type !== 'CallExpression') {
    return false
  }
  if (isReactCall(parent.callee, MEMO_HOOKS, context)) {
    return !hasStateDependency(parent.arguments[index! + 1], sources, context)
  }
  return isReactCall(parent.callee, INITIAL_HOOKS, context)
}

/**
 * Checks that a hook replaces its callback when the state changes. Without a
 * dependency list the callback changes on every render. The mutant makes a
 * function around the update read the state, so the function changes with the
 * state, and its name counts like the name of the state.
 *
 * @param list - Dependency list of an effect or memo hook, if any.
 * @param sources - State variable and the functions and names that change with
 *   it.
 * @param context - Mutator context of the file.
 * @returns Whether a change of the state gives the hook a new callback.
 */
function hasStateDependency(
  list: undefined | AST.Node,
  sources: AST.Node[],
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  if (!list) {
    return true
  }
  let dependencies = syntax.unwrapExpression(list)
  if (dependencies.type !== 'ArrayExpression') {
    return false
  }
  let names = new Set(sources.map(source => sourceCode.getBinding(source)))
  return dependencies.elements.some(item => {
    let name = item && sourceCode.getBinding(syntax.unwrapExpression(item))
    return name && names.has(name)
  })
}

/**
 * Type queries are missing from binding.references. Mootant resolves a bare
 * name but can leave the root of a qualified name like typeof prev.id unbound.
 * In that case preserve the updater if the name matches.
 *
 * @param body - Expression that would replace the updater.
 * @param parameter - Parameter that would go out of scope.
 * @param context - Mutator context of the file.
 * @returns Whether a type query could still read the parameter.
 */
function hasTypeQuery(
  body: AST.Node,
  parameter: AST.BindingIdentifier,
  context: MutatorContext,
): boolean {
  let found = false
  walk(body, node => {
    if (!found && node.type === 'TSTypeQuery') {
      let name = node.exprName
      while (name.type === 'TSQualifiedName') {
        name = name.left
      }
      found =
        name.type === 'Identifier' &&
        name.name === parameter.name &&
        (context.sourceCode.getBinding(name)?.identifier ?? parameter) ===
          parameter
    }
    return !found
  })
  return found
}

/**
 * Recognizes a callback that an array method calls for each element before it
 * returns, so it repeats an update like the body of a loop.
 *
 * @param callee - Called expression without wrappers.
 * @param index - Position of the callback among the arguments.
 * @param context - Mutator context of the file.
 * @returns Whether the call runs the callback once per element.
 */
function isIteration(
  callee: AST.Node,
  index: number | null,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  if (callee.type !== 'MemberExpression' || callee.computed) {
    return false
  }
  let { name } = callee.property
  if (index === 0) {
    return ITERATION_METHODS.has(name)
  }
  let object = syntax.unwrapExpression(callee.object)
  return (
    index === 1 &&
    name === 'from' &&
    object.type === 'Identifier' &&
    object.name === 'Array' &&
    syntax.isGlobalName('Array')
  )
}

/**
 * Follows a function outward and tells whether other code receives it: as an
 * argument, or by an assignment as in `reader.onload = add`. An object and an
 * element only hold the function, so it matters who receives them.
 *
 * @param node - Function that updates the state, or a node around it.
 * @param handed - Whether other code receives the function inside the node.
 * @param context - Mutator context of the file.
 * @returns Whether other code receives the function inside the parent.
 */
function isHandedOver(
  node: AST.Node,
  handed: boolean,
  context: MutatorContext,
): boolean {
  let { parent, key } = context.syntax.getContextSlot(node)
  if (
    parent?.type === 'ObjectExpression' ||
    parent?.type === 'JSXElement' ||
    (parent?.type === 'CallExpression' &&
      isReactCall(parent.callee, ELEMENT_CALLS, context))
  ) {
    return false
  }
  return (
    handed ||
    key === 'arguments' ||
    (parent?.type === 'AssignmentExpression' &&
      parent.left.type === 'MemberExpression')
  )
}

/**
 * Recognizes an updater whose result does not depend on the state it receives.
 * It never reads its parameter, or it returns the parameter only when it equals
 * the value returned otherwise. This is a heuristic: the mutant evaluates the
 * body when the setter is called. A function expression may read its parameter
 * through `arguments`.
 *
 * @param updater - Function passed to the setter.
 * @param context - Mutator context of the file.
 * @returns Whether the updater returns the same value for any state.
 */
function ignoresState(updater: Callback, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let parameter = updater.params[0]!
  if (parameter.type !== 'Identifier') {
    return false
  }
  let binding = sourceCode.getBinding(parameter)!
  if (binding.references.length === 0) {
    return !readsArguments(updater, context)
  }
  return (
    binding.references.length === 2 &&
    keepsEqualValue(
      syntax.unwrapExpression(updater.body!),
      binding.references,
      context,
    )
  )
}

/**
 * Looks for a read of `arguments`, through which a function expression can read
 * the state that React passes. An arrow has no `arguments` of its own, so an
 * arrow inside the function reads those of the function. Any other nested
 * function has its own. A property name is not a read, and neither is a name
 * outside the runtime tree, such as `typeof arguments` in a type. A decorator
 * is outside it too, so a read there is missed.
 *
 * @param updater - Function passed to the setter.
 * @param context - Mutator context of the file.
 * @returns Whether the updater may read the state through `arguments`.
 */
function readsArguments(updater: Callback, context: MutatorContext): boolean {
  if (updater.type === 'ArrowFunctionExpression') {
    return false
  }
  let found = false
  walk(updater.body!, node => {
    if (!context.syntax.isRuntimeNode(node)) {
      return false
    }
    found ||=
      node.type === 'Identifier' &&
      node.name === 'arguments' &&
      !isPropertyName(node, context)
    return (
      !found && (node.type === 'ArrowFunctionExpression' || !isFunction(node))
    )
  })
  return found
}

/**
 * Recognizes a statement that cancels the timer: an expression statement, a
 * block that cancels it first or an `if` that tests the id.
 *
 * @param statement - Statement of a cleanup.
 * @param timer - Timer to cancel.
 * @param context - Mutator context of the file.
 * @returns Whether running the statement cancels the timer.
 */
function isCancelStatement(
  statement: AST.Node,
  timer: RenewedTimer,
  context: MutatorContext,
): boolean {
  if (statement.type === 'BlockStatement') {
    return cancelsFirst(statement.body, timer, context)
  }
  if (statement.type === 'IfStatement') {
    return (
      isTimerId(statement.test, timer, context) &&
      isCancelStatement(statement.consequent, timer, context)
    )
  }
  return (
    statement.type === 'ExpressionStatement' &&
    isCancel(statement.expression, timer, context)
  )
}

/**
 * Finds the name of a function: the name of a function declaration, or the
 * variable that the function initializes, directly or through a hook such as
 * useCallback.
 *
 * @param callback - Function around a setter reference or a use of its name.
 * @param hooks - Hooks whose result counts as the function.
 * @param hooks.names - React exports of the hooks.
 * @param context - Mutator context of the file.
 * @returns The binding of the name, or null when the function has none.
 */
function getHolder(
  callback: AST.Node,
  hooks: { names: string[] },
  context: MutatorContext,
): Binding | null {
  let { sourceCode, syntax } = context
  if (callback.type === 'FunctionDeclaration') {
    return callback.id && sourceCode.getBinding(callback.id)
  }
  let value = getHookCall(callback, hooks, context) ?? callback
  let { parent, key } = syntax.getContextSlot(value)
  return key === 'init' && parent?.type === 'VariableDeclarator' ?
      sourceCode.getBinding(parent.id)
    : null
}

/**
 * Finds the first place where a function waits, outside nested functions: the
 * end of an `await`, or the start of the body of a `for await` loop.
 *
 * @param callback - Function around an update.
 * @returns Position of the first code that runs after a wait, or Infinity when
 *   the function never waits.
 */
function getFirstWait(callback: Callback): number {
  let first = firstWaits.get(callback)
  if (first === undefined) {
    let ends = [Infinity]
    walk(callback, node => {
      if (node.type === 'AwaitExpression') {
        ends.push(node.end)
      } else if (node.type === 'ForOfStatement' && node.await) {
        ends.push(node.body.start)
      }
      return node === callback || !isFunction(node)
    })
    first = Math.min(...ends)
    firstWaits.set(callback, first)
  }
  return first
}

/**
 * Recognizes the places where a custom hook or a context gives a function to
 * other components: the result of the hook, unless it is an element, and the
 * `value` of a provider. Any component can call the function several times
 * before the next render, as in `add('a'); add('b')`.
 *
 * @param node - Node around a function that updates the state.
 * @param context - Mutator context of the file.
 * @returns Whether other components receive the function.
 */
function isShared(node: AST.Node, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  if (node.type !== 'ReturnStatement') {
    return node.type === 'JSXAttribute' && node.name.name === 'value'
  }
  let owner = syntax.getEnclosingFunction(node)
  let name = owner && getHolder(owner, FUNCTION_HOOKS, context)?.identifier
  return (
    !!name &&
    HOOK_NAME.test(sourceCode.getText(name)) &&
    syntax.unwrapExpression(node.argument!).type !== 'JSXElement'
  )
}

/**
 * Looks for a way to run the timer callback again with the same closure: the
 * name of a function expression used inside it, or a timer that the callback
 * starts. The uses of any other name are checked on their own.
 *
 * @param effect - Effect callback that starts the timer.
 * @param steps - Functions that the timer runs, among the names that lead to
 *   them.
 * @param context - Mutator context of the file.
 * @returns Whether the callback may run more than once.
 */
function mayRunAgain(
  effect: Callback,
  steps: AST.Node[],
  context: MutatorContext,
): boolean {
  let callbacks = steps.filter(step => isFunction(step))
  return (
    [effect, ...callbacks].some(
      ({ type, id }) =>
        type !== 'FunctionDeclaration' &&
        id !== null &&
        context.sourceCode.getBinding(id)!.references.length > 0,
    ) || callbacks.some(callback => startsTimer(callback, context))
  )
}

/**
 * Checks that a cleanup cancels the timer whenever React calls it: with its
 * expression body, or with a statement of its body that runs before anything
 * can return. A test of the id may guard the statement.
 *
 * @param cleanup - Value that the effect returns.
 * @param timer - Timer to cancel.
 * @param context - Mutator context of the file.
 * @returns Whether the cleanup is a function that always cancels the timer.
 */
function callsCancel(
  cleanup: AST.Node,
  timer: RenewedTimer,
  context: MutatorContext,
): boolean {
  let callback = context.syntax.unwrapExpression(cleanup)
  if (!isFunction(callback) || callback.async || callback.generator) {
    return false
  }
  let body = callback.body!
  return body.type === 'BlockStatement' ?
      cancelsFirst(body.body, timer, context)
    : isCancel(body, timer, context)
}

/**
 * Finds the hook call that receives the node as its first argument.
 *
 * @param node - Function or name of one.
 * @param hooks - Hooks to recognize.
 * @param hooks.names - React exports of the hooks.
 * @param context - Mutator context of the file.
 * @returns The call, or null when the node is no first argument of the hooks.
 */
function getHookCall(
  node: AST.Node,
  hooks: { names: string[] },
  context: MutatorContext,
): AST.CallExpression | null {
  let { parent, index } = context.syntax.getContextSlot(node)
  return (
      index === 0 &&
        parent?.type === 'CallExpression' &&
        isReactCall(parent.callee, hooks, context)
    ) ?
      parent
    : null
}

/**
 * Checks that an effect runs the node outside the timer callback: the node is
 * the callback of an effect hook or sits in one.
 *
 * @param node - Setter reference or name of a function around one.
 * @param steps - Functions that the timer runs and the names that lead to them.
 * @param context - Mutator context of the file.
 * @returns Whether an effect runs the node, not counting the timer callback.
 */
function runsInEffect(
  node: AST.Node,
  steps: AST.Node[],
  context: MutatorContext,
): boolean {
  let current: AST.Node | null = node
  while (current && !steps.includes(current)) {
    if (getHookCall(current, EFFECT_HOOKS, context)) {
      return true
    }
    current = context.syntax.getEnclosingFunction(current)
  }
  return false
}

/**
 * Reads the name of a called function or method, like setTimeout in
 * `window.setTimeout(tick)`.
 *
 * @param call - Call expression.
 * @param context - Mutator context of the file.
 * @returns The name, or null when the callee has no plain name.
 */
function getCalleeName(
  call: AST.CallExpression,
  context: MutatorContext,
): string | null {
  let callee = context.syntax.unwrapExpression(call.callee)
  let name =
    callee.type === 'MemberExpression' && !callee.computed ?
      callee.property
    : callee
  return name.type === 'Identifier' ? name.name : null
}

/**
 * Recognizes the body of a loop.
 *
 * @param node - Node under consideration.
 * @param parent - Parent of the node.
 * @returns Whether the loop runs the node once per step.
 */
function isLoopBody(node: AST.Node, parent: AST.Node): boolean {
  return (
    (parent.type === 'ForStatement' ||
      parent.type === 'ForOfStatement' ||
      parent.type === 'ForInStatement' ||
      parent.type === 'WhileStatement' ||
      parent.type === 'DoWhileStatement') &&
    parent.body === node
  )
}

/**
 * Checks that statements cancel the timer before any of them can return or
 * throw.
 *
 * @param statements - Statements of a cleanup body or a block in it.
 * @param timer - Timer to cancel.
 * @param context - Mutator context of the file.
 * @returns Whether the statements always cancel the timer.
 */
function cancelsFirst(
  statements: AST.Node[],
  timer: RenewedTimer,
  context: MutatorContext,
): boolean {
  for (let statement of statements) {
    if (isCancelStatement(statement, timer, context)) {
      return true
    }
    if (mayExit(statement)) {
      return false
    }
  }
  return false
}

/**
 * Looks for a timer that a function starts.
 *
 * @param callback - Function to check.
 * @param context - Mutator context of the file.
 * @returns Whether the function or one inside it starts a timer.
 */
function startsTimer(callback: Callback, context: MutatorContext): boolean {
  let found = false
  walk(callback, node => {
    found ||=
      node.type === 'CallExpression' &&
      TIMER_CALLS.has(getCalleeName(node, context))
    return !found
  })
  return found
}

/**
 * Recognizes a name that only labels a property: the key of a property or class
 * member, or the property of a member expression, unless computed.
 *
 * @param node - Identifier to check.
 * @param context - Mutator context of the file.
 * @returns Whether the identifier reads no variable.
 */
function isPropertyName(node: AST.Node, context: MutatorContext): boolean {
  let { parent, key } = context.syntax.getContextSlot(node)
  return (
    (key === 'key' || key === 'property') &&
    (!parent || !('computed' in parent) || !parent.computed)
  )
}

/**
 * Recognizes a reference to the timer id.
 *
 * @param node - Expression to check.
 * @param timer - Timer to cancel.
 * @param context - Mutator context of the file.
 * @returns Whether the expression reads the id.
 */
function isTimerId(
  node: AST.Node,
  timer: RenewedTimer,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  return (
    sourceCode.getBinding(syntax.unwrapExpression(node))?.identifier ===
    timer.id.identifier
  )
}

/**
 * Looks for a return or a throw in a statement, outside nested functions.
 *
 * @param statement - Statement of a function body.
 * @returns Whether running the statement may leave the function.
 */
function mayExit(statement: AST.Node): boolean {
  let found = false
  walk(statement, node => {
    found ||= node.type === 'ReturnStatement' || node.type === 'ThrowStatement'
    return !found && !isFunction(node)
  })
  return found
}

/**
 * Identifies a node that starts a function scope.
 *
 * @param node - Node under consideration.
 * @returns Whether it is a function.
 */
function isFunction(node: AST.Node): node is Callback {
  return (
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression'
  )
}

/**
 * Recognizes the callback of a transition that has an `await`. React shows the
 * updates of such a transition only when it ends, so a second one can start
 * with the old state.
 *
 * @param steps - Functions on the way from the setter call to startTransition
 *   and the uses of their names.
 * @returns Whether the last function waits.
 */
function isAsyncAction(steps: AST.Node[]): boolean {
  let callback = steps.findLast(step => isFunction(step))!
  return getFirstWait(callback) < Infinity
}

/**
 * Recognizes a TypeScript `this` parameter. It only declares the type of
 * `this`, so it receives no argument and declares no name.
 *
 * @param node - Parameter of a function.
 * @returns Whether the parameter is a `this` parameter.
 */
function isThisParameter(node: AST.Node): boolean {
  return node.type === 'Identifier' && node.name === 'this'
}
