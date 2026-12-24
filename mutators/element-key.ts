import type {
  MutatorContext,
  Replacement,
  SourceCode,
  SkipNote,
  Binding,
  Mutator,
  AST,
} from 'mootant'

import type { ListCallback } from './shared/get-list-callback'

import { getListCallback, getListMethod } from './shared/get-list-callback'
import { replaceExpression } from './shared/replace-expression'
import { getElementState } from './shared/get-element-state'
import { isReactElement } from './shared/is-react-element'
import { isBuiltInTag } from './shared/is-built-in-tag'
import { isSimpleTest } from './shared/is-simple-test'
import { getUndefined } from './shared/get-undefined'
import { isReactCall } from './shared/is-react-call'
import { isGlobalAt } from './shared/is-global-at'
import { isShadowed } from './shared/is-shadowed'
import { walk } from './shared/walk'

/**
 * Array methods that add, remove or move items in place.
 */
const MUTATING_METHODS = new Set([
  'copyWithin',
  'reverse',
  'unshift',
  'splice',
  'shift',
  'fill',
  'push',
  'sort',
  'pop',
])

/**
 * A key and the code that determines how React uses it.
 */
interface Key {
  /**
   * Element with the key.
   */
  element: AST.JSXElement

  /**
   * How the key depends on the index of its list callback, if on nothing else.
   */
  form: IndexForm | null

  /**
   * Enclosing list callback, or null for a reset key.
   */
  list: ListItem | null

  /**
   * Expression inside the braces, through wrappers.
   */
  expression: AST.Node
}

/**
 * An inline list callback and the parameters usable for its index change.
 */
interface ListItem {
  /**
   * Parameters after accounting for TypeScript and reassignment.
   */
  parameters: ListCallback['params']
  /**
   * Callback returning the element.
   */
  callback: ListCallback
}

/**
 * Which list items to consider when the file cannot show their state.
 */
interface ElementKeyOptions {
  /**
   * Include components from other files with `all`.
   */
  components: 'local' | 'all'
}

/**
 * Keys that an item may have: the constant text of a key built from the index
 * or of a constant key, without the digits and minus signs that numbers add, no
 * key at all, or any key.
 */
type KeyPattern = { text: string } | 'missing' | 'any'

/**
 * How a key depends on the callback index alone: the index itself, its string,
 * or another value that differs for every index.
 */
type IndexForm = 'derived' | 'index' | 'same'

/**
 * Uses an index key for list items and removes a reset key elsewhere. A list
 * with index keys avoids React's warning about missing keys.
 */
export let elementKey: Mutator<ElementKeyOptions> = {
  create(context) {
    let { sourceCode, syntax } = context
    return {
      JSXAttribute({ value, name }, parent) {
        if (
          name.type !== 'JSXIdentifier' ||
          name.name !== 'key' ||
          value?.type !== 'JSXExpressionContainer'
        ) {
          return []
        }
        let expression = syntax.unwrapExpression(value.expression)
        if (
          expression.type === 'JSXEmptyExpression' ||
          (expression.type === 'Identifier' &&
            expression.name === 'undefined' &&
            !sourceCode.getBinding(expression))
        ) {
          return []
        }

        let element = sourceCode.getParent(parent!) as AST.JSXElement
        let callback = getListCallback(element, context)
        if (callback === 'array') {
          return []
        }
        let list = callback && {
          parameters: getListParameters(callback, sourceCode),
          callback,
        }
        let form = list && getIndexForm(expression, list, context)
        let skip = getKeySkip({ expression, element, form, list }, context)
        let replacement =
          list && form !== 'index' ?
            replaceWithIndex(list, value.expression, context)
          : replaceExpression(value.expression, getUndefined(context), context)
        if (skip) {
          replacement.skip = skip
        }
        return [replacement]
      },
    }
  },
  meta: {
    description:
      'Makes React match a keyed JSX element by its position, as an index key or a missing key does.',
    url: 'https://react.mootant.org/mutators/element-key',
    defaultOptions: { components: 'local' },
    validateOptions: checkOptions,
  },
}

/**
 * Checks for a key that already matches the items by position, core mutants
 * that make keys equal, subtrees where a different key is unlikely to affect
 * the rendered result, and lists that never change.
 *
 * @param key - Key and its position.
 * @param context - Mutator context of the file.
 * @returns The first matching rule, if any.
 */
