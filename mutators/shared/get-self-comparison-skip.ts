import type {
  MutatorContext,
  SyntaxHelpers,
  InferredType,
  TypeHints,
  SkipNote,
  AST,
} from 'mootant'

import type { StatePair } from './get-state-pair'

import { getResults } from './get-single-use-component'
import { getPropertyName } from './is-react-call'

/**
 * Result of each comparison when both sides read the same value. Only NaN gives
 * the opposite, and so does undefined for `<=` and `>=`.
 */
const SELF_COMPARISON = new Map([
  ['!==', false],
  ['===', true],
  ['!=', false],
  ['<=', true],
  ['>=', true],
  ['==', true],
  ['<', false],
  ['>', false],
])

/**
 * Equalities whose plan for numbers moves the boundary with `<` or `>` and
 * keeps only the constant opposite to the self-comparison.
 */
const EQUALITIES = new Set(['!==', '===', '!=', '=='])

/**
 * Core mutant that forces a node to a constant.
 */
interface ConstantMutant {
  /**
   * What the node is, as the reason names it.
   */
  place: 'comparison' | 'negation' | 'test'

  /**
   * Id of the core mutator.
   */
  mutator: string

  /**
   * Constant that the mutant puts in place of the node.
   */
  value: boolean

  /**
   * Node that the mutant replaces.
   */
  node: AST.Node
}

/**
 * Skips a read that would compare the state with itself. After
 * `setValue(next)`, the mutant `value !== value` only makes the comparison
 * constant. The skip needs an active core mutant that already puts the same
 * constant there.
 *
 * @param read - Read that the state name replaces.
 * @param pair - State variable, its setter and their useState call.
 * @param context - Mutator context of the file.
 * @returns The skip, or undefined when the mutant remains.
 */
export function getSelfComparisonSkip(
  read: AST.Node,
  pair: StatePair,
  context: MutatorContext,
): undefined | SkipNote {
  let { parent, index, key } = context.syntax.getContextSlot(read)
  let { state, call } = pair
  let constant: ConstantMutant | null = null
  if (parent?.type === 'BinaryExpression') {
    let value = getSelfComparison(parent, call, context)
    let other = key === 'left' ? parent.right : parent.left
    if (value !== undefined && isState(other, state, context)) {
      constant = getComparisonMutant(parent, value, context)
    }
  } else if (
    key === 'arguments' &&
    parent?.type === 'CallExpression' &&
    parent.arguments.length === 2 &&
    isObjectIs(parent.callee, context.syntax) &&
    isState(parent.arguments[index === 0 ? 1 : 0]!, state, context)
  ) {
    constant = getConditionMutant(parent, context)
  }
  if (
    !constant ||
    !context.isActive(constant.mutator, constant.node) ||
    isInSortComparator(read, context)
  ) {
    return undefined
  }
  let { mutator, value, place, node } = constant
  return {
    reason: `it compares ${state.name} with itself, which makes the ${place} ${value}, as ${mutator} does`,
    rule: 'self-comparison',
    by: { mutator, node },
  }
}

/**
 * Finds the comparison-operator mutant that makes a comparison constant. The
 * core leaves the constants of an operand of && or || to logical-operator,
 * avoids those that may keep a loop running, and moves the boundary of an
 * equality between numbers instead.
 *
 * @param comparison - Comparison that reads the state on both sides.
 * @param value - Result of the comparison in the mutant.
 * @param context - Mutator context of the file.
 * @returns The mutant, or null when the core may not emit it or its constant
 *   may differ from the comparison of the state with itself.
 */
function getComparisonMutant(
  comparison: AST.PrivateInExpression | AST.BinaryExpression,
  value: boolean,
  context: MutatorContext,
): ConstantMutant | null {
  let { syntax, hints } = context
  let { operator, right, left } = comparison
  let sides = [left, right]
  if (
    EQUALITIES.has(operator) &&
    sides.some(
      side => hints.canBe(side, 'number') || hints.canBe(side, 'bigint'),
    )
  ) {
    return null
  }
  let { negated, top } = getNegationTop(comparison, syntax)
  let { parent, key } = syntax.getContextSlot(top)
  if (parent?.type === 'LogicalExpression') {
    let dropped = (parent.operator === '&&') !== negated
    if (
      key !== 'left' ||
      value === dropped ||
      !isDiscardedCall(parent, context)
    ) {
      return null
    }
  } else if (mayKeepLooping(top, value !== negated, context)) {
    return null
  }
  return {
    mutator: 'comparison-operator',
    place: 'comparison',
    node: comparison,
    value,
  }
}

