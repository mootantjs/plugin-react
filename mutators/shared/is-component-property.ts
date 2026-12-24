import type { MutatorContext, AST } from 'mootant'

import { isPropertyBinding } from './is-property-binding'
import { isReactCall } from './is-react-call'

/**
 * Checks the parameter that supplies a prop, even when the JSX is nested in a
 * callback. The callback's own parameters usually describe data, not props.
 *
 * @param expression - Expression in JSX.
 * @param name - Prop the component receives.
 * @param context - Mutator context of the file.
 * @returns Whether the expression reads the prop or the ref from forwardRef.
 */
export function isComponentProperty(
  expression: AST.Node,
  name: 'children' | 'ref',
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let value = syntax.unwrapExpression(expression)
  let member = value.type === 'MemberExpression' ? value : null
  if (
    member &&
    (member.computed ||
      member.property.type !== 'Identifier' ||
      member.property.name !== name)
  ) {
    return false
  }
  let binding = sourceCode.getBinding(
    member ? syntax.unwrapExpression(member.object) : value,
  )
  if (binding?.kind !== 'parameter') {
    return false
  }
  let { declaration, identifier } = binding
  let owner = syntax.getEnclosingFunction(declaration)!
  let { parent, index, key } = syntax.getContextSlot(owner)
  if (owner.params[0] !== declaration) {
    return (
      name === 'ref' &&
      !member &&
      owner.params[1] === identifier &&
      parent?.type === 'CallExpression' &&
      index === 0 &&
      isReactCall(parent.callee, { names: ['forwardRef'] }, context)
    )
  }
  if (
    key === 'arguments' &&
    (index !== 0 ||
      parent?.type !== 'CallExpression' ||
      !isReactCall(parent.callee, { names: ['forwardRef', 'memo'] }, context))
  ) {
    return false
  }
  if (member) {
    return declaration === identifier
  }
  return isPropertyBinding(declaration, identifier, name)
}
