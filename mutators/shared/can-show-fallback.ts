import type { MutatorContext, AST } from 'mootant'

import { hasJsxChildren } from './has-jsx-children'
import { isReactElement } from './is-react-element'

/**
 * A host element starts with a lowercase letter or has a hyphen.
 */
const HOST_NAME = /^[a-z]|-/u

/**
 * Checks children through host elements and fragments. A nested boundary of the
 * same kind handles its own subtree.
 *
 * @param element - Boundary, fragment or host whose children to check.
 * @param context - Mutator context of the file.
 * @param kind - How this kind of boundary reads the elements inside it.
 * @param kind.isBoundary - Recognizes a nested boundary by its opening tag.
 * @param kind.isSource - Tells whether a host element can trigger the fallback
 *   apart from its children.
 * @returns Whether rendering these children could trigger the fallback.
 */
export function canShowFallback(
  element: AST.JSXFragment | AST.JSXElement,
  context: MutatorContext,
  kind: {
    isBoundary(name: AST.JSXElementName): boolean
    isSource?(host: AST.JSXElement): boolean
  },
): boolean {
  let attribute =
    element.type === 'JSXElement' ? getChildrenAttribute(element) : undefined
  if (attribute?.type === 'JSXSpreadAttribute') {
    return true
  }
  let children = attribute?.value ? [attribute.value] : element.children
  return children.some(child => {
    let value =
      child.type === 'JSXExpressionContainer' ?
        context.syntax.unwrapExpression(child.expression)
      : child
    switch (value.type) {
      case 'JSXEmptyExpression':
      case 'JSXText':
      case 'Literal':
        return false
      case 'JSXFragment':
        return canShowFallback(value, context, kind)
      case 'JSXElement': {
        let { name } = value.openingElement
        if (kind.isBoundary(name)) {
          return false
        }
        let host = name.type === 'JSXIdentifier' && HOST_NAME.test(name.name)
        if (host && kind.isSource?.(value)) {
          return true
        }
        if (host || isReactElement(name, 'Fragment', context)) {
          return canShowFallback(value, context, kind)
        }
        return true
      }
    }
    return true
  })
}

/**
 * JSX children override props, except for comments and indentation that
 * disappear when JSX is compiled. A space on one line is a real text child.
 * Without JSX children, the last children prop or spread gives the children.
 *
 * @param element - Boundary or host whose children are rendered.
 * @returns The children prop or a spread that may pass the children, if any.
 */
export function getChildrenAttribute(
  element: AST.JSXElement,
): AST.JSXAttributeItem | undefined {
  if (hasJsxChildren(element.children)) {
    return undefined
  }
  return element.openingElement.attributes.findLast(
    attribute =>
      attribute.type === 'JSXSpreadAttribute' ||
      (attribute.name.type === 'JSXIdentifier' &&
        attribute.name.name === 'children'),
  )
}
