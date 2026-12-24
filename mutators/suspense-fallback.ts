import type { SkipNote, Mutator, AST } from 'mootant'

import { canShowFallback } from './shared/can-show-fallback'
import { isReactElement } from './shared/is-react-element'
import { createFallback } from './shared/create-fallback'
import { rejectOptions } from './shared/reject-options'

/**
 * Empties a Suspense fallback while leaving the content that loads in place. A
 * quoted fallback becomes an empty string.
 */
export let suspenseFallback: Mutator = {
  create(context) {
    /**
     * Recognizes both the current boundary and any nested boundaries.
     *
     * @param name - Name of the opening tag.
     * @returns Whether the tag refers to Suspense from React.
     */
    function isSuspense(name: AST.JSXElementName): boolean {
      return isReactElement(name, 'Suspense', context)
    }

    let fallback = createFallback(context)
    return {
      JSXElement(element) {
        let { openingElement } = element
        if (!isSuspense(openingElement.name)) {
          return []
        }
        let skip: undefined | SkipNote
        if (!canShowFallback(element, context, { isBoundary: isSuspense })) {
          skip = {
            reason:
              'nothing in the boundary can suspend outside a nested Suspense boundary, so this fallback never shows',
            rule: 'no-suspending-child',
          }
        }
        let empty = fallback(openingElement, 'suspense', skip)
        return empty ? [empty] : []
      },
    }
  },
  meta: {
    description:
      'Shows nothing in place of the fallback of a Suspense boundary.',
    url: 'https://react.mootant.org/mutators/suspense-fallback',
    validateOptions: rejectOptions,
  },
}
