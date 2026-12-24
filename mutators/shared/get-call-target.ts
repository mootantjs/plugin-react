import type { MutatorContext, AST } from 'mootant'

/**
 * An optional call can only be replaced along with its whole chain. Leave it
 * alone if the chain continues past the call or Mootant cannot wrap it.
 *
 * @param call - Call to replace.
 * @param context - Mutator context of the file.
 * @returns The call or its optional chain in a value position, or null.
 */
export function getCallTarget(
  call: AST.CallExpression,
  context: MutatorContext,
): AST.Node | null {
  let { syntax } = context
  let chain = syntax.getChainRoot(call)
  if (chain && syntax.unwrapExpression(chain.expression) !== call) {
    return null
  }
  let target = chain ?? call
  return syntax.isValuePosition(target) ? target : null
}
