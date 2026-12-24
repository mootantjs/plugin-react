import type { MutatorContext, AST } from 'mootant'

/**
 * Looks through wrappers and the outer link of an optional chain.
 *
 * @param node - Expression as written.
 * @param context - Mutator context of the file.
 * @returns The expression to inspect, keeping the original for replacements.
 */
export function unwrapChain(node: AST.Node, context: MutatorContext): AST.Node {
  let expression = context.syntax.unwrapExpression(node)
  return expression.type === 'ChainExpression' ?
      context.syntax.unwrapExpression(expression.expression)
    : expression
}
