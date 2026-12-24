import type { MutatorContext, ValueKind, AST } from 'mootant'

import { getResults } from './get-single-use-component'
import { getListMethod } from './get-list-callback'
import { isReactCall } from './is-react-call'
import { unwrapChain } from './unwrap-chain'
import { walk } from './walk'

/**
 * Built-in elements with state of their own in the browser.
 */
const STATEFUL_ELEMENTS = new Set([
  'textarea',
  'details',
  'select',
  'dialog',
  'canvas',
  'iframe',
  'input',
  'video',
  'audio',
])

/**
 * Attributes that can make keeping the same DOM node observable.
 */
const STATEFUL_ATTRIBUTES = new Set([
  'contentEditable',
  'defaultChecked',
  'defaultValue',
  'autoFocus',
  'open',
  'ref',
])

/**
 * Props such as defaultValue or defaultOpen start a state that the component
 * then keeps itself. The defaultMessage of react-intl is only a text.
 */
const DEFAULT_PROP = /^default(?!Message$)[A-Z]/u

/**
 * React and custom hooks follow the same naming convention.
 */
const HOOK_NAME = /^use[0-9A-Z]/u

/**
 * JSX renders a capitalized name as a component.
 */
const COMPONENT_NAME = /^[A-Z]/u

/**
 * Types of rendered content in React's type definitions, also under a
 * namespace, as in React.ReactNode.
 */
const NODE_TYPES = new Set([
  'ReactNodeArray',
  'ReactFragment',
  'ReactElement',
  'ReactPortal',
  'ReactChild',
  'ReactNode',
])

/**
 * Kinds of values that render as text or nothing, such as the result of
 * n.toFixed(2) or tags.join(', ').
 */
const TEXT_KINDS: readonly ValueKind[] = [
  'undefined',
  'boolean',
  'string',
  'number',
  'bigint',
  'null',
]

/**
 * Assignments that may store a new value as it is. Other operators compute a
 * number or a string.
 */
const ASSIGNMENTS = new Set(['&&=', '??=', '||=', '='])

/**
 * Type aliases and interfaces of each program by name, indexed on first use.
 */
let typeDeclarations = new WeakMap<
  AST.Program,
  Map<string, (AST.TSTypeAliasDeclaration | AST.TSInterfaceDeclaration)[]>
>()

/**
 * Evidence from one subtree, before following references to local components.
 */
interface StateEvidence {
  /**
   * Other definitions to check for state.
   */
  components: Set<AST.Node>

  /**
   * State visible directly in the subtree.
   */
  state: ElementState
}

/**
 * Evidence needed to change an existing key or add a new one. State counts as
 * 'visible' only when this file shows it, unlike state that an imported
 * component, an unknown child or spread props may hold.
 */
type KeyChange = 'activity' | 'remount' | 'visible' | 'key'

/**
 * State that a different key can move or reset. An opaque root is a component
 * whose definition is outside this file.
 */
type ElementState = 'stateless' | 'stateful' | 'opaque'

/**
 * Change to the key of the inspected element. A reset key is an existing key
 * outside a list. It usually exists to reset content that the element only
 * passes on, such as {children}.
 */
type ElementChange = KeyChange | 'reset'

/**
 * Each parsed program has its own definition nodes, even for identical names
 * and source positions. Cache only direct evidence so a cycle cannot leave a
 * partially explored component marked as stateless.
 */
let componentStates = {
  activity: new WeakMap<AST.Node, StateEvidence>(),
  remount: new WeakMap<AST.Node, StateEvidence>(),
  visible: new WeakMap<AST.Node, StateEvidence>(),
  key: new WeakMap<AST.Node, StateEvidence>(),
}

/**
 * Checks the subtree, including JSX in attributes. Follow each local component
 * once, even when components render each other recursively. A component shows
 * its {children} where the element passes them, so a reset key counts such
 * content only in the element itself.
 *
 * @param element - JSX element that would gain or lose a key.
 * @param context - Mutator context of the file.
 * @param change - Random keys require visible evidence of state. Activity also
 *   counts opaque children whose state it may be preserving, and a reset key
 *   counts content such as {children}. 'visible' counts only state that this
 *   file shows, whatever the root is.
 * @returns Whether the subtree may hold state or has an opaque root.
 */
