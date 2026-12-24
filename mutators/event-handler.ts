import type {
  MutatorContext,
  Replacement,
  SkipNote,
  Mutator,
  Binding,
  AST,
} from 'mootant'

import type { LocalFunction } from './shared/get-local-function'

import { getFunctionRemoval, isExported } from './shared/get-function-removal'
import { replaceExpression } from './shared/replace-expression'
import { getLocalFunction } from './shared/get-local-function'
import { rejectOptions } from './shared/reject-options'
import { isBuiltInTag } from './shared/is-built-in-tag'
import { getUndefined } from './shared/get-undefined'
import { isReactCall } from './shared/is-react-call'
import { unwrapChain } from './shared/unwrap-chain'
import { isUsedOnce } from './shared/is-used-once'

/**
 * Leaves an element in place but disconnects its handler. A component gets an
 * empty function, since it may rely on the callback. A controlled field needs a
 * callable onChange or onInput so React does not warn about a read-only field.
 * A form gets an empty action, as Mootant's jsx-element writes there.
 */
export let eventHandler: Mutator = {
  create(context) {
    return {
      JSXAttribute({ value, name }, parent) {
        if (
          name.type !== 'JSXIdentifier' ||
          value?.type !== 'JSXExpressionContainer'
        ) {
          return []
        }
        let action = name.name === 'action' || name.name === 'formAction'
        if (!action && !/^on[A-Z]/u.test(name.name)) {
          return []
        }

        let handler = unwrapChain(value.expression, context)
        let skip: undefined | SkipNote
        if (handler.type === 'Identifier') {
          let binding = context.sourceCode.getBinding(handler)
          if (!binding && handler.name === 'undefined') {
            return []
          }
          let local = binding && getLocalHandler(binding, action, context)
          if (action && !local) {
            return []
          }
          if (local && local !== 'dispatch') {
            if (!action && isEmpty(local) && binding!.writes.length === 0) {
              skip = {
                reason: `${handler.name} is an empty function, so the handler already does nothing`,
                rule: 'empty-handler',
              }
            } else if (
              isUsedOnce(binding!, context) &&
              !isExported(binding!.declaration, context)
            ) {
              skip = getLocalSkip(handler.name, local, context)
            }
          }
        } else if (action || handler.type !== 'MemberExpression') {
          return []
        }

        let element = parent as AST.JSXOpeningElement
        let emptyAction = name.name === 'action' && isNativeForm(element)
        /**
         * Write an empty action inside any parentheses, as jsx-element does, so
         * that Mootant can drop one of the two copies as a duplicate.
         */
        let replacement: Replacement =
          emptyAction ?
            {
              node: context.syntax.unwrapParentheses(value.expression),
              text: "''",
            }
          : replaceExpression(
              value.expression,
              getReplacementText(element, name.name, context),
              context,
            )
        if (skip) {
          replacement.skip = skip
        }
        return [replacement]
      },
    }
  },
  meta: {
    description:
      'Leaves out an event handler, callback prop or form action passed by name.',
    url: 'https://react.mootant.org/mutators/event-handler',
    validateOptions: rejectOptions,
  },
}

/**
 * Removing a call such as event.preventDefault() can go unnoticed even when the
 * test checks the work of the handler. In strict, statement-removal also takes
 * out the call behind `void` or `await`.
 *
 * @param expression - Expression of the statement.
 * @param handler - Function that takes the event.
 * @param context - Mutator context of the file.
 * @returns Whether the statement calls a method of the first parameter.
 */
function callsEventMethod(
  expression: AST.Node,
  handler: LocalFunction,
  context: MutatorContext,
): boolean {
  let [first] = handler.params
  let event = first?.type === 'AssignmentPattern' ? first.left : first
  let call = unwrapChain(expression, context)
  while (
    call.type === 'AwaitExpression' ||
    (call.type === 'UnaryExpression' && call.operator === 'void')
  ) {
    call = unwrapChain(call.argument, context)
  }
  if (event?.type !== 'Identifier' || call.type !== 'CallExpression') {
    return false
  }
  let callee = unwrapChain(call.callee, context)
  return (
    callee.type === 'MemberExpression' &&
    context.sourceCode.getBinding(
      context.syntax.unwrapExpression(callee.object),
    )?.identifier === event
  )
}