/**
 * Finds the condition mutant that makes a call of `Object.is` constant: the
 * test of a statement or a conditional expression, or a negation whose value
 * the code uses.
 *
 * @param call - Call of `Object.is` that reads the state twice.
 * @param context - Mutator context of the file.
 * @returns The mutant, or null when condition does not force the call.
 */
function getConditionMutant(
  call: AST.CallExpression,
  context: MutatorContext,
): ConstantMutant | null {
  let { syntax } = context
  let { negated, top } = getNegationTop(call, syntax)
  let { parent } = syntax.getContextSlot(top)
  let value = !negated
  if (syntax.isConditionTest(top) || syntax.isLoopTest(top)) {
    if (mayKeepLooping(top, value, context)) {
      return null
    }
    let { test } = parent as { test: AST.Node }
    return {
      node: syntax.unwrapParentheses(test),
      mutator: 'condition',
      place: 'test',
      value,
    }
  }
  if (top === call || parent?.type === 'LogicalExpression') {
    return null
  }
  return { mutator: 'condition', place: 'negation', node: top, value }
}

/**
 * Checks whether the useState call lets the state be undefined: it passes no
 * initial value, passes one that can be undefined, or names a type that
 * includes undefined, as in `useState<number | undefined>(0)`. React calls a
 * lazy initializer such as `() => initial` and keeps what it returns.
 *
 * @param call - Call of useState that declares the state.
 * @param context - Mutator context of the file.
 * @returns Whether the state may start or become undefined.
 */
function allowsUndefined(
  call: AST.CallExpression,
  context: MutatorContext,
): boolean {
  let { syntax, hints } = context
  let [initial] = call.arguments
  let type = call.typeArguments?.params[0]
  if (type !== undefined && includesUndefined(hints.getAnnotationType(type))) {
    return true
  }
  if (!initial) {
    return true
  }
  let initializer = syntax.unwrapExpression(initial)
  if (
    initializer.type === 'ArrowFunctionExpression' ||
    initializer.type === 'FunctionExpression'
  ) {
    return mayReturnUndefined(initializer, hints)
  }
  return includesUndefined(hints.getType(initial))
}

/**
 * Checks whether a lazy initializer can return undefined. Its return type
 * decides when the hints know it or see undefined in it. Otherwise a returned
 * value that can be undefined, a `return` without a value or a body that does
 * not end with `return` does.
 *
 * @param initializer - Function that useState calls for the initial value.
 * @param hints - Type hints of the file.
 * @returns Whether the initial value may be undefined.
 */
function mayReturnUndefined(
  initializer: AST.ArrowFunctionExpression | AST.Function,
  hints: TypeHints,
): boolean {
  let { returnType, body } = initializer
  if (returnType) {
    let type = hints.getAnnotationType(returnType.typeAnnotation)
    if (type.kinds !== null || includesUndefined(type)) {
      return includesUndefined(type)
    }
  }
  return (
    (body?.type === 'BlockStatement' &&
      body.body.at(-1)?.type !== 'ReturnStatement') ||
    getResults(initializer).some(
      result => !result || includesUndefined(hints.getType(result)),
    )
  )
}

/**
 * Checks whether the read lies in a comparator of `sort`. The core leaves a
 * constant that makes the comparator return 0 to method-call, since the sort
 * then keeps the order as if the call were removed.
 *
 * @param read - Read of the comparison.
 * @param context - Mutator context of the file.
 * @returns Whether the nearest function around the read is the first argument
 *   of a `sort` call.
 */
function isInSortComparator(read: AST.Node, context: MutatorContext): boolean {
  let { syntax } = context
  let comparator = syntax.getEnclosingFunction(read)
  if (!comparator) {
    return false
  }
  let { parent, index, key } = syntax.getContextSlot(comparator)
  if (key !== 'arguments' || index !== 0 || parent?.type !== 'CallExpression') {
    return false
  }
  let callee = syntax.unwrapExpression(parent.callee)
  return (
    callee.type === 'MemberExpression' && getPropertyName(callee) === 'sort'
  )
}

/**
 * Finds the result of the comparison when both sides read the state. An
 * undefined state makes `value <= value` false, so `<=` and `>=` have no fixed
 * result when a side or the useState call shows that the state can be
 * undefined.
 *
 * @param comparison - Comparison with the read on one side.
 * @param call - Call of useState that declares the state.
 * @param context - Mutator context of the file.
 * @returns The result, or undefined when the operator does not fix one.
 */