export function getElementState(
  element: AST.JSXElement,
  context: MutatorContext,
  change: ElementChange = 'key',
): ElementState {
  let { components, state } = inspectState(element, context, change)
  if (state !== 'stateless') {
    return state
  }
  let inner = change === 'reset' ? 'key' : change
  let cache = componentStates[inner]
  let pending = [...components]
  while (pending.length > 0) {
    let component = pending.pop()!
    let evidence = cache.get(component)
    if (!evidence) {
      evidence = inspectState(component, context, inner)
      cache.set(component, evidence)
    }
    if (evidence.state === 'stateful') {
      return 'stateful'
    }
    for (let child of evidence.components) {
      if (!components.has(child)) {
        components.add(child)
        pending.push(child)
      }
    }
  }
  return 'stateless'
}

/**
 * Inspects one element or component body. A hook in a prop expression belongs
 * to the parent, so only count hooks when inspecting a component definition.
 * JSX that a plain child reads from a variable counts as written in place. The
 * walk skips code outside the runtime tree, such as types and decorators.
 *
 * @param root - Subtree to inspect.
 * @param context - Mutator context of the file.
 * @param change - Type of key change.
 * @returns State visible here and local components referenced by this subtree.
 */
function inspectState(
  root: AST.Node,
  context: MutatorContext,
  change: ElementChange,
): StateEvidence {
  let opening = root.type === 'JSXElement' ? root.openingElement : null
  let visible = change === 'visible'
  let mode = visible || change === 'reset' ? 'key' : change
  let components = new Set<AST.Node>()
  let visited = new Set<AST.Node>()
  let state: ElementState | undefined

  /**
   * Records the evidence of one node and walks JSX read from variables. Such
   * JSX may read its own variable, as in body = <b>{body}</b>, so no node is
   * inspected twice.
   *
   * @param node - Node of the subtree.
   * @returns Whether to visit the children of the node.
   */
  function visit(node: AST.Node): boolean {
    if (state || visited.has(node) || !context.syntax.isRuntimeNode(node)) {
      return false
    }
    visited.add(node)
    if (node.type === 'JSXOpeningElement') {
      let outer = node === opening
      let component = getComponent(node.name, context, mode)
      if (component === 'ignored') {
        if (outer && mode !== 'key') {
          state = 'stateless'
        }
        return false
      }
      if (component === 'external' && mode === 'key' && !visible) {
        state = outer ? 'opaque' : 'stateful'
      } else if (
        (component === 'external' && mode === 'activity' && !outer) ||
        isStatefulElement(
          node,
          mode !== 'remount' || component !== null,
          visible,
        )
      ) {
        state = 'stateful'
      } else if (component && component !== 'external') {
        components.add(component)
      }
    } else if (
      node.type === 'JSXExpressionContainer' &&
      node.expression.type !== 'JSXEmptyExpression' &&
      context.sourceCode.getParent(node)?.type !== 'JSXAttribute'
    ) {
      let content = getChildState(node.expression, context, change)
      if (content === 'stateful') {
        state = content
        return false
      }
      for (let subtree of content) {
        walk(subtree, visit)
      }
    } else if (
      !opening &&
      (node.type === 'ClassDeclaration' ||
        node.type === 'ClassExpression' ||
        (node.type === 'CallExpression' && isHook(node, context)))
    ) {
      state = 'stateful'
    }
    return !state
  }

  walk(root, visit)
  return { state: state ?? 'stateless', components }
}

/**
 * Recognizes components and React fragments by their bindings at each tag. A
 * `let`, a function or a class that the file assigns again may hold any
 * component.
 *
 * @param name - Tag name.
 * @param context - Mutator context of the file.
 * @param change - Whether to require visible state before adding a key.
 * @returns A local component, an ignored tag (fragment or parameter), an
 *   external component or null for a built-in tag.
 */
