import type {
  MutatorContext,
  SyntaxHelpers,
  Replacement,
  SourceCode,
  Mutator,
  AST,
} from 'mootant'

import type { LocalFunction } from './shared/get-local-function'

import { getLocalFunction } from './shared/get-local-function'
import { editJsxElement } from './shared/unwrap-jsx-element'
import { rejectOptions } from './shared/reject-options'
import { getStatePair } from './shared/get-state-pair'
import { isUsedOnce } from './shared/is-used-once'
import { walk } from './shared/walk'

/**
 * A controlled field and the code that decides what it shows.
 */
interface Field {
  /**
   * Explicit attributes by name.
   */
  props: Map<string, AST.JSXAttribute>

  /**
   * Property controlled by the state.
   */
  name: 'checked' | 'value'

  /**
   * The field with the options of a select.
   */
  element: AST.JSXElement

  /**
   * Nodes around the element inside the component, starting with the outer one.
   */
  path: AST.Node[]

  /**
   * Whether the field shows the opposite of the state.
   */
  negated: boolean

  /**
   * Component that declares the state.
   */
  scope: AST.Node

  /**
   * Identifier declaring the state.
   */
  state: AST.Node

  /**
   * Literal type of an input, or the tag of a field without one.
   */
  kind: unknown
}

/**
 * The controlled attribute and its counterpart for the initial value.
 */
const FIELD_ATTRIBUTES = [
  ['value', 'defaultValue'],
  ['checked', 'defaultChecked'],
] as const

/**
 * Input types whose value the user cannot edit. React applies value and
 * defaultValue alike there and reports no missing handler. On a submit or reset
 * button React skips defaultValue at mount, so value changes the label.
 */
const FIXED_VALUE_TYPES = new Set<unknown>([
  'checkbox',
  'button',
  'image',
  'radio',
])

/**
 * A single field inside a loop or a nested function can render several inputs
 * sharing the same state.
 */
const REPEATED_SCOPES = new Set<AST.Node['type']>([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'ForStatement',
])

/**
 * Fields that show different values after a form reset. The browser reads them
 * from the attributes, and React writes the attributes of a controlled select,
 * checkbox or, before React 19.3, number field in its own way.
 */
const RESET_KINDS = new Set<unknown>(['checkbox', 'number', 'select'])

/**
 * A component such as <Form> or <Form.Root> renders a form of its own.
 */
const FORM_NAME = /form/iu

/**
 * React resets a form after its action. A reset button, form.reset(),
 * requestFormReset from react-dom, a helper such as resetForm or a component
 * such as <ResetButton> resets it too.
 */