function getKeySkip(
  key: Key,
  context: MutatorContext<ElementKeyOptions>,
): undefined | SkipNote {
  let { expression, element, form, list } = key
  let { sourceCode, syntax } = context
  let index = list && form && getIndexSkip(key, context)
  if (index) {
    return index
  }
  if (
    ((expression.type === 'Literal' && typeof expression.value === 'string') ||
      (expression.type === 'TemplateLiteral' &&
        expression.quasis.some(part => part.value.cooked !== '') &&
        expression.expressions.every(part => isPlainRead(part, context)))) &&
    context.isActive('string-literal', expression)
  ) {
    return {
      reason:
        'the built-in string-literal mutant empties the key, which also matches the elements by position',
      by: { mutator: 'string-literal', node: expression },
      rule: 'equal-keys',
    }
  }
  if (
    expression.type === 'ConditionalExpression' &&
    (getConstantKey(syntax.unwrapExpression(expression.consequent)) !==
      undefined ||
      getConstantKey(syntax.unwrapExpression(expression.alternate)) !==
        undefined)
  ) {
    let test = syntax.unwrapParentheses(expression.test)
    if (isSimpleTest(test, context) && context.isActive('condition', test)) {
      return {
        reason: `the built-in condition mutant at ${sourceCode.getText(test)} makes the key constant, which also matches the elements by position`,
        by: { mutator: 'condition', node: test },
        rule: 'equal-keys',
      }
    }
  }
  let state = getElementState(element, context, list ? 'key' : 'reset')
  if (
    list &&
    state === 'opaque' &&
    context.options.components === 'local' &&
    getElementState(element, context, 'visible') === 'stateless'
  ) {
    return {
      reason:
        'the list item is a component that the mutator cannot look into, and it may hold no state',
      rule: 'opaque-component',
    }
  }
  if (state === 'stateless') {
    return {
      reason:
        'the element holds no state, ref or component, so React renders the same DOM by position',
      rule: 'stateless-element',
    }
  }
  if (list && isConstantList(key, state === 'opaque', context)) {
    return {
      reason:
        'the list never changes, so React matches the same elements by position',
      rule: 'constant-list',
    }
  }
  return undefined
}

/**
 * Follows the list through operators that pass it on unchanged, to a JSX child,
 * a return or a variable. Testing it, reading its length or dropping it leaves
 * it alone. A plain element of an array stays an array of its own, which React
 * renders as a fragment. A return outside a function, which a CommonJS file
 * allows, gives the list to no component. Any other use may combine it with
 * other children.
 *
 * @param node - The list, or an expression that passes it on.
 * @param context - Mutator context of the file.
 * @param seen - Expressions already followed.
 * @returns Whether React gets the list as an array of its own.
 */
function isRenderedValue(
  node: AST.Node,
  context: MutatorContext,
  seen: Set<AST.Node>,
): boolean {
  let { sourceCode, syntax } = context
  let value = node
  let { parent, key } = syntax.getContextSlot(value)
  while (
    parent?.type === 'ChainExpression' ||
    parent?.type === 'ArrayExpression' ||
    (key !== 'test' && parent?.type === 'ConditionalExpression') ||
    (parent?.type === 'LogicalExpression' &&
      (key === 'right' || parent.operator !== '&&'))
  ) {
    value = parent
    ;({ parent, key } = syntax.getContextSlot(value))
  }
  if (seen.has(value)) {
    return true
  }
  seen.add(value)
  switch (parent?.type) {
    case 'ArrowFunctionExpression':
      return isRenderedResult(parent, context, seen)
    case 'JSXExpressionContainer':
      return sourceCode.getParent(parent)!.type !== 'JSXAttribute'
    case 'ConditionalExpression':
    case 'ExpressionStatement':
    case 'LogicalExpression':
    case 'UnaryExpression':
    case 'IfStatement':
      return true
    case 'VariableDeclarator':
      return isRenderedVariable(parent, context, seen)
    case 'MemberExpression':
      return (
        key === 'object' &&
        !parent.computed &&
        parent.property.type === 'Identifier' &&
        parent.property.name === 'length'
      )
    case 'ReturnStatement': {
      let outer = syntax.getEnclosingFunction(parent)
      return !!outer && isRenderedResult(outer, context, seen)
    }
    default:
      return false
  }
}

/**
 * Follows a returned list to where the result of the function goes. The flatMap
 * method spreads the result of its callback into the list, map keeps it as a
 * nested array and useMemo passes it on. No call of a named function may
 * combine its result with other children, and neither may a list method that
 * gets the function by name. An export, an export specifier too, sends the
 * function out of the file, where a call may do so. React renders what a
 * component returns as is, wherever its file is.
 *
 * @param outer - Function that returns the list.
 * @param context - Mutator context of the file.
 * @param seen - Expressions already followed.
 * @returns Whether React gets the list as an array of its own.
 */
