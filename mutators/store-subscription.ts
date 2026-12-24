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
import { getPropertyName, isReactCall } from './shared/is-react-call'
import { getLocalFunction } from './shared/get-local-function'
import { rejectOptions } from './shared/reject-options'
import { unwrapChain } from './shared/unwrap-chain'
import { isUsedOnce } from './shared/is-used-once'
import { walk } from './shared/walk'

/**
 * Subscribe function that this file declares and nothing reassigns.
 */
interface LocalSubscribe {
  /**
   * Function that React calls to subscribe.
   */
  callback: LocalFunction

  /**
   * Whether other code may call the function too: the file uses it again or
   * exports it.
   */
  shared: boolean

  /**
   * Name of the function in skip reasons, such as `store.subscribe`.
   */
  name: string
}

/**
 * Property of an object literal, as opposed to a spread.
 */
type ObjectProperty = AST.ObjectMethodProperty | AST.ObjectProperty

/**
 * Keeps the initial snapshot and returns an empty cleanup without subscribing.
 */
export let storeSubscription: Mutator = {
  create(context) {
    let { syntax } = context
    return {
      CallExpression(call) {
        let { callee } = call
        let argument = call.arguments[0]!
        if (
          call.arguments.length < 2 ||
          argument.type === 'SpreadElement' ||
          !isReactCall(callee, { names: ['useSyncExternalStore'] }, context)
        ) {
          return []
        }

        let subscribe = unwrapChain(argument, context)
        if (
          subscribe.type !== 'Identifier' &&
          subscribe.type !== 'MemberExpression' &&
          !isBoundMethod(subscribe, context)
        ) {
          return []
        }
        let replacement: Replacement = {
          /**
           * Include the whole optional chain and any TypeScript wrappers.
           */
          node: syntax.unwrapParentheses(argument),
          text: '() => () => {}',
        }
        let skip = getSkip(subscribe, context)
        if (skip) {
          replacement.skip = skip
        }
        return [replacement]
      },
    }
  },
  meta: {
    description:
      'Passes useSyncExternalStore a subscribe function that never subscribes, so the component misses store changes.',
    url: 'https://react.mootant.org/mutators/store-subscription',
    validateOptions: rejectOptions,
  },
}

/**
 * Finds a method of a private object literal that only this call reads. Other
 * code could reach the method through an export, the whole object, a key the
 * file does not name, or `this` in another method.
 *
 * @param member - Member passed as subscribe, such as `store.subscribe`.
 * @param context - Mutator context of the file.
 * @returns The method, or null when other code may call or replace it.
 */
function getStoreMethod(
  member: AST.MemberExpression,
  context: MutatorContext,
): LocalSubscribe | null {
  let { sourceCode, syntax } = context
  let object = syntax.unwrapExpression(member.object)
  let key = getPropertyName(member)
  if (key === null || object.type !== 'Identifier') {
    return null
  }
  let binding = sourceCode.getBinding(object)
  if (!binding || !readsKeyOnce(binding, key, context)) {
    return null
  }
  let { declaration, identifier, kind } = binding
  if (
    declaration.type !== 'VariableDeclarator' ||
    (kind !== 'let' && kind !== 'const') ||
    declaration.id !== identifier ||
    !declaration.init ||
    isExported(declaration, context)
  ) {
    return null
  }
  let store = syntax.unwrapExpression(declaration.init)
  let callback =
    store.type === 'ObjectExpression' ? getMethod(store, key, context) : null
  return callback && { name: `${object.name}.${key}`, shared: false, callback }
}

/**
 * Skips the mutant when the subscribe function of this file already subscribes
 * to nothing, or when a core mutant already removes work from its only use.
 *
 * @param subscribe - Unwrapped subscription argument.
 * @param context - Mutator context of the file.
 * @returns The reason and rule of the skip, if any.
 */
function getSkip(
  subscribe: AST.Node,
  context: MutatorContext,
): undefined | SkipNote {
  let local = getLocalSubscribe(subscribe, context)
  if (!local) {
    return undefined
  }
  let { callback, shared, name } = local
  if (returnsEmptyFunction(callback, context)) {
    return {
      reason: `${name} only returns an empty cleanup, so it already subscribes to nothing`,
      rule: 'empty-subscribe',
    }
  }
  let by = shared ? null : getFunctionRemoval(callback, context)
  if (!by) {
    return undefined
  }
  return {
    reason:
      by.mutator === 'statement-removal' ?
        `${name} is used only here, and removing a statement of it already makes the component miss store changes`
      : `${name} is used only here, and returning undefined from it already makes the component miss store changes`,
    rule: 'local-subscribe',
    by,
  }
}

/**
 * Recognizes a subscribe function that only returns an empty cleanup, as in the
 * hydration check `useSyncExternalStore(subscribe, () => true, () => false)`.
 * React calls it with a listener and later calls the cleanup without arguments,
 * so plain parameters cannot run code.
 *
 * @param callback - Function passed as subscribe.
 * @param context - Mutator context of the file.
 * @returns Whether calling it does nothing but return an empty function.
 */
