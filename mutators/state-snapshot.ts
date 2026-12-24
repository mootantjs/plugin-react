import type { SyntaxHelpers, Replacement, Mutator, Binding, AST } from 'mootant'

import { getSelfComparisonSkip } from './shared/get-self-comparison-skip'
import { rejectOptions } from './shared/reject-options'
import { getStatePair } from './shared/get-state-pair'
import { isShadowed } from './shared/is-shadowed'

/**
 * Roots whose assignments can be checked in this file.
 */
const READ_BINDINGS = new Set<Binding['kind']>([
  'parameter',
  'catch',
  'const',
  'let',
  'var',
])

/**
 * Reads the current render's state where a later statement uses the new value
 * passed to its setter. Each use gets a separate mutant.
 */
export let stateSnapshot: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    let indexes = new Map<Binding, Map<AST.Node, AST.Node>>()
    let seen = new Map<AST.Node, Set<AST.Node>>()
    return {
      ExpressionStatement(statement) {
        let call = syntax.unwrapExpression(statement.expression)
        if (call.type !== 'CallExpression' || call.arguments.length !== 1) {
          return []
        }
        let pair = getStatePair(call.callee, context)
        let list = syntax.getStatementList(statement)
        if (!pair || !list) {
          return []
        }
        let argument = syntax.unwrapExpression(call.arguments[0]!)
        let root = getRoot(argument, syntax)
        if (!root || (argument === root && root.name === pair.state.name)) {
          return []
        }
        let binding = sourceCode.getBinding(root)
        if (
          !binding ||
          !READ_BINDINGS.has(binding.kind) ||
          binding.writes.length > 0
        ) {
          return []
        }

        let next = indexes.get(binding)
        if (!next) {
          next = indexReads(binding, syntax)
          indexes.set(binding, next)
        }
        let { end } = list.at(-1)!
        let reads = seen.get(pair.state) ?? new Set<AST.Node>()
        seen.set(pair.state, reads)
        let replacements: Replacement[] = []
        /**
         * A previous setter that reached this read also covered the rest of
         * this statement list. Its list is either the same or an enclosing
         * one.
         */
        let read = next.get(argument)
        while (read && read.start < end && !reads.has(read)) {
          reads.add(read)
          if (!isShadowed(pair.state, read, context)) {
            let replacement: Replacement = { text: pair.state.name, node: read }
            let skip = getSelfComparisonSkip(read, pair, context)
            if (skip) {
              replacement.skip = skip
            }
            replacements.push(replacement)
          }
          read = next.get(read)
        }
        return replacements
      },
    }
  },
  meta: {
    description:
      'Reads the state variable after its setter call instead of the value just passed to the setter.',
    url: 'https://react.mootant.org/mutators/state-snapshot',
    validateOptions: rejectOptions,
  },
}

/**
 * Links each value read to the next read of the same full path. The setter
 * argument itself is a read, so a lookup skips all preceding statements.
 *
 * @param binding - Root shared by the paths.
 * @param syntax - Syntax helpers of the file.
 * @returns Successive reads in source order.
 */
function indexReads(
  binding: Binding,
  syntax: SyntaxHelpers,
): Map<AST.Node, AST.Node> {
  let last = new Map<string, AST.Node>()
  let next = new Map<AST.Node, AST.Node>()
  for (let reference of binding.references) {
    if (reference.type !== 'Identifier' || !syntax.isRuntimeNode(reference)) {
      continue
    }
    let read = getRead(reference, syntax)
    if (!read || !syntax.isValuePosition(read)) {
      continue
    }
    let path = syntax.getMemberPath(read)!.join('.')
    let previous = last.get(path)
    if (previous) {
      next.set(previous, read)
    }
    last.set(path, read)
  }
  return next
}

/**
 * Climbs from a reference to its full path. A longer chain such as
 * e.target.value.trim must not match a read of e.target.value.
 *
 * @param reference - Reference to the original binding.
 * @param syntax - Syntax helpers of the file.
 * @returns The whole read, or null at a computed property.
 */
function getRead(reference: AST.Node, syntax: SyntaxHelpers): AST.Node | null {
  let node = reference
  for (;;) {
    let { parent, key } = syntax.getContextSlot(node)
    if (parent?.type === 'ChainExpression') {
      node = parent
    } else if (key === 'object' && parent?.type === 'MemberExpression') {
      if (parent.computed) {
        return null
      }
      node = parent
    } else {
      return node
    }
  }
}

/**
 * Finds the name at the start of a path such as e.target.value. Computed keys
 * and calls can change between reads.
 *
 * @param argument - Unwrapped argument of the setter.
 * @param syntax - Syntax helpers of the file.
 * @returns The root identifier or null for an unsupported argument.
 */
function getRoot(
  argument: AST.Node,
  syntax: SyntaxHelpers,
): Extract<AST.Node, { type: 'Identifier' }> | null {
  let node = argument
  while (
    node.type === 'ChainExpression' ||
    (node.type === 'MemberExpression' && !node.computed)
  ) {
    node = syntax.unwrapExpression(
      node.type === 'ChainExpression' ? node.expression : node.object,
    )
  }
  return node.type === 'Identifier' ? node : null
}