function isRenderedResult(
  outer: ListCallback,
  context: MutatorContext,
  seen: Set<AST.Node>,
): boolean {
  let { sourceCode, syntax } = context
  let { parent, index, key } = syntax.getContextSlot(outer)
  let method = getListMethod(outer, context)
  if (method) {
    return method !== 'flatMap' && isRenderedValue(parent!, context, seen)
  }
  if (
    index === 0 &&
    parent?.type === 'CallExpression' &&
    isReactCall(parent.callee, { names: ['useMemo'] }, context)
  ) {
    return isRenderedValue(parent, context, seen)
  }
  let declarator =
    key === 'init' && parent?.type === 'VariableDeclarator' ? parent : null
  let name = declarator ? declarator.id : outer.id
  if (name?.type === 'Identifier' && /^[A-Z]/u.test(name.name)) {
    return true
  }
  if (
    isExport(
      declarator ?
        sourceCode.getParent(sourceCode.getParent(declarator)!)
      : parent,
    )
  ) {
    return false
  }
  let binding = name?.type === 'Identifier' && sourceCode.getBinding(name)
  return (
    !binding ||
    binding.references.every(reference => {
      if (!syntax.isRuntimeNode(reference)) {
        return false
      }
      let use = syntax.getContextSlot(reference)
      let list = getListMethod(reference, context)
      if (!list && use.key !== 'callee') {
        return !isExport(use.parent)
      }
      return list !== 'flatMap' && isRenderedValue(use.parent!, context, seen)
    })
  )
}

/**
 * Recognizes a list with the same items in every render. Each item keeps both
 * its position and its key, so the index tells the items apart as well. The key
 * may read only the item, because any other value may change. No other element
 * of the same type may take the place of an item, from another return of the
 * callback or instead of the list, because it may share the key of that item
 * but not its index. An array or a fragment instead of the list may hold such
 * an element. A component may read the keys of its own items, as tabs and menus
 * do, so an item from another file counts only outside components.
 *
 * @param key - List item and its key.
 * @param opaque - Whether the item is a component from another file.
 * @param context - Mutator context of the file.
 * @returns Whether the list never changes and only React reads its keys.
 */
function isConstantList(
  key: Key,
  opaque: boolean,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let { expression, element } = key
  let list = key.list!
  let call = syntax.getContextSlot(list.callback).parent!
  let method =
    call.type === 'CallExpression' && syntax.unwrapExpression(call.callee)
  if (
    !method ||
    method.type !== 'MemberExpression' ||
    !isConstantArray(method.object, context)
  ) {
    return false
  }
  let read = expression
  while (read.type === 'MemberExpression' && !read.computed) {
    read = syntax.unwrapExpression(read.object)
  }
  let binding = sourceCode.getBinding(read)
  let { spreads, items } = getReturnedItems(list, context)
  let place = getPlace(call, context)
  return (
    binding !== null &&
    binding.declaration === list.parameters[0] &&
    !spreads &&
    items.every(
      item => item === element || getItemPattern(item, key, context) === null,
    ) &&
    place !== null &&
    (place.host.type === 'JSXFragment' ||
      (place.host.type === 'JSXElement' &&
        (!opaque || isBuiltInTag(place.host.openingElement.name)))) &&
    place.rivals.every(
      rival =>
        rival.type !== 'ArrayExpression' &&
        rival.type !== 'JSXFragment' &&
        getItemPattern(rival, key, context) === null,
    )
  )
}

/**
 * A key built from the index alone matches each item by its position, as long
 * as React gets the items as an array of their own and no other item of the
 * callback can share a key with this one before or after the change. The string
 * of the index is the very key that React makes of the index, so only that skip
 * is certain. Removing the index rests on the same guesses as a derived key,
 * and React warns about the missing key.
 *
 * @param key - List item with a key from the index.
 * @param context - Mutator context of the file.
 * @returns The index rule, if it applies.
 */
function getIndexSkip(key: Key, context: MutatorContext): undefined | SkipNote {
  let { expression, element } = key
  let form = key.form!
  let list = key.list!
  let index = getIndexName(list, expression, context)
  if (form === 'same' && index) {
    return {
      reason:
        'the key is the index as a string, and React turns every key into a string',
      rule: 'index-key',
    }
  }
  let before = getPattern(getKeyText(expression, list, context))
  let after: KeyPattern = index && form !== 'index' ? getPattern('') : 'missing'
  let { spreads, items } = getReturnedItems(list, context)
  if (
    spreads ||
    !isRenderedAlone(list.callback, context) ||
    items.some(item => {
      let pattern = item === element ? null : getItemPattern(item, key, context)
      return (
        pattern !== null &&
        (canEqual(before, pattern) || canEqual(after, pattern))
      )
    })
  ) {
    return undefined
  }
  if (form === 'derived') {
    return {
      reason:
        'the key is built from the index alone, so React already matches the elements by position',
      rule: 'index-derived-key',
    }
  }
  return {
    reason:
      'the key is already the index, which React uses for an element without a key',
    rule: 'index-key',
    heuristic: true,
  }
}

