import type {
  MutatorContext,
  Replacement,
  SkipNote,
  Mutator,
  AST,
} from 'mootant'

import { isStableHookValue } from './shared/is-stable-hook-value'
import { getCallTarget } from './shared/get-call-target'
import { rejectOptions } from './shared/reject-options'
import { isReactCall } from './shared/is-react-call'
import { walk } from './shared/walk'

/**
 * Names of the React hooks that run their first argument after the render that
 * passes it.
 */
const EFFECT_HOOKS = {
  names: ['useInsertionEffect', 'useLayoutEffect', 'useEffect'],
}

/**
 * Leaves the effect with the callback from the render that set it up.
 */
export let effectEvent: Mutator = {
  create(context) {
    let { sourceCode } = context
    return {
      CallExpression(call) {
        let { callee } = call
        let callback = call.arguments[0]!
        if (
          call.arguments.length !== 1 ||
          callback.type === 'SpreadElement' ||
          !isReactCall(callee, { names: ['useEffectEvent'] }, context)
        ) {
          return []
        }
        let node = getCallTarget(call, context)
        if (!node) {
          return []
        }

        let replacement: Replacement = {
          focus: { start: callee.start, end: callee.end, text: '' },
          text: sourceCode.getText(callback),
          node,
        }
        let skip = getSkip(node, callback, context)
        if (skip) {
          replacement.skip = skip
        }
        return [replacement]
      },
    }
  },
  meta: {
    description:
      'Replaces an Effect Event with a plain function that sees the props and state of one render.',
    url: 'https://react.mootant.org/mutators/effect-event',
    validateOptions: rejectOptions,
  },
}

/**
 * Skips the mutant when the plain function would read the same values as the
 * event. Only direct calls hide the identity of the event function. Passing the
 * function on, even in a dependency array, can expose a change in identity.
 *
 * @param node - Hook call, including any optional chain.
 * @param callback - Argument of the hook.
 * @param context - Mutator context of the file.
 * @returns The reason and rule of the skip, if any.
 */
function getSkip(
  node: AST.Node,
  callback: AST.Node,
  context: MutatorContext,
): undefined | SkipNote {
  let { sourceCode, syntax } = context
  let { parent } = syntax.getContextSlot(node)
  if (
    parent?.type !== 'VariableDeclarator' ||
    parent.id.type !== 'Identifier'
  ) {
    return undefined
  }
  let { references, kind } = sourceCode.getBinding(parent.id)!
  let owner = syntax.getEnclosingFunction(node)
  if (!owner || (kind !== 'const' && kind !== 'let')) {
    return undefined
  }
  for (let reference of references) {
    if (!syntax.isRuntimeNode(reference)) {
      return undefined
    }
    let slot = syntax.getContextSlot(reference)
    if (slot.parent?.type !== 'CallExpression' || slot.key !== 'callee') {
      return undefined
    }
  }

  let { name } = parent.id
  if (readsStableValues(callback, owner, context)) {
    return {
      reason: `${name} reads only values that stay the same between renders`,
      rule: 'stable-reads',
    }
  }
  if (
    references.length > 0 &&
    references.every(reference => runsWithEffect(reference, owner, context))
  ) {
    return {
      reason: `effects call ${name} only while they run, so it reads the same values without the hook`,
      rule: 'same-render-calls',
    }
  }
  return undefined
}

/**
 * Checks that a call of the event runs together with an effect of the same
 * component. React runs an effect right after the render that created it, so
 * the call reads that render with and without the hook. A function or a class
 * inside the effect can run after a later render, and so can the code after an
 * `await` and a named function that passes itself to a timer.
 *
 * @param reference - Name of the event in a call.
 * @param owner - Function containing the hook call of the event.
 * @param context - Mutator context of the file.
 * @returns Whether the call stands in the body of an effect of the owner.
 */
function runsWithEffect(
  reference: AST.Node,
  owner: AST.Node,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let effect = syntax.getEnclosingFunction(reference)!
  let scope = sourceCode
    .getAncestors(reference)
    .findLast(node => node === effect || node.type === 'ClassBody')
  if (scope !== effect || effect.async || effect.generator || effect.id) {
    return false
  }
  let { parent } = syntax.getContextSlot(effect)
  return (
    parent?.type === 'CallExpression' &&
    isReactCall(parent.callee, EFFECT_HOOKS, context) &&
    syntax.getEnclosingFunction(parent) === owner
  )
}

/**
 * Checks captures from this render, ignoring module names and bindings
 * introduced by the callback itself.
 *
 * @param callback - Expression passed to the hook.
 * @param owner - Function containing the hook call.
 * @param context - Mutator context of the file.
 * @returns Whether the callback captures only stable values.
 */
function readsStableValues(
  callback: AST.Node,
  owner: AST.Node,
  context: MutatorContext,
): boolean {
  let stable = true
  walk(callback, child => {
    let read = context.sourceCode.getBinding(child)
    if (read) {
      let { start } = read.identifier
      stable &&=
        start < owner.start ||
        start >= owner.end ||
        (start >= callback.start && start < callback.end) ||
        isStableHookValue(read, context)
    }
    return stable
  })
  return stable
}
