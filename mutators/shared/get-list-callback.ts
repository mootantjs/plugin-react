import type { MutatorContext, AST } from 'mootant'

import { isGlobalAt } from './is-global-at'

/**
 * Inline callback of a list operation.
 */
export type ListCallback = AST.ArrowFunctionExpression | AST.Function

/**
 * List operation that passes the index to its callback.
 */
export type ListMethod = 'flatMap' | 'from' | 'map'

/**
 * Follows a returned element through conditional branches and the right side of
 * `&&`, `||` and `??`. Every return of the callback gives a list item, such as
 * an early return in an if. An array of siblings cannot share a single callback
 * index.
 *
 * @param element - Element to check.
 * @param context - Mutator context of the file.
 * @returns Callback for a list item, 'array' for siblings, null elsewhere.
 */
export function getListCallback(
  element: AST.JSXElement,
  context: MutatorContext,
): ListCallback | 'array' | null {
  let { syntax } = context
  let callback = syntax.getEnclosingFunction(element)
  if (
    !callback ||
    (callback.type !== 'ArrowFunctionExpression' &&
      callback.type !== 'FunctionExpression') ||
    !getListMethod(callback, context)
  ) {
    return null
  }
  let { parent, key } = syntax.getContextSlot(element)
  let array = false
  while (
    parent?.type === 'ArrayExpression' ||
    (key !== 'test' && parent?.type === 'ConditionalExpression') ||
    (key === 'right' && parent?.type === 'LogicalExpression')
  ) {
    if (parent.type === 'ArrayExpression') {
      array = true
    }
    ;({ parent, key } = syntax.getContextSlot(parent))
  }
  if (parent === callback || parent?.type === 'ReturnStatement') {
    return array ? 'array' : callback
  }
  return null
}

/**
 * Recognizes the callback argument in map, flatMap and Array.from.
 *
 * @param callback - Function, or a name of a function, to check.
 * @param context - Mutator context of the file.
 * @returns The operation that calls the function with the list index, or null.
 */
export function getListMethod(
  callback: AST.Node,
  context: MutatorContext,
): ListMethod | null {
  let { syntax } = context
  let { parent, index } = syntax.getContextSlot(callback)
  if (parent?.type !== 'CallExpression') {
    return null
  }
  let callee = syntax.unwrapExpression(parent.callee)
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.type !== 'Identifier'
  ) {
    return null
  }
  let method = callee.property.name
  if (index === 0) {
    return method === 'map' || method === 'flatMap' ? method : null
  }
  let object = syntax.unwrapExpression(callee.object)
  return (
      index === 1 &&
        method === 'from' &&
        object.type === 'Identifier' &&
        object.name === 'Array' &&
        isGlobalAt('Array', object, context)
    ) ?
      'from'
    : null
}
