import type {
  MutatorContext,
  Replacement,
  SkipNote,
  Mutator,
  AST,
} from 'mootant'

import type { FallbackOwner } from './shared/create-fallback'

import {
  getSingleUseComponent,
  getResults,
} from './shared/get-single-use-component'
import {
  getChildrenAttribute,
  canShowFallback,
} from './shared/can-show-fallback'
import { unwrapJsxElement } from './shared/unwrap-jsx-element'
import { createFallback } from './shared/create-fallback'
import { rejectOptions } from './shared/reject-options'
import { isReactCall } from './shared/is-react-call'
import { walk } from './shared/walk'

/**
 * Removes an error boundary without dropping its children, or keeps the
 * boundary and makes it render nothing after an error.
 */
export let errorBoundary: Mutator = {
  create(context) {
    let fallback = createFallback(context)

    return {
      JSXElement(element) {
        let { openingElement } = element
        let { attributes, name } = openingElement
        if (name.type !== 'JSXIdentifier') {
          return []
        }
        let method = getBoundary(name, context)
        if (method === undefined) {
          return []
        }
        let skip: undefined | SkipNote
        if (
          !canShowFallback(element, context, {
            isBoundary: tag =>
              tag.type === 'JSXIdentifier' &&
              getBoundary(tag, context) !== undefined,
            isSource: host => canHostThrow(host, context),
          })
        ) {
          skip = {
            reason:
              'nothing in the boundary can throw outside a nested error boundary, so it never catches an error',
            rule: 'no-throwing-child',
          }
        }

        let replacements: Replacement[] = []
        if (
          element.closingElement &&
          !attributes.some(isKey) &&
          !getChildrenAttribute(element)
        ) {
          let removal = unwrapJsxElement(element, context)
          if (removal) {
            removal.skip = skip
            if (!skip && method && getSingleUseComponent(name, context)) {
              removal.skip = getClassSkip(method, name.name, context)
            }
            replacements.push(removal)
          }
        }
        let owner: FallbackOwner =
          context.sourceCode.getBinding(name)?.kind === 'import' ?
            'react-error-boundary'
          : 'class'
        let empty = fallback(openingElement, owner, skip)
        if (empty) {
          replacements.push(empty)
        }
        return replacements
      },
    }
  },
  meta: {
    description: 'Removes an error boundary or empties its fallback.',
    url: 'https://react.mootant.org/mutators/error-boundary',
    validateOptions: rejectOptions,
  },
}

/**
 * Resolves a simple tag to an imported boundary or a local boundary class.
 *
 * @param name - Name of the tag.
 * @param context - Mutator context of the file.
 * @returns The derived state method, null for another kind of boundary, or
 *   undefined when this tag is not a boundary.
 */
function getBoundary(
  name: AST.JSXIdentifier,
  context: MutatorContext,
): undefined | AST.Node | null {
  if (/^[a-z]|-/u.test(name.name)) {
    return undefined
  }
  let binding = context.sourceCode.getBinding(name)
  if (binding?.kind === 'import') {
    let imported = context.sourceCode.getImport(name)
    return (
        imported?.source === 'react-error-boundary' &&
          imported.name === 'ErrorBoundary'
      ) ?
        null
      : undefined
  }
  let declaration = binding?.declaration
  if (declaration?.type !== 'ClassDeclaration' || declaration.declare) {
    return undefined
  }
  let boundary: undefined | AST.Node | null
  for (let member of declaration.body.body) {
    if (
      (member.type !== 'MethodDefinition' &&
        member.type !== 'PropertyDefinition') ||
      member.computed
    ) {
      continue
    }
    let { key } = member
    if (key.type !== 'Identifier' && key.type !== 'Literal') {
      continue
    }
    let method = key.type === 'Identifier' ? key.name : key.value
    if (method === 'getDerivedStateFromError' && member.static) {
      return member.value
    }
    if (method === 'componentDidCatch') {
      boundary = null
    }
  }
  return boundary
}

/**
 * React only writes to the object that useRef or createRef returns. The setter
 * of useState and the dispatch of useReducer, useActionState or useFormState
 * only queue an update. React throws an error of the reducer or the action in
 * the component that calls the hook, above any boundary that it renders.
 *
 * @param value - Value of a prop without wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the value is a name that always holds such an object or
 *   function.
 */