/**
 * Reuses the index parameter or adds one without hiding names in the callback.
 * The key remains the focus even when the callback needs to change too. An
 * index next to an item with a type gets a type as well, because TypeScript
 * infers none for a list of type any. Oxc reports optional: true for item?: T
 * even though its declaration types the flag as false. A required index cannot
 * follow that parameter.
 *
 * @param list - Callback returning the element and its runtime parameters.
 * @param key - Key expression as written.
 * @param context - Mutator context of the file.
 * @returns The index mutation, or a missing key if no index can be used.
 */
function replaceWithIndex(
  list: ListItem,
  key: AST.Node,
  context: MutatorContext,
): Replacement {
  let { parameters, callback } = list
  let [item, index] = parameters
  if (index?.type === 'Identifier') {
    return replaceExpression(
      key,
      getIndexName(list, key, context) ?? getUndefined(context),
      context,
    )
  }
  let { sourceCode } = context
  if (
    item &&
    !index &&
    item.type !== 'RestElement' &&
    item.type !== 'TSParameterProperty' &&
    !(item as { optional?: boolean }).optional
  ) {
    let name = getFreeName(callback, sourceCode)
    if (name) {
      let { start, end } = item
      let pattern = item.type === 'AssignmentPattern' ? item.left : item
      let added = pattern.typeAnnotation ? `${name}: number` : name
      let parameter = sourceCode.getText(item)
      let wrapped = hasParameterList(callback.start, start, sourceCode)
      let text = wrapped ? `${parameter}, ${added}` : `(${parameter}, ${added})`
      let focus = { start: key.start, end: key.end, text: name }
      return {
        text: sourceCode.editText(callback, [{ start, text, end }, focus]),
        node: callback,
        focus,
      }
    }
  }
  return replaceExpression(key, getUndefined(context), context)
}

/**
 * Joins the constant text of a key built from the index, in order.
 *
 * @param node - Key expression or a part of it, with an index form.
 * @param list - Callback returning the element.
 * @param context - Mutator context of the file.
 * @returns The text around the index and the numbers.
 */
function getKeyText(
  node: AST.Node,
  list: ListItem,
  context: MutatorContext,
): string {
  let { sourceCode, syntax } = context
  let value = syntax.unwrapExpression(node)
  while (value.type === 'CallExpression' || value.type === 'Identifier') {
    let next: AST.Node | null
    if (value.type === 'CallExpression') {
      let callee = syntax.unwrapExpression(value.callee)
      next =
        callee.type === 'MemberExpression' ? callee.object : value.arguments[0]!
    } else {
      let binding = sourceCode.getBinding(value)
      next = binding && getInitializer(binding, value, context)
    }
    if (!next) {
      return ''
    }
    value = syntax.unwrapExpression(next)
  }
  switch (value.type) {
    case 'BinaryExpression':
      return (
        getKeyText(value.left, list, context) +
        getKeyText(value.right, list, context)
      )
    case 'TemplateLiteral': {
      let [head, tail] = value.quasis.map(quasi => quasi.value.cooked)
      return [
        head,
        getKeyText(value.expressions[0]!, list, context),
        tail,
      ].join('')
    }
    default:
      return value.type === 'Literal' && typeof value.value === 'string' ?
          value.value
        : ''
  }
}

/**
 * Another item with the same tag keeps the state when it takes the place of
 * this one, as long as their keys are equal. Text, numbers and functions are
 * never such an item, while a call or a variable may give one. A fragment and a
 * nested array are React fragments without a key.
 *
 * @param item - Another possible item of the callback.
 * @param key - List item with a key from the index.
 * @param context - Mutator context of the file.
 * @returns The keys that the item may have, or null if it cannot match.
 */
