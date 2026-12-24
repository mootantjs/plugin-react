import type { MutatorContext, Binding, AST } from 'mootant'

import { isReactCall } from './is-react-call'

/**
 * Names from a single useState call, and the call itself.
 */
export interface StatePair {
  /**
   * Identifier that declares the current value.
   */
  state: AST.BindingIdentifier

  /**
   * Call of useState that declares both names.
   */
  call: AST.CallExpression

  /**
   * Binding of the update function.
   */
  setter: Binding
}

/**
 * Finds the state variable that belongs to a useState setter. Reassignment of
 * either name breaks the link to the original pair.
 *
 * @param callee - Called expression.
 * @param context - Mutator context of the file.
 * @returns The pair for a stable setter, or null.
 */
export function getStatePair(
  callee: AST.Node,
  context: MutatorContext,
): StatePair | null {
  let { sourceCode, syntax } = context
  let setter = sourceCode.getBinding(syntax.unwrapExpression(callee))
  if (
    !setter ||
    (setter.kind !== 'const' && setter.kind !== 'let') ||
    setter.writes.length > 0
  ) {
    return null
  }
  let { declaration } = setter
  if (
    declaration.type !== 'VariableDeclarator' ||
    declaration.id.type !== 'ArrayPattern' ||
    !declaration.init
  ) {
    return null
  }
  let [state, update] = declaration.id.elements
  if (
    update !== setter.identifier ||
    state?.type !== 'Identifier' ||
    sourceCode.getBinding(state)?.writes.length !== 0
  ) {
    return null
  }
  let init = syntax.unwrapExpression(declaration.init)
  if (
    init.type !== 'CallExpression' ||
    !isReactCall(init.callee, { names: ['useState'] }, context)
  ) {
    return null
  }
  return { call: init, setter, state }
}
