import type { Mutator } from 'mootant'

import { getCallTarget } from './shared/get-call-target'
import { rejectOptions } from './shared/reject-options'
import { isReactCall } from './shared/is-react-call'

/**
 * Gives every instance of a component the same id at one useId call site.
 */
export let useId: Mutator = {
  create(context) {
    return {
      CallExpression(call) {
        if (
          call.arguments.length > 0 ||
          !isReactCall(call.callee, { names: ['useId'] }, context)
        ) {
          return []
        }
        let node = getCallTarget(call, context)
        return node ? [{ text: "'id'", node }] : []
      },
    }
  },
  meta: {
    description:
      'Replaces the id from useId with one fixed id, so all instances of a component share it.',
    url: 'https://react.mootant.org/mutators/use-id',
    validateOptions: rejectOptions,
  },
}
