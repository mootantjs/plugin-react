import type { MutatorContext, AST } from 'mootant'

/**
 * Matches a JSX tag to a React import in its scope.
 *
 * @param name - Name of the opening tag.
 * @param component - React export to recognize.
 * @param context - Mutator context of the file.
 * @returns Whether the tag refers to the imported component.
 */
export function isReactElement(
  name: AST.JSXElementName,
  component: string,
  context: MutatorContext,
): boolean {
  let base = name.type === 'JSXMemberExpression' ? name.object : name
  if (
    base.type !== 'JSXIdentifier' ||
    (name.type === 'JSXMemberExpression' ?
      name.property.name !== component
    : /^[a-z]/u.test(base.name))
  ) {
    return false
  }
  let imported = context.sourceCode.getImport(base)
  if (imported?.source !== 'react') {
    return false
  }
  return name.type === 'JSXMemberExpression' ?
      imported.kind === 'namespace' || imported.name === 'default'
    : imported.name === component
}
