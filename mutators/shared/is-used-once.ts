import type { MutatorContext, Binding } from 'mootant'

/**
 * Counts a matched pair of tags as one use, since the closing tag refers to the
 * same component as the opening one.
 *
 * @param binding - Declaration of a handler, subscription or component.
 * @param context - Mutator context of the file.
 * @returns Whether this is the only use of the binding.
 */
export function isUsedOnce(binding: Binding, context: MutatorContext): boolean {
  let uses = 0
  for (let reference of binding.references) {
    if (
      reference.type === 'JSXIdentifier' &&
      context.syntax.isRuntimeNode(reference)
    ) {
      let parent = context.sourceCode.getParent(reference)!
      while (parent.type === 'JSXMemberExpression') {
        parent = context.sourceCode.getParent(parent)!
      }
      if (parent.type === 'JSXClosingElement') {
        continue
      }
    }
    if (++uses > 1) {
      return false
    }
  }
  return uses === 1
}