function getComponent(
  name: AST.JSXElementName,
  context: MutatorContext,
  change: KeyChange,
): 'external' | 'ignored' | AST.Node | null {
  let remount = change !== 'key'
  let member = name.type === 'JSXMemberExpression'
  let base = name
  while (base.type === 'JSXMemberExpression') {
    base = base.object
  }
  if (
    base.type !== 'JSXIdentifier' ||
    (!member && !/^[A-Z][^-]*$/u.test(base.name))
  ) {
    return null
  }
  let binding = context.sourceCode.getBinding(base)
  let fragment =
    name.type === 'JSXMemberExpression' &&
    name.object === base &&
    name.property.name === 'Fragment'
  if (!binding) {
    let globalFragment =
      member ?
        fragment && base.name === 'React'
      : remount && base.name === 'Fragment'
    return globalFragment ? 'ignored' : 'external'
  }
  let { declaration, writes, kind } = binding
  if (kind === 'import') {
    let imported = context.sourceCode.getImport(base)
    if (
      imported?.source === 'react' &&
      ((!member && imported.name === 'Fragment') ||
        (fragment &&
          (imported.kind === 'namespace' || imported.name === 'default')))
    ) {
      return 'ignored'
    }
    return 'external'
  }
  if (remount && kind === 'parameter') {
    return 'ignored'
  }
  if (member || !context.syntax.isRuntimeNode(declaration)) {
    return 'external'
  }
  if (
    declaration.type === 'VariableDeclarator' &&
    declaration.id === binding.identifier &&
    declaration.init &&
    (kind === 'const' || (!remount && kind === 'let' && writes.length === 0))
  ) {
    return getComponentValue(declaration.init, context, change)
  }
  return (
      (declaration.type === 'ClassDeclaration' ||
        declaration.type === 'FunctionDeclaration') &&
        writes.length === 0
    ) ?
      declaration
    : 'external'
}

/**
 * Reads what a name in the content can hold. A local variable holds its
 * initializer and each value assigned to it. A compound assignment or an update
 * leaves a number or a string. A loop over values or destructuring may assign
 * anything. An ambient variable, such as declare const body: ReactNode, holds a
 * value from outside the file, so only its annotation tells what it is. Code
 * outside the runtime tree, such as a decorator, may assign anything too.
 *
 * @param node - Name or member expression in the content.
 * @param context - Mutator context of the file.
 * @returns 'stateful' for content that may render components, or the values to
 *   follow, empty for text.
 */
function getNameValues(
  node: AST.Node,
  context: MutatorContext,
): 'stateful' | AST.Node[] {
  let { sourceCode, syntax } = context
  let name =
    node.type === 'MemberExpression' && !node.computed ? node.property : node
  if (
    (name.type === 'Identifier' && name.name === 'children') ||
    isTypedAsNode(node, context)
  ) {
    return 'stateful'
  }
  let binding = sourceCode.getBinding(node)
  if (!binding) {
    return []
  }
  let { declaration, identifier, writes } = binding
  if (
    declaration.type !== 'VariableDeclarator' ||
    declaration.id !== identifier
  ) {
    return []
  }
  let values: AST.Node[] = []
  if (!syntax.isRuntimeNode(declaration)) {
    let annotation = declaration.id.typeAnnotation
    if (annotation && namesNodeType(annotation.typeAnnotation, context)) {
      return 'stateful'
    }
  } else if (declaration.init) {
    values.push(declaration.init)
  } else if (
    sourceCode.getParent(sourceCode.getParent(declaration)!)?.type ===
    'ForOfStatement'
  ) {
    return 'stateful'
  }
  for (let write of writes) {
    if (!syntax.isRuntimeNode(write)) {
      return 'stateful'
    }
    if (
      write.type === 'AssignmentExpression' &&
      syntax.unwrapExpression(write.left).type === 'Identifier'
    ) {
      if (ASSIGNMENTS.has(write.operator)) {
        values.push(write.right)
      }
    } else if (write.type !== 'UpdateExpression') {
      return 'stateful'
    }
  }
  return values
}