function getItemPattern(
  item: AST.Node,
  { element, list }: Key,
  context: MutatorContext,
): KeyPattern | null {
  let { sourceCode } = context
  let { name } = element.openingElement
  switch (item.type) {
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
    case 'BinaryExpression':
    case 'ObjectExpression':
    case 'UpdateExpression':
    case 'ClassExpression':
    case 'TemplateLiteral':
    case 'UnaryExpression':
    case 'Literal':
      return null
    case 'ArrayExpression':
    case 'JSXFragment':
      return isReactElement(name, 'Fragment', context) ? 'missing' : null
    case 'JSXElement':
      return (
          sourceCode.getText(item.openingElement.name) ===
            sourceCode.getText(name)
        ) ?
          getElementPattern(item, list!, context)
        : null
    case 'Identifier':
      return item.name === 'undefined' && !sourceCode.getBinding(item) ?
          null
        : 'any'
    default:
      return 'any'
  }
}

/**
 * A spread may pass any key. A quoted key is constant.
 *
 * @param element - Item with the same type.
 * @param list - Callback returning the item.
 * @param context - Mutator context of the file.
 * @returns The keys that the item may have.
 */
function getElementPattern(
  element: AST.JSXElement,
  list: ListItem,
  context: MutatorContext,
): KeyPattern {
  let { sourceCode, syntax } = context
  let attribute = findKeyAttribute(element)
  if (
    element.openingElement.attributes.some(
      part => part.type === 'JSXSpreadAttribute',
    )
  ) {
    return 'any'
  }
  if (!attribute) {
    return 'missing'
  }
  let { value } = attribute
  if (value?.type !== 'JSXExpressionContainer') {
    return value?.type === 'Literal' ? getPattern(value.value) : 'any'
  }
  let expression = syntax.unwrapExpression(value.expression)
  if (
    expression.type === 'Identifier' &&
    expression.name === 'undefined' &&
    !sourceCode.getBinding(expression)
  ) {
    return 'missing'
  }
  let constant = getConstantKey(expression)
  if (constant !== undefined) {
    return getPattern(constant)
  }
  return getIndexForm(expression, list, context) ?
      getPattern(getKeyText(expression, list, context))
    : 'any'
}

/**
 * Recognizes an array that is the same in every render: literals in place, or
 * an array at the top level of the file that the file only reads.
 *
 * @param node - Receiver of the list method.
 * @param context - Mutator context of the file.
 * @returns Whether the array never changes.
 */
function isConstantArray(node: AST.Node, context: MutatorContext): boolean {
  let { sourceCode, syntax, hints } = context
  let array = syntax.unwrapExpression(node)
  if (array.type === 'ArrayExpression') {
    return array.elements.every(element => element?.type === 'Literal')
  }
  let binding = sourceCode.getBinding(array)
  return (
    binding?.scope === sourceCode.program &&
    binding.writes.length === 0 &&
    hints.isOnly(array, ['array']) &&
    !binding.references
      .filter(reference => syntax.isRuntimeNode(reference))
      .some(reference => {
        let member = sourceCode.getParent(reference)!
        let use = sourceCode.getParent(member)!
        return (
          member.type === 'MemberExpression' &&
          (MUTATING_METHODS.has(sourceCode.getText(member.property)) ||
            (use.type === 'AssignmentExpression' && use.left === member))
        )
      })
  )
}

/**
 * Adding a whole number or joining constant text keeps the keys of different
 * indexes apart. Subtraction needs a number on both sides.
 *
 * @param sum - Binary expression in the key.
 * @param list - Callback returning the element.
 * @param context - Mutator context of the file.
 * @returns How the result depends on the index, or null.
 */
function getSumForm(
  sum: AST.PrivateInExpression | AST.BinaryExpression,
  list: ListItem,
  context: MutatorContext,
): IndexForm | null {
  let { operator, right, left } = sum
  if (operator !== '+' && operator !== '-') {
    return null
  }
  let form = getIndexForm(left, list, context)
  let other: AST.Node = right
  if (!form) {
    form = getIndexForm(right, list, context)
    other = left
  }
  let constant = context.syntax.unwrapExpression(other)
  if (!form || constant.type !== 'Literal') {
    return null
  }
  let { value } = constant
  if (typeof value === 'number') {
    return (
        Number.isSafeInteger(value) && (operator === '+' || form === 'index')
      ) ?
        'derived'
      : null
  }
  if (typeof value === 'string' && operator === '+') {
    return value === '' && form !== 'derived' ? 'same' : 'derived'
  }
  return null
}

/**
 * Follows a key built from the callback index alone through conversions to a
 * string, constant text, whole numbers and local constants. Each such key
 * differs for every index, so React matches the elements by position as it does
 * with the index.
 *
 * @param node - Key expression or a part of it.
 * @param list - Callback returning the element.
 * @param context - Mutator context of the file.
 * @returns How the value depends on the index, or null if it may depend on
 *   something else.
 */
