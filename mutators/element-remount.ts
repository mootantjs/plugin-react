import type { MutatorContext, Mutator, AST } from 'mootant'

import { editJsxElement } from './shared/unwrap-jsx-element'
import { getElementState } from './shared/get-element-state'
import { getListCallback } from './shared/get-list-callback'
import { isReactElement } from './shared/is-react-element'
import { rejectOptions } from './shared/reject-options'
import { isGlobalAt } from './shared/is-global-at'

/**
 * Forces React to discard state even when a component keeps its position. JSX
 * outside a function runs once, so a random key there never changes.
 */
export let elementRemount: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      JSXElement(element) {
        let { openingElement } = element
        let { typeArguments, attributes, name } = openingElement
        if (
          (name.type !== 'JSXMemberExpression' &&
            (name.type !== 'JSXIdentifier' ||
              !/^[A-Z][^-]*$/u.test(name.name))) ||
          attributes.some(
            attribute =>
              attribute.type === 'JSXSpreadAttribute' ||
              (attribute.name.type === 'JSXIdentifier' &&
                attribute.name.name === 'key'),
          ) ||
          !syntax.getEnclosingFunction(element) ||
          !isGlobalAt('Math', element, context) ||
          getListCallback(element, context)
        ) {
          return []
        }

        let mode = getActivityMode(openingElement, context)
        let state = getElementState(
          element,
          context,
          mode ? 'activity' : 'remount',
        )
        if (state !== 'stateful') {
          return []
        }
        let key = mode ? sourceCode.getText(mode) : 'Math.random()'
        let { end } = typeArguments ?? name
        let replacement = editJsxElement(openingElement, context, [
          {
            text: ` key={${key}}`,
            start: end,
            end,
          },
        ])
        return replacement ? [replacement] : []
      },
    }
  },
  meta: {
    description:
      'Gives a keyless stateful JSX element a new key on every render, or an Activity a key that follows its mode, so React remounts it and drops its state.',
    url: 'https://react.mootant.org/mutators/element-remount',
    validateOptions: rejectOptions,
  },
}

/**
 * A changing mode supplies a more specific key than a random number. Keep
 * wrappers around it when copying the expression into the key.
 *
 * @param opening - Opening tag of a component.
 * @param context - Mutator context of the file.
 * @returns The mode as written, or null for the random key mutation.
 */
function getActivityMode(
  opening: AST.JSXOpeningElement,
  context: MutatorContext,
): AST.Node | null {
  if (!isReactElement(opening.name, 'Activity', context)) {
    return null
  }
  for (let attribute of opening.attributes) {
    if (
      attribute.type === 'JSXAttribute' &&
      attribute.name.type === 'JSXIdentifier' &&
      attribute.name.name === 'mode' &&
      attribute.value?.type === 'JSXExpressionContainer'
    ) {
      let { expression } = attribute.value
      let mode = context.syntax.unwrapExpression(expression)
      if (
        mode.type !== 'Literal' &&
        (mode.type !== 'TemplateLiteral' || mode.expressions.length > 0)
      ) {
        return expression
      }
    }
  }
  return null
}