/**
 * Finds a local function or the dispatch returned by useActionState. Actions
 * can also be URLs, so only direct function definitions and that dispatch
 * qualify. For event handlers, a function inside useCallback counts too.
 *
 * @param binding - Declaration of the name in the attribute.
 * @param action - Whether the attribute is action or formAction.
 * @param context - Mutator context of the file.
 * @returns The handler, 'dispatch' for a form dispatch, or null if unknown.
 */
function getLocalHandler(
  binding: Binding,
  action: boolean,
  context: MutatorContext,
): LocalFunction | 'dispatch' | null {
  let { declaration, identifier, kind } = binding
  if (
    action &&
    declaration.type === 'VariableDeclarator' &&
    (kind === 'let' || kind === 'const') &&
    declaration.init
  ) {
    let { init, id } = declaration
    let call = unwrapChain(init, context)
    if (call.type === 'CallExpression') {
      return (
          id.type === 'ArrayPattern' &&
            id.elements[1] === identifier &&
            isReactCall(call.callee, { names: ['useActionState'] }, context)
        ) ?
          'dispatch'
        : null
    }
  }
  return getLocalFunction(binding, context)
}

/**
 * Finds the first active removal that already takes work out of the handler.
 *
 * @param name - Name of the handler.
 * @param handler - Function used only by this attribute.
 * @param context - Mutator context of the file.
 * @returns The reason and core mutant for the skip, if any.
 */
function getLocalSkip(
  name: string,
  handler: LocalFunction,
  context: MutatorContext,
): undefined | SkipNote {
  let by = getFunctionRemoval(handler, context, expression =>
    callsEventMethod(expression, handler, context),
  )
  if (!by) {
    return undefined
  }
  return {
    reason:
      by.mutator === 'statement-removal' ?
        `${name} is used only here, and removing a statement of it already makes the handler skip that work`
      : `${name} is used only here, and returning undefined from it already makes the handler skip that work`,
    rule: 'local-handler',
    by,
  }
}

/**
 * Recognizes a function that does nothing, such as `() => {}`. An async
 * function or a generator returns an object that a component may use, and a
 * default value or a pattern in the parameters can run code.
 *
 * @param handler - Function behind the name in the attribute.
 * @returns Whether a call of the function has no effect and no result.
 */
function isEmpty(handler: LocalFunction): boolean {
  let body = handler.body!
  return (
    !handler.async &&
    !handler.generator &&
    handler.params.every(parameter => parameter.type === 'Identifier') &&
    body.type === 'BlockStatement' &&
    body.body.length === 0
  )
}

/**
 * Tells whether the handler reports edits of a native field. Without it, React
 * warns about a field whose value comes from an attribute or a spread.
 *
 * @param element - Opening tag that holds the handler.
 * @param handler - Name of the handler attribute.
 * @returns Whether the handler should become an empty function.
 */
function isFieldEdit(element: AST.JSXOpeningElement, handler: string): boolean {
  return (
    (handler === 'onChange' || handler === 'onInput') &&
    element.name.type === 'JSXIdentifier' &&
    ['textarea', 'select', 'input'].includes(element.name.name)
  )
}

/**
 * Picks the value that disconnects an attribute other than the action of a
 * native form. A component gets an empty function. With undefined, the code may
 * not type-check, or the component may crash or hide a control, and then the
 * mutant does not show that no test checks the callback. A submit button gets
 * undefined, because an empty formAction would also bypass the action of its
 * form.
 *
 * @param element - Opening tag that holds the attribute.
 * @param attribute - Name of the attribute.
 * @param context - Mutator context of the file.
 * @returns Text of the new value.
 */
function getReplacementText(
  element: AST.JSXOpeningElement,
  attribute: string,
  context: MutatorContext,
): string {
  if (!isBuiltInTag(element.name) || isFieldEdit(element, attribute)) {
    return '() => {}'
  }
  return getUndefined(context)
}

/**
 * Tells whether the tag is a native form, whose action becomes empty. With an
 * empty action, React submits the form to the current URL, as it does without
 * an action, and Mootant's jsx-element writes the same text.
 *
 * @param element - Opening tag that holds the attribute.
 * @returns Whether the tag is `<form>`.
 */
function isNativeForm(element: AST.JSXOpeningElement): boolean {
  return element.name.type === 'JSXIdentifier' && element.name.name === 'form'
}
