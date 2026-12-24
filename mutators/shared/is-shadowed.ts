import type { MutatorContext, SourceCode, Binding, AST } from 'mootant'

import { walk } from './walk'

/**
 * Bindings introduced by each scope of a program, indexed on first use.
 */
type ScopeIndex = Map<AST.Node, Map<string, Binding>>

let scopes = new WeakMap<AST.Program, ScopeIndex>()

/**
 * Looks up a name at an arbitrary position, even where nothing reads it.
 *
 * @param name - Name to resolve.
 * @param at - Node where the name is used.
 * @param context - Mutator context of the file.
 * @returns The closest binding of the name in the enclosing scopes.
 */
export function getScopedBinding(
  name: string,
  at: AST.Node,
  context: MutatorContext,
): Binding | null {
  let { sourceCode } = context
  let names = scopes.get(sourceCode.program) ?? indexScopes(sourceCode)
  let parent = sourceCode.getParent(at)
  while (parent) {
    let binding = names.get(parent)?.get(name)
    if (binding) {
      return binding
    }
    parent = sourceCode.getParent(parent)
  }
  return null
}

/**
 * Checks whether using a name here would read another binding. Mootant assigns
 * a scope to declarations, including destructured parameters, catch bindings
 * and the variables of a loop.
 *
 * @param identifier - Original declaration.
 * @param at - Node where the name is used.
 * @param context - Mutator context of the file.
 * @returns Whether a closer scope introduces the same name.
 */
export function isShadowed(
  identifier: AST.BindingIdentifier,
  at: AST.Node,
  context: MutatorContext,
): boolean {
  let binding = getScopedBinding(identifier.name, at, context)
  return binding !== null && binding.identifier !== identifier
}

/**
 * Collects the names of bindings by the node that owns their scope.
 *
 * @param sourceCode - Source of the current program.
 * @returns The index shared by mutators of this file.
 */
function indexScopes(sourceCode: SourceCode): ScopeIndex {
  let names: ScopeIndex = new Map()
  walk(sourceCode.program, node => {
    if (node.type !== 'Identifier') {
      return true
    }
    let binding = sourceCode.getBinding(node)
    if (binding?.identifier === node) {
      let local = names.get(binding.scope) ?? new Map<string, Binding>()
      local.set(node.name, binding)
      names.set(binding.scope, local)
    }
    return false
  })
  scopes.set(sourceCode.program, names)
  return names
}
