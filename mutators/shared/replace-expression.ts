import type { MutatorContext, Replacement, AST } from 'mootant'

/**
 * Mootant cannot switch a ParenthesizedExpression directly. In that case edit
 * the enclosing expression and focus the report on the full value.
 *
 * @param expression - Expression as written.
 * @param text - New expression text.
 * @param context - Mutator context of the file.
 * @returns The replacement with the parentheses included.
 */
export function replaceExpression(
  expression: AST.Node,
  text: string,
  context: MutatorContext,
): Replacement {
  if (expression.type !== 'ParenthesizedExpression') {
    return { node: expression, text }
  }
  let { sourceCode, syntax } = context
  let node = sourceCode
    .getAncestors(expression)
    .findLast(ancestor => syntax.isValuePosition(ancestor))!
  let focus = { start: expression.start, end: expression.end, text }
  return { text: sourceCode.editText(node, [focus]), focus, node }
}
