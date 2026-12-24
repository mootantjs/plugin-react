import type { MutatorContext, SkipNote, AST } from 'mootant'

import { unwrapChain } from './unwrap-chain'

/**
 * Common registration and action methods that method-call leaves alone.
 */
const ACTION_METHOD =
  /^(?:add|addEventListener|dispatch|on(?:[A-Z].*)?|save|subscribe)$/u

/**
 * Statements whose removal the solitary rule drops in favor of a finer change
 * inside, such as `+=` → `-=`. With coarseMutants, Mootant keeps both.
 */
const COARSE_EFFECTS = new Set<AST.Node['type']>([
  'AssignmentExpression',
  'UpdateExpression',
  'NewExpression',
])

/**
 * Operands of `void` that make statement-removal take out the statement.
 */
const CALL_LIKE = new Set<AST.Node['type']>([
  'AwaitExpression',
  'CallExpression',
  'NewExpression',
])

/**
 * Finds the first statement or expression body that an active core mutator can
 * remove from a callback. Logging calls are left alone by the core.
 *
 * @param callback - Function whose body the core can mutate.
 * @param context - Mutator context of the file.
 * @param ignore - Additional expression statements that do not justify a skip.
 * @returns The core mutant that justifies the skip, if any.
 */
export function getFunctionRemoval(
  callback: AST.ArrowFunctionExpression | AST.Function,
  context: MutatorContext,
  ignore?: (expression: AST.Node) => boolean,
): SkipNote['by'] {
  let { syntax } = context
  let body = callback.body!
  if (body.type === 'BlockStatement') {
    let node = body.body.find(
      statement =>
        statement.type === 'ExpressionStatement' &&
        !syntax.isLogMessage(statement) &&
        !ignore?.(statement.expression) &&
        canRemoveStatement(
          syntax.unwrapExpression(statement.expression),
          context,
        ) &&
        context.isActive('statement-removal', statement),
    )
    return node ? { mutator: 'statement-removal', node } : null
  }
  let node = syntax.unwrapParentheses(body)
  let expression = syntax.unwrapExpression(node)
  if (
    callback.returnType ||
    !syntax.isGlobalName('undefined') ||
    context.hints.getType(expression).kinds !== null ||
    (expression.type !== 'Identifier' && !canRemoveCall(expression, context)) ||
    !context.isActive('return-value', node)
  ) {
    return null
  }
  return { mutator: 'return-value', node }
}

/**
 * Tells whether another module can import a declaration. Its tests can then
 * call the function and catch a removal inside without the use in this file. An
 * ambient declaration, such as `declare const store = 1`, describes a value
 * from elsewhere, so it counts as exported.
 *
 * @param declaration - Function declaration or variable declarator.
 * @param context - Mutator context of the file.
 * @returns Whether an export wraps the declaration or the value comes from
 *   outside the file.
 */
export function isExported(
  declaration: AST.Node,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  if (!syntax.isRuntimeNode(declaration)) {
    return true
  }
  let statement =
    declaration.type === 'VariableDeclarator' ?
      sourceCode.getParent(declaration)!
    : declaration
  let parent = sourceCode.getParent(statement)
  return (
    parent?.type === 'ExportNamedDeclaration' ||
    parent?.type === 'ExportDefaultDeclaration'
  )
}

/**
 * Plain assignments survive the solitary rule. For calls, check for possible
 * finer changes before relying on statement-removal. With coarseMutants, the
 * core also keeps the removal of an update, a compound assignment, `new`,
 * `delete`, `void` before a call and `await`, unless the statement only waits
 * for a timer.
 *
 * @param expression - Unwrapped expression in a statement.
 * @param context - Mutator context of the file.
 * @returns Whether the core has a removal for this statement.
 */
function canRemoveStatement(
  expression: AST.Node,
  context: MutatorContext,
): boolean {
  if (
    expression.type === 'AssignmentExpression' &&
    expression.operator === '='
  ) {
    return true
  }
  if (!context.settings.coarseMutants) {
    return canRemoveCall(expression, context)
  }
  switch (expression.type) {
    case 'UnaryExpression':
      return (
        expression.operator === 'delete' ||
        (expression.operator === 'void' &&
          CALL_LIKE.has(unwrapChain(expression.argument, context).type))
      )
    case 'AwaitExpression':
      return !isTimerWait(expression, context)
    default:
      return (
        COARSE_EFFECTS.has(expression.type) ||
        canRemoveCall(expression, context)
      )
  }
}

/**
 * The core can drop a call removal when it can mutate an argument or a nested
 * call. Stick to direct calls with simple reads when the solitary rule is on.
 * Optional calls such as `onSave?.()` qualify, as `?.` changes do not count.
 *
 * @param expression - Unwrapped statement expression or arrow body.
 * @param context - Mutator context of the file.
 * @returns Whether the call can justify skipping a plugin mutant.
 */
function canRemoveCall(expression: AST.Node, context: MutatorContext): boolean {
  let call = unwrapChain(expression, context)
  if (call.type !== 'CallExpression' || context.syntax.isLoggingCall(call)) {
    return false
  }
  if (context.settings.coarseMutants) {
    return true
  }
  let { callee } = call
  return (
    isRead(callee, context) &&
    call.arguments.every(argument => isRead(argument, context)) &&
    (callee.type !== 'MemberExpression' ||
      !context.isActive('method-call', call) ||
      (callee.property.type === 'Identifier' &&
        ACTION_METHOD.test(callee.property.name)))
  )
}

/**
 * The core skips the removal of a statement that only waits for a promise
 * timer, such as `await setTimeout(100)` of `node:timers/promises`.
 *
 * @param expression - Awaited statement expression.
 * @param context - Mutator context of the file.
 * @returns Whether the statement awaits a known timer.
 */
function isTimerWait(
  expression: AST.AwaitExpression,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  let awaited = syntax.unwrapExpression(expression.argument)
  return (
    awaited.type === 'CallExpression' &&
    syntax.readTimerCall(awaited)?.waits === true
  )
}

/**
 * Checks for names and ordinary property reads, also through TypeScript
 * wrappers and optional links. Every setter call that state-snapshot starts
 * from passes this check. A skip then names the removal of the setter call and
 * not a later removal that a mutant of state-snapshot can displace.
 *
 * @param node - Callee or argument of a call.
 * @param context - Mutator context of the file.
 * @returns Whether no mutant inside can displace the removal of the call.
 */
function isRead(node: AST.Node, context: MutatorContext): boolean {
  let read = unwrapChain(node, context)
  return (
    read.type === 'Identifier' ||
    (read.type === 'MemberExpression' &&
      !read.computed &&
      isRead(read.object, context))
  )
}