function getIndexForm(
  node: AST.Node,
  list: ListItem,
  context: MutatorContext,
): IndexForm | null {
  let { sourceCode, syntax } = context
  let [, index] = list.parameters
  if (index?.type !== 'Identifier') {
    return null
  }
  let value = syntax.unwrapExpression(node)
  switch (value.type) {
    case 'BinaryExpression':
      return getSumForm(value, list, context)
    case 'TemplateLiteral':
      return getTemplateForm(value, list, context)
    case 'CallExpression':
      return getConversionForm(value, list, context)
    case 'Identifier': {
      let binding = sourceCode.getBinding(value)
      if (binding?.identifier === index) {
        return 'index'
      }
      let init = binding && getInitializer(binding, value, context)
      return init ? getIndexForm(init, list, context) : null
    }
    default:
      return null
  }
}

/**
 * `String(value)` and `value.toString()` give the string that React makes of
 * the key anyway.
 *
 * @param call - Call in the key.
 * @param list - Callback returning the element.
 * @param context - Mutator context of the file.
 * @returns How the converted value depends on the index, or null.
 */
function getConversionForm(
  call: AST.CallExpression,
  list: ListItem,
  context: MutatorContext,
): IndexForm | null {
  let { syntax } = context
  let callee = syntax.unwrapExpression(call.callee)
  let [value, ...rest] = call.arguments
  let converted: AST.Node | null = null
  if (
    !value &&
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'toString'
  ) {
    converted = callee.object
  } else if (
    value &&
    rest.length === 0 &&
    value.type !== 'SpreadElement' &&
    callee.type === 'Identifier' &&
    callee.name === 'String' &&
    isGlobalAt('String', callee, context)
  ) {
    converted = value
  }
  let form = converted && getIndexForm(converted, list, context)
  return form === 'index' ? 'same' : form
}

/**
 * Mirrors the reads that string-literal discards when emptying a template. A
 * call in a chain or a computed key keeps the interpolation in the result, so
 * that change may still preserve every item's identity.
 *
 * @param node - Interpolated expression or a computed member key.
 * @param context - Mutator context of the file.
 * @returns Whether the whole expression is a plain read.
 */
function isPlainRead(node: AST.Node, context: MutatorContext): boolean {
  let { syntax } = context
  let value = syntax.unwrapExpression(node)
  while (
    value.type === 'MemberExpression' ||
    value.type === 'ChainExpression'
  ) {
    if (value.type === 'ChainExpression') {
      value = syntax.unwrapExpression(value.expression)
      continue
    }
    if (value.computed) {
      let key = syntax.unwrapExpression(value.property)
      if (
        key.type === 'Literal' ?
          typeof key.value !== 'string' && typeof key.value !== 'number'
        : !isPlainRead(key, context)
      ) {
        return false
      }
    }
    value = syntax.unwrapExpression(value.object)
  }
  return value.type === 'Identifier' || value.type === 'ThisExpression'
}

/**
 * Collects what the returns of the callback can give as a list item, through
 * conditional branches and logical operands. The left side of `&&` gives a
 * falsy value when it is returned. The flatMap method spreads a returned array
 * into the list, while map keeps it as a nested array.
 *
 * @param list - Inline list callback.
 * @param context - Mutator context of the file.
 * @returns The possible items, and whether flatMap spreads a returned array.
 */
function getReturnedItems(
  { callback }: ListItem,
  context: MutatorContext,
): { items: AST.Node[]; spreads: boolean } {
  let body = callback.body!
  let values: AST.Node[] = body.type === 'BlockStatement' ? [] : [body]
  walk(body, node => {
    if (node.type === 'ReturnStatement') {
      if (node.argument) {
        values.push(node.argument)
      }
      return false
    }
    return (
      node.type !== 'ArrowFunctionExpression' &&
      node.type !== 'FunctionExpression' &&
      node.type !== 'FunctionDeclaration'
    )
  })
  let items = getBranches(values, context)
  return {
    spreads:
      getListMethod(callback, context) === 'flatMap' &&
      items.some(item => item.type === 'ArrayExpression'),
    items,
  }
}

/**
 * Collects what conditional branches and logical operands can give, through
 * parentheses and TypeScript wrappers. The left side of `&&` gives only a falsy
 * value, which renders no element.
 *
 * @param values - Expressions to expand.
 * @param context - Mutator context of the file.
 * @returns The values that each expression can give.
 */
function getBranches(values: AST.Node[], context: MutatorContext): AST.Node[] {
  let pending = [...values]
  let branches: AST.Node[] = []
  while (pending.length > 0) {
    let value = context.syntax.unwrapExpression(pending.pop()!)
    if (value.type === 'ConditionalExpression') {
      pending.push(value.consequent, value.alternate)
    } else if (value.type === 'LogicalExpression') {
      pending.push(value.right)
      if (value.operator !== '&&') {
        pending.push(value.left)
      }
    } else {
      branches.push(value)
    }
  }
  return branches
}