function returnsEmptyFunction(
  callback: LocalFunction,
  context: MutatorContext,
): boolean {
  let body = callback.body!
  let result: AST.Node | null = body
  if (body.type === 'BlockStatement') {
    let [statement, ...rest] = body.body
    result =
      statement?.type === 'ReturnStatement' && rest.length === 0 ?
        statement.argument
      : null
  }
  let cleanup = result && context.syntax.unwrapExpression(result)
  return (
    !callback.async &&
    !callback.generator &&
    callback.params.every(parameter => parameter.type === 'Identifier') &&
    (cleanup?.type === 'ArrowFunctionExpression' ||
      cleanup?.type === 'FunctionExpression') &&
    cleanup.params.length === 0 &&
    cleanup.body?.type === 'BlockStatement' &&
    cleanup.body.body.length === 0
  )
}

/**
 * Finds the function stored under a key of an object literal. The last property
 * with the key wins. A spread or a computed key may hide it.
 *
 * @param store - Object literal declared in this file.
 * @param key - Key that the call reads.
 * @param context - Mutator context of the file.
 * @returns The function under the key, or null.
 */
function getMethod(
  store: AST.ObjectExpression,
  key: string,
  context: MutatorContext,
): LocalFunction | null {
  let properties = store.properties.filter(
    property => property.type === 'Property',
  )
  if (
    properties.length < store.properties.length ||
    properties.some(property => getKeyName(property) === null) ||
    usesThis(store)
  ) {
    return null
  }
  let property = properties.findLast(item => getKeyName(item) === key)
  let value =
    property?.kind === 'init' ?
      context.syntax.unwrapExpression(property.value)
    : null
  return (
      value?.type === 'ArrowFunctionExpression' ||
        value?.type === 'FunctionExpression'
    ) ?
      value
    : null
}

/**
 * Checks that each use of an object reads a key the code names, and that no
 * other use reads this key. Any other use may pass the whole object along.
 *
 * @param binding - Declaration of the object.
 * @param key - Key that the call reads.
 * @param context - Mutator context of the file.
 * @returns Whether the call is the only code that reads the key.
 */
function readsKeyOnce(
  binding: Binding,
  key: string,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  let reads = 0
  for (let reference of binding.references) {
    let slot =
      syntax.isRuntimeNode(reference) ? syntax.getContextSlot(reference) : null
    let read =
      slot?.parent?.type === 'MemberExpression' && slot.key === 'object' ?
        getPropertyName(slot.parent)
      : null
    if (read === null || (read === key && ++reads > 1)) {
      return false
    }
  }
  return true
}

/**
 * Resolves a name to its function. A function shared by multiple calls can lose
 * just one of its subscriptions, and another module can call an exported one.
 * TypeScript does not emit an ambient declaration such as `declare const`, so
 * its initializer is not the function that runs.
 *
 * @param binding - Declaration of the name passed as subscribe.
 * @param name - Text of the name for skip reasons.
 * @param context - Mutator context of the file.
 * @returns The function, or null for other values, ambient declarations and
 *   reassigned names.
 */
function getNamedFunction(
  binding: Binding,
  name: string,
  context: MutatorContext,
): LocalSubscribe | null {
  let { declaration, writes } = binding
  let callback = getLocalFunction(binding, context)
  if (
    !callback ||
    writes.length > 0 ||
    !context.syntax.isRuntimeNode(declaration)
  ) {
    return null
  }
  return {
    shared: !isUsedOnce(binding, context) || isExported(declaration, context),
    callback,
    name,
  }
}

/**
 * Finds the function behind a name or a member of an object in this file.
 *
 * @param subscribe - Unwrapped subscription argument.
 * @param context - Mutator context of the file.
 * @returns The function, or null when the file does not show it.
 */
function getLocalSubscribe(
  subscribe: AST.Node,
  context: MutatorContext,
): LocalSubscribe | null {
  if (subscribe.type === 'Identifier') {
    let binding = context.sourceCode.getBinding(subscribe)
    return binding && getNamedFunction(binding, subscribe.name, context)
  }
  return subscribe.type === 'MemberExpression' ?
      getStoreMethod(subscribe, context)
    : null
}

/**
 * Recognizes a store method bound to a receiver.
 *
 * @param node - Unwrapped subscription argument.
 * @param context - Mutator context of the file.
 * @returns Whether the argument is a call such as store.subscribe.bind(store).
 */
function isBoundMethod(node: AST.Node, context: MutatorContext): boolean {
  if (node.type !== 'CallExpression') {
    return false
  }
  let callee = unwrapChain(node.callee, context)
  return (
    callee.type === 'MemberExpression' &&
    getPropertyName(callee) === 'bind' &&
    unwrapChain(callee.object, context).type === 'MemberExpression'
  )
}

/**
 * Reads the key of a property written as a name or a string.
 *
 * @param property - Property of an object literal.
 * @returns The key, or null when the syntax does not tell it.
 */
function getKeyName(property: ObjectProperty): string | null {
  let { computed, key } = property
  if (!computed && key.type === 'Identifier') {
    return key.name
  }
  return key.type === 'Literal' && typeof key.value === 'string' ?
      key.value
    : null
}

/**
 * Looks for `this`, through which the methods of an object reach each other.
 *
 * @param node - Object literal.
 * @returns Whether `this` appears anywhere inside.
 */
function usesThis(node: AST.Node): boolean {
  let found = false
  walk(node, child => {
    found ||= child.type === 'ThisExpression'
    return !found
  })
  return found
}
