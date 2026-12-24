import type {
  MutatorContext,
  Replacement,
  SourceCode,
  Mutator,
  AST,
} from 'mootant'

import { getPropertyName, isReactCall } from './shared/is-react-call'
import { rejectOptions } from './shared/reject-options'
import { isShadowed } from './shared/is-shadowed'
import { walk } from './shared/walk'

/**
 * A value import that can keep the initial value across renders.
 */
interface Hook {
  /**
   * React export, with default also covering namespace imports.
   */
  name: 'useState' | 'useMemo' | 'default'
  /**
   * Local identifier to resolve at the insertion point.
   */
  local: AST.BindingIdentifier
}

/**
 * A component or hook with its own render scope.
 */
type RenderFunction = AST.ArrowFunctionExpression | AST.Function

/**
 * Names reserved for hooks and React's use API.
 */
const HOOK_NAME = /^use(?:$|[0-9A-Z])/u

/**
 * A component starts with a capital letter. A custom hook starts with use.
 */
const RENDER_NAME = /^(?:[A-Z]|use[0-9A-Z])/u

/**
 * React wrappers that take a component or render function as the first
 * argument.
 */
const RENDER_WRAPPERS = { names: ['memo', 'forwardRef'] }

/**
 * Freezes a calculation that would otherwise follow props or state on each
 * render. Visit the body once so every declaration shares the same check for a
 * preceding early return.
 */
export let derivedState: Mutator = {
  create(context) {
    let { sourceCode, syntax } = context
    let hooks = getHooks(sourceCode)
    return {
      BlockStatement(body, parent) {
        if (
          !isFunction(parent) ||
          parent.async ||
          parent.generator ||
          !isRenderFunction(parent, context)
        ) {
          return []
        }
        let hook = hooks.find(({ local }) => !isShadowed(local, body, context))
        if (!hook) {
          return []
        }

        let replacements: Replacement[] = []
        for (let statement of body.body) {
          if (statement.type !== 'VariableDeclaration') {
            if (containsReturn(statement)) {
              break
            }
            continue
          }
          if (statement.kind !== 'const') {
            continue
          }
          for (let { init, id } of statement.declarations) {
            if (
              init &&
              id.type === 'Identifier' &&
              isDerived(init, parent, context)
            ) {
              replacements.push({
                text: freezeValue(hook, sourceCode.getText(init)),
                node: syntax.unwrapParentheses(init),
              })
            }
          }
        }
        return replacements
      },
    }
  },
  meta: {
    description:
      'Keeps a value derived from props or state at its first render, as if it were copied into state.',
    url: 'https://react.mootant.org/mutators/derived-state',
    validateOptions: rejectOptions,
  },
}

/**
 * Checks the initializer itself and scans the expressions that execute during
 * render. A nested hook call would end up inside the new useMemo callback.
 *
 * @param init - Initializer as written.
 * @param owner - Function containing this declaration.
 * @param context - Mutator context of the file.
 * @returns Whether the value depends directly on a parameter or state.
 */
function isDerived(
  init: AST.Node,
  owner: RenderFunction,
  context: MutatorContext,
): boolean {
  let { sourceCode, syntax } = context
  let value = syntax.unwrapExpression(init)
  if (
    isFunction(value) ||
    value.type === 'JSXElement' ||
    value.type === 'JSXFragment' ||
    value.type === 'Literal' ||
    value.type === 'Identifier'
  ) {
    return false
  }
  let facts = { readsInput: false, callsHook: false }
  walk(value, node => {
    if (facts.callsHook || isFunction(node) || !syntax.isRuntimeNode(node)) {
      return false
    }
    if (node.type === 'CallExpression') {
      facts.callsHook = isHook(node.callee, context)
    }
    if (!facts.readsInput && node.type === 'Identifier') {
      let binding = sourceCode.getBinding(node)
      if (binding && binding.identifier !== node) {
        let { declaration, identifier } = binding
        facts.readsInput =
          (binding.kind === 'parameter' &&
            owner.params.some(parameter => parameter === declaration)) ||
          (declaration.type === 'VariableDeclarator' &&
            declaration.id.type === 'ArrayPattern' &&
            declaration.id.elements[0] === identifier &&
            !!declaration.init &&
            syntax.unwrapExpression(declaration.init).type === 'CallExpression')
      }
    }
    return true
  })
  return facts.readsInput && !facts.callsHook
}