/**
 * A list stored in a variable stays alone if every read of it does. An export,
 * an export specifier too, sends the list out of the file.
 *
 * @param declarator - Declaration with the list as its value.
 * @param context - Mutator context of the file.
 * @param seen - Expressions already followed.
 * @returns Whether React gets the list as an array of its own.
 */
function isRenderedVariable(
  declarator: AST.VariableDeclarator,
  context: MutatorContext,
  seen: Set<AST.Node>,
): boolean {
  let { sourceCode, syntax } = context
  let binding =
    declarator.id.type === 'Identifier' && sourceCode.getBinding(declarator.id)
  return (
    !!binding &&
    binding.writes.length === 0 &&
    !isExport(sourceCode.getParent(sourceCode.getParent(declarator)!)) &&
    binding.references.every(
      reference =>
        syntax.isRuntimeNode(reference) &&
        isRenderedValue(reference, context, seen),
    )
  )
}

/**
 * Finds the braces around a value and what else they can render. A call or an
 * array with the value inside is such a rival too, because it may put the value
 * next to anything.
 *
 * @param value - Element or list.
 * @param context - Mutator context of the file.
 * @returns The other values, the braces and their parent, or null outside
 *   braces.
 */
function getPlace(
  value: AST.Node,
  context: MutatorContext,
): { rivals: AST.Node[]; child: AST.Node; host: AST.Node } | null {
  let { sourceCode } = context
  let child = sourceCode
    .getAncestors(value)
    .findLast(ancestor => ancestor.type === 'JSXExpressionContainer')
  return child ?
      {
        rivals: getBranches([child.expression], context).filter(
          other => other !== value,
        ),
        host: sourceCode.getParent(child)!,
        child,
      }
    : null
}

/**
 * Reads the value of a local constant. Requiring the declaration before the
 * read rules out cycles. TypeScript does not emit an ambient declaration such
 * as `declare const`, so its initializer is not the value.
 *
 * @param binding - Declaration of the name.
 * @param read - Identifier that reads the name.
 * @param context - Mutator context of the file.
 * @returns The initializer, or null if the value may change or the file does
 *   not hold it.
 */
function getInitializer(
  binding: Binding,
  read: AST.Node,
  context: MutatorContext,
): AST.Node | null {
  let { declaration, identifier, writes, kind } = binding
  if (
    (kind === 'const' || kind === 'let') &&
    writes.length === 0 &&
    declaration.type === 'VariableDeclarator' &&
    declaration.id === identifier &&
    declaration.end <= read.start &&
    context.syntax.isRuntimeNode(declaration)
  ) {
    return declaration.init
  }
  return null
}

/**
 * A template with one interpolation adds constant text around its value.
 *
 * @param template - Template literal in the key.
 * @param list - Callback returning the element.
 * @param context - Mutator context of the file.
 * @returns How the text depends on the index, or null.
 */
function getTemplateForm(
  template: AST.TemplateLiteral,
  list: ListItem,
  context: MutatorContext,
): IndexForm | null {
  let [part, ...rest] = template.expressions
  let form = part && rest.length === 0 && getIndexForm(part, list, context)
  if (!form) {
    return null
  }
  let text = template.quasis.map(quasi => quasi.value.cooked).join('')
  return text === '' && form !== 'derived' ? 'same' : 'derived'
}

/**
 * TypeScript erases the leading this parameter before a list method calls its
 * callback. Both the index check and the edit need the runtime positions.
 *
 * @param callback - Inline list callback.
 * @param sourceCode - Bindings of the callback.
 * @returns The runtime parameters, or none if the index can be overwritten.
 */
function getListParameters(
  { params }: ListCallback,
  sourceCode: SourceCode,
): ListCallback['params'] {
  let [first] = params
  let runtime =
    first?.type === 'Identifier' && first.name === 'this' ?
      params.slice(1)
    : params
  let [, index] = runtime
  if (
    index?.type === 'Identifier' &&
    sourceCode.getBinding(index)?.writes.length !== 0
  ) {
    return []
  }
  return runtime
}

/**
 * Reads a key that cannot change. React converts every key to a string, so `1`
 * and `'1'` are the same key.
 *
 * @param node - Key expression through wrappers.
 * @returns The constant string or number as a string, if the key is one.
 */