const FORM_RESET = /\b(?:action|formaction)=\{|reset/iu

/**
 * Changes which value React keeps in sync with the field after the user edits
 * it. The value expression and any handlers stay intact.
 */
export let controlledInput: Mutator = {
  create(context) {
    let { syntax } = context
    return {
      JSXElement(element) {
        let { attributes, name } = element.openingElement
        if (
          name.type !== 'JSXIdentifier' ||
          !['textarea', 'select', 'input'].includes(name.name)
        ) {
          return []
        }

        let props = new Map<string, AST.JSXAttribute>()
        let spread = false
        for (let attribute of attributes) {
          if (attribute.type === 'JSXSpreadAttribute') {
            spread = true
          } else if (attribute.name.type === 'JSXIdentifier') {
            props.set(attribute.name.name, attribute)
          }
        }
        let controlled = props.has('onChange') || props.has('onInput')
        let type = props.get('type')?.value
        let literal =
          type?.type === 'JSXExpressionContainer' ?
            syntax.unwrapExpression(type.expression)
          : type
        let inputType = literal?.type === 'Literal' ? literal.value : null
        if (
          !controlled &&
          (spread ||
            inputType === 'hidden' ||
            props.has('readOnly') ||
            props.has('disabled'))
        ) {
          return []
        }

        let replacements: Replacement[] = []
        for (let [current, initial] of FIELD_ATTRIBUTES) {
          if (current === 'checked' && name.name !== 'input') {
            continue
          }
          let attribute = props.get(controlled ? current : initial)
          let text = controlled ? initial : current
          if (!attribute || props.has(text)) {
            continue
          }

          let state = null
          if (controlled) {
            if (
              attribute.value?.type !== 'JSXExpressionContainer' ||
              (current === 'value' &&
                name.name === 'input' &&
                (inputType === 'checkbox' || inputType === 'radio'))
            ) {
              continue
            }
            state = getOwnState(
              attribute.value.expression,
              { kind: inputType ?? name.name, name: current, element, props },
              context,
            )
          } else if (
            current === 'value' &&
            name.name === 'input' &&
            FIXED_VALUE_TYPES.has(inputType)
          ) {
            continue
          }

          let { start, end } = attribute.name
          let replacement = editJsxElement(attribute, context, [
            { start, text, end },
          ])
          if (!replacement) {
            continue
          }
          if (state && !spread) {
            replacement.skip = {
              reason: `only this field changes ${state.name}, so the field shows the same either way`,
              rule: 'own-changes-only',
            }
          }
          replacements.push(replacement)
        }
        return replacements
      },
    }
  },
  meta: {
    description:
      'Makes a controlled form field uncontrolled, or an uncontrolled one read-only.',
    url: 'https://react.mootant.org/mutators/controlled-input',
    validateOptions: rejectOptions,
  },
}

/**
 * Checks that the setter takes the edited value directly in one of this field's
 * own change handlers. Compare bindings so a shadowing name cannot qualify.
 *
 * @param reference - Use of the setter.
 * @param field - Controlled field to check.
 * @param context - Mutator context of the file.
 * @returns Whether the update reflects the user's edit as is.
 */
function copiesFieldValue(
  reference: AST.Node,
  field: Field,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  if (!syntax.isRuntimeNode(reference)) {
    return false
  }
  let { negated, props, state, name } = field
  let { parent } = syntax.getContextSlot(reference)
  let handler = syntax.getEnclosingFunction(reference)
  if (
    !handler ||
    parent?.type !== 'CallExpression' ||
    parent.arguments.length !== 1 ||
    !isDirectUpdate(parent, handler, syntax) ||
    !['onChange', 'onInput'].some(keyName => {
      let value = props.get(keyName)?.value
      return (
        value?.type === 'JSXExpressionContainer' &&
        getHandler(value.expression, context) === handler
      )
    })
  ) {
    return false
  }

  let [event] = handler.params
  let value = syntax.unwrapExpression(parent.arguments[0]!)
  let updater = value.type === 'ArrowFunctionExpression' ? value : null
  let opposite = getNegated(updater?.body ?? value, syntax)
  let toggled = opposite && sourceCode.getBinding(opposite)?.identifier
  if (name === 'checked' && toggled) {
    return updater ? toggled === updater.params[0] : toggled === state
  }
  let edited = negated ? opposite : value
  if (event?.type !== 'Identifier' || edited?.type !== 'MemberExpression') {
    return false
  }

  let target = syntax.unwrapExpression(edited.object)
  let [, source, property] = syntax.getMemberPath(edited) ?? []
  return (
    target.type === 'MemberExpression' &&
    (source === 'target' || source === 'currentTarget') &&
    property === name &&
    sourceCode.getBinding(syntax.unwrapExpression(target.object))
      ?.identifier === event
  )
}

/**
 * Finds the state behind a field that changes only when the user edits this
 * field. React then has nothing to correct in what the field shows.
 *
 * @param expression - Value inside the attribute braces.
 * @param tag - What the tag of the field tells about it.
 * @param context - Mutator context of the file.
 * @returns Identifier declaring the state, or null when other code, React or
 *   the browser can change the state or the field.
 */
function getOwnState(
  expression: AST.Node,
  tag: Pick<Field, 'element' | 'props' | 'kind' | 'name'>,
  context: MutatorContext,
): AST.BindingIdentifier | null {
  let { sourceCode, syntax } = context
  let opposite = tag.name === 'checked' ? getNegated(expression, syntax) : null
  let binding = sourceCode.getBinding(
    opposite ?? syntax.unwrapExpression(expression),
  )
  if (
    binding?.declaration.type !== 'VariableDeclarator' ||
    binding.declaration.id.type !== 'ArrayPattern'
  ) {
    return null
  }

  let [, setter] = binding.declaration.id.elements
  let pair = setter && getStatePair(setter, context)
  if (
    pair?.state !== binding.identifier ||
    pair.setter.references.length === 0
  ) {
    return null
  }
  let { references, scope } = pair.setter
  let ancestors = sourceCode.getAncestors(tag.element)
  let field: Field = {
    ...tag,
    path: ancestors.slice(ancestors.indexOf(scope) + 1),
    negated: opposite !== null,
    state: pair.state,
    scope,
  }
  return (
      references.every(item => copiesFieldValue(item, field, context)) &&
        !canBrowserChange(field, sourceCode) &&
        !isShared(field, context) &&
        !canBeReset(field, sourceCode)
    ) ?
      pair.state
    : null
}

/**
 * Several inputs can show the state in a loop, a nested function or a variable
 * with more than one use. When a condition swaps two fields with the same tag,
 * React keeps the DOM node, and only a controlled field replaces the text that
 * the user typed into the other one.
 *
 * @param field - Controlled field to check.
 * @param context - Mutator context of the file.
 * @returns Whether another field can share the state or the DOM node.
 */
function isShared(field: Field, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let { element, scope, path } = field
  let tag = sourceCode.getText(element.openingElement.name)
  let shared = path.some(
    node =>
      REPEATED_SCOPES.has(node.type) ||
      (node.type === 'VariableDeclarator' &&
        (sourceCode.getBinding(node.id)?.references.length ?? 0) > 1),
  )
  walk(scope, node => {
    if (
      node !== element &&
      node.type === 'JSXElement' &&
      syntax.isRuntimeNode(node) &&
      sourceCode.getText(node.openingElement.name) === tag
    ) {
      let closest = sourceCode
        .getAncestors(node)
        .findLast(ancestor => path.includes(ancestor))
      shared ||=
        closest?.type !== 'JSXElement' && closest?.type !== 'JSXFragment'
    }
    return !shared
  })
  return shared
}

/**
 * An input guard can reject edits even when the setter copies an accepted value
 * unchanged, and after an await the field has already shown the old state. Only
 * assume a direct call runs on every edit.
 *
 * @param call - Call to the setter.
 * @param handler - Function that contains the call.
 * @param syntax - Syntax helpers of the file.
 * @returns Whether the call runs without passing a branch, an early return or
 *   another statement of an async handler.
 */
function isDirectUpdate(
  call: AST.CallExpression,
  handler: LocalFunction,
  syntax: SyntaxHelpers,
): boolean {
  let body = handler.body!
  if (body.type !== 'BlockStatement') {
    return syntax.unwrapExpression(body) === call
  }
  for (let statement of body.body) {
    if (statement.type === 'ReturnStatement' && statement.argument) {
      return syntax.unwrapExpression(statement.argument) === call
    }
    if (
      statement.type === 'ExpressionStatement' &&
      syntax.unwrapExpression(statement.expression) === call
    ) {
      return true
    }
    if (
      handler.async ||
      (statement.type !== 'ExpressionStatement' &&
        statement.type !== 'VariableDeclaration')
    ) {
      return false
    }
  }
  return false
}

/**
 * The browser clears a radio button when the user picks another one, selects
 * another option when the current one goes away, and moves a range into its new
 * limits. React then sets a controlled field back to its state but leaves an
 * uncontrolled one alone.
 *
 * @param field - Controlled field to check.
 * @param sourceCode - Source code of the file.
 * @returns Whether the field can change without an edit.
 */
function canBrowserChange(field: Field, sourceCode: SourceCode): boolean {
  let { element, props, kind, name } = field
  return (
    (name === 'checked' && kind !== 'checkbox') ||
    element.children.some(child => !isWrittenOption(child, sourceCode)) ||
    ((kind === 'range' || kind === 'input') &&
      ['step', 'min', 'max'].some(limit => {
        let value = props.get(limit)?.value
        return (
          value?.type === 'JSXExpressionContainer' &&
          Number.isNaN(Number(sourceCode.getText(value.expression)))
        )
      }))
  )
}

/**
 * An expression or a component between the options can render others later.
 *
 * @param child - Child of a select or an optgroup.
 * @param sourceCode - Source code of the file.
 * @returns Whether the child always gives the same options.
 */
function isWrittenOption(child: AST.JSXChild, sourceCode: SourceCode): boolean {
  if (child.type === 'JSXElement') {
    let tag = sourceCode.getText(child.openingElement.name)
    return (
      tag === 'option' ||
      (tag === 'optgroup' &&
        child.children.every(item => isWrittenOption(item, sourceCode)))
    )
  }
  return (
    child.type === 'JSXText' ||
    (child.type === 'JSXExpressionContainer' &&
      child.expression.type === 'JSXEmptyExpression')
  )
}

/**
 * Looks for a form around the field and for code that resets it. A variable can
 * put the field into a form as well.
 *
 * @param field - Controlled field to check.
 * @param sourceCode - Source code of the file.
 * @returns Whether a reset can change the field.
 */
function canBeReset(field: Field, sourceCode: SourceCode): boolean {
  let { scope, kind, path } = field
  return (
    RESET_KINDS.has(kind) &&
    path.some(
      node =>
        node.type === 'VariableDeclarator' ||
        (node.type === 'JSXElement' &&
          FORM_NAME.test(sourceCode.getText(node.openingElement.name))),
    ) &&
    FORM_RESET.test(sourceCode.getText(scope))
  )
}

/**
 * Looks through a name that only this field uses. With other uses the handler
 * can run without an edit of the field.
 *
 * @param expression - Value of the handler attribute.
 * @param context - Mutator context of the file.
 * @returns The function that handles an edit, or another node or null when the
 *   file does not show it.
 */
function getHandler(
  expression: AST.Node,
  context: MutatorContext,
): AST.Node | null {
  let value = context.syntax.unwrapExpression(expression)
  let binding = context.sourceCode.getBinding(value)
  return binding && isUsedOnce(binding, context) ?
      getLocalFunction(binding, context)
    : value
}

/**
 * Reads the operand of an exclamation mark.
 *
 * @param expression - Expression that may be negated.
 * @param syntax - Syntax helpers of the file.
 * @returns The operand, or null for any other expression.
 */
function getNegated(
  expression: AST.Node,
  syntax: SyntaxHelpers,
): AST.Node | null {
  let value = syntax.unwrapExpression(expression)
  return value.type === 'UnaryExpression' && value.operator === '!' ?
      syntax.unwrapExpression(value.argument)
    : null
}