/**
 * Prefers useMemo, which preserves literal unions that useState can widen.
 *
 * @param sourceCode - Source of the file.
 * @returns Value imports in order of preference.
 */
function getHooks(sourceCode: SourceCode): Hook[] {
  let hooks: Record<Hook['name'], Hook[]> = {
    useState: [],
    useMemo: [],
    default: [],
  }
  for (let statement of sourceCode.program.body) {
    if (statement.type !== 'ImportDeclaration') {
      continue
    }
    for (let { local } of statement.specifiers) {
      let imported = sourceCode.getImport(local)
      if (imported?.source !== 'react') {
        continue
      }
      let { name } = imported
      if (name === 'useMemo' || name === 'useState') {
        hooks[name].push({ local, name })
      } else if (name === 'default' || name === null) {
        hooks.default.push({ name: 'default', local })
      }
    }
  }
  return [...hooks.useMemo, ...hooks.default, ...hooks.useState]
}

/**
 * Check the argument position before trusting either name. A named comparator
 * passed to memo or a callback passed to map can also start with a capital.
 *
 * @param owner - Function with a block body.
 * @param context - Mutator context of the file.
 * @returns Whether a hook can be inserted in this function.
 */
function isRenderFunction(
  owner: RenderFunction,
  context: MutatorContext,
): boolean {
  let { syntax } = context
  let slot = syntax.getContextSlot(owner)
  while (slot.key === 'arguments') {
    if (
      slot.index !== 0 ||
      slot.parent?.type !== 'CallExpression' ||
      !isReactCall(slot.parent.callee, RENDER_WRAPPERS, context)
    ) {
      return false
    }
    slot = syntax.getContextSlot(slot.parent)
  }
  if (owner.type !== 'ArrowFunctionExpression' && owner.id) {
    return RENDER_NAME.test(owner.id.name)
  }
  let { parent } = slot
  return (
    parent?.type === 'VariableDeclarator' &&
    parent.id.type === 'Identifier' &&
    RENDER_NAME.test(parent.id.name)
  )
}

/**
 * Checks hook names and their imported aliases, including custom hooks and use.
 *
 * @param callee - Called expression.
 * @param context - Mutator context of the file.
 * @returns Whether the call is named like a hook.
 */
function isHook(callee: AST.Node, context: MutatorContext): boolean {
  let target = context.syntax.unwrapExpression(callee)
  if (target.type === 'Identifier') {
    let imported = context.sourceCode.getImport(target)
    return HOOK_NAME.test(target.name) || HOOK_NAME.test(imported?.name ?? '')
  }
  return (
    target.type === 'MemberExpression' &&
    HOOK_NAME.test(getPropertyName(target) ?? '')
  )
}

/**
 * Wraps the calculation so useState stores a function value without calling it.
 * Parentheses make the arrow return a leading object literal.
 *
 * @param hook - Hook available here.
 * @param value - Original initializer.
 * @returns Replacement expression.
 */
function freezeValue(hook: Hook, value: string): string {
  let { name } = hook.local
  let body = value.startsWith('{') ? `(${value})` : value
  if (hook.name === 'useState') {
    return `${name}(() => ${body})[0]`
  }
  let callee = hook.name === 'default' ? `${name}.useMemo` : name
  return `${callee}(() => ${body}, [])`
}

/**
 * Finds early returns without descending into other functions.
 *
 * @param statement - Earlier statement of the function.
 * @returns Whether this statement can return from the function.
 */
function containsReturn(statement: AST.Node): boolean {
  let found = false
  walk(statement, node => {
    if (node.type === 'ReturnStatement') {
      found = true
    }
    return !found && !isFunction(node)
  })
  return found
}

/**
 * Identifies a boundary for both returns and hook calls.
 *
 * @param node - Node under consideration.
 * @returns Whether it introduces a function scope.
 */
function isFunction(node: AST.Node | null): node is RenderFunction {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionDeclaration' ||
    node?.type === 'FunctionExpression'
  )
}