function isSafeHookValue(value: AST.Node, context: MutatorContext): boolean {
  let binding =
    value.type === 'Identifier' ? context.sourceCode.getBinding(value) : null
  if (!binding) {
    return false
  }
  let { declaration, identifier, writes } = binding
  if (
    writes.length > 0 ||
    declaration.type !== 'VariableDeclarator' ||
    !declaration.init
  ) {
    return false
  }
  let call = context.syntax.unwrapExpression(declaration.init)
  if (call.type !== 'CallExpression') {
    return false
  }
  let { id } = declaration
  if (id === identifier) {
    return isReactCall(call.callee, { names: ['createRef', 'useRef'] }, context)
  }
  return (
    id.type === 'ArrayPattern' &&
    id.elements[1] === identifier &&
    (isReactCall(
      call.callee,
      { names: ['useActionState', 'useReducer', 'useState'] },
      context,
    ) ||
      isReactCall(
        call.callee,
        { names: ['useFormState'], source: 'react-dom' },
        context,
      ))
  )
}

/**
 * Looks for an active change to a true flag in the derived error state. When
 * the class is private and used once, switching off that flag is often enough
 * to disable the whole boundary.
 *
 * @param method - Value of getDerivedStateFromError.
 * @param name - Class rendered by this tag.
 * @param context - Mutator context of the file.
 * @returns The reason to skip removal of the boundary, if any.
 */
function getClassSkip(
  method: AST.Node,
  name: string,
  context: MutatorContext,
): undefined | SkipNote {
  let { syntax } = context
  let results = getResults(syntax.unwrapExpression(method))
  for (let result of results) {
    let state = result && syntax.unwrapExpression(result)
    if (state?.type !== 'ObjectExpression') {
      continue
    }
    for (let property of state.properties) {
      if (property.type !== 'Property') {
        continue
      }
      let node = syntax.unwrapExpression(property.value)
      if (
        node.type === 'Literal' &&
        node.value === true &&
        context.isActive('boolean-literal', node)
      ) {
        return {
          reason: `true → false in getDerivedStateFromError already turns off ${name}, which is used only here`,
          by: { mutator: 'boolean-literal', node },
          rule: 'single-use-class',
        }
      }
    }
  }
  return undefined
}

/**
 * React 19 passes an error from a ref callback or a form action to the nearest
 * error boundary. A spread can pass either prop. A button runs its action for
 * its form, and React throws the error where the form is.
 *
 * @param host - Host element inside the boundary.
 * @param context - Mutator context of the file.
 * @returns Whether the element can throw apart from its children.
 */
function canHostThrow(host: AST.JSXElement, context: MutatorContext): boolean {
  let { attributes, name } = host.openingElement
  let form = name.type === 'JSXIdentifier' && name.name === 'form'
  return (
    attributes.some(
      attribute =>
        attribute.type === 'JSXSpreadAttribute' ||
        isCallbackAttribute(attribute, 'ref', context) ||
        (form && isCallbackAttribute(attribute, 'action', context)),
    ) ||
    (form && hasFormAction(host, context))
  )
}

/**
 * React calls a function passed in this prop. A quoted value, a value that type
 * hints keep from being a function and a safe hook value cannot throw into the
 * boundary.
 *
 * @param node - Attribute of an opening tag or any other node.
 * @param name - Name of the prop.
 * @param context - Mutator context of the file.
 * @returns Whether the node sets the prop to a function that may throw.
 */
function isCallbackAttribute(
  node: AST.Node,
  name: string,
  context: MutatorContext,
): boolean {
  if (
    node.type !== 'JSXAttribute' ||
    node.name.type !== 'JSXIdentifier' ||
    node.name.name !== name ||
    node.value?.type !== 'JSXExpressionContainer'
  ) {
    return false
  }
  let value = context.syntax.unwrapExpression(node.value.expression)
  return (
    !context.hints.cannotBe(value, 'function') &&
    !isSafeHookValue(value, context)
  )
}

/**
 * Looks for an element that submits this form with its own action, also inside
 * a nested boundary, since the error is thrown at the form.
 *
 * @param form - Form element inside the boundary.
 * @param context - Mutator context of the file.
 * @returns Whether an element inside the form may submit it with a function.
 */
function hasFormAction(form: AST.JSXElement, context: MutatorContext): boolean {
  let found = false
  walk(form, node => {
    found ||= isCallbackAttribute(node, 'formAction', context)
    return !found
  })
  return found
}

/**
 * A fragment cannot preserve a key and the identity that it gives the element.
 *
 * @param attribute - Attribute of the opening tag.
 * @returns Whether the boundary has an explicit key.
 */
function isKey(attribute: AST.JSXAttributeItem): boolean {
  return (
    attribute.type === 'JSXAttribute' &&
    attribute.name.type === 'JSXIdentifier' &&
    attribute.name.name === 'key'
  )
}