/**
 * Recognizes an argument that may be a component: a capitalized name or a
 * member such as UI.Card, which JSX would render as a component, or an imported
 * name of any case. Looks for them in both branches of ?:, both sides of &&, ||
 * and ??, the arguments of a call such as styled(Card), the call that starts a
 * curried call or a tagged template, as in styled(Card)(styles), and the value
 * of a local constant such as card after const card = Card. An object of
 * options, as in const options = { pure: true }, is no component.
 *
 * @param value - Argument of a call.
 * @param context - Mutator context of the file.
 * @returns Whether the argument may be a component.
 */
function mayBeComponent(value: AST.Node, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let pending = [value]
  let seen = new Set<AST.Node>()
  while (pending.length > 0) {
    let node = syntax.unwrapExpression(pending.pop()!)
    if (node.type === 'ChainExpression') {
      node = syntax.unwrapExpression(node.expression)
    }
    if (seen.has(node)) {
      continue
    }
    seen.add(node)
    switch (node.type) {
      case 'TaggedTemplateExpression':
        if (syntax.unwrapExpression(node.tag).type === 'CallExpression') {
          pending.push(node.tag)
        }
        break
      case 'ConditionalExpression':
        pending.push(node.consequent, node.alternate)
        break
      case 'LogicalExpression':
        pending.push(node.left, node.right)
        break
      case 'MemberExpression':
        return true
      case 'CallExpression':
        pending.push(...node.arguments)
        if (syntax.unwrapExpression(node.callee).type === 'CallExpression') {
          pending.push(node.callee)
        }
        break
      case 'Identifier': {
        if (
          COMPONENT_NAME.test(node.name) ||
          sourceCode.getBinding(node)?.kind === 'import'
        ) {
          return true
        }
        let declared = getDeclaredValue(node, context)
        if (declared) {
          pending.push(declared)
        }
        break
      }
      default:
        break
    }
  }
  return false
}

/**
 * Follows a child to the values that it can show. A local variable holds the
 * values written to it, a nested list shows what its callback returns, and the
 * left side of && gives only a falsy value. Any other call, such as
 * useOutlet(), may return any element, unless the type hints show that it gives
 * text, as n.toFixed(2) does. Names such as {label} usually hold text. A reset
 * key usually exists for content that the component receives and passes on, so
 * it also counts any name children or member .children, such as
 * {props.children}, and a name typed as a React node, such as content:
 * ReactNode.
 *
 * @param expression - Child inside braces.
 * @param context - Mutator context of the file.
 * @param change - Change to the element's key. 'visible' ignores calls.
 * @returns 'stateful' when the child may render other components, or the values
 *   that may contain JSX.
 */
function getPassedContent(
  expression: AST.Node,
  context: MutatorContext,
  change: ElementChange,
): 'stateful' | AST.Node[] {
  let subtrees: AST.Node[] = []
  let pending = [expression]
  let seen = new Set<AST.Node>()
  while (pending.length > 0) {
    let node = unwrapChain(pending.pop()!, context)
    if (seen.has(node)) {
      continue
    }
    seen.add(node)
    let items = getListItems(node, context)
    if (items.length > 0) {
      pending.push(...items)
    } else if (node.type === 'ConditionalExpression') {
      pending.push(node.consequent, node.alternate)
    } else if (node.type === 'LogicalExpression') {
      pending.push(node.right)
      if (node.operator !== '&&') {
        pending.push(node.left)
      }
    } else if (node.type === 'ArrayExpression') {
      for (let element of node.elements) {
        if (element) {
          pending.push(
            element.type === 'SpreadElement' ? element.argument : element,
          )
        }
      }
    } else if (node.type === 'Identifier' || node.type === 'MemberExpression') {
      let values = getNameValues(node, context)
      if (values !== 'stateful') {
        pending.push(...values)
      } else if (change === 'reset') {
        return values
      }
    } else if (change === 'visible' || isKnownValue(node, context)) {
      subtrees.push(node)
    } else {
      return 'stateful'
    }
  }
  return subtrees
}

