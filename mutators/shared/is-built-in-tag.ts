import type { AST } from 'mootant'

/**
 * JSX compiles a lowercase name, a name with a dash and a namespaced name to a
 * string, the type of a built-in element.
 *
 * @param name - Name in an opening tag.
 * @returns Whether the tag is a built-in element.
 */
export function isBuiltInTag(name: AST.JSXElementName): boolean {
  return (
    name.type === 'JSXNamespacedName' ||
    (name.type === 'JSXIdentifier' && /^[a-z]|-/u.test(name.name))
  )
}
