import type { MutatorContext, Mutator, AST } from 'mootant'

import { unwrapJsxElement } from './shared/unwrap-jsx-element'
import { hasJsxChildren } from './shared/has-jsx-children'
import { rejectOptions } from './shared/reject-options'
import { isReactCall } from './shared/is-react-call'

/**
 * Removes a provider while keeping its children in the same place.
 */
export let contextProvider: Mutator = {
  create(context) {
    return {
      JSXElement(element) {
        let { openingElement, closingElement, children } = element
        if (
          !closingElement ||
          !isProvider(openingElement.name, context) ||
          !hasJsxChildren(children)
        ) {
          return []
        }
        let value = false
        for (let attribute of openingElement.attributes) {
          if (
            attribute.type === 'JSXAttribute' &&
            attribute.name.type === 'JSXIdentifier'
          ) {
            if (attribute.name.name === 'key') {
              return []
            }
            if (attribute.name.name === 'value') {
              value = true
            }
          }
        }
        let replacement = value && unwrapJsxElement(element, context)
        return replacement ? [replacement] : []
      },
    }
  },
  meta: {
    description:
      'Removes a context provider, so its consumers read an outer provider or the default value.',
    url: 'https://react.mootant.org/mutators/context-provider',
    validateOptions: rejectOptions,
  },
}

/**
 * A local context can provide a value directly in React 19. For a context from
 * another file, require the explicit Provider property.
 *
 * @param name - JSX tag name.
 * @param context - Mutator context of the file.
 * @returns Whether the element provides a React context.
 */
function isProvider(
  name: AST.JSXElementName,
  context: MutatorContext,
): boolean {
  let base = name.type === 'JSXMemberExpression' ? name.object : name
  if (
    base.type !== 'JSXIdentifier' ||
    (name.type === 'JSXMemberExpression' ?
      name.property.name !== 'Provider'
    : /^[a-z]|-/u.test(base.name))
  ) {
    return false
  }
  let binding = context.sourceCode.getBinding(base)
  if (!binding) {
    return false
  }
  if (name.type === 'JSXMemberExpression' && binding.kind === 'import') {
    return context.sourceCode.getImport(base) !== null
  }
  let { declaration } = binding
  if (
    declaration.type !== 'VariableDeclarator' ||
    declaration.id !== binding.identifier ||
    binding.kind === 'using' ||
    !declaration.init
  ) {
    return false
  }
  let init = context.syntax.unwrapExpression(declaration.init)
  return (
    init.type === 'CallExpression' &&
    isReactCall(init.callee, { names: ['createContext'] }, context)
  )
}
