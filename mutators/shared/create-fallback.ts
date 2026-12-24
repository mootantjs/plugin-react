import type { MutatorContext, Replacement, SkipNote, AST } from 'mootant'

import { getSingleUseComponent, getResults } from './get-single-use-component'
import { hasJsxChildren } from './has-jsx-children'
import { isReactElement } from './is-react-element'
import { isBuiltInTag } from './is-built-in-tag'
import { isSimpleTest } from './is-simple-test'

/**
 * Boundary that shows the fallback. Suspense renders any React node. The
 * ErrorBoundary of react-error-boundary 4 and later renders null or an element
 * and, in some versions, throws the error again for any other value. A class of
 * the file may read the prop in its own way.
 */
export type FallbackOwner = 'react-error-boundary' | 'suspense' | 'class'

/**
 * A quoted value that JSX and JavaScript read as the same string: no backslash
 * and no control character. Mootant moves only such a value into braces.
 */
const PLAIN_STRING = /^(?:"[^\p{Cc}"\\]*"|'[^\p{Cc}'\\]*')$/u

/**
 * Start of a character reference, such as `&amp;` or `&#8230;`, which JSX
 * decodes in a quoted value.
 */
const REFERENCE = /&(?:#|\w+;)/u

/**
 * Character references of JSX text, whose letters and digits Mootant does not
 * count as text.
 */
const TEXT_REFERENCES = /&(?:#(?:x[\da-f]+|\d+)|[\da-z]+);/giu

/**
 * Builds a replacement for a boundary's fallback prop, accounting for core
 * mutants that already render an empty fallback.
 *
 * @param context - Mutator context of the file.
 * @returns A function that empties the fallback when one is present.
 */
export function createFallback(
  context: MutatorContext,
): (
  opening: AST.JSXOpeningElement,
  owner: FallbackOwner,
  skip?: SkipNote,
) => Replacement | null {
  let { syntax } = context
  return (opening, owner, skip) => {
    for (let attribute of opening.attributes) {
      if (
        attribute.type !== 'JSXAttribute' ||
        attribute.name.type !== 'JSXIdentifier' ||
        attribute.name.name !== 'fallback'
      ) {
        continue
      }
      let { value } = attribute
      if (value?.type === 'Literal') {
        let text = owner === 'suspense' && getEmptyString(value, context)
        if (text) {
          return { node: value, text, skip }
        }
        continue
      }
      if (value?.type !== 'JSXExpressionContainer') {
        continue
      }
      let node = syntax.unwrapParentheses(value.expression)
      let expression = syntax.unwrapExpression(node)
      if (isEmpty(expression, owner, context)) {
        continue
      }
      return {
        skip:
          skip ??
          getCoreSkip(expression, owner, context) ??
          getComponentSkip(expression, context),
        text: 'null',
        node,
      }
    }
    return null
  }
}

/**
 * Checks whether a component used only as this fallback already has a
 * return-value mutant that renders nothing.
 *
 * @param expression - Fallback value without wrappers.
 * @param context - Mutator context of the file.
 * @returns The reason to skip the change, if any.
 */
function getComponentSkip(
  expression: AST.Node,
  context: MutatorContext,
): undefined | SkipNote {
  if (expression.type !== 'JSXElement') {
    return undefined
  }
  let { name } = expression.openingElement
  if (name.type !== 'JSXIdentifier' || !/^[A-Z]/u.test(name.name)) {
    return undefined
  }
  let component = getSingleUseComponent(name, context)
  if (!component) {
    return undefined
  }
  let results = getResults(component)
  if (results.length !== 1 || !results[0]) {
    return undefined
  }
  let node = context.syntax.unwrapParentheses(results[0])
  let owner = context.syntax.getEnclosingFunction(node)!
  if (
    node.type !== 'JSXElement' ||
    owner.generator ||
    owner.returnType ||
    !context.syntax.isGlobalName('undefined') ||
    !context.isActive('return-value', node)
  ) {
    return undefined
  }
  /**
   * A finer change to a prop or child can displace the entire return.
   */
  if (
    !context.settings.coarseMutants &&
    (node.openingElement.attributes.length > 0 ||
      node.children.some(
        child => child.type !== 'JSXText' || losesText(node, child, context),
      ))
  ) {
    return undefined
  }
  return {
    reason: `return-value in ${name.name} already renders nothing in the only place where ${name.name} is used`,
    by: { mutator: 'return-value', node },
    rule: 'single-use-fallback',
  }
}

/**
 * Finds the active condition or logical operator mutant that already suppresses
 * the fallback. The drop of `&&` leaves a boolean, which only Suspense surely
 * renders as nothing. React-error-boundary 4.0 throws the error again for it,
 * and a class may read it in its own way.
 *
 * @param expression - Fallback value without wrappers.
 * @param owner - Boundary that shows the fallback.
 * @param context - Mutator context of the file.
 * @returns The reason to skip the change, if any.
 */
function getCoreSkip(
  expression: AST.Node,
  owner: FallbackOwner,
  context: MutatorContext,
): undefined | SkipNote {
  let { sourceCode, syntax } = context
  let node: AST.Node
  let condition: AST.Node
  let mutator: string
  if (
    expression.type === 'ConditionalExpression' &&
    (isEmpty(syntax.unwrapExpression(expression.consequent), owner, context) ||
      isEmpty(syntax.unwrapExpression(expression.alternate), owner, context))
  ) {
    condition = syntax.unwrapParentheses(expression.test)
    node = condition
    mutator = 'condition'
  } else if (
    owner === 'suspense' &&
    expression.type === 'LogicalExpression' &&
    expression.operator === '&&' &&
    context.hints.isOnly(expression.left, ['boolean']) &&
    syntax.unwrapExpression(expression.right).type === 'JSXElement'
  ) {
    condition = expression.left
    node = expression
    mutator = 'logical-operator'
  } else {
    return undefined
  }
  if (!isCoreTest(condition, context) || !context.isActive(mutator, node)) {
    return undefined
  }
  return {
    reason: `the built-in ${mutator} mutant at ${sourceCode.getText(condition)} already empties this fallback`,
    rule: 'conditional-fallback',
    by: { mutator, node },
  }
}

/**
 * React renders nothing for null, undefined, a boolean, an empty string and a
 * fragment of such values. A `void` before a literal gives undefined without
 * running any code. A logical expression gives one of its sides, so a boolean
 * read on the left and an empty right side render nothing.
 *
 * @param node - Value without wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the React node renders nothing.
 */
function isEmptyNode(node: AST.Node, context: MutatorContext): boolean {
  if (isNullish(node, context) || isEmptyFragment(node, context)) {
    return true
  }
  let { syntax, hints } = context
  switch (node.type) {
    case 'LogicalExpression':
      return (
        isSimpleTest(node.left, context) &&
        hints.isOnly(node.left, ['boolean']) &&
        isEmptyNode(syntax.unwrapExpression(node.right), context)
      )
    case 'UnaryExpression':
      return (
        node.operator === 'void' &&
        syntax.unwrapExpression(node.argument).type === 'Literal'
      )
    case 'TemplateLiteral':
      return (
        node.expressions.length === 0 && node.quasis[0]!.value.cooked === ''
      )
    case 'Literal':
      return typeof node.value === 'boolean' || node.value === ''
    default:
      return false
  }
}

/**
 * Matches a fragment without props whose children render nothing. JSX drops
 * comments and whitespace on lines used only for indentation.
 *
 * @param node - Value without wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the value is an empty fragment.
 */
function isEmptyFragment(node: AST.Node, context: MutatorContext): boolean {
  if (
    node.type !== 'JSXFragment' &&
    (node.type !== 'JSXElement' ||
      node.openingElement.attributes.length > 0 ||
      !isReactElement(node.openingElement.name, 'Fragment', context))
  ) {
    return false
  }
  return node.children.every(child => {
    switch (child.type) {
      case 'JSXExpressionContainer':
        return (
          child.expression.type === 'JSXEmptyExpression' ||
          isEmptyNode(
            context.syntax.unwrapExpression(child.expression),
            context,
          )
        )
      case 'JSXSpreadChild':
        return false
      case 'JSXText':
        return !hasJsxChildren([child])
      default:
        return isEmptyNode(child, context)
    }
  })
}

/**
 * Besides the tests of isSimpleTest, accepts a call and optional chaining. The
 * core forces them to true and to false as it does a read, unless type hints
 * fix their truth.
 *
 * @param test - Condition or left operand of a logical expression.
 * @param context - Mutator context of the file.
 * @returns Whether the core can force the relevant branch or drop.
 */
function isCoreTest(test: AST.Node, context: MutatorContext): boolean {
  let { syntax, hints } = context
  let value = syntax.unwrapExpression(test)
  while (value.type === 'UnaryExpression' && value.operator === '!') {
    value = syntax.unwrapExpression(value.argument)
  }
  if (value.type !== 'CallExpression' && value.type !== 'ChainExpression') {
    return isSimpleTest(test, context)
  }
  return (
    !hints.isOnly(value, ['null', 'undefined']) &&
    !hints.isOnly(value, ['array', 'function', 'object', 'promise'])
  )
}

/**
 * Checks whether jsx-element removes the only text of the element that a
 * component returns. Mootant does so in a built-in element when the text has a
 * letter or a digit, and places the mutant at its first visible character.
 *
 * @param element - Returned element without other children.
 * @param text - Text of the element.
 * @param context - Mutator context of the file.
 * @returns Whether the finer mutant runs and displaces the entire return.
 */
function losesText(
  element: AST.JSXElement,
  text: AST.JSXText,
  context: MutatorContext,
): boolean {
  let source = context.sourceCode.getText(text)
  return (
    isBuiltInTag(element.openingElement.name) &&
    /[\p{L}\p{N}]/u.test(source.replaceAll(TEXT_REFERENCES, '')) &&
    context.isActive('jsx-element', {
      start: text.start + source.search(/\S/u),
      end: text.end,
    })
  )
}

/**
 * Recognizes a fallback that already renders nothing. Suspense renders any
 * empty React node as nothing. The ErrorBoundary of react-error-boundary 4 and
 * later renders null and an empty fragment as they are, but versions 4 and 5
 * throw the error again for undefined. Version 3 throws a new error for any
 * value but an element, null included. A class may read the prop in its own
 * way, such as with a default value for undefined or with `??`, so only null
 * counts for it.
 *
 * @param expression - Value without wrappers.
 * @param owner - Boundary that shows the fallback.
 * @param context - Mutator context of the file.
 * @returns Whether replacing the value with null changes nothing.
 */
function isEmpty(
  expression: AST.Node,
  owner: FallbackOwner,
  context: MutatorContext,
): boolean {
  switch (owner) {
    case 'react-error-boundary':
      return isNull(expression) || isEmptyFragment(expression, context)
    case 'suspense':
      return isEmptyNode(expression, context)
    default:
      return isNull(expression)
  }
}

/**
 * Suspense renders a quoted fallback as text, so an empty string hides it.
 * Mootant can switch a quoted value only when JSX reads it as written.
 *
 * @param value - Quoted value of the fallback prop.
 * @param context - Mutator context of the file.
 * @returns The empty string in the same quotes, or null when the value is
 *   already empty or Mootant cannot switch it.
 */
function getEmptyString(
  value: AST.StringLiteral,
  context: MutatorContext,
): string | null {
  let text = context.sourceCode.getText(value)
  return (
      value.value !== '' && PLAIN_STRING.test(text) && !REFERENCE.test(text)
    ) ?
      text.charAt(0).repeat(2)
    : null
}

/**
 * Recognizes null and the global undefined.
 *
 * @param node - Value without wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the value is null or undefined.
 */
function isNullish(node: AST.Node, context: MutatorContext): boolean {
  return (
    isNull(node) ||
    (node.type === 'Identifier' &&
      node.name === 'undefined' &&
      !context.sourceCode.getBinding(node))
  )
}

/**
 * Recognizes the null literal.
 *
 * @param node - Value without wrappers.
 * @returns Whether the value is null.
 */
function isNull(node: AST.Node): boolean {
  return node.type === 'Literal' && node.raw === 'null'
}