function getConstantKey(node: AST.Node): undefined | string {
  if (
    node.type === 'Literal' &&
    (typeof node.value === 'string' || typeof node.value === 'number')
  ) {
    return String(node.value)
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis.map(quasi => quasi.value.cooked).join('')
  }
  return undefined
}

/**
 * Checks for a real opening parenthesis before the first parameter. A comment
 * after async may also contain parentheses.
 *
 * @param start - Start of the callback.
 * @param end - Start of its first parameter.
 * @param sourceCode - Source and comments of the file.
 * @returns Whether parentheses already surround the parameter.
 */
function hasParameterList(
  start: number,
  end: number,
  sourceCode: SourceCode,
): boolean {
  for (let offset = start; offset < end; offset++) {
    if (
      sourceCode.text[offset] === '(' &&
      sourceCode.comments.every(
        comment => !(comment.start <= offset) || !(offset < comment.end),
      )
    ) {
      return true
    }
  }
  return false
}

/**
 * Checks the options that users write.
 *
 * @param options - Options of the mutator over its default ones.
 * @returns What is wrong with the options, or null if nothing is.
 */
function checkOptions({
  components,
  ...others
}: {
  components?: unknown
}): string | null {
  let [unknown] = Object.keys(others)
  if (unknown !== undefined) {
    return `"${unknown}" is not an option, use "components"`
  }
  return components === 'local' || components === 'all' ?
      null
    : '"components" is not "local" or "all"'
}

/**
 * Finds the key attribute of an element. A spread can still pass a key.
 *
 * @param element - JSX element.
 * @returns The attribute as written, if any.
 */
function findKeyAttribute(
  element: AST.JSXElement,
): AST.JSXAttribute | undefined {
  return element.openingElement.attributes.find(
    (attribute): attribute is AST.JSXAttribute =>
      attribute.type === 'JSXAttribute' &&
      attribute.name.type === 'JSXIdentifier' &&
      attribute.name.name === 'key',
  )
}

/**
 * Keys with different constant text are never equal. A missing key matches only
 * another missing key at the same position.
 *
 * @param first - Keys of one item.
 * @param second - Keys of the other item.
 * @returns Whether some key of the first may equal some key of the second.
 */
function canEqual(first: KeyPattern, second: KeyPattern): boolean {
  if (first === 'any' || second === 'any') {
    return true
  }
  if (first === 'missing' || second === 'missing') {
    return first === second
  }
  return first.text === second.text
}

/**
 * Mootant writes the index name at the key. A declaration between the callback
 * and the key, such as a loop variable, would hide the index there.
 *
 * @param list - Callback and its runtime parameters.
 * @param at - Key that would read the index.
 * @param context - Mutator context of the file.
 * @returns The name of the index, or null if the key cannot read it.
 */
function getIndexName(
  list: ListItem,
  at: AST.Node,
  context: MutatorContext,
): string | null {
  let [, index] = list.parameters
  return index?.type === 'Identifier' && !isShadowed(index, at, context) ?
      index.name
    : null
}

/**
 * Picks a parameter name that does not occur as a word in the callback.
 *
 * @param callback - List callback to extend.
 * @param sourceCode - Source code of the file.
 * @returns Free name, if one is available.
 */
function getFreeName(
  callback: ListCallback,
  sourceCode: SourceCode,
): undefined | string {
  let words = new Set(sourceCode.getText(callback).match(/\w+/gu))
  return ['index', 'i', 'position'].find(name => !words.has(name))
}

/**
 * React gets the items as an array of their own, so the index of each item is
 * its position. A spread, concat, flat or filter moves the items to other
 * positions of a larger array.
 *
 * @param callback - Inline list callback.
 * @param context - Mutator context of the file.
 * @returns Whether React renders the list as the list method returns it.
 */
function isRenderedAlone(
  callback: ListCallback,
  context: MutatorContext,
): boolean {
  let { parent } = context.syntax.getContextSlot(callback)
  return isRenderedValue(parent!, context, new Set())
}

/**
 * An export sends a value out of the file, where other code may join a list
 * with other children.
 *
 * @param node - Parent of a declaration or of a name.
 * @returns Whether the node exports what it holds.
 */
function isExport(node: AST.Node | null): boolean {
  return (
    node?.type === 'ExportDefaultDeclaration' ||
    node?.type === 'ExportNamedDeclaration' ||
    node?.type === 'TSExportAssignment'
  )
}

/**
 * The index and whole numbers add digits and minus signs to a key, so only the
 * other characters tell two such keys apart.
 *
 * @param text - Constant text of a key.
 * @returns The keys that contain this text.
 */
function getPattern(text: string): KeyPattern {
  return { text: text.replaceAll(/[\d-]/gu, '') }
}
