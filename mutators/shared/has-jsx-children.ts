import type { AST } from 'mootant'

/**
 * JSX ignores whitespace on lines used only for indentation.
 */
const LINE_BREAK = /[\n\r]/u

/**
 * Comments and multiline indentation disappear when JSX is compiled. A space on
 * one line is a real text child and overrides the children prop.
 *
 * @param children - Nodes between the opening and closing tags.
 * @returns Whether JSX emits any children for the element.
 */
export function hasJsxChildren(children: AST.JSXElement['children']): boolean {
  return children.some(child => {
    if (child.type === 'JSXText') {
      return !LINE_BREAK.test(child.value) || child.value.trim() !== ''
    }
    return (
      child.type !== 'JSXExpressionContainer' ||
      child.expression.type !== 'JSXEmptyExpression'
    )
  })
}
