import type { MutatorContext, AST } from 'mootant'

/**
 * Type-only imports are invisible to both getImport and isGlobalName. Keep
 * their local names out of the fallback for automatically imported functions.
 */
let importNames = new WeakMap<AST.Program, Set<string>>()

/**
 * Recognizes a React function by its import, including aliases and members of
 * default and namespace imports. A global may come from automatic imports or
 * the UMD build of React.
 *
 * @param callee - Called expression.
 * @param functions - Functions and how to recognize them.
 * @param functions.names - React exports to recognize.
 * @param functions.source - Package exporting the functions, React by default.
 * @param functions.allowGlobals - Whether global calls count.
 * @param context - Mutator context of the file.
 * @returns Whether the call targets one of the functions.
 */
export function isReactCall(
  callee: AST.Node,
  functions: {
    source?: 'react-dom' | 'react'
    names: readonly string[]
    allowGlobals?: boolean
  },
  context: MutatorContext,
): boolean {
  let { allowGlobals = true, source = 'react', names } = functions
  let { sourceCode, syntax } = context
  let target = syntax.unwrapExpression(callee)
  if (target.type === 'Identifier') {
    let imported = sourceCode.getImport(target)
    if (imported) {
      return (
        imported.source === source &&
        imported.kind === 'named' &&
        names.includes(imported.name)
      )
    }
    return (
      allowGlobals &&
      names.includes(target.name) &&
      isUnimportedGlobal(target.name, context)
    )
  }
  if (target.type !== 'MemberExpression') {
    return false
  }
  let object = syntax.unwrapExpression(target.object)
  if (
    object.type !== 'Identifier' ||
    !names.includes(getPropertyName(target) ?? '')
  ) {
    return false
  }
  let imported = sourceCode.getImport(object)
  if (imported) {
    return (
      imported.source === source &&
      (imported.kind === 'namespace' || imported.name === 'default')
    )
  }
  let globalName = source === 'react-dom' ? 'ReactDOM' : 'React'
  return (
    allowGlobals &&
    object.name === globalName &&
    isUnimportedGlobal(object.name, context)
  )
}

/**
 * Reads the name of the property that a member expression accesses, written as
 * an identifier or as a computed string literal.
 *
 * @param member - Member expression.
 * @returns The name, or null when the syntax does not tell it.
 */
export function getPropertyName(member: AST.MemberExpression): string | null {
  let { property } = member
  if (!member.computed) {
    return property.type === 'Identifier' ? property.name : null
  }
  return property.type === 'Literal' && typeof property.value === 'string' ?
      property.value
    : null
}

/**
 * Checks global names only after value imports have been ruled out.
 *
 * @param name - Local name of a function or namespace.
 * @param context - Mutator context of the file.
 * @returns Whether the file leaves this name undeclared and unimported.
 */
function isUnimportedGlobal(name: string, context: MutatorContext): boolean {
  if (!context.syntax.isGlobalName(name)) {
    return false
  }
  let { program } = context.sourceCode
  let names = importNames.get(program)
  if (!names) {
    names = new Set<string>()
    for (let statement of program.body) {
      if (statement.type === 'ImportDeclaration') {
        for (let specifier of statement.specifiers) {
          names.add(specifier.local.name)
        }
      }
    }
    importNames.set(program, names)
  }
  return !names.has(name)
}