function getSelfComparison(
  comparison: AST.PrivateInExpression | AST.BinaryExpression,
  call: AST.CallExpression,
  context: MutatorContext,
): undefined | boolean {
  let { operator, right, left } = comparison
  let { hints } = context
  if (
    (operator === '<=' || operator === '>=') &&
    ([left, right].some(side => includesUndefined(hints.getType(side))) ||
      allowsUndefined(call, context))
  ) {
    return undefined
  }
  return SELF_COMPARISON.get(operator)
}

/**
 * Checks a statement such as `next !== value && onChange(next)`. The core
 * leaves both constants of the comparison to logical-operator when the other
 * operand is a boolean too, and one of them when the group is returned.
 *
 * @param logical - Logical expression with the comparison on the left.
 * @param context - Mutator context of the file.
 * @returns Whether the statement only calls a function that may return
 *   something other than a boolean.
 */
function isDiscardedCall(
  logical: AST.LogicalExpression,
  context: MutatorContext,
): boolean {
  let { syntax, hints } = context
  let call = syntax.unwrapExpression(logical.right)
  if (call.type === 'ChainExpression') {
    call = syntax.unwrapExpression(call.expression)
  }
  return (
    call.type === 'CallExpression' &&
    !hints.canBe(logical.right, 'boolean') &&
    syntax.getContextSlot(logical).parent?.type === 'ExpressionStatement'
  )
}

/**
 * Recognizes the global `Object.is`.
 *
 * @param callee - Called expression.
 * @param syntax - Syntax helpers of the file.
 * @returns Whether the call compares its arguments with `Object.is`.
 */
function isObjectIs(callee: AST.Node, syntax: SyntaxHelpers): boolean {
  let member = syntax.unwrapExpression(callee)
  if (member.type !== 'MemberExpression' || getPropertyName(member) !== 'is') {
    return false
  }
  let object = syntax.unwrapExpression(member.object)
  return (
    object.type === 'Identifier' &&
    object.name === 'Object' &&
    syntax.isGlobalName('Object')
  )
}

/**
 * Climbs over the `!` operators around an expression.
 *
 * @param node - Comparison or call.
 * @param syntax - Syntax helpers of the file.
 * @returns The outermost negation and whether it flips the value.
 */
function getNegationTop(
  node: AST.Node,
  syntax: SyntaxHelpers,
): { negated: boolean; top: AST.Node } {
  let top = node
  let negated = false
  for (;;) {
    let { parent } = syntax.getContextSlot(top)
    if (parent?.type !== 'UnaryExpression' || parent.operator !== '!') {
      return { negated, top }
    }
    top = parent
    negated = !negated
  }
}

/**
 * The core may skip either constant of a test that leaves an endless loop such
 * as `for (;;)`, and the constant that keeps a loop running, which may never
 * end. A loop test that becomes false ends the loop, so that constant remains.
 *
 * @param test - Condition or its outermost negation.
 * @param truth - Value of the condition in the mutant.
 * @param context - Mutator context of the file.
 * @returns Whether the core may skip the constant.
 */
function mayKeepLooping(
  test: AST.Node,
  truth: boolean,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  if (syntax.isLoopTest(test)) {
    return truth
  }
  let { parent, key } = syntax.getContextSlot(test)
  return (
    key === 'test' &&
    parent?.type === 'IfStatement' &&
    syntax.getExitedLoops(parent).length > 0
  )
}

/**
 * Checks that a read of the other side reads the state.
 *
 * @param node - Other side of the comparison.
 * @param state - Declaration of the state variable.
 * @param context - Mutator context of the file.
 * @returns Whether the node is the state variable.
 */
function isState(
  node: AST.Node,
  state: AST.BindingIdentifier,
  context: MutatorContext,
): boolean {
  let operand = context.syntax.unwrapExpression(node)
  return (
    operand.type === 'Identifier' &&
    context.sourceCode.getBinding(operand)?.identifier === state
  )
}

/**
 * Checks whether a type includes undefined, also in a union with a part that
 * the hints do not know, as in `Item | undefined` with an imported `Item`.
 *
 * @param type - Type that the hints give.
 * @returns Whether the value may be undefined.
 */
function includesUndefined({ knownKinds, kinds }: InferredType): boolean {
  return (kinds ?? knownKinds ?? []).includes('undefined')
}
