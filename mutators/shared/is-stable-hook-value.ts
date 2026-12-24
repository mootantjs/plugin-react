import type { MutatorContext, Binding } from 'mootant'

import { isReactCall } from './is-react-call'

/**
 * Matches a ref object or the second result of useState, useReducer or
 * useTransition. A reassignment breaks the link to the hook.
 *
 * @param binding - Name captured by the event.
 * @param context - Mutator context of the file.
 * @returns Whether React keeps this value stable between renders.
 */
export function isStableHookValue(
  binding: Binding,
  context: MutatorContext,
): boolean {
  let { declaration, identifier, writes } = binding
  if (
    writes.length > 0 ||
    declaration.type !== 'VariableDeclarator' ||
    !declaration.init
  ) {
    return false
  }
  let init = context.syntax.unwrapExpression(declaration.init)
  if (init.type !== 'CallExpression') {
    return false
  }
  let { id } = declaration
  if (id === identifier) {
    return isReactCall(init.callee, { names: ['useRef'] }, context)
  }
  return (
    id.type === 'ArrayPattern' &&
    id.elements[1] === identifier &&
    isReactCall(
      init.callee,
      { names: ['useTransition', 'useReducer', 'useState'] },
      context,
    )
  )
}
