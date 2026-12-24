import type { Mutator } from 'mootant'

import { getCallTarget } from './shared/get-call-target'
import { rejectOptions } from './shared/reject-options'
import { isReactCall } from './shared/is-react-call'

/**
 * Runs the inline callback immediately but lets React batch its updates.
 */
export let flushSync: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      CallExpression(call) {
        if (
          call.arguments.length !== 1 ||
          !isReactCall(
            call.callee,
            { names: ['flushSync'], source: 'react-dom' },
            context,
          )
        ) {
          return []
        }
        let argument = call.arguments[0]!
        let callback = syntax.unwrapExpression(argument)
        if (
          callback.type !== 'ArrowFunctionExpression' &&
          callback.type !== 'FunctionExpression'
        ) {
          return []
        }
        let node = getCallTarget(call, context)
        return node ?
            [{ text: `(${sourceCode.getText(argument)})()`, node }]
          : []
      },
    }
  },
  meta: {
    description:
      'Runs the callback of flushSync without flushing its updates, so the code after it sees the old DOM.',
    url: 'https://react.mootant.org/mutators/flush-sync',
    validateOptions: rejectOptions,
  },
}
