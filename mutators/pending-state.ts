import type {
  MutatorContext,
  Replacement,
  Mutator,
  Binding,
  AST,
} from 'mootant'

import { isPropertyBinding } from './shared/is-property-binding'
import { rejectOptions } from './shared/reject-options'
import { isReactCall } from './shared/is-react-call'

/**
 * Leaves each attribute that reads a pending flag at its idle value.
 */
export let pendingState: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      JSXExpressionContainer({ expression }, parent) {
        if (parent?.type !== 'JSXAttribute') {
          return []
        }
        let flag = getPendingFlag(expression, context)
        if (!flag) {
          return []
        }
        let replacement: Replacement = {
          node: syntax.unwrapParentheses(expression),
          text: 'false',
        }
        if (isKnownFalse(parent, flag, context)) {
          let name = sourceCode.getText(syntax.unwrapExpression(expression))
          replacement.skip = {
            reason: `${name} is always false here`,
            rule: 'known-false',
          }
        }
        return [replacement]
      },
    }
  },
  meta: {
    description:
      'Keeps a JSX attribute in its idle state while a transition, an action or a form submission is pending.',
    url: 'https://react.mootant.org/mutators/pending-state',
    validateOptions: rejectOptions,
  },
}

/**
 * Checks which branches reach the attribute and which earlier statements stop
 * before it when the same flag is true.
 *
 * @param attribute - Attribute that receives the flag.
 * @param flag - Binding of the pending flag or form status.
 * @param context - Mutator context of the file.
 * @returns Whether the attribute can only receive false.
 */
function isKnownFalse(
  attribute: AST.JSXAttribute,
  flag: Binding,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  /**
   * Checks the same flag even when a nested declaration shadows its name.
   *
   * @param test - Expression controlling the branch.
   * @param negated - Whether the test must read !flag.
   * @returns Whether the test has the required polarity and binding.
   */
  function testsFlag(test: AST.Node, negated: boolean): boolean {
    let condition = syntax.unwrapExpression(test)
    if (negated) {
      if (condition.type !== 'UnaryExpression' || condition.operator !== '!') {
        return false
      }
      condition = condition.argument
    }
    return getPendingFlag(condition, context)?.identifier === flag.identifier
  }

  let owner = syntax.getEnclosingFunction(attribute)
  let node: AST.Node = attribute
  for (;;) {
    let { parent, key } = syntax.getContextSlot(node)
    if (!parent) {
      return false
    }
    if (
      key !== 'test' &&
      (parent.type === 'ConditionalExpression' ||
        parent.type === 'IfStatement') &&
      testsFlag(parent.test, key === 'consequent')
    ) {
      return true
    }
    if (
      key === 'right' &&
      parent.type === 'LogicalExpression' &&
      parent.operator !== '??'
    ) {
      let left = syntax.unwrapExpression(parent.left)
      let guards =
        left.type === 'LogicalExpression' && left.operator === parent.operator ?
          syntax.getLogicalChain(left)
        : [left]
      if (guards.some(guard => testsFlag(guard, parent.operator === '&&'))) {
        return true
      }
    }
    let { start } = node
    let list = syntax.getStatementList(node)
    if (
      list &&
      syntax.getEnclosingFunction(node) === owner &&
      list.some(
        statement =>
          statement.end <= start &&
          statement.type === 'IfStatement' &&
          exitsImmediately(statement.consequent) &&
          testsFlag(statement.test, false),
      )
    ) {
      return true
    }
    node = parent
  }
}

/**
 * Resolves a direct read of a pending flag to the name declared by the hook
 * call. For status.pending the binding is that of the status object.
 *
 * @param expression - Attribute value or guard.
 * @param context - Mutator context of the file.
 * @returns The stable binding behind the flag, or null.
 */
function getPendingFlag(
  expression: AST.Node,
  context: MutatorContext,
): Binding | null {
  let { sourceCode, syntax } = context
  let value = syntax.unwrapExpression(expression)
  let member = value.type === 'MemberExpression' ? value : null
  if (
    member &&
    (member.computed ||
      member.property.type !== 'Identifier' ||
      member.property.name !== 'pending')
  ) {
    return null
  }
  let binding = sourceCode.getBinding(
    member ? syntax.unwrapExpression(member.object) : value,
  )
  if (
    !binding ||
    (binding.kind !== 'const' && binding.kind !== 'let') ||
    binding.writes.length > 0
  ) {
    return null
  }
  let { declaration, identifier } = binding
  if (declaration.type !== 'VariableDeclarator' || !declaration.init) {
    return null
  }
  let { id } = declaration
  let init = syntax.unwrapExpression(declaration.init)
  if (init.type !== 'CallExpression') {
    return null
  }
  if (!member && id.type === 'ArrayPattern') {
    let [transition, , action] = id.elements
    let pending =
      (transition === identifier &&
        isReactCall(init.callee, { names: ['useTransition'] }, context)) ||
      (action === identifier &&
        isReactCall(init.callee, { names: ['useActionState'] }, context))
    return pending ? binding : null
  }
  let pending =
    member ? id === identifier : isPropertyBinding(id, identifier, 'pending')
  let hook = { names: ['useFormStatus'], source: 'react-dom' } as const
  return pending && isReactCall(init.callee, hook, context) ? binding : null
}

/**
 * Matches a single return or throw statement with or without braces. Code after
 * the if statement then runs only when the test is false, even with an else
 * branch.
 *
 * @param body - Consequent of an if statement.
 * @returns Whether the branch never reaches the next statement.
 */
function exitsImmediately(body: AST.Node): boolean {
  let statement =
    body.type === 'BlockStatement' && body.body.length === 1 ?
      body.body[0]!
    : body
  return (
    statement.type === 'ReturnStatement' || statement.type === 'ThrowStatement'
  )
}