/**
 * Checks the declared type of a parameter or of a property of one, such as
 * content: ReactNode for a destructured content or props.content with props:
 * Props. Follows local interfaces and type aliases.
 *
 * @param node - Name or member expression in the content.
 * @param context - Mutator context of the file.
 * @returns Whether the type names a React node type.
 */
function isTypedAsNode(node: AST.Node, context: MutatorContext): boolean {
  let { sourceCode, syntax } = context
  let keys: string[] = []
  let base = node
  while (base.type === 'MemberExpression' && !base.computed) {
    keys.unshift(base.property.name)
    base = syntax.unwrapExpression(base.object)
  }
  let binding = sourceCode.getBinding(base)
  if (binding?.kind !== 'parameter') {
    return false
  }
  let { declaration, identifier } = binding
  let pattern =
    declaration.type === 'AssignmentPattern' ? declaration.left : declaration
  if (
    (pattern.type !== 'Identifier' && pattern.type !== 'ObjectPattern') ||
    !pattern.typeAnnotation
  ) {
    return false
  }
  let part = identifier
  while (part !== declaration) {
    let parent = sourceCode.getParent(part)!
    if (parent.type === 'Property') {
      let key = getKeyName(parent)
      if (key === null) {
        return false
      }
      keys.unshift(key)
    } else if (
      parent.type !== 'ObjectPattern' &&
      parent.type !== 'AssignmentPattern'
    ) {
      return false
    }
    part = parent
  }
  let types: AST.Node[] = [pattern.typeAnnotation.typeAnnotation]
  for (let key of keys) {
    types = types.flatMap(type => getPropertyTypes(type, key, context))
  }
  return types.some(type => namesNodeType(type, context))
}

/**
 * Recognizes an inline render function or class by JSX or a hook call in it.
 * Next to an argument that may be a component, a function may only give props
 * to that component, such as an icon. Then only a hook call or JSX that the
 * function returns counts: its concise body or the argument of a return, also
 * through both branches of ?: and both sides of &&, || and ??.
 *
 * @param value - Argument of the call.
 * @param strict - Whether another argument of the call may be a component.
 * @param context - Mutator context of the file.
 * @returns Whether the argument is a function or class that renders elements.
 */
function isRenderFunction(
  value: AST.Node,
  strict: boolean,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  if (
    value.type !== 'ArrowFunctionExpression' &&
    value.type !== 'FunctionExpression' &&
    value.type !== 'ClassExpression'
  ) {
    return false
  }
  if (!strict || value.type === 'ClassExpression') {
    return contains(
      value,
      node =>
        node.type === 'JSXElement' ||
        node.type === 'JSXFragment' ||
        (node.type === 'CallExpression' && isHook(node, context)),
    )
  }
  let pending = getResults(value)
  while (pending.length > 0) {
    let result = pending.pop()
    if (!result) {
      continue
    }
    let node = syntax.unwrapExpression(result)
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
      return true
    }
    if (node.type === 'ConditionalExpression') {
      pending.push(node.consequent, node.alternate)
    } else if (node.type === 'LogicalExpression') {
      pending.push(node.left, node.right)
    }
  }
  return contains(
    value,
    node => node.type === 'CallExpression' && isHook(node, context),
  )
}

/**
 * Looks for React's types of rendered content, such as ReactNode,
 * React.ReactElement[] or JSX.Element | null, also through local type aliases.
 * A function type or an object type renders nothing itself.
 *
 * @param type - Declared type.
 * @param context - Mutator context of the file.
 * @returns Whether some part of the type is a React node.
 */
function namesNodeType(type: AST.Node, context: MutatorContext): boolean {
  let names: AST.TSTypeName[] = []
  let pending = [type]
  let seen = new Set<AST.Node>()
  while (pending.length > 0) {
    walk(pending.pop()!, node => {
      if (node.type === 'TSTypeReference') {
        let { typeName } = node
        names.push(typeName)
        let declarations =
          typeName.type === 'Identifier' ?
            getTypeDeclarations(typeName.name, context)
          : []
        for (let declaration of declarations) {
          if (
            declaration.type === 'TSTypeAliasDeclaration' &&
            !seen.has(declaration)
          ) {
            seen.add(declaration)
            pending.push(declaration.typeAnnotation)
          }
        }
      }
      return (
        node.type !== 'TSConstructorType' &&
        node.type !== 'TSFunctionType' &&
        node.type !== 'TSTypeLiteral'
      )
    })
  }
  return names.some(name => {
    let parts = context.sourceCode.getText(name).split('.')
    let last = parts.pop()!
    return NODE_TYPES.has(last) || (last === 'Element' && parts.pop() === 'JSX')
  })
}

