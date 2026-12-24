import type { MutatorContext, AST } from 'mootant'

import { getScopedBinding } from './is-shadowed'
import { walk } from './walk'

/**
 * Programs with code that may declare names out of sight of the scope analysis,
 * found on first use.
 */
let hiddenDeclarations = new WeakMap<AST.Program, boolean>()

/**
 * Component files, as Mootant tells them by extension. Their script blocks
 * share names that the scopes of one block do not show.
 */
const COMPONENT_FILE = /\.(?:astro|svelte|vue)$/iu

/**
 * Mootant gives up on a global for the whole file when any declaration has its
 * name, or when the file has a direct `eval`, a `with` statement or a
 * TypeScript namespace without `declare`, even one that only holds types. A
 * namespace changes bare names only in its bodies, where TypeScript also finds
 * the exports of its other bodies. Elsewhere the scopes around the node tell
 * whether the name is the global.
 *
 * @param name - Name of the global, such as `Math`.
 * @param at - Node where the name is read or written into a mutant.
 * @param context - Mutator context of the file.
 * @returns Whether the name refers to the global at the node.
 */
export function isGlobalAt(
  name: string,
  at: AST.Node,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax, file } = context
  if (syntax.isGlobalName(name)) {
    return true
  }
  return (
    !COMPONENT_FILE.test(file) &&
    !getScopedBinding(name, at, context) &&
    sourceCode
      .getAncestors(at)
      .every(node => node.type !== 'TSModuleDeclaration') &&
    !hasHiddenDeclarations(context)
  )
}

/**
 * A `with` statement turns the properties of an object into names. A direct
 * `eval` can declare names in the code around it. An optional call of `eval` is
 * never direct.
 *
 * @param context - Mutator context of the file.
 * @returns Whether the program has such code.
 */
function hasHiddenDeclarations(context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let { program } = sourceCode
  let known = hiddenDeclarations.get(program)
  if (known !== undefined) {
    return known
  }
  let hidden = false
  walk(program, node => {
    if (
      node.type === 'WithStatement' ||
      (node.type === 'CallExpression' &&
        !node.optional &&
        isEvalName(syntax.unwrapExpression(node.callee)))
    ) {
      hidden = true
    }
    return !hidden
  })
  hiddenDeclarations.set(program, hidden)
  return hidden
}

/**
 * Checks the callee of a call for the bare name `eval`. A declaration of that
 * name may still hold the built-in in code that is not strict, so it does not
 * matter.
 *
 * @param callee - Callee through wrappers.
 * @returns Whether the callee is the name `eval`.
 */
function isEvalName(callee: AST.Node): boolean {
  return callee.type === 'Identifier' && callee.name === 'eval'
}
