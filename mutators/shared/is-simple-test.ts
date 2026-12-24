import type { MutatorContext, AST } from 'mootant'

/**
 * Limit the skip to reads with no fixed truth value, possibly negated. For
 * comparisons, literals and logical groups the core can leave a constant to
 * another mutator or suppress a drop in favor of a narrower change.
 *
 * @param test - Condition or left operand of a logical expression.
 * @param context - Mutator context of the file.
 * @returns Whether the core can force the relevant branch or drop.
 */
export function isSimpleTest(test: AST.Node, context: MutatorContext): boolean {
  let { syntax, hints } = context
  let value = syntax.unwrapExpression(test)
  while (value.type === 'UnaryExpression' && value.operator === '!') {
    value = syntax.unwrapExpression(value.argument)
  }
  return (
    (value.type === 'Identifier' || value.type === 'MemberExpression') &&
    !hints.isOnly(value, ['null', 'undefined']) &&
    !hints.isOnly(value, ['array', 'function', 'object', 'promise'])
  )
}
