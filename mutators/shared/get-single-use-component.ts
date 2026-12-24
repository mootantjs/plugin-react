import type { MutatorContext, AST } from 'mootant'

import { isUsedOnce } from './is-used-once'
import { walk } from './walk'

/**
 * Finds a private declaration used only by this JSX tag. A value exported from
 * the module may also be used in a different file.
 *
 * @param tag - Name of the opening tag.
 * @param context - Mutator context of the file.
 * @returns The component definition or null when it may have other uses.
 */
export function getSingleUseComponent(
  tag: AST.JSXIdentifier,
  context: MutatorContext,
): AST.Node | null {
  let { sourceCode, syntax } = context
  let binding = context.sourceCode.getBinding(tag)
  if (
    !binding ||
    !syntax.isRuntimeNode(binding.declaration) ||
    !isUsedOnce(binding, context)
  ) {
    return null
  }
  let { declaration } = binding
  if (declaration.type === 'VariableDeclarator') {
    let parent = sourceCode.getParent(declaration)!
    return (
        binding.kind === 'const' &&
          declaration.id === binding.identifier &&
          declaration.init &&
          sourceCode.getParent(parent) === sourceCode.program
      ) ?
        syntax.unwrapExpression(declaration.init)
      : null
  }
  return sourceCode.getParent(declaration) === sourceCode.program ?
      declaration
    : null
}

/**
 * Collects results of a component or class method, excluding nested returns.
 *
 * @param node - Function or the value of a class property.
 * @returns Results in source order, including bare returns as null.
 */
export function getResults(node: AST.Node): (AST.Node | null)[] {
  if (
    node.type !== 'FunctionDeclaration' &&
    node.type !== 'FunctionExpression' &&
    node.type !== 'ArrowFunctionExpression'
  ) {
    return []
  }
  let body = node.body!
  if (body.type !== 'BlockStatement') {
    return [body]
  }
  let results: (AST.Node | null)[] = []
  walk(body, child => {
    if (child.type === 'ReturnStatement') {
      results.push(child.argument)
      return false
    }
    return (
      child.type !== 'FunctionDeclaration' &&
      child.type !== 'FunctionExpression' &&
      child.type !== 'ArrowFunctionExpression'
    )
  })
  return results
}