/**
 * Follow the render function through memo and forwardRef, and through constants
 * that name another local declaration. A comparator or an argument of another
 * factory can contain JSX that the component never renders. Other values, such
 * as `editing ? Edit : View` or `rows[kind]`, may hold any component.
 *
 * @param value - Initializer of a local component.
 * @param context - Mutator context of the file.
 * @param change - Only existing keys accept a call that wraps an inline render
 *   function, such as observer(() => <li />).
 * @returns The component definition, or 'external' for an unknown value.
 */
function getComponentValue(
  value: AST.Node,
  context: MutatorContext,
  change: KeyChange,
): 'external' | AST.Node {
  let { syntax } = context
  let node: AST.Node | null = syntax.unwrapExpression(value)
  let seen = new Set<AST.Node>()
  while (
    node?.type === 'Identifier' ||
    (node?.type === 'CallExpression' &&
      isReactCall(node.callee, { names: ['memo', 'forwardRef'] }, context))
  ) {
    if (seen.has(node)) {
      return 'external'
    }
    seen.add(node)
    if (node.type === 'Identifier') {
      node = getDeclaredValue(node, context)
    } else {
      let render: undefined | AST.Node = node.arguments[0]
      node = render ? syntax.unwrapExpression(render) : null
    }
  }
  if (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression' ||
    node?.type === 'FunctionDeclaration' ||
    node?.type === 'ClassExpression' ||
    node?.type === 'ClassDeclaration' ||
    (change === 'key' &&
      node?.type === 'CallExpression' &&
      isWrappedFunction(node, context))
  ) {
    return node
  }
  return 'external'
}

/**
 * Finds the types of a property in an object type, a local interface or type
 * alias, and each part of an intersection or a union.
 *
 * @param type - Type of an object.
 * @param key - Name of the property.
 * @param context - Mutator context of the file.
 * @returns Types of the property, empty when unknown.
 */
function getPropertyTypes(
  type: AST.Node,
  key: string,
  context: MutatorContext,
): AST.Node[] {
  let types: AST.Node[] = []
  let pending = [type]
  let seen = new Set<AST.Node>()
  while (pending.length > 0) {
    let node = pending.pop()!
    if (seen.has(node)) {
      continue
    }
    seen.add(node)
    switch (node.type) {
      case 'TSInterfaceDeclaration':
        types.push(...getMemberTypes(node.body.body, key))
        pending.push(...node.extends.map(heritage => heritage.expression))
        break
      case 'TSTypeAliasDeclaration':
        pending.push(node.typeAnnotation)
        break
      case 'TSIntersectionType':
      case 'TSUnionType':
        pending.push(...node.types)
        break
      case 'TSTypeReference':
        pending.push(node.typeName)
        break
      case 'TSTypeLiteral':
        types.push(...getMemberTypes(node.members, key))
        break
      case 'Identifier':
        pending.push(...getTypeDeclarations(node.name, context))
        break
      default:
        break
    }
  }
  return types
}

/**
 * Reads what a name in the initializer of a component or in an argument refers
 * to. A constant keeps its value, and so do a function and a class that the
 * file never assigns again. Any other binding may change or be imported.
 *
 * @param name - Name in the initializer or the argument.
 * @param context - Mutator context of the file.
 * @returns A local function or class that the file never assigns again, the
 *   initializer of a constant through wrappers, or null.
 */
