// eslint-disable-line unicorn/name-replacements -- Keep React's spelling of ref.
import type { Mutator } from 'mootant'

import { isComponentProperty } from './shared/is-component-property'
import { rejectOptions } from './shared/reject-options'
import { getUndefined } from './shared/get-undefined'

/**
 * Disconnects an element from the ref its parent passed to the component.
 */
// eslint-disable-next-line unicorn/name-replacements -- Match the mutator id.
export let forwardedRef: Mutator = {
  create(context) {
    return {
      JSXAttribute({ value, name }) {
        if (
          name.type !== 'JSXIdentifier' ||
          name.name !== 'ref' ||
          value?.type !== 'JSXExpressionContainer' ||
          !isComponentProperty(value.expression, 'ref', context)
        ) {
          return []
        }
        let node = context.syntax.unwrapParentheses(value.expression)
        return [{ text: getUndefined(context), node }]
      },
    }
  },
  meta: {
    description:
      'Leaves the ref that a component receives unattached to the element it renders.',
    url: 'https://react.mootant.org/mutators/forwarded-ref',
    validateOptions: rejectOptions,
  },
}
