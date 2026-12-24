import type { Mutator } from 'mootant'

import { isComponentProperty } from './shared/is-component-property'
import { rejectOptions } from './shared/reject-options'

/**
 * Removes a component's children while preserving the wrapper around them.
 */
export let childrenSlot: Mutator = {
  create(context) {
    return {
      JSXExpressionContainer({ expression }, parent) {
        if (
          (parent?.type !== 'JSXElement' && parent?.type !== 'JSXFragment') ||
          expression.type === 'JSXEmptyExpression' ||
          !isComponentProperty(expression, 'children', context)
        ) {
          return []
        }
        let node = context.syntax.unwrapParentheses(expression)
        return [{ text: 'null', node }]
      },
    }
  },
  meta: {
    description: 'Leaves out the children a component receives.',
    url: 'https://react.mootant.org/mutators/children-slot',
    validateOptions: rejectOptions,
  },
}
