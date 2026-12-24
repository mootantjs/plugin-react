import type {
  MutatorContext,
  SyntaxHelpers,
  Replacement,
  Mutator,
  AST,
} from 'mootant'

import { rejectOptions } from './shared/reject-options'

/**
 * Lets a falsy number reach React when a rendered && short-circuits.
 */
export let leakedRender: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      LogicalExpression(node, parent) {
        if (
          node.operator !== '&&' ||
          (parent?.type === 'LogicalExpression' && parent.operator === '&&') ||
          !isRendered(node, syntax)
        ) {
          return []
        }
        let replacements: Replacement[] = []
        let conditions = syntax.getLogicalChain(node).slice(0, -1)
        for (let operand of conditions) {
          let condition = syntax.unwrapParentheses(operand)
          let value = getNumber(condition, context)
          if (value) {
            replacements.push({
              text: sourceCode.getText(value),
              node: condition,
            })
          }
        }
        return replacements
      },
    }
  },
  meta: {
    description:
      'Leaves a number on the left of a rendered &&, so React shows 0 instead of nothing.',
    url: 'https://react.mootant.org/mutators/leaked-render',
    validateOptions: rejectOptions,
    /**
     * Checking for empty text catches a leaked zero but also passes with the
     * entire return removed. Keep that return-value mutant as well.
     */
    countsForSolitary: false,
  },
}

/**
 * Finds the operand of a comparison with zero or one. A Boolean conversion
 * needs separate evidence that its argument can be numeric.
 *
 * @param node - Operand of &&.
 * @param context - Mutator context of the file.
 * @returns The original value to render, or null for an unrelated condition.
 */
function getNumber(node: AST.Node, context: MutatorContext): AST.Node | null {
  let { syntax, hints } = context
  if (node.type === 'BinaryExpression') {
    let { operator, right, left } = node
    let first = syntax.unwrapExpression(left)
    let second = syntax.unwrapExpression(right)
    let unequal = operator === '!==' || operator === '!='
    if (
      second.type === 'Literal' &&
      (((operator === '>' || unequal) && second.value === 0) ||
        (operator === '>=' && second.value === 1))
    ) {
      return left
    }
    if (
      first.type === 'Literal' &&
      (((operator === '<' || unequal) && first.value === 0) ||
        (operator === '<=' && first.value === 1))
    ) {
      return right
    }
    return null
  }
  let value: AST.Node
  if (node.type === 'UnaryExpression' && node.operator === '!') {
    let inner = syntax.unwrapExpression(node.argument)
    if (inner.type !== 'UnaryExpression' || inner.operator !== '!') {
      return null
    }
    value = inner.argument
  } else if (node.type === 'CallExpression') {
    let callee = syntax.unwrapExpression(node.callee)
    if (
      callee.type !== 'Identifier' ||
      callee.name !== 'Boolean' ||
      !syntax.isGlobalName('Boolean') ||
      node.arguments.length !== 1 ||
      node.arguments[0]!.type === 'SpreadElement'
    ) {
      return null
    }
    value = node.arguments[0]!
  } else {
    return null
  }
  let member = syntax.unwrapExpression(value)
  if (member.type === 'ChainExpression') {
    member = member.expression
  }
  if (
    member.type === 'MemberExpression' &&
    !member.computed &&
    member.property.type === 'Identifier' &&
    (member.property.name === 'length' || member.property.name === 'size')
  ) {
    return value
  }
  return hints.canBe(value, 'number') ? value : null
}

/**
 * Follows positions that pass on the value of the chain. Outside JSX, a
 * returned chain must itself end in markup.
 *
 * @param chain - Outermost && expression.
 * @param syntax - Syntax helpers of the file.
 * @returns Whether React can render a short-circuited operand.
 */
function isRendered(
  chain: AST.LogicalExpression,
  syntax: SyntaxHelpers,
): boolean {
  let current: AST.Node = chain
  for (;;) {
    let { parent, key } = syntax.getContextSlot(current)
    if (
      (key !== 'test' && parent?.type === 'ConditionalExpression') ||
      (key === 'right' && parent?.type === 'LogicalExpression')
    ) {
      current = parent
      continue
    }
    if (parent?.type === 'JSXExpressionContainer') {
      let container = syntax.getContextSlot(parent).parent!
      return container.type === 'JSXElement' || container.type === 'JSXFragment'
    }
    if (
      parent?.type !== 'ReturnStatement' &&
      (key !== 'body' || parent?.type !== 'ArrowFunctionExpression')
    ) {
      return false
    }
    return endsInMarkup(chain, syntax)
  }
}

/**
 * Checks that a returned value can be markup. A conditional expression needs
 * markup in a branch, so a choice between two strings is not rendered.
 *
 * @param node - Returned value or a part that can become it.
 * @param syntax - Syntax helpers of the file.
 * @returns Whether the value can end in a JSX element or fragment.
 */
function endsInMarkup(node: AST.Node, syntax: SyntaxHelpers): boolean {
  let value = syntax.unwrapExpression(node)
  while (value.type === 'LogicalExpression') {
    value = syntax.unwrapExpression(value.right)
  }
  if (value.type === 'ConditionalExpression') {
    return (
      endsInMarkup(value.consequent, syntax) ||
      endsInMarkup(value.alternate, syntax)
    )
  }
  return value.type === 'JSXElement' || value.type === 'JSXFragment'
}
