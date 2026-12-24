import type { MutatorContext, Binding, AST } from 'mootant'

import { isReactCall } from './is-react-call'
import { unwrapChain } from './unwrap-chain'

/**
 * A function whose body is available in this file.
 */
export type LocalFunction = AST.ArrowFunctionExpression | AST.Function

/**
 * Finds the function that a name of this file stands for, directly or through
 * useCallback from React.
 *
 * @param binding - Declaration of the name.
 * @param context - Mutator context of the file.
 * @returns The function, or null for any other value.
 */
export function getLocalFunction(
  binding: Binding,
  context: MutatorContext,
): LocalFunction | null {
  let { declaration, identifier, kind } = binding
  if (declaration.type === 'FunctionDeclaration') {
    return declaration
  }
  if (
    declaration.type !== 'VariableDeclarator' ||
    (kind !== 'let' && kind !== 'const') ||
    declaration.id !== identifier ||
    !declaration.init
  ) {
    return null
  }
  let init = unwrapChain(declaration.init, context)
  if (
    init.type === 'CallExpression' &&
    init.arguments[0] &&
    isReactCall(
      init.callee,
      { names: ['useCallback'], allowGlobals: false },
      context,
    )
  ) {
    init = context.syntax.unwrapExpression(init.arguments[0])
  }
  return (
      init.type === 'ArrowFunctionExpression' ||
        init.type === 'FunctionExpression'
    ) ?
      init
    : null
}