function getDeclaredValue(
  name: AST.Node,
  context: MutatorContext,
): AST.Node | null {
  let { sourceCode, syntax } = context
  let binding = sourceCode.getBinding(name)
  if (!binding || !syntax.isRuntimeNode(binding.declaration)) {
    return null
  }
  let { declaration, identifier, writes, kind } = binding
  if (
    declaration.type === 'FunctionDeclaration' ||
    declaration.type === 'ClassDeclaration'
  ) {
    return writes.length === 0 ? declaration : null
  }
  return (
      kind === 'const' &&
        declaration.type === 'VariableDeclarator' &&
        declaration.id === identifier &&
        declaration.init
    ) ?
      syntax.unwrapExpression(declaration.init)
    : null
}

/**
 * Indexes the type aliases and interfaces of a file by name. A name may have
 * several declarations in different scopes or merged interfaces.
 *
 * @param name - Name of a type.
 * @param context - Mutator context of the file.
 * @returns Declarations with the name.
 */
function getTypeDeclarations(
  name: string,
  context: MutatorContext,
): (AST.TSTypeAliasDeclaration | AST.TSInterfaceDeclaration)[] {
  let { program } = context.sourceCode
  let index = typeDeclarations.get(program)
  if (!index) {
    let names = new Map<
      string,
      (AST.TSTypeAliasDeclaration | AST.TSInterfaceDeclaration)[]
    >()
    walk(program, node => {
      if (
        node.type === 'TSTypeAliasDeclaration' ||
        node.type === 'TSInterfaceDeclaration'
      ) {
        names.set(node.id.name, [...(names.get(node.id.name) ?? []), node])
      }
    })
    typeDeclarations.set(program, names)
    index = names
  }
  return index.get(name) ?? []
}

/**
 * Checks a host tag and attributes such as ref, including a possible ref in
 * spread props. A random key needs more than spread props on a host tag: a
 * wrapper such as props => <kbd {...props} /> usually passes on text and a
 * class. Spread props on a component may pass defaultValue to a field from
 * another file. An item from another file shows a state only by props such as
 * defaultOpen: a ref often just measures the item or scrolls to it.
 *
 * @param node - Opening tag to inspect.
 * @param spread - Whether spread props count as possible state.
 * @param visible - Whether the tag belongs to an item from another file.
 * @returns Whether the tag can have state independent of its children.
 */
function isStatefulElement(
  node: AST.JSXOpeningElement,
  spread: boolean,
  visible: boolean,
): boolean {
  return (
    (node.name.type === 'JSXIdentifier' &&
      STATEFUL_ELEMENTS.has(node.name.name)) ||
    node.attributes.some(attribute => {
      if (attribute.type === 'JSXSpreadAttribute') {
        return spread && !visible
      }
      return (
        attribute.name.type === 'JSXIdentifier' &&
        (visible ?
          DEFAULT_PROP.test(attribute.name.name)
        : STATEFUL_ATTRIBUTES.has(attribute.name.name))
      )
    })
  )
}

/**
 * A call that receives the render function inline shows the whole component, as
 * in observer(() => <li />). A function that contains no JSX and calls no hook
 * renders no element of its own: a loader such as loadable(() => load())
 * returns a component from another file. So does lazy(() => import('./row')). A
 * function next to a component may return props and leave the rendering to that
 * component, as in withProps(Card, () => ({ icon: <svg /> })). The factory that
 * another call returns may render any component, such as Card in
 * styled(Card)(style) or the store reader of connect(select)(Row).
 *
 * @param call - Initializer of a local component.
 * @param context - Mutator context of the file.
 * @returns Whether the call wraps an inline render function and loads no
 *   module.
 */
function isWrappedFunction(
  call: AST.CallExpression,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  let values = call.arguments.map(argument => syntax.unwrapExpression(argument))
  let strict = values.some(value => mayBeComponent(value, context))
  return (
    syntax.unwrapExpression(call.callee).type !== 'CallExpression' &&
    !isReactCall(call.callee, { names: ['lazy'] }, context) &&
    values.some(value => isRenderFunction(value, strict, context)) &&
    !contains(call, node => node.type === 'ImportExpression')
  )
}

/**
 * A random key needs a visible component or field. An Activity may instead
 * receive that component as a prop and render it as {children}, and a reset key
 * usually exists for such content. The walk checks JSX written directly between
 * braces separately.
 *
 * @param expression - Child inside braces.
 * @param context - Mutator context of the file.
 * @param change - Change to the element's key.
 * @returns 'stateful' when this child alone suggests a stateful subtree, or the
 *   values that it can show, to inspect like JSX in place.
 */
function getChildState(
  expression: AST.Node,
  context: MutatorContext,
  change: ElementChange,
): 'stateful' | AST.Node[] {
  if (change !== 'activity' && change !== 'remount') {
    return getPassedContent(expression, context, change)
  }
  let node = context.syntax.unwrapExpression(expression)
  return (
      change === 'activity' &&
        node.type !== 'Literal' &&
        node.type !== 'TemplateLiteral' &&
        node.type !== 'JSXElement' &&
        node.type !== 'JSXFragment'
    ) ?
      'stateful'
    : []
}

/**
 * Detects hook calls in a local component by the called name or the original
 * name of an import. A property such as tools.state cannot read an import
 * aliased to state.
 *
 * @param call - Call in the component.
 * @param context - Mutator context of the file.
 * @returns Whether the called name follows the hook convention.
 */
function isHook(call: AST.CallExpression, context: MutatorContext): boolean {
  let callee = context.syntax.unwrapExpression(call.callee)
  if (callee.type === 'Identifier') {
    return (
      HOOK_NAME.test(callee.name) ||
      HOOK_NAME.test(context.sourceCode.getImport(callee)?.name ?? '')
    )
  }
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    HOOK_NAME.test(callee.property.name)
  )
}

/**
 * Reads the items of a nested list with an inline callback, as in
 * row.cells.map(cell => <td>{cell.text}</td>).
 *
 * @param node - Value through wrappers.
 * @param context - Mutator context of the file.
 * @returns What the callback returns, empty for any other value.
 */
function getListItems(node: AST.Node, context: MutatorContext): AST.Node[] {
  if (node.type !== 'CallExpression') {
    return []
  }
  return node.arguments
    .filter(argument => getListMethod(argument, context))
    .flatMap(callback => getResults(context.syntax.unwrapExpression(callback)))
    .filter(item => item !== null)
}

/**
 * Reads the declared types of the property signatures with a name.
 *
 * @param members - Members of an object type or an interface.
 * @param key - Name of the property.
 * @returns Types of the matching property signatures.
 */
function getMemberTypes(members: AST.TSSignature[], key: string): AST.Node[] {
  return members.flatMap(member =>
    (
      member.type === 'TSPropertySignature' &&
      member.typeAnnotation &&
      getKeyName(member) === key
    ) ?
      [member.typeAnnotation.typeAnnotation]
    : [],
  )
}

/**
 * Reads the name of a property in a pattern or a type.
 *
 * @param property - Property of a pattern or a property signature.
 * @returns The name, or null for a computed name.
 */
function getKeyName(
  property: Pick<AST.TSPropertySignature, 'computed' | 'key'>,
): string | null {
  let { computed, key } = property
  if (key.type === 'Literal') {
    return String(key.value)
  }
  return !computed && key.type === 'Identifier' ? key.name : null
}

/**
 * Recognizes a value that cannot bring content from elsewhere: JSX, which shows
 * its content, and text. The type hints leave out a + b with unknown operands,
 * which gives a string or a number too.
 *
 * @param node - Value through wrappers.
 * @param context - Mutator context of the file.
 * @returns Whether the value is JSX or renders as text or nothing.
 */
function isKnownValue(node: AST.Node, context: MutatorContext): boolean {
  return (
    node.type === 'JSXElement' ||
    node.type === 'JSXFragment' ||
    node.type === 'BinaryExpression' ||
    context.hints.isOnly(node, TEXT_KINDS)
  )
}

/**
 * Searches a subtree, including nested functions.
 *
 * @param root - Root of the subtree.
 * @param matches - Test for each node.
 * @returns Whether some node passes the test.
 */
function contains(
  root: AST.Node,
  matches: (node: AST.Node) => boolean,
): boolean {
  let found = false
  walk(root, node => {
    found ||= matches(node)
    return !found
  })
  return found
}
